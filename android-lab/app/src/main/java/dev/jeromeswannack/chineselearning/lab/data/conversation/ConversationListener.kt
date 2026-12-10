package dev.jeromeswannack.chineselearning.lab.data.conversation

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSessions
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSpeech
import dev.jeromeswannack.chineselearning.lab.data.api.LiveTranscriptionSessionDto
import dev.jeromeswannack.chineselearning.lab.ui.study.SonioxProtocol
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.time.Instant
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * Port of frontend/src/services/conversation/liveStream.ts — 💬 one live transcription stream for the
 * conversation helper (docs/CONVERSATION_HELPER.md): 16-bit mono PCM (fed by [ConversationMic] on the
 * table) streamed to Soniox real-time with speaker diarization + language identification, folded
 * into utterances ([ConversationSpeech.fold]). Same path as the call's structure listener
 * ([dev.jeromeswannack.chineselearning.lab.data.calls.CallGoalListener]): a 30-minute key from
 * POST /api/transcribe/live { purpose: "call" }, the key in the Authorization header, a new SEGMENT
 * before the key runs out (the old one ends once the new one is open), reconnect with a backoff,
 * "unavailable" after too many failures; [pause] while offline. Only text comes back.
 */
class ConversationListener(
    private val http: OkHttpClient,
    private val scope: CoroutineScope,
    private val mint: suspend () -> LiveTranscriptionSessionDto,
    private val sampleRate: Int,
    private val diarize: Boolean,
    private val fixedSpeaker: String? = null,
    private val onUtterance: (ConversationSpeech.Utterance) -> Unit,
    private val onPartial: (String, String?) -> Unit = { _, _ -> },
    private val onState: (String, String?) -> Unit = { _, _ -> },
    private val now: () -> Long = System::currentTimeMillis,
    /** Every Soniox message as it arrives (raw JSON) — the game English check reads the tokens' `language`. */
    private val onMessage: (String) -> Unit = {},
) {
    private inner class Segment {
        var socket: WebSocket? = null
        var open = false
        var ending = false
        var dead = false
        var speech = ConversationSpeech.State(speaker = lastSpeaker)
        val queue = ArrayList<ByteString>()
        var rotate: Job? = null
        /** Where this segment's audio starts in everything fed since [start] (ms; -1 = nothing yet). */
        var baseMs = -1L

        /** Token times count from the segment's own audio: place them in the whole stream ("🎙 Keep the audio"). */
        fun place(u: ConversationSpeech.Utterance): ConversationSpeech.Utterance =
            if (baseMs < 0 || u.startMs < 0) u.copy(startMs = -1, endMs = -1) else u.copy(startMs = baseMs + u.startMs, endMs = baseMs + u.endMs)
    }

    private val lock = Any()
    private var running = false
    private var current: Segment? = null
    private val live = HashSet<Segment>()
    private var failures = 0
    private var retry: Job? = null
    private var lastSpeaker: String? = null
    /** Samples fed since this listener was made (the kept recording counts the same samples). */
    private var fedSamples = 0L
    var state: String = "idle"
        private set

    private fun setState(s: String, reason: String? = null) {
        if (state == s) return
        state = s
        onState(s, reason)
    }

    fun start() {
        synchronized(lock) {
            if (running) return
            running = true
            failures = 0
        }
        setState("connecting")
        scope.launch { openSegment() }
    }

    /** Offline: end the stream (its last words still arrive) and say "Paused". */
    fun pause() {
        stop()
        setState("paused")
    }

    fun resume() {
        if (state == "paused" || state == "idle") start()
    }

    fun stop() {
        val ending: List<Segment>
        synchronized(lock) {
            running = false
            retry?.cancel()
            retry = null
            current = null
            ending = live.toList()
        }
        ending.forEach(::endSegment)
        setState("idle")
    }

    /** 16-bit little-endian mono PCM at [sampleRate]. */
    fun feed(pcm: ShortArray, count: Int = pcm.size) {
        val bytes = ByteArray(count * 2)
        for (i in 0 until count) {
            bytes[2 * i] = (pcm[i].toInt() and 0xff).toByte()
            bytes[2 * i + 1] = (pcm[i].toInt() shr 8 and 0xff).toByte()
        }
        val chunk = bytes.toByteString()
        synchronized(lock) {
            val at = fedSamples
            fedSamples += count
            val seg = current ?: return
            if (seg.dead || seg.ending) return
            if (seg.baseMs < 0) seg.baseMs = at * 1000 / sampleRate
            if (seg.open) seg.socket?.send(chunk)
            else if (seg.queue.sumOf { it.size } < sampleRate * 2 * 10) seg.queue.add(chunk)
        }
    }

    private fun emit(list: List<ConversationSpeech.Utterance>) = list.forEach { u ->
        if (u.speaker != null) lastSpeaker = u.speaker
        runCatching { onUtterance(u) }
    }

    private fun config(session: LiveTranscriptionSessionDto): String = buildJsonObject {
        put("model", session.model ?: "stt-rt-v5")
        put("language_hints", buildJsonArray { session.language_hints.ifEmpty { listOf("zh", "en") }.forEach { add(JsonPrimitive(it)) } })
        put("audio_format", "pcm_s16le")
        put("sample_rate", sampleRate)
        put("num_channels", 1)
        put("enable_endpoint_detection", true)
        if (diarize) put("enable_speaker_diarization", true)
        put("enable_language_identification", true)
    }.toString()

    private suspend fun openSegment() {
        if (!synchronized(lock) { running }) return
        val session = runCatching { mint() }.getOrNull()
        if (!synchronized(lock) { running }) return
        if (session == null || session.provider != "soniox" || session.api_key.isNullOrBlank() || session.websocket_url.isNullOrBlank()) {
            unavailable(if (session == null) "no_key" else "no_provider")
            return
        }
        val seg = Segment()
        synchronized(lock) {
            current = seg
            live += seg
        }
        val request = Request.Builder().url(session.websocket_url).header("Authorization", SonioxProtocol.authorizationHeader(session.api_key)).build()
        seg.socket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val older: List<Segment>
                synchronized(lock) {
                    webSocket.send(config(session))
                    seg.queue.forEach { webSocket.send(it) }
                    seg.queue.clear()
                    seg.open = true
                    failures = 0
                    older = live.filter { it !== seg }
                }
                setState("listening")
                older.forEach(::endSegment)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                runCatching { onMessage(text) }
                val (utterances, partial) = synchronized(lock) {
                    val (s, u) = ConversationSpeech.fold(seg.speech, text, fixedSpeaker)
                    seg.speech = s
                    u.map(seg::place) to (s.partial to s.partialSpeaker)
                }
                emit(utterances)
                if (synchronized(lock) { current === seg }) onPartial(partial.first, partial.second)
                val msg = runCatching { Json.parseToJsonElement(text) as? JsonObject }.getOrNull() ?: return
                val err = msg["error_code"]?.takeUnless { it is JsonNull } ?: msg["error_message"]?.takeUnless { it is JsonNull }
                if (err != null) failed(seg, "soniox")
                else if ((msg["finished"] as? JsonPrimitive)?.booleanOrNull == true && seg.ending) close(seg)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                if (seg.ending) close(seg) else failed(seg, "closed")
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (seg.ending) close(seg) else failed(seg, "closed")
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = failed(seg, "socket")
        })
        val expires = runCatching { Instant.parse(session.expires_at).toEpochMilli() }.getOrNull()
        val until = maxOf(30_000L, minOf(ROTATE_MS, (expires?.minus(now()) ?: ROTATE_MS) - ROTATE_BEFORE_EXPIRY_MS))
        seg.rotate = scope.launch {
            delay(until)
            if (synchronized(lock) { running && current === seg }) openSegment()
        }
    }

    private fun endSegment(seg: Segment) {
        synchronized(lock) {
            if (seg.dead || seg.ending) return
            seg.ending = true
            seg.rotate?.cancel()
            if (!seg.open) { close(seg); return }
            seg.socket?.send(SonioxProtocol.END_OF_AUDIO)
        }
        scope.launch {
            delay(END_WAIT_MS)
            close(seg)
        }
    }

    private fun close(seg: Segment) {
        val flushed: List<ConversationSpeech.Utterance>
        synchronized(lock) {
            if (seg.dead) return
            seg.dead = true
            live -= seg
            seg.rotate?.cancel()
            val (s, u) = ConversationSpeech.flush(seg.speech)
            seg.speech = s
            flushed = u.map(seg::place)
        }
        emit(flushed)
        seg.socket?.cancel()
    }

    private fun failed(seg: Segment, reason: String) {
        val wasCurrent = synchronized(lock) { current === seg && !seg.dead }
        close(seg)
        if (!wasCurrent || !synchronized(lock) { running }) return
        val n = synchronized(lock) { ++failures }
        if (n >= MAX_FAILURES) {
            unavailable(reason)
            return
        }
        setState("connecting", reason)
        val wait = RECONNECT_MS[minOf(n - 1, RECONNECT_MS.size - 1)]
        synchronized(lock) {
            retry = scope.launch {
                delay(wait)
                openSegment()
            }
        }
    }

    private fun unavailable(reason: String) {
        setState("unavailable", reason)
        synchronized(lock) {
            retry?.cancel()
            retry = scope.launch {
                delay(UNAVAILABLE_RETRY_MS)
                if (!synchronized(lock) { running }) return@launch
                synchronized(lock) { failures = 0 }
                setState("connecting")
                openSegment()
            }
        }
    }

    companion object {
        const val ROTATE_BEFORE_EXPIRY_MS = 90_000L
        const val ROTATE_MS = 25 * 60_000L
        val RECONNECT_MS = listOf(2_000L, 4_000L, 8_000L, 15_000L, 30_000L)
        const val MAX_FAILURES = 5
        const val UNAVAILABLE_RETRY_MS = 60_000L
        const val END_WAIT_MS = 3_000L
    }
}

