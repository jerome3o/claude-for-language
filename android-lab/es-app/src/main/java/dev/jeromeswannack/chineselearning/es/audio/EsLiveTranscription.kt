package dev.jeromeswannack.chineselearning.es.audio

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.post
import dev.jeromeswannack.chineselearning.lab.data.api.upload
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.io.File
import java.time.Instant

/*
 * Speech → text for the Spanish app, on the server's existing endpoints (docs/SPANISH_APP.md "Speech"):
 *   POST /api/transcribe/live → a temporary Soniox key; an es account's session is hinted ['es', 'zh']
 *                               (she switches to Mandarin when a word is missing);
 *   POST /api/transcribe      → the upload path (Whisper told Spanish, then Soniox hinted Spanish).
 * Adapted from the Lab app's ui/study/LiveTranscription.kt (the Lab's :app is not a dependency of this app);
 * the protocol is shared/transcription/soniox.ts.
 */

/** POST /api/transcribe/live — `{ provider: 'soniox', api_key, expires_at, websocket_url, model, language_hints }` or `{ provider: 'upload' }`. */
@Serializable
data class EsLiveSessionDto(
    val provider: String,
    val api_key: String? = null,
    val expires_at: String? = null,
    val websocket_url: String? = null,
    val model: String? = null,
    val language_hints: List<String> = emptyList(),
)

/** POST /api/transcribe's answer. */
@Serializable
data class EsTranscriptionDto(val text: String = "", val language: String? = null, val provider: String? = null)

suspend fun Api.esLiveSession(): EsLiveSessionDto = post("/api/transcribe/live")

/** The upload path; [liveError] says why the live stream gave nothing (the server logs it). */
suspend fun Api.esTranscribe(file: File, mime: String, liveError: String? = null): String {
    val fields = buildMap {
        put("client", "es")
        liveError?.takeIf { it.isNotBlank() }?.let { put("live_error", it.take(200)) }
    }
    val res = upload("/api/transcribe", file, fileName = file.name, mime = mime, fields = fields)
    if (!res.ok) throw HttpException(res.code, res.body.take(200), res.body)
    return json.decodeFromString(EsTranscriptionDto.serializer(), res.body).text
}

/** The Soniox real-time protocol (shared/transcription/soniox.ts; the Lab's SonioxProtocol). */
object EsSoniox {
    const val SAMPLE_RATE = 16_000

    /** Spanish first, then Mandarin — what the server gives an es account (shared/es/voices.ts ES_SONIOX_LANGUAGE_HINTS). */
    val DEFAULT_HINTS = listOf("es", "zh")

    /** The end of audio is an EMPTY TEXT frame (an empty binary frame is only an empty audio chunk). */
    const val END_OF_AUDIO = ""

    /** The key goes with the connection (never in the config frame). */
    fun authorizationHeader(apiKey: String): String = "Bearer $apiKey"

    /** No `context`: biasing towards the model answer would hide her mistakes. */
    fun config(model: String, languageHints: List<String>, sampleRate: Int = SAMPLE_RATE): String = buildJsonObject {
        put("model", model)
        put("language_hints", buildJsonArray { languageHints.forEach { add(JsonPrimitive(it)) } })
        put("audio_format", "pcm_s16le")
        put("sample_rate", sampleRate)
        put("num_channels", 1)
    }.toString()

    /** One confirmed piece of text (often part of a word: "gar", "gan", "ta") and Soniox's confidence in it (0..1). */
    data class Token(val text: String, val confidence: Double?)

    data class Transcript(
        val finalText: String = "",
        val partialText: String = "",
        val finished: Boolean = false,
        val error: String? = null,
        /** The confirmed tokens with their confidence ([unclearWords]). */
        val finalTokens: List<Token> = emptyList(),
    ) {
        val text: String get() = (finalText + partialText).trim()
    }

    /** Below this a word is "听得不太清楚": shown as unclear, never called right or wrong. */
    const val UNCLEAR_BELOW = 0.6

    /**
     * The words Soniox wasn't sure of (lower case, punctuation off): a word's confidence is its least sure token.
     * Recognisers "fix" a learner's sentence into the likely one, so an unsure word is the place it may have.
     */
    fun unclearWords(tokens: List<Token>, below: Double = UNCLEAR_BELOW): List<String> {
        val out = ArrayList<String>()
        val word = StringBuilder()
        var least: Double? = null
        fun flush() {
            if (word.isNotEmpty() && least != null && least!! < below) {
                dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer.words(word.toString()).forEach { out += dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer.fold(it) }
            }
            word.clear()
            least = null
        }
        for (t in tokens) {
            for (ch in t.text) {
                if (ch.isWhitespace()) {
                    flush()
                } else {
                    word.append(ch)
                    t.confidence?.let { c -> least = minOf(least ?: c, c) }
                }
            }
        }
        flush()
        return out.distinct()
    }

    private val MARKERS = setOf("<fin>", "<end>")

