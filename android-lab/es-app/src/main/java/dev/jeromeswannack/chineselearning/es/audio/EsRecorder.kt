package dev.jeromeswannack.chineselearning.es.audio

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/** What a take's words came to. */
sealed interface EsTranscript {
    /**
     * [via] = "live" (Soniox while she spoke) or "upload" (POST /api/transcribe after Stop). [unclear] = the words
     * (lower case) Soniox wasn't sure of — live only; show them as "听得不太清楚", never as right or wrong.
     */
    data class Text(val text: String, val via: String, val unclear: List<String> = emptyList()) : EsTranscript
    /** No connection: the take is kept, transcribe it later ([EsRecorder.transcribe]). */
    data object Offline : EsTranscript
    /** Live and upload both failed (the take is kept: offer a retry). */
    data object Failed : EsTranscript
    /** The upload got 401: the session ended (the app shows its signed-out banner). */
    data object SignedOut : EsTranscript
    /**
     * Nothing was said: the take stayed quiet ([EsRecorder.SILENCE_PEAK]) or live heard no words. Never uploaded —
     * the upload's Whisper invents text on silence ("Gracias por ver el vídeo").
     */
    data object Silent : EsTranscript
}

/**
 * One recording: a 16 kHz mono WAV in the app's cache ([file]; the newest [EsRecorder.KEEP_TAKES] are kept —
 * MOVE the file to keep it longer), its length, what it said, and why live gave nothing ([liveError], for the
 * analytics' `EsSoniox.errorKind`).
 */
data class EsTake(val file: File, val mime: String, val durationMs: Long, val transcript: EsTranscript, val liveError: String? = null) {
    val text: String? get() = (transcript as? EsTranscript.Text)?.text
}

/**
 * The live text when the stream gave one, else the take uploaded (told why live gave nothing); both failing is
 * [EsTranscript.Failed], never nothing. Offline with no live text → [EsTranscript.Offline] at once. Live that
 * worked but heard no words is [EsTranscript.Silent] — not uploaded. Pure.
 */
object EsTakeTranscription {
    data class Outcome(val transcript: EsTranscript, val liveError: String?)

    suspend fun outcome(
        live: Deferred<String>?,
        online: () -> Boolean,
        liveUnclear: () -> List<String> = { emptyList() },
        upload: suspend (liveError: String?) -> String,
    ): Outcome {
        if (live == null && !online()) return Outcome(EsTranscript.Offline, null)
        var liveError: String? = null
        if (live != null) {
            val text = try {
                live.await()
            } catch (e: Throwable) {
                currentCoroutineContext().ensureActive()
                liveError = e.message?.takeIf { it.isNotBlank() } ?: e::class.java.simpleName
                null
            }
            if (text != null) {
                if (text.isNotBlank()) return Outcome(EsTranscript.Text(text.trim(), "live", runCatching(liveUnclear).getOrDefault(emptyList())), null)
                return Outcome(EsTranscript.Silent, null)
            }
            if (!online()) return Outcome(EsTranscript.Offline, liveError)
        }
        return try {
            val text = upload(liveError).trim()
            Outcome(if (text.isEmpty()) EsTranscript.Failed else EsTranscript.Text(text, "upload"), liveError)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: UnauthorizedException) {
            Outcome(EsTranscript.SignedOut, liveError)
        } catch (e: Throwable) {
            Outcome(EsTranscript.Failed, liveError)
        }
    }
}

/**
 * The Spanish app's microphone: record a take while Soniox transcribes it live (her words appear in [partial] as
 * she speaks), then Stop → the take + its words ([EsTake]); the upload path when live gave nothing; playback of a
 * take ("▶ 我的录音"). Shared by 口语卡片, 「我没说出口的话」 and 情景对话.
 *
 * ```
 * val rec = remember { EsRecorder(context, app.repo.api, app.scope, languageHints = listOf("es")) } // null = server's ['es','zh']
 * DisposableEffect(Unit) { onDispose { rec.release() } }
 * LaunchedEffect(card) { rec.prefetch() }                 // mint the live key ahead (needs the network once)
 * val ask = rememberMicPermission { granted -> if (granted) rec.start() }
 * // 🎤: if (EsRecorder.hasPermission(context)) rec.start() else ask()
 * // ⏹: scope.launch { val take = rec.stop() ?: return@launch; take.transcript … }
 * ```
 *
 * The caller asks for RECORD_AUDIO first ([hasPermission] / `rememberMicPermission`); [start] is false when the
 * microphone can't open. Works offline: the take is kept and its transcript is [EsTranscript.Offline] — call
 * [transcribe] later. Nothing here throws to the UI.
 *
 * The caller MUST [cancel] when its screen stops (`LifecycleEventEffect(ON_STOP)`): a take left running keeps the
 * microphone and the paid live stream open. A take ends by itself after [maxTakeMs] — the microphone closes and
 * [onLimit] is called (off the main thread): call [stop] then.
 */
