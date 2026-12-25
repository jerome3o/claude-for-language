package dev.jeromeswannack.chineselearning.lab.data.chat

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListening
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatThread
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.CLAUDE_USER_ID
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.MessagesDto
import dev.jeromeswannack.chineselearning.lab.data.api.chatPage
import dev.jeromeswannack.chineselearning.lab.data.api.isChatGone
import dev.jeromeswannack.chineselearning.lab.ui.connections.Connections
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable

/** The rules of core [ChatThread] over the app's messages. */
object ChatMessageOps : ChatThread.Ops<ChatMessageDto> {
    override fun id(m: ChatMessageDto) = m.id
    override fun createdAt(m: ChatMessageDto) = m.created_at
    override fun updatedAt(m: ChatMessageDto) = m.updated_at
    override fun deletedAt(m: ChatMessageDto) = m.deleted_at
    override fun pinnedAt(m: ChatMessageDto) = m.pinned_at
    override fun content(m: ChatMessageDto) = m.content
    override fun quotedId(m: ChatMessageDto) = m.reply_to?.id
    override fun quotedContent(m: ChatMessageDto) = m.reply_to?.content.orEmpty()
    override fun quotedDeletedAt(m: ChatMessageDto) = m.reply_to?.deleted_at
    override fun withQuote(m: ChatMessageDto, content: String, deletedAt: String?) =
        m.copy(reply_to = m.reply_to?.copy(content = content, deleted_at = deletedAt))
}

typealias ChatWindow = ChatThread.Window<ChatMessageDto>

fun MessagesDto.page() = ChatThread.Page(messages, latest_timestamp, has_older, pinned, reset)

/** One chat as this phone keeps it (JsonCache `chat/<id>/thread`). */
@Serializable
data class ChatThreadDoc(
    /** Whose copy it is: never shown to, or added to for, another account. */
    val owner: String,
    val messages: List<ChatMessageDto> = emptyList(),
    val pinned: List<ChatMessageDto> = emptyList(),
    val cursor: String? = null,
    val has_older: Boolean = false,
    /** The read markers as last heard: mine places the "New messages" divider before the server answers. */
    val read_me: String? = null,
    val read_other: String? = null,
) {
    val window: ChatWindow get() = ChatThread.Window(messages, pinned, cursor, has_older)

    fun with(w: ChatWindow) = copy(messages = w.messages, pinned = w.pinned, cursor = w.cursor, has_older = w.hasOlder)

    fun with(page: MessagesDto) = copy(
        read_me = ChatThread.advanceCursor(read_me, page.read_state?.me),
        read_other = ChatThread.advanceCursor(read_other, page.read_state?.other),
    )
}

/**
 * The chats kept on the phone (docs/CHAT.md "Opening a chat fast"). Every way a message arrives — an
 * FCM push, the live socket, the inbox check, the open chat's own requests — ends here, so a tapped
 * notification finds its message without a request.
 *
 * Everything is MERGED, one writer at a time (never "the list I have" written over the one stored),
 * and only for the account signed in: a document carries its owner, checked on every read and write.
 */
object ChatThreads {
    const val KIND = "chat"
    fun key(conversationId: String) = "chat/$conversationId/thread"
    /** Before Dec 2026: the bare message list, no cursor. */
    fun legacyKey(conversationId: String) = "chat/$conversationId/messages"

    /** Messages put on the phone for a conversation (the open chat adds them at once). */
    data class Arrived(val conversationId: String, val messages: List<ChatMessageDto>)

    private val _arrived = MutableSharedFlow<Arrived>(extraBufferCapacity = 64)
    val arrived: SharedFlow<Arrived> = _arrived

    /** One writer at a time, per running app (tests start several in one process). */
    @Volatile private var held: Pair<LabApp, Mutex>? = null
    private fun lock(app: LabApp): Mutex = synchronized(this) { (held?.takeIf { it.first === app } ?: (app to Mutex()).also { held = it }).second }