    /** Folds one server message into the running transcript. */
    fun apply(state: Transcript, raw: String): Transcript {
        val msg = runCatching { Json.parseToJsonElement(raw) as? JsonObject }.getOrNull() ?: return state
        val errCode = msg["error_code"]?.takeUnless { it is JsonNull }
        val errMessage = msg["error_message"]?.takeUnless { it is JsonNull }
        if (errCode != null || errMessage != null) {
            val code = (errCode as? JsonPrimitive)?.contentOrNull.orEmpty()
            val message = (errMessage as? JsonPrimitive)?.contentOrNull ?: "error"
            return state.copy(error = "Soniox $code: $message".trim())
        }
        var finalText = state.finalText
        val finalTokens = state.finalTokens.toMutableList()
        val partial = StringBuilder()
        for (t in (msg["tokens"] as? JsonArray).orEmpty()) {
            val o = t as? JsonObject ?: continue
            val text = (o["text"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: continue
            if (text in MARKERS) continue
            if ((o["is_final"] as? JsonPrimitive)?.booleanOrNull == true) {
                finalText += text
                finalTokens += Token(text, (o["confidence"] as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull())
            } else {
                partial.append(text)
            }
        }
        val finished = state.finished || (msg["finished"] as? JsonPrimitive)?.booleanOrNull == true
        return Transcript(finalText, partial.toString(), finished, state.error, finalTokens)
    }

    /** Soniox refused the key itself: mint a fresh one next time. */
    fun invalidatesKey(reason: String): Boolean = Regex("^Soniox (401|403)\\b").containsMatchIn(reason.trim())

    /** A key is reused until [marginMs] before it expires. */
    fun usable(session: EsLiveSessionDto?, nowMs: Long, marginMs: Long = 60_000): Boolean {
        if (session == null || session.provider != "soniox" || session.api_key.isNullOrBlank() || session.websocket_url.isNullOrBlank()) return false
        val expires = runCatching { Instant.parse(session.expires_at).toEpochMilli() }.getOrNull() ?: return false
        return expires - marginMs > nowMs
    }

    /** Why live gave nothing, as an analytics enum (never the raw message). */
    fun errorKind(reason: String?): String {
        val r = reason?.trim().orEmpty()
        if (r.isEmpty()) return "none"
        Regex("^Soniox (\\d{3})\\b").find(r)?.let { return "soniox_${it.groupValues[1]}" }
        if (r.startsWith("Soniox")) return "soniox_error"
        val l = r.lowercase()
        return when {
            "timed out" in l || "timeout" in l -> "timeout"
            "no text" in l -> "empty"
            "closed early" in l -> "closed"
            "aborted" in l -> "aborted"
            "no live session" in l || "no_session" in l -> "no_session"
            else -> "socket"
        }
    }
}

/**
 * The temporary key, fetched ahead (when a card shows: [prefetch]) so 🎤 never waits on it. No key, a key the
 * server says is "upload", or a mint that failed in the last minute → the take goes the upload way.
 */
class EsLiveKey(private val now: () -> Long = System::currentTimeMillis, private val fetch: suspend () -> EsLiveSessionDto) {
    @Volatile private var session: EsLiveSessionDto? = null
    @Volatile private var retryAfter = 0L
    private var job: Job? = null

    fun usable(marginMs: Long = 60_000): EsLiveSessionDto? = session?.takeIf { EsSoniox.usable(it, now(), marginMs) }

    fun invalidate() {
        session = null
        retryAfter = 0L
    }

    fun prefetch(scope: CoroutineScope, marginMs: Long = 60_000) {
        if (session?.provider == "upload" || usable(marginMs) != null || now() < retryAfter || job?.isActive == true) return
        job = scope.launch {
            runCatching { fetch() }.onSuccess { session = it }.onFailure { retryAfter = now() + 60_000 }
        }
    }

    /** A usable key now, else one fetched (sharing a prefetch in flight); null = no live this time. */
    suspend fun get(marginMs: Long = 60_000): EsLiveSessionDto? {
        usable(marginMs)?.let { return it }
        if (session?.provider == "upload" || now() < retryAfter) return null
        job?.takeIf { it.isActive }?.join()
        usable(marginMs)?.let { return it }
        if (session?.provider == "upload" || now() < retryAfter) return null
        return runCatching { fetch() }
            .onSuccess { session = it }
            .onFailure { retryAfter = now() + 60_000 }
            .getOrNull()
            ?.takeIf { EsSoniox.usable(it, now(), marginMs) }
    }
}

/** One take's live stream; fakeable in tests. */
interface EsLiveStream {
    /** 16-bit little-endian mono PCM at 16 kHz. */
    fun send(pcm: ByteArray, length: Int)
    /** End of audio: the final text, or throws (→ the upload). */
    suspend fun finish(timeoutMs: Long = 4_000): String
    fun abort()
    /** After [finish]: the words Soniox wasn't sure of ([EsSoniox.unclearWords]). */
    fun unclearWords(): List<String> = emptyList()
}

/**
 * A stream whose key is still being fetched: audio is kept (≤ 20 s) until the key arrives, then the real
 * stream opens and gets it all. No key → [finish] throws "no_session" and the take is uploaded.
 */
class EsDeferredLiveStream(
    private val key: kotlinx.coroutines.Deferred<EsLiveSessionDto?>,
    private val open: (EsLiveSessionDto) -> EsLiveStream,
) : EsLiveStream {
    private val lock = Any()
    private val pending = ArrayList<ByteArray>()
    private var inner: EsLiveStream? = null
    private var aborted = false
    private var failed: String? = null

    init {
        key.invokeOnCompletion { error ->
            @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
            val session = if (error == null) runCatching { key.getCompleted() }.getOrNull() else null
            synchronized(lock) {
                if (aborted) return@invokeOnCompletion
                val stream = session?.let { runCatching { open(it) }.getOrNull() }
                if (stream == null) {
                    failed = "no_session"
                    pending.clear()
                    return@invokeOnCompletion
                }
                pending.forEach { stream.send(it, it.size) }
                pending.clear()
                inner = stream
            }
        }
    }

    override fun send(pcm: ByteArray, length: Int) {
        if (length <= 0) return
        synchronized(lock) {
            if (aborted || failed != null) return
            inner?.let { return it.send(pcm, length) }
            if (pending.sumOf { it.size } + length <= MAX_PENDING_BYTES) pending.add(pcm.copyOf(length))
        }
    }

    override suspend fun finish(timeoutMs: Long): String {
        val start = System.currentTimeMillis()
        try {
            withTimeout(timeoutMs) { key.join() }
            val stream = synchronized(lock) { inner } ?: throw IllegalStateException(synchronized(lock) { failed } ?: "no_session")
            return stream.finish((timeoutMs - (System.currentTimeMillis() - start)).coerceAtLeast(1_000))
        } catch (e: Throwable) {
            // The key came too late (or never): a key arriving now must not open a socket nobody closes.
            abort()
            throw e
        }
    }

    override fun unclearWords(): List<String> = synchronized(lock) { inner }?.unclearWords().orEmpty()

    override fun abort() {
        val stream = synchronized(lock) {
            aborted = true
            pending.clear()
            inner
        }
        key.cancel()
        stream?.abort()
    }

    private companion object {
        const val MAX_PENDING_BYTES = 16_000 * 2 * 20
    }
}

/**
 * One take streamed to Soniox. Audio sent before the socket opens is queued; [finish] sends the end of
 * audio and returns the final text, or throws (error, early close, timeout). [onUpdate] gets the running
 * transcript (her words as she speaks), off the main thread.
 */
class EsSonioxStream(
    http: OkHttpClient,
    private val session: EsLiveSessionDto,
    private val onUpdate: ((EsSoniox.Transcript) -> Unit)? = null,
    /** Overrides the session's hints: the speaking card sends ['es'] only (a 'zh' hint can turn an A2 accent's words into Chinese). */
    private val languageHints: List<String>? = null,
) : EsLiveStream {
    private val lock = Any()
    private var open = false
    private var ended = false
    private val queue = ArrayList<ByteString>()
    private var transcript = EsSoniox.Transcript()
    private val result = CompletableDeferred<String>()
    private val socket: WebSocket

    init {
        val request = Request.Builder()
            .url(session.websocket_url!!)
            .header("Authorization", EsSoniox.authorizationHeader(session.api_key!!))
            .build()
        socket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                synchronized(lock) {
                    webSocket.send(EsSoniox.config(session.model ?: "stt-rt-v5", languageHints ?: session.language_hints.ifEmpty { EsSoniox.DEFAULT_HINTS }))
                    queue.forEach { webSocket.send(it) }
                    queue.clear()
                    open = true
                    if (ended) webSocket.send(EsSoniox.END_OF_AUDIO)
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val t = synchronized(lock) { EsSoniox.apply(transcript, text).also { transcript = it } }
                if (t.error == null) runCatching { onUpdate?.invoke(t) }
                when {
                    t.error != null -> fail(t.error)
                    t.finished -> succeed()
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                if (synchronized(lock) { ended }) succeed() else fail("closed early")
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (synchronized(lock) { ended }) succeed() else fail("closed early")
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = fail(t.message ?: "socket failure")
        })
    }

    override fun send(pcm: ByteArray, length: Int) {
        if (length <= 0 || result.isCompleted) return
        val bytes = pcm.toByteString(0, length)
        synchronized(lock) {
            if (ended) return
            if (open) socket.send(bytes) else queue.add(bytes)
        }
    }

    override suspend fun finish(timeoutMs: Long): String {
        synchronized(lock) {
            if (!ended) {
                ended = true
                if (open) socket.send(EsSoniox.END_OF_AUDIO)
            }
        }
        return try {
            withTimeout(timeoutMs) { result.await() }
        } finally {
            socket.cancel()
        }
    }

    override fun abort() {
        fail("aborted")
        socket.cancel()
    }

    override fun unclearWords(): List<String> = EsSoniox.unclearWords(synchronized(lock) { transcript.finalTokens })

    private fun succeed() {
        result.complete(synchronized(lock) { transcript.text })
    }

    private fun fail(reason: String) {
        result.completeExceptionally(IllegalStateException(reason))
    }
}
