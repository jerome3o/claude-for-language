package dev.jeromeswannack.chineselearning.lab.data.chat

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ClaudeTurnEvent
import dev.jeromeswannack.chineselearning.lab.data.api.liveTicket
import dev.jeromeswannack.chineselearning.lab.ui.connections.Connections
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit

/** What the ChatHub says (docs/CHAT.md §4), for the open chat and the notifier. */
sealed interface LiveEvent {
    /** A new message in [conversationId] ([message] null when only a push said so: refetch). */
    data class Message(val conversationId: String, val message: ChatMessageDto?, val relationshipId: String?) : LiveEvent
    /** An edit / delete / pin / reaction / transcript on a message (PR 2): replace it by id. */
    data class Updated(val conversationId: String, val message: ChatMessageDto) : LiveEvent
    data class Read(val conversationId: String, val userId: String, val lastReadAt: String?) : LiveEvent
    data class Typing(val conversationId: String, val userId: String) : LiveEvent
}

/**
 * The foreground live socket (docs/CHAT.md §2 / §4): while the app is in the foreground, signed
 * in and online, `POST /api/live/ticket` → WebSocket `wss://<api>/api/live/ws?ticket=` into my
 * ChatHub; ping every 25 s; reconnect with backoff; after each connect, catch up through the
 * inbox. A `message` for me → notification (unless that chat is on screen — the chat collects
 * [events] and shows it at once); a `read` by me → drop that conversation's notification.
 * The socket is a doorbell: the REST API stays the source of truth; the open chat polls only
 * while it is down (3 s) and catches up once after each reconnect (docs/CHAT.md PR 2). It also
 * carries `message_updated` (edits, deletes, pins, transcripts) and my `typing` frames ([sendTyping]).
 */
class ChatLive(private val app: LabApp) {
    private val _events = MutableSharedFlow<LiveEvent>(extraBufferCapacity = 64)
    val events: SharedFlow<LiveEvent> = _events.asSharedFlow()

    private val _claudeTurns = MutableSharedFlow<ClaudeTurnEvent>(extraBufferCapacity = 64)

    /** A reply of Claude's being written (`claude_turn`, docs/CHAT.md "Claude thread view"): the open thread streams it. */
    val claudeTurns: SharedFlow<ClaudeTurnEvent> = _claudeTurns.asSharedFlow()

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected

    private val signedIn = MutableStateFlow(false)
    private var job: Job? = null
    private var myId: String? = null
    @Volatile private var socket: WebSocket? = null

    private val client by lazy {
        app.repo.api.http.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(0, TimeUnit.SECONDS).build()
    }

    /** Starts following foreground / network / sign-in (LabApp start). */
    @OptIn(ExperimentalCoroutinesApi::class)
    fun start() {
        if (job != null) return
        signedIn.value = app.repo.isSignedIn
        job = app.scope.launch {
            combine(ChatPresence.foreground, app.online, signedIn) { fg, online, s -> fg && online && s }
                .distinctUntilChanged()
                .collectLatest { run -> if (run) loop() else _connected.value = false }
        }
    }

    /** After sign-in / before sign-out. */
    fun setSignedIn(value: Boolean) { signedIn.value = value }

    /**
     * `{"type":"typing","conversation_id"}` to the hub (docs/CHAT.md PR 2: the open chat throttles
     * it to every 2.5 s while composing). False when the socket is down — nothing is queued.
     */
    fun sendTyping(conversationId: String): Boolean {
        val ws = socket ?: return false
        if (!_connected.value) return false
        val body = kotlinx.serialization.json.buildJsonObject {
            put("type", kotlinx.serialization.json.JsonPrimitive("typing"))
            put("conversation_id", kotlinx.serialization.json.JsonPrimitive(conversationId))
        }
        return ws.send(body.toString())
    }

    /** An FCM push for a conversation: an open chat refetches at once. */
    fun nudge(conversationId: String) { _events.tryEmit(LiveEvent.Message(conversationId, null, null)) }

    private suspend fun loop() {
        var backoff = MIN_BACKOFF_MS
        while (true) {
            val startedAt = System.currentTimeMillis()
            val wait = try {
                session()
                if (System.currentTimeMillis() - startedAt > STABLE_MS) MIN_BACKOFF_MS else backoff
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                LONG_BACKOFF_MS
            } catch (e: HttpException) {
                // 404 / 503 until the worker has the ChatHub ("not set up"); other 5xx: try again soon.
                if (e.code in 400..499 || e.code == 503) LONG_BACKOFF_MS else backoff
            } catch (e: Exception) {
                backoff
            } finally {
                _connected.value = false
            }
            delay(wait + (Math.random() * 500).toLong())
            backoff = (backoff * 2).coerceAtMost(MAX_BACKOFF_MS)
        }
    }

