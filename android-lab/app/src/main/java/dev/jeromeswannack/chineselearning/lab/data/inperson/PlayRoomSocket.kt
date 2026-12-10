package dev.jeromeswannack.chineselearning.lab.data.inperson

import dev.jeromeswannack.chineselearning.lab.core.calls.InPerson
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.InPersonJoinDto
import dev.jeromeswannack.chineselearning.lab.data.calls.CallRoomSocket
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit

/**
 * 🤝 The host's socket into an in-person game's PlayRoom (web: services/inPerson/playSocket.ts;
 * docs/IN_PERSON_GAMES.md). Each connect asks for a fresh one-minute ticket ([join] =
 * `POST /api/in-person/:id/join`); a dropped socket reconnects with back-off until [close] or a final
 * close code (4000 opened on another device, 4100 the game ended). Pings every 15 s. Messages from a replaced socket are
 * ignored (by generation, like CallRoomSocket).
 */
class PlayRoomSocket(
    private val join: suspend () -> InPersonJoinDto,
    private val http: OkHttpClient,
    private val baseUrl: String,
    private val scope: CoroutineScope,
    private val onMessage: (InPerson.ServerMessage) -> Unit,
    private val onStatus: (open: Boolean, fatal: String?) -> Unit,
    private val onEnded: () -> Unit = {},
) {
    @Volatile private var ws: WebSocket? = null
    @Volatile private var closed = false
    @Volatile private var generation = 0
    private var attempt = 0
    private var ping: Job? = null
    private var retry: Job? = null
    /** serverTime − localTime (ms). */
    @Volatile var clockOffset = 0L
        private set

    fun connect() {
        scope.launch { connectOnce() }
    }

    private suspend fun connectOnce() {
        if (closed) return
        val info = try {
            join()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val code = (e as? HttpException)?.code
            if (code == 404 || code == 403 || code == 410) {
                closed = true
                onStatus(false, "This game isn’t available any more.")
                return
            }
            scheduleReconnect()
            return
        }
        if (closed) return
        val gen = synchronized(this) { ++generation }
        val request = Request.Builder().url(CallRoomSocket.socketUrl(baseUrl, info.ws_path, info.ticket)).build()
        val socket = http.newBuilder().pingInterval(0, TimeUnit.SECONDS).build().newWebSocket(request, Listener(gen))
        synchronized(this) { if (gen == generation) ws = socket else socket.cancel() }
    }

    private fun current(gen: Int) = synchronized(this) { gen == generation }

    private inner class Listener(val gen: Int) : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            if (!current(gen)) return
            synchronized(this@PlayRoomSocket) { ws = webSocket; attempt = 0 }
            onStatus(true, null)
            ping?.cancel()
            ping = scope.launch {
                while (isActive && current(gen)) {
                    delay(15_000)
                    webSocket.send(InPerson.ping(System.currentTimeMillis()))
                }
            }
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            if (!current(gen)) return
            val msg = InPerson.parseServer(text) ?: return
            when (msg) {
                is InPerson.ServerMessage.Welcome -> clockOffset = msg.serverTime - System.currentTimeMillis()
                is InPerson.ServerMessage.State -> clockOffset = msg.serverTime - System.currentTimeMillis()
                else -> Unit
            }
            onMessage(msg)
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(code, null)
            gone(gen, code)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = gone(gen, code)
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = gone(gen, null)
    }

    @Synchronized
    private fun gone(gen: Int, code: Int?) {
        if (gen != generation) return
        generation++
        ws = null
        ping?.cancel()
        if (closed) return
        if (code == 4000) {
            closed = true
            onStatus(false, "This game is open on another device.")
            return
        }
        if (code == 4100) {
            // The game ended (here, on another device, or it expired): the room was emptied — no reconnect.
            closed = true
            onEnded()
            return
        }
        onStatus(false, null)
        scheduleReconnect()
    }

    private fun scheduleReconnect() {
        if (closed) return
        attempt++
        val wait = minOf(10_000L, 800L * (1L shl minOf(attempt, 4)))
        retry?.cancel()
        retry = scope.launch { delay(wait); connectOnce() }
    }

    fun send(text: String): Boolean = ws?.send(text) ?: false

    fun close() {
        closed = true
        retry?.cancel()
        ping?.cancel()
        val socket = synchronized(this) { generation++; ws.also { ws = null } }
        socket?.close(1000, "Bye")
    }
}