    /** The phone's copy of a chat, or null (none, or another account's). */
    suspend fun read(app: LabApp, conversationId: String): ChatThreadDoc? {
        val me = Connections.myId(app.cache) ?: return null
        return load(app, conversationId, me)
    }

    private suspend fun load(app: LabApp, conversationId: String, me: String): ChatThreadDoc? {
        val doc = app.cache.get<ChatThreadDoc>(key(conversationId))
        if (doc != null) return doc.takeIf { it.owner == me }
        // The old list goes with the account's other data at sign-out, so it is this account's. No cursor:
        // it shows at once, and the first page replaces it.
        val old = app.cache.get<List<ChatMessageDto>>(legacyKey(conversationId))?.takeIf { it.isNotEmpty() } ?: return null
        return ChatThreadDoc(me, old)
    }

    /** Changes the stored copy ([f] gets an empty one when there is none; null = leave it). Nothing is written when nothing changed. */
    suspend fun update(app: LabApp, conversationId: String, f: (ChatThreadDoc) -> ChatThreadDoc?) {
        lock(app).withLock {
            val me = Connections.myId(app.cache) ?: return
            val before = load(app, conversationId, me)
            val changed = f(before ?: ChatThreadDoc(me)) ?: return
            val after = changed.with(ChatThread.trim(changed.window, ChatMessageOps))
            if (after == before) return
            // Signed out / another account while this was being worked out: not a word of it is kept.
            if (Connections.myId(app.cache) != me || !app.repo.isSignedIn) return
            app.cache.put(key(conversationId), KIND, after)
            runCatching { app.cache.delete(legacyKey(conversationId)) }
        }
    }

    /** New / changed messages into the stored copy. [create]: also when nothing of this chat is stored yet. */
    suspend fun merge(app: LabApp, conversationId: String, messages: List<ChatMessageDto>, create: Boolean = false) {
        if (messages.isEmpty() || conversationId.isEmpty()) return
        update(app, conversationId) { doc ->
            if (doc.messages.isEmpty() && !create) null else doc.with(ChatThread.merge(doc.window, messages, ChatMessageOps))
        }
    }

    /** One field of a stored message the server told on its own (its translation, its word chips); the rest stays as stored. */
    suspend fun patch(app: LabApp, conversationId: String, messageId: String, f: (ChatMessageDto) -> ChatMessageDto) {
        update(app, conversationId) { doc -> doc.copy(messages = doc.messages.map { if (it.id == messageId) f(it) else it }) }
    }

    /** An answer to [asked] (the cursor it was asked with; null = the newest page) into the stored copy. */
    suspend fun apply(app: LabApp, conversationId: String, page: MessagesDto, asked: String?) {
        update(app, conversationId) { doc ->
            val stored = doc.cursor
            // The changes since a moment the stored copy hasn't reached: the ones before it would be missed for good.
            if (asked != null && !page.reset && (stored == null || stored < asked)) return@update null
            val w = if (asked != null) ChatThread.applyChanges(doc.window, page.page(), ChatMessageOps) else ChatThread.applyNewest(doc.window, page.page(), ChatMessageOps)
            doc.with(w).with(page)
        }
    }

    /** Older messages under the stored ones, up to what the phone keeps. */
    suspend fun applyOlder(app: LabApp, conversationId: String, page: MessagesDto, beforeId: String) {
        update(app, conversationId) { doc ->
            if (doc.cursor == null || doc.messages.size >= ChatThread.CACHE_LIMIT) null
            else doc.with(ChatThread.applyOlder(doc.window, page.page(), beforeId, ChatMessageOps))
        }
    }

    /** My read marker / theirs moved. */
    suspend fun noteRead(app: LabApp, conversationId: String, me: String? = null, other: String? = null) {
        update(app, conversationId) { doc ->
            if (doc.messages.isEmpty()) null
            else doc.copy(read_me = ChatThread.advanceCursor(doc.read_me, me), read_other = ChatThread.advanceCursor(doc.read_other, other))
        }
    }