    /** One socket, until it closes or fails (or the coroutine is cancelled → close). */
    private suspend fun session() {
        if (myId == null) myId = Connections.myId(app.cache)
        val ticket = app.repo.api.liveTicket()
        val url = wsUrl(app.repo.api.baseUrl, ticket.ws_path, ticket.ticket)
        val closed = CompletableDeferred<Throwable?>()
        val ws = client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                socket = webSocket
                _connected.value = true
                app.scope.launch { ChatInboxCheck.runFor(app) } // catch up on what came while away
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                app.scope.launch { runCatching { handle(text) } }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                closed.complete(null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { closed.complete(null) }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { closed.complete(t) }
        })
        try {
            coroutineScope {
                val ping = launch {
                    while (true) {
                        delay(PING_MS)
                        ws.send("""{"type":"ping"}""")
                    }
                }
                closed.await()
                ping.cancel()
            }
        } finally {
            if (socket === ws) socket = null
            ws.close(1000, null)
            ws.cancel()
        }
    }

    internal suspend fun handle(text: String) {
        val obj = runCatching { app.repo.api.json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return
        when (obj.str("type")) {
            "hello" -> obj.str("user_id")?.let { myId = it }
            "message" -> {
                val m = obj["message"]?.let { runCatching { app.repo.api.json.decodeFromJsonElement(ChatMessageDto.serializer(), it) }.getOrNull() } ?: return
                val rel = obj.str("relationship_id")
                _events.emit(LiveEvent.Message(m.conversation_id, m, rel))
                val me = myId ?: Connections.myId(app.cache)
                val mine = m.sender_id == me || m.sender.id == me
                // On the phone before the notification: a tap finds it. A chat this phone has nothing of
                // yet is fetched whole behind it.
                runCatching { ChatThreads.merge(app, m.conversation_id, listOf(m), create = !mine && m.sender_id != dev.jeromeswannack.chineselearning.lab.data.api.CLAUDE_USER_ID) }
                if (!mine) app.scope.launch { runCatching { if (ChatThreads.read(app, m.conversation_id)?.let { it.cursor == null } == true) ChatThreads.catchUp(app, m.conversation_id) } }
                if (mine) {
                    // Sent from my other device: I've seen this chat.
                    ChatNotifier.cancel(app, m.conversation_id)
                } else {
                    // Listening mode: its clip onto the phone before the tap.
                    prefetchClip(m, rel)
                    if (rel != null) {
                        // A photo of an album: one "📷 3 photos" line for the whole album (docs/CHAT.md "Photo albums").
                        val albumCount = obj["album_count"]?.let { runCatching { it.jsonPrimitive.content.toInt() }.getOrNull() }
                        val chat = ChatListeningStore.masked(app.cache, IncomingChat.fromMessage(m, rel, albumCount), m.content, m.attachment?.kind, m.deleted_at, me, systemKind = m.system_kind)
                        ChatNotifier.notifyIncoming(app, chat, me)
                    }
                }
            }
            "message_updated" -> {
                val m = obj["message"]?.let { runCatching { app.repo.api.json.decodeFromJsonElement(ChatMessageDto.serializer(), it) }.getOrNull() } ?: return
                _events.emit(LiveEvent.Updated(m.conversation_id, m))
                runCatching { ChatThreads.merge(app, m.conversation_id, listOf(m)) }
                // A clip made after the send (or for an edit) arrives as an update.
                if (m.sender_id != (myId ?: Connections.myId(app.cache))) prefetchClip(m, obj.str("relationship_id"))
            }
            "read" -> {
                val conv = obj.str("conversation_id") ?: return
                val user = obj.str("user_id").orEmpty()
                val at = obj.str("last_read_at")
                _events.emit(LiveEvent.Read(conv, user, at))
                val mine = user == (myId ?: Connections.myId(app.cache))
                if (mine) ChatNotifier.cancel(app, conv)
                runCatching { if (mine) ChatThreads.noteRead(app, conv, me = at) else ChatThreads.noteRead(app, conv, other = at) }
            }
            "typing" -> {
                val conv = obj.str("conversation_id") ?: return
                _events.emit(LiveEvent.Typing(conv, obj.str("user_id").orEmpty()))
            }
            "claude_turn" -> {
                val e = runCatching { app.repo.api.json.decodeFromJsonElement(ClaudeTurnEvent.serializer(), obj) }.getOrNull() ?: return
                _claudeTurns.emit(e)
            }
        }
    }

    /** Listening mode (docs/CHAT.md "Client prefetch"): a new / changed message's clip, cache-first, in the background. */
    private fun prefetchClip(m: ChatMessageDto, relationshipId: String?) {
        if (m.sender_id == dev.jeromeswannack.chineselearning.lab.data.api.CLAUDE_USER_ID) return
        app.scope.launch {
            runCatching {
                val me = myId ?: Connections.myId(app.cache) ?: return@runCatching
                if (!dev.jeromeswannack.chineselearning.lab.core.chat.ChatListening.listeningCandidate(ChatListeningStore.listeningMessage(m), me)) return@runCatching
                val (voice, speed) = ChatReadAloud.voiceForIncoming(app, relationshipId, m.conversation_id)
                ChatClips.of(app).prefetch(listOf(ChatClips.Item(m.content, voice, speed)))
            }
        }
    }

    private fun JsonObject.str(key: String): String? = runCatching { this[key]?.jsonPrimitive?.contentOrNull }.getOrNull()

    companion object {
        const val PING_MS = 25_000L
        const val MIN_BACKOFF_MS = 1_000L
        const val MAX_BACKOFF_MS = 30_000L
        const val LONG_BACKOFF_MS = 5 * 60_000L
        const val STABLE_MS = 30_000L

        /** `https://host` + `/api/live/ws` → `wss://host/api/live/ws?ticket=…`. */
        fun wsUrl(baseUrl: String, wsPath: String, ticket: String): String {
            val base = when {
                baseUrl.startsWith("https://") -> "wss://" + baseUrl.removePrefix("https://")
                baseUrl.startsWith("http://") -> "ws://" + baseUrl.removePrefix("http://")
                else -> baseUrl
            }.trimEnd('/')
            val path = if (wsPath.startsWith("/")) wsPath else "/$wsPath"
            return "$base$path?ticket=" + java.net.URLEncoder.encode(ticket, "UTF-8")
        }
    }
}
