package dev.jeromeswannack.chineselearning.lab.data.party

import dev.jeromeswannack.chineselearning.lab.core.party.Party
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.PartyJoinDto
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
 * 🎉 His phone's socket into the PartyRoom (docs/PARTY_GAMES.md; web: services/inPerson/playSocket.ts, the Lab's
 * PlayRoomSocket is the same shape for in-person games): a fresh one-minute ticket for every connect, back-off until
 * [close] or a final close code (4000 hosting elsewhere, 4100 the party is over), a ping every 15 s.
 */
class PartySocket(
    private val join: suspend () -> PartyJoinDto,
    private val http: OkHttpClient,
    private val baseUrl: String,
    private val scope: CoroutineScope,
    private val onMessage: (Party.ServerMessage) -> Unit,
    private val onStatus: (open: Boolean) -> Unit,
    /** The room is closed for good: "over" (ended / expired) or "elsewhere" (hosting on another device). */
    private val onGone: (String) -> Unit,
) {
    @Volatile private var ws: WebSocket? = null
    @Volatile private var closed = false
    private var generation = 0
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
            if ((e as? HttpException)?.code in setOf(403, 404, 410)) gone("over") else later()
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
            synchronized(this@PartySocket) { ws = webSocket; attempt = 0 }
            onStatus(true)
            ping?.cancel()
            ping = scope.launch {
                while (isActive && current(gen)) {
                    delay(15_000)
                    webSocket.send(Party.ping(System.currentTimeMillis()))
                }
            }
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            if (!current(gen)) return
            val msg = Party.parseServer(text) ?: return
            if (msg is Party.ServerMessage.View) clockOffset = msg.serverTime - System.currentTimeMillis()
            onMessage(msg)
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(1000, null)
            dropped(gen, code)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = dropped(gen, code)
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = dropped(gen, null)
    }

    @Synchronized
    private fun dropped(gen: Int, code: Int?) {
        if (gen != generation) return
        generation++
        ws = null
        ping?.cancel()
        if (closed) return
        when (code) {
            4000 -> gone("elsewhere")
            4100 -> gone("over")
            else -> {
                onStatus(false)
                later()
            }
        }
    }

    private fun gone(why: String) {
        closed = true
        onGone(why)
    }

    private fun later() {
        if (closed) return
        attempt++
        val wait = minOf(8_000L, 500L * (1L shl minOf(attempt, 4)))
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