    suspend fun delete(app: LabApp, conversationId: String) = lock(app).withLock {
        app.cache.delete(key(conversationId))
        app.cache.delete(legacyKey(conversationId))
    }

    /** What to ask the server for a chat this phone has [doc] of: what changed, or the first page. */
    suspend fun fetch(api: Api, conversationId: String, cursor: String?): MessagesDto =
        if (cursor == null) api.chatPage(conversationId, ChatThread.PAGE_SIZE)
        else api.chatPage(conversationId, ChatThread.CATCH_UP_LIMIT, since = ChatThread.catchUpSince(cursor))

    /**
     * Brings the stored copy up to date (a push landed, the inbox knows of messages it hasn't got):
     * what changed since its cursor, or the first page. Then their photos, voice messages and
     * read-aloud clips, so they are here on the train too. Throws when the server can't be reached; a
     * chat that is no longer mine to read goes from the phone.
     */
    suspend fun catchUp(app: LabApp, conversationId: String, api: Api = app.repo.api) {
        val me = Connections.myId(app.cache) ?: return
        val cursor = load(app, conversationId, me)?.cursor
        val page = try {
            fetch(api, conversationId, cursor)
        } catch (e: Exception) {
            if (!e.isChatGone()) throw e
            return delete(app, conversationId)
        }
        // An old practice chat lives in its Claude thread; a merged id's messages belong to another chat.
        if (page.is_ai || (page.conversation_id != null && page.conversation_id != conversationId)) return
        apply(app, conversationId, page, cursor)
        _arrived.tryEmit(Arrived(conversationId, page.messages))
        app.scope.launch { runCatching { prefetch(app, conversationId, page, me) } }
    }

    /** Keeps [message] as it came with a push, and hands it to the open chat. True when it is on the phone now. */
    suspend fun keepPushed(app: LabApp, message: ChatMessageDto): Boolean {
        merge(app, message.conversation_id, listOf(message), create = true)
        _arrived.tryEmit(Arrived(message.conversation_id, listOf(message)))
        return read(app, message.conversation_id)?.messages?.any { it.id == message.id } == true
    }

    /** The unread photos / voice messages and the clips listening mode plays (newest few, quiet). */
    private suspend fun prefetch(app: LabApp, conversationId: String, page: MessagesDto, me: String) {
        val unread = page.messages.filter { it.sender_id != me && it.sender_id != CLAUDE_USER_ID && !it.isDeleted && it.created_at > page.read_state?.me.orEmpty() }
        if (unread.isEmpty()) return
        val media = ChatMediaStore.of(app)
        unread.filter { it.isImage || it.isVoice }.takeLast(PREFETCH_MEDIA).forEach { runCatching { media.file(it) } }
        val texts = unread.filter { ChatListening.listeningCandidate(ChatListeningStore.listeningMessage(it), me) }.takeLast(PREFETCH_CLIPS)
        if (texts.isEmpty()) return
        val (voice, speed) = ChatReadAloud.voiceForIncoming(app, null, conversationId)
        ChatClips.of(app).prefetch(texts.map { ChatClips.Item(it.content, voice, speed) })
    }

    private const val PREFETCH_MEDIA = 10
    private const val PREFETCH_CLIPS = 5
}

/**
 * When a chat notification was tapped (elapsed real time), for `chat.open`'s `since_tap_ms`: what the
 * person waited, the app's own start included. Taken once, by the chat it opened.
 */
object ChatTap {
    @Volatile private var tap: Pair<String, Long>? = null
    private const val KEEP_MS = 60_000L

    fun tapped(path: String, atMs: Long) { tap = path to atMs }

    fun take(conversationId: String, nowMs: Long): Long? {
        val (path, at) = tap ?: return null
        if (!path.substringBefore('?').endsWith("/chat/$conversationId")) return null
        tap = null
        return at.takeIf { nowMs - it in 0..KEEP_MS }
    }
}