class EsRecorder(
    private val context: Context,
    private val api: Api,
    private val scope: CoroutineScope,
    private val online: () -> Boolean = { isOnline(context) },
    /**
     * Soniox hints for this screen's takes; null = the server's (['es', 'zh'] for an es account: she may switch to
     * Mandarin). Spanish-only answers (the speaking card) pass ['es']: a 'zh' hint can turn a weak accent's
     * Spanish words into Chinese.
     */
    private val languageHints: List<String>? = null,
    /** The longest take: the microphone closes after it and [onLimit] is called. */
    private val maxTakeMs: Long = MAX_TAKE_MS,
) {
    enum class Phase { IDLE, RECORDING, TRANSCRIBING }

    private val _phase = MutableStateFlow(Phase.IDLE)
    val phase: StateFlow<Phase> = _phase.asStateFlow()

    /** 0..1, the loudest sample of the last 100 ms (the meter). */
    private val _level = MutableStateFlow(0f)
    val level: StateFlow<Float> = _level.asStateFlow()

    /** Her words so far (live), "" when live isn't running. */
    private val _partial = MutableStateFlow("")
    val partial: StateFlow<String> = _partial.asStateFlow()

    /** True while [play] plays a take. */
    private val _playing = MutableStateFlow(false)
    val playing: StateFlow<Boolean> = _playing.asStateFlow()

    /** Called just before the microphone opens: stop every clip the screen plays (nothing plays into the take). */
    var beforeMic: () -> Unit = {}

    /** The take reached [maxTakeMs] and the microphone closed (called on the recording thread): call [stop]. */
    var onLimit: () -> Unit = {}

    private val key = EsLiveKey { api.esLiveSession() }
    private var take: PcmTake? = null
    private var file: File? = null
    private var live: EsLiveStream? = null
    private var player: MediaPlayer? = null

    /** Mints the live key ahead so 🎤 never waits (no-op offline / when one is fresh). */
    fun prefetch() = key.prefetch(scope)

    val recording: Boolean get() = take != null

    /** Starts a take; false when the microphone can't be opened (no permission, busy). */
    fun start(): Boolean {
        cancel()
        stopPlayback()
        runCatching { beforeMic() }
        if (!hasPermission(context)) return false
        val dir = File(context.cacheDir, TAKES_DIR).apply { mkdirs() }
        prune(dir)
        val out = File(dir, "take-${System.currentTimeMillis()}.wav")
        _partial.value = ""
        val stream = openLive()
        live = stream
        val maxBytes = maxTakeMs * EsSoniox.SAMPLE_RATE * 2 / 1000
        val pcm = PcmTake.start(
            out, EsSoniox.SAMPLE_RATE, onAudio = { buf, n -> stream?.send(buf, n) }, onLevel = { _level.value = it },
            maxBytes = maxBytes, onLimit = { _level.value = 0f; runCatching { onLimit() } },
        )
        if (pcm == null) {
            stream?.abort()
            live = null
            out.delete()
            return false
        }
        take = pcm
        file = out
        _phase.value = Phase.RECORDING
        return true
    }

    /** Stops the take and transcribes it (live text, else the upload). Null when nothing was recorded. */
    suspend fun stop(): EsTake? {
        val pcm = take ?: return null
        val out = file
        val stream = live
        take = null
        file = null
        live = null
        _level.value = 0f
        _phase.value = Phase.TRANSCRIBING
        val bytes = withContext(Dispatchers.IO) { pcm.stop() }
        if (out == null || bytes <= 0) {
            stream?.abort()
            out?.delete()
            _phase.value = Phase.IDLE
            _partial.value = ""
            return null
        }
        try {
            // A quiet take is never sent anywhere (the upload's Whisper invents text on silence).
            if (pcm.peak < SILENCE_PEAK) return EsTake(out, MIME, durationMs(bytes), EsTranscript.Silent, null)
            val liveText = stream?.let { s -> scope.async { s.finish(LIVE_FINISH_MS) } }
            val outcome = EsTakeTranscription.outcome(liveText, online, { stream?.unclearWords().orEmpty() }) { why -> api.esTranscribe(out, MIME, why) }
            outcome.liveError?.let { if (EsSoniox.invalidatesKey(it)) key.invalidate() }
            return EsTake(out, MIME, durationMs(bytes), outcome.transcript, outcome.liveError)
        } finally {
            // Whatever happened, the socket goes (a late key must not open one: EsDeferredLiveStream.abort).
            stream?.abort()
            _phase.value = Phase.IDLE
            _partial.value = ""
        }
    }

    /** A kept take transcribed now (the upload path): after [EsTranscript.Offline] / [EsTranscript.Failed]. */
    suspend fun transcribe(take: EsTake): EsTake {
        if (take.transcript == EsTranscript.Silent) return take
        val outcome = EsTakeTranscription.outcome(null, online) { why -> api.esTranscribe(take.file, take.mime, why) }
        return take.copy(transcript = outcome.transcript)
    }

    /** Throws the take away (leaving the screen mid-take: call it on ON_STOP). The microphone closes off the main thread. */
    fun cancel() {
        val pcm = take ?: return
        take = null
        live?.abort()
        live = null
        val f = file
        file = null
        scope.launch(Dispatchers.IO) {
            runCatching { pcm.stop() }
            f?.delete()
        }
        _level.value = 0f
        _partial.value = ""
        _phase.value = Phase.IDLE
    }

    /** ▶ a take (her own recording); false when it can't be played. */
    fun play(file: File, onDone: () -> Unit = {}): Boolean {
        stopPlayback()
        if (take != null) return false
        val p = MediaPlayer()
        return try {
            p.setDataSource(file.absolutePath)
            p.setOnCompletionListener {
                it.release()
                if (player === it) player = null
                _playing.value = false
                onDone()
            }
            p.prepare()
            p.start()
            player = p
            _playing.value = true
            true
        } catch (e: Exception) {
            p.release()
            false
        }
    }

    fun stopPlayback() {
        player?.let { p -> runCatching { if (p.isPlaying) p.stop() }; p.release() }
        player = null
        _playing.value = false
    }

    fun release() {
        cancel()
        stopPlayback()
    }

    private fun openLive(): EsLiveStream? {
        val onUpdate: (EsSoniox.Transcript) -> Unit = { _partial.value = it.text }
        key.usable()?.let { s -> return runCatching { EsSonioxStream(api.http, s, onUpdate, languageHints) }.getOrNull() }
        if (!online()) return null
        // No fresh key yet: fetch one while she speaks (the audio waits for it).
        return EsDeferredLiveStream(scope.async { key.get() }) { s -> EsSonioxStream(api.http, s, onUpdate, languageHints) }
    }

    private fun prune(dir: File) {
        val files = dir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
        files.drop(KEEP_TAKES - 1).forEach { it.delete() }
    }

    companion object {
        const val PERMISSION = Manifest.permission.RECORD_AUDIO
        const val MIME = "audio/wav"
        const val TAKES_DIR = "es-takes"
        /** Takes kept in the cache (the newest); a screen that keeps one longer moves its file. */
        const val KEEP_TAKES = 10
        /** How long Stop waits for Soniox's final words before uploading the take instead. */
        const val LIVE_FINISH_MS = 4_000L
        /** A take ends by itself after a minute (a speaking card's answer is a sentence or two). */
        const val MAX_TAKE_MS = 60_000L
        /** Below this loudest sample (≈ −34 dBFS) the take is silence: [EsTranscript.Silent], nothing uploaded. */
        const val SILENCE_PEAK = 0.02f

        fun hasPermission(context: Context): Boolean =
            context.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED

        fun durationMs(pcmBytes: Long): Long = pcmBytes * 1000 / (EsSoniox.SAMPLE_RATE * 2)

        fun isOnline(context: Context): Boolean = runCatching {
            val cm = context.getSystemService(ConnectivityManager::class.java) ?: return true
            val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        }.getOrDefault(true)
    }
}

