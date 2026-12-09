package dev.jeromeswannack.chineselearning.es.data.captures

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import java.io.File
import java.util.UUID

/**
 * 🎤 for 「我没说出口的话」: records what she says (in Chinese) to a small AAC file (16 kHz mono) — transcribed
 * by the server (POST /api/es/captures/transcribe, or with the capture when it was recorded offline).
 *
 * A minimal local recorder: the shared `EsRecorder` (live Soniox transcription, wave 2's speaking cards) is
 * being built in parallel; this screen can move to it once it lands. One recording at a time; never throws
 * out of [stop] / [cancel].
 */
class CaptureRecorder(private val context: Context, private val dir: File) {
    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var startedAt = 0L

    val recording: Boolean get() = recorder != null

    /** Starts a recording (the caller holds RECORD_AUDIO). Throws when the microphone can't be opened. */
    fun start() {
        cancel()
        dir.mkdirs()
        val out = File(dir, "capture-${UUID.randomUUID()}.m4a")
        @Suppress("DEPRECATION")
        val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else MediaRecorder()
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioChannels(1)
            r.setAudioSamplingRate(16_000)
            r.setAudioEncodingBitRate(32_000)
            r.setMaxDuration(MAX_MS)
            r.setOutputFile(out.absolutePath)
            r.prepare()
            r.start()
        } catch (e: Exception) {
            runCatching { r.release() }
            out.delete()
            throw e
        }
        recorder = r
        file = out
        startedAt = System.currentTimeMillis()
    }

    /** The recording, or null when it was too short / failed (the file is then deleted). */
    fun stop(): File? {
        val r = recorder ?: return null
        val out = file
        val long = System.currentTimeMillis() - startedAt >= MIN_MS
        recorder = null
        file = null
        val ok = runCatching { r.stop() }.isSuccess
        runCatching { r.release() }
        if (!ok || !long || out == null || !out.exists() || out.length() == 0L) {
            out?.delete()
            return null
        }
        return out
    }

    fun cancel() {
        val r = recorder ?: return
        recorder = null
        runCatching { r.stop() }
        runCatching { r.release() }
        file?.delete()
        file = null
    }

    companion object {
        /** Shorter than this is a mis-tap. */
        const val MIN_MS = 600L

        /** One thing she wanted to say, not a speech. */
        const val MAX_MS = 120_000
    }
}
