package dev.jeromeswannack.chineselearning.lab.data.inperson

import android.annotation.SuppressLint
import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import android.util.Log
import dev.jeromeswannack.chineselearning.lab.data.api.inPersonAudioPath
import dev.jeromeswannack.chineselearning.lab.data.platform.Outbox
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import java.io.File

/**
 * 🤝 The host's recording of an in-person game (web: services/inPerson/recording.ts; docs/IN_PERSON_GAMES.md
 * "Recording"): the phone's microphone into one AAC (.m4a) file for the whole game. Offline-first: the file
 * stays on the phone (`files/in-person/<game>.m4a`, played on the result screen until the server has it) and a
 * copy goes up through the Outbox (`POST /api/in-person/:id/audio`, multipart `file` + `ms`, drained on sync and
 * by the background upload worker). One recording at a time.
 */
class InPersonRecorder(private val context: Context, private val outbox: Outbox) {
    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var gameId: String? = null
    private var startedAt = 0L
    private val _recording = MutableStateFlow<String?>(null)
    /** The game being recorded now (null = none). */
    val recording: StateFlow<String?> = _recording
    val startedAtMs: Long get() = startedAt

    fun localFile(id: String): File = File(File(context.filesDir, "in-person"), "${id.replace(Regex("[^A-Za-z0-9_-]"), "_")}.m4a")

    /** Start recording [id] (the caller holds RECORD_AUDIO). False when the microphone can't be used. */
    @SuppressLint("MissingPermission")
    fun start(id: String): Boolean {
        if (gameId == id && recorder != null) return true
        if (recorder != null) return false
        val out = localFile(id).also { it.parentFile?.mkdirs() }
        return try {
            @Suppress("DEPRECATION")
            val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioEncodingBitRate(48_000)
            r.setAudioSamplingRate(32_000)
            r.setOutputFile(out.absolutePath)
            r.prepare()
            r.start()
            recorder = r
            file = out
            gameId = id
            startedAt = System.currentTimeMillis()
            _recording.value = id
            true
        } catch (e: Exception) {
            Log.w("InPersonRecorder", "microphone unavailable", e)
            out.delete()
            false
        }
    }

    /** Stop and queue the upload. Safe to call when not recording. */
    suspend fun stop() {
        val r = recorder ?: return
        val id = gameId ?: return
        val out = file
        val ms = System.currentTimeMillis() - startedAt
        recorder = null
        file = null
        gameId = null
        _recording.value = null
        val ok = runCatching { r.stop() }.isSuccess
        runCatching { r.release() }
        if (!ok || out == null || !out.exists() || out.length() == 0L) return
        withContext(Dispatchers.IO) {
            val staged = outbox.stageFile("in-person.m4a")
            out.copyTo(staged, overwrite = true)
            outbox.enqueueUpload(
                kind = "in_person_audio", path = inPersonAudioPath(id), file = staged,
                fileName = "in-person.m4a", mime = "audio/mp4", fields = mapOf("ms" to ms.toString()), id = "in-person-audio-$id",
            )
        }
    }
}