/**
 * AudioRecord on its own thread: 100 ms buffers to [onAudio] (the live stream) and into a WAV file, at most
 * [maxBytes] (then the microphone closes and [onLimit] is called). The thread releases the microphone; the WAV
 * header is written once, by the thread at its end or by [stop] if the thread doesn't finish in time.
 */
internal class PcmTake private constructor(
    private val record: AudioRecord,
    private val out: File,
    private val sampleRate: Int,
    private val onAudio: (ByteArray, Int) -> Unit,
    private val onLevel: (Float) -> Unit,
    private val maxBytes: Long,
    private val onLimit: () -> Unit,
) {
    @Volatile private var running = true
    @Volatile private var bytes = 0L
    /** The loudest sample of the whole take, 0..1. */
    @Volatile var peak = 0f
        private set
    private val headerLock = Any()
    private var headerWritten = false
    private val thread = Thread({ loop() }, "es-take")

    private fun loop() {
        val buf = ByteArray(sampleRate / 10 * 2)
        var limited = false
        try {
            java.io.RandomAccessFile(out, "rw").use { raf ->
                raf.setLength(0)
                raf.write(EsWav.header(sampleRate, 0))
                while (running) {
                    val n = record.read(buf, 0, buf.size)
                    if (n <= 0) { if (n < 0) break else continue }
                    val k = minOf(n.toLong(), maxBytes - bytes).toInt()
                    if (k <= 0) break
                    raf.write(buf, 0, k)
                    bytes += k
                    val p = EsWav.peak(buf, k)
                    if (p > peak) peak = p
                    onLevel(p)
                    runCatching { onAudio(buf, k) }
                    if (bytes >= maxBytes) {
                        limited = true
                        break
                    }
                }
            }
        } catch (_: Exception) {
            // The file couldn't be written: the take is whatever made it in.
        } finally {
            runCatching { record.stop() }
            runCatching { record.release() }
            writeHeader()
        }
        if (limited) onLimit()
    }

    private fun writeHeader() = synchronized(headerLock) {
        if (headerWritten) return@synchronized
        headerWritten = true
        runCatching { java.io.RandomAccessFile(out, "rw").use { it.seek(0); it.write(EsWav.header(sampleRate, bytes)) } }
    }

    /** Stops the microphone (blocks up to 2 s: call it off the main thread); the take's PCM byte count (0 = nothing). */
    fun stop(): Long {
        running = false
        runCatching { record.stop() }
        runCatching { thread.join(2_000) }
        writeHeader()
        return bytes
    }

    companion object {
        @android.annotation.SuppressLint("MissingPermission") // EsRecorder.start checks RECORD_AUDIO first
        fun start(
            out: File, sampleRate: Int, onAudio: (ByteArray, Int) -> Unit, onLevel: (Float) -> Unit,
            maxBytes: Long = Long.MAX_VALUE, onLimit: () -> Unit = {},
        ): PcmTake? {
            val min = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) return null
            val record = runCatching {
                AudioRecord(MediaRecorder.AudioSource.MIC, sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, sampleRate / 10 * 2 * 4))
            }.getOrNull() ?: return null
            if (record.state != AudioRecord.STATE_INITIALIZED || runCatching { record.startRecording() }.isFailure) {
                runCatching { record.release() }
                return null
            }
            return PcmTake(record, out, sampleRate, onAudio, onLevel, maxBytes, onLimit).also { it.thread.start() }
        }
    }
}

/** 16-bit mono PCM WAV helpers. */
object EsWav {
    fun header(sampleRate: Int, dataBytes: Long): ByteArray {
        val b = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt((36 + dataBytes).toInt()).put("WAVE".toByteArray())
        b.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(sampleRate).putInt(sampleRate * 2).putShort(2).putShort(16)
        b.put("data".toByteArray()).putInt(dataBytes.toInt())
        return b.array()
    }

    /** Loudest sample in the buffer, 0..1. */
    fun peak(buf: ByteArray, n: Int): Float {
        var max = 0
        var i = 0
        while (i + 1 < n) {
            val v = (buf[i].toInt() and 0xFF) or (buf[i + 1].toInt() shl 8)
            val a = kotlin.math.abs(v.toShort().toInt())
            if (a > max) max = a
            i += 2
        }
        return max / 32767f
    }
}
