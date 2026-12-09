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
import kotlinx.coroutines.withContext
import java.io.File

/** What a take's words came to. */
sealed interface EsTranscript {
    /** [via] = "live" (Soniox while she spoke) or "upload" (POST /api/transcribe after Stop). */
    data class Text(val text: String, val via: String) : EsTranscript
    /** No connection: the take is kept, transcribe it later ([EsRecorder.transcribe]). */
    data object Offline : EsTranscript
    /** Live and upload both failed (the take is kept: offer a retry). */
    data object Failed : EsTranscript
    /** The upload got 401: the session ended (the app shows its signed-out banner). */
    data object SignedOut : EsTranscript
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
 * [EsTranscript.Failed], never nothing. Offline with no live text → [EsTranscript.Offline] at once. Pure.
 */
object EsTakeTranscription {
    data class Outcome(val transcript: EsTranscript, val liveError: String?)

    suspend fun outcome(live: Deferred<String>?, online: () -> Boolean, upload: suspend (liveError: String?) -> String): Outcome {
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
                if (text.isNotBlank()) return Outcome(EsTranscript.Text(text.trim(), "live"), null)
                // Live worked and heard nothing (silence): that IS the answer — never upload it (Whisper invents
                // words on silence). An empty Text = "nothing heard".
                return Outcome(EsTranscript.Text("", "live"), null)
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
 * val rec = remember { EsRecorder(context, app.repo.api, scope) }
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
 */
class EsRecorder(
    private val context: Context,
    private val api: Api,
    private val scope: CoroutineScope,
    private val online: () -> Boolean = { isOnline(context) },
    /**
     * Soniox language hints for this screen's takes, overriding the session's (['es', 'zh'] for an es account).
     * 情景对话 passes ['es'] only: a 'zh' hint can flip a weak A2 accent into Chinese.
     */
    private val languageHints: List<String>? = null,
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

    /** The take's words Soniox was unsure of (low confidence, [EsSoniox.Transcript.unsure]); [] when live isn't running. */
    private val _unsure = MutableStateFlow<List<String>>(emptyList())
    val unsure: StateFlow<List<String>> = _unsure.asStateFlow()

    /** True while [play] plays a take. */
    private val _playing = MutableStateFlow(false)
    val playing: StateFlow<Boolean> = _playing.asStateFlow()

    /** Called just before the microphone opens: stop every clip the screen plays (nothing plays into the take). */
    var beforeMic: () -> Unit = {}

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
        _unsure.value = emptyList()
        val stream = openLive()
        live = stream
        val pcm = PcmTake.start(out, EsSoniox.SAMPLE_RATE, onAudio = { buf, n -> stream?.send(buf, n) }, onLevel = { _level.value = it })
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
        val bytes = withContext(Dispatchers.IO) { pcm.stop() }
        if (out == null || bytes <= 0) {
            stream?.abort()
            out?.delete()
            _phase.value = Phase.IDLE
            return null
        }
        _phase.value = Phase.TRANSCRIBING
        try {
            val liveText = stream?.let { s -> scope.async { s.finish(LIVE_FINISH_MS) } }
            val outcome = EsTakeTranscription.outcome(liveText, online) { why -> api.esTranscribe(out, MIME, why) }
            outcome.liveError?.let { if (EsSoniox.invalidatesKey(it)) key.invalidate() }
            return EsTake(out, MIME, durationMs(bytes), outcome.transcript, outcome.liveError)
        } finally {
            _phase.value = Phase.IDLE
            _partial.value = ""
        }
    }

    /** A kept take transcribed now (the upload path): after [EsTranscript.Offline] / [EsTranscript.Failed]. */
    suspend fun transcribe(take: EsTake): EsTake {
        val outcome = EsTakeTranscription.outcome(null, online) { why -> api.esTranscribe(take.file, take.mime, why) }
        return take.copy(transcript = outcome.transcript)
    }

    /** Throws the take away (leaving the screen mid-take). */
    fun cancel() {
        val pcm = take ?: return
        take = null
        live?.abort()
        live = null
        runCatching { pcm.stop() }
        file?.delete()
        file = null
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
        val onUpdate: (EsSoniox.Transcript) -> Unit = {
            _partial.value = it.text
            _unsure.value = it.unsure
        }
        val hinted: (EsLiveSessionDto) -> EsLiveSessionDto = { s -> languageHints?.let { s.copy(language_hints = it) } ?: s }
        key.usable()?.let { s -> return runCatching { EsSonioxStream(api.http, hinted(s), onUpdate) }.getOrNull() }
        if (!online()) return null
        // No fresh key yet: fetch one while she speaks (the audio waits for it).
        return EsDeferredLiveStream(scope.async { key.get() }) { s -> EsSonioxStream(api.http, hinted(s), onUpdate) }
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

/** AudioRecord on its own thread: 100 ms buffers to [onAudio] (the live stream) and into a WAV file. */
internal class PcmTake private constructor(
    private val record: AudioRecord,
    private val out: File,
    private val sampleRate: Int,
    private val onAudio: (ByteArray, Int) -> Unit,
    private val onLevel: (Float) -> Unit,
) {
    @Volatile private var running = true
    @Volatile private var bytes = 0L
    private val thread = Thread({ loop() }, "es-take")

    private fun loop() {
        val buf = ByteArray(sampleRate / 10 * 2)
        runCatching {
            java.io.RandomAccessFile(out, "rw").use { raf ->
                raf.setLength(0)
                raf.write(EsWav.header(sampleRate, 0))
                while (running) {
                    val n = record.read(buf, 0, buf.size)
                    if (n <= 0) { if (n < 0) break else continue }
                    raf.write(buf, 0, n)
                    bytes += n
                    onLevel(EsWav.peak(buf, n))
                    runCatching { onAudio(buf, n) }
                }
                raf.seek(0)
                raf.write(EsWav.header(sampleRate, bytes))
            }
        }
    }

    /** Stops the microphone; the take's PCM byte count (0 = nothing). */
    fun stop(): Long {
        running = false
        runCatching { record.stop() }
        runCatching { thread.join(1_000) }
        runCatching { record.release() }
        return bytes
    }

    companion object {
        @android.annotation.SuppressLint("MissingPermission") // EsRecorder.start checks RECORD_AUDIO first
        fun start(out: File, sampleRate: Int, onAudio: (ByteArray, Int) -> Unit, onLevel: (Float) -> Unit): PcmTake? {
            val min = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) return null
            val record = runCatching {
                AudioRecord(MediaRecorder.AudioSource.MIC, sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, sampleRate / 10 * 2 * 4))
            }.getOrNull() ?: return null
            if (record.state != AudioRecord.STATE_INITIALIZED || runCatching { record.startRecording() }.isFailure) {
                runCatching { record.release() }
                return null
            }
            return PcmTake(record, out, sampleRate, onAudio, onLevel).also { it.thread.start() }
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
