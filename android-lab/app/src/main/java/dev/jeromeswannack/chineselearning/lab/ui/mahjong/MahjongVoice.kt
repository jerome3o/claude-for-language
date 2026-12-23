package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongEngine
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongGuide
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongPhrases
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRules
import dev.jeromeswannack.chineselearning.lab.data.api.practiceTts
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

/**
 * 🀄 The table's voice — the web's `mahjongVoice.ts`: a phrase's ▶ and the 🔊 announcements play the practice TTS
 * clip of the text (`/api/practice/tts`: made once, kept in R2 and here on the phone — no TTS path of its own).
 * Offline with nothing kept it stays silent (the text is on screen). [prefetch] keeps every clip the table may say,
 * so announcements work offline in solo practice. 🔊 is remembered per device: off by default in a call, on in solo.
 */
class MahjongVoice private constructor(private val app: LabApp) : PlaybackBus.Member {
    private var player: MediaPlayer? = null
    private var job: Job? = null
    private val dir: File by lazy { File(app.filesDir, "mahjong-tts").apply { mkdirs() } }
    private val prefs by lazy { app.getSharedPreferences("lab-mahjong", Context.MODE_PRIVATE) }
    private val fetched = mutableSetOf<String>()

    init { PlaybackBus.register(this) }

    override fun stopForBus(reason: PlaybackBus.Reason) = stop()

    private fun fileFor(text: String): File {
        val hash = MessageDigest.getInstance("SHA-1").digest("$text|0.6".toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, "$hash.mp3")
    }

    private suspend fun fetch(text: String): Boolean {
        val file = fileFor(text)
        if (file.exists()) return true
        if (!app.online.value) return false
        return withContext(Dispatchers.IO) {
            runCatching { file.writeBytes(Base64.decode(app.repo.api.practiceTts(text).audio_base64, Base64.DEFAULT)) }.isSuccess
        }
    }

    /** Play [text]; [onResult] false when there was nothing to play (offline and not kept). */
    fun say(text: String, onResult: (Boolean) -> Unit = {}) {
        val t = text.trim()
        if (t.isEmpty()) return
        stop()
        job = app.scope.launch {
            val ok = fetch(t)
            withContext(Dispatchers.Main) {
                onResult(ok)
                if (ok) play(fileFor(t))
            }
        }
    }

    /** Keep every clip the table may say for these rules (once per rule set per run; stops at the first refusal). */
    fun prefetch(rules: MahjongRules) {
        val tiles = MahjongEngine.buildTiles(rules).distinct()
        keep(tiles.joinToString("")) { MahjongPhrases.spokenTexts(tiles) }
    }

    /** The same for the 胡牌 guide and the tutor's money questions (when the guide is opened online). */
    fun prefetchGuide() = keep("guide") { MahjongGuide.spokenTexts() }

    private fun keep(key: String, texts: () -> List<String>) {
        if (!app.online.value || !fetched.add(key)) return
        app.scope.launch {
            for (text in texts()) {
                if (!app.online.value) break
                if (!fetch(text)) { fetched.remove(key); break }
            }
        }
    }

    fun announce(inCall: Boolean): Boolean = prefs.getBoolean(if (inCall) "announce-call" else "announce-solo", !inCall)

    fun setAnnounce(inCall: Boolean, on: Boolean) = prefs.edit().putBoolean(if (inCall) "announce-call" else "announce-solo", on).apply()

    private fun play(file: File) {
        if (!PlaybackBus.mayPlay()) return
        val mp = MediaPlayer()
        player = mp
        runCatching {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnPreparedListener { it.start() }
            mp.setOnCompletionListener { if (player === it) { it.release(); player = null } }
            mp.prepareAsync()
        }.onFailure {
            mp.release()
            player = null
            file.delete()
        }
    }

    fun stop() {
        job?.cancel()
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }

    companion object {
        @Volatile private var one: MahjongVoice? = null
        fun of(app: LabApp): MahjongVoice = one ?: synchronized(this) { one ?: MahjongVoice(app).also { one = it } }
    }
}
