package dev.jeromeswannack.chineselearning.lab.ui.quests

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.practiceTts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

/**
 * Speaks a Chinese line (quest instructions, sentence-breakdown chunks) through the same offline-capable clip cache the web uses for
 * quests (`getTTSWithCache` → `POST /api/practice/tts`): a clip is fetched once, kept under
 * `files/tts-clips/`, and played from there on the train. No clip and no connection → the
 * phone's own Chinese voice (WordAudio's fallback).
 */
class QuestSpeech(private val app: LabApp) : dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Member {
    private val dir = File(app.filesDir, "tts-clips")
    private var player: MediaPlayer? = null
    private var generation = 0

    init {
        // Moving on / a microphone opening stops it, and a clip still on its way never plays (PlaybackBus).
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.register(this)
    }

    override fun stopForBus(reason: dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason) {
        generation++
        stop()
    }

    private fun fileFor(text: String): File {
        val hash = MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, "$hash.mp3")
    }

    fun speak(text: String, onEnd: (() -> Unit)? = null) {
        if (text.isBlank()) { onEnd?.invoke(); return }
        val claim = ++generation
        app.scope.launch {
            val file = fileFor(text)
            if (!file.exists() && app.online.value) {
                runCatching {
                    val clip = app.repo.api.practiceTts(text, null, null)
                    withContext(Dispatchers.IO) {
                        dir.mkdirs()
                        val tmp = File(dir, file.name + ".part")
                        tmp.writeBytes(Base64.decode(clip.audioBase64, Base64.DEFAULT))
                        tmp.renameTo(file)
                    }
                }
            }
            withContext(Dispatchers.Main) {
                if (claim != generation) return@withContext
                if (file.exists()) play(file, onEnd) else { app.audio.play(null, text, online = false); onEnd?.invoke() }
            }
        }
    }

    /** Fetch clips not yet on the phone, one by one (offline reading later: 成语 Idioms' story). */
    suspend fun prefetch(texts: List<String>) {
        for (text in texts) {
            if (text.isBlank() || !app.online.value) continue
            val file = fileFor(text)
            if (file.exists()) continue
            runCatching {
                val clip = app.repo.api.practiceTts(text, null, null)
                withContext(Dispatchers.IO) {
                    dir.mkdirs()
                    val tmp = File(dir, file.name + ".part")
                    tmp.writeBytes(Base64.decode(clip.audioBase64, Base64.DEFAULT))
                    tmp.renameTo(file)
                }
            }
        }
    }

    private fun play(file: File, onEnd: (() -> Unit)?) {
        stop()
        // A recorder holds the microphone: nothing plays into the take.
        if (!dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.mayPlay()) { onEnd?.invoke(); return }
        val mp = MediaPlayer()
        player = mp
        runCatching {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnPreparedListener { it.start() }
            mp.setOnCompletionListener { if (player === it) { it.release(); player = null; onEnd?.invoke() } }
            mp.setOnErrorListener { p, _, _ -> if (player === p) { p.release(); player = null; onEnd?.invoke() }; true }
            mp.prepareAsync()
        }.onFailure {
            mp.release()
            player = null
            onEnd?.invoke()
        }
    }

    fun stop() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }

    fun release() {
        generation++
        stop()
    }
}