/** The table's microphone: 16 kHz mono PCM into a [ConversationListener] (the caller holds RECORD_AUDIO). */
class ConversationMic(private val onPcm: (ShortArray, Int) -> Unit) {
    @Volatile private var thread: Thread? = null
    @Volatile private var stopped = false

    @SuppressLint("MissingPermission")
    fun start(): Boolean {
        if (thread != null) return true
        val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val record = runCatching { AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, RATE / 2)) }
            .getOrNull()?.takeIf { it.state == AudioRecord.STATE_INITIALIZED } ?: return false
        stopped = false
        thread = Thread({
            val buf = ShortArray(RATE / 10)
            runCatching { record.startRecording() }
            while (!stopped) {
                val n = record.read(buf, 0, buf.size)
                if (n > 0) runCatching { onPcm(buf, n) }
            }
            runCatching { record.stop() }
            record.release()
        }, "conversation-mic").also { it.start() }
        return true
    }

    fun stop() {
        stopped = true
        thread = null
    }

    companion object {
        const val RATE = 16_000
    }
}

/** The pop-up's ding (core ConversationSessions.DING_TONES) — synthesised, quiet, as a notification-like sound. */
object ConversationDing {
    private const val RATE = 44_100
    private val pcm: ShortArray by lazy {
        val tones = ConversationSessions.DING_TONES
        val len = tones.maxOf { it.at + it.ms }
        ShortArray(len * RATE / 1000) { i ->
            val tMs = i * 1000.0 / RATE
            var v = 0.0
            for (tone in tones) {
                val t = tMs - tone.at
                if (t < 0 || t >= tone.ms) continue
                val attack = 12.0
                val env = if (t < attack) t / attack else exp(-5 * (t - attack) / tone.ms)
                v += tone.gain * env * sin(2 * PI * tone.freq * t / 1000)
            }
            (v.coerceIn(-1.0, 1.0) * Short.MAX_VALUE).toInt().toShort()
        }
    }

    fun play() {
        runCatching {
            val data = pcm
            val track = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(data.size * 2)
                .build()
            track.write(data, 0, data.size)
            track.setNotificationMarkerPosition(data.size)
            track.setPlaybackPositionUpdateListener(object : AudioTrack.OnPlaybackPositionUpdateListener {
                override fun onMarkerReached(t: AudioTrack) { runCatching { t.release() } }
                override fun onPeriodicNotification(t: AudioTrack) {}
            })
            track.play()
        }
    }
}
