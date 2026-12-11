package dev.jeromeswannack.chineselearning.lab.fx

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.speech.tts.TextToSpeech
import dev.jeromeswannack.chineselearning.lab.Config
import dev.jeromeswannack.chineselearning.lab.data.Repository
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.Locale

/**
 * Card / sentence audio: the downloaded clip if we have it, else stream it, else the
 * device's Chinese voice (like the web app's offline fallback). One clip at a time.
 */
class WordAudio(private val context: Context, private val repo: Repository) : PlaybackBus.Member {
    private var player: MediaPlayer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeech: String? = null
    private val _playingKey = MutableStateFlow<String?>(null)
    /** What is playing now (the audio key, or "tts:<text>"), for the lit-up ▶ buttons. */
    val playingKey: StateFlow<String?> = _playingKey

    init {
        // Moving on / a microphone opening stops the card's clip and the device voice (PlaybackBus).
        PlaybackBus.register(this)
    }

    override fun stopForBus(reason: PlaybackBus.Reason) = stop()

    fun play(key: String?, fallbackText: String, online: Boolean) {
        stop()
        // A recorder holds the microphone: nothing plays into the take.
        if (!PlaybackBus.mayPlay()) return
        val file = repo.cachedAudio(key)
        val source = when {
            file != null -> file.absolutePath
            // Forced offline (StudyPrefs — Settings or the study pill): never stream.
            !key.isNullOrBlank() && online && !dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore.forcedOffline(context) -> Config.audioUrl(key, repo.api.baseUrl)
            else -> null
        }
        if (source == null) {
            speak(fallbackText)
            return
        }
        val id = key!!
        val mp = MediaPlayer()
        player = mp
        _playingKey.value = id
        try {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            // A stream from our API carries the session (private recordings need it; Api.mediaHeaders).
            if (file == null) mp.setDataSource(context, android.net.Uri.parse(source), repo.api.mediaHeaders(source))
            else mp.setDataSource(source)
            // "Listening speed" (data/ListeningSpeedStore): a stored card clip plays at the target share of natural
            // speech over its own rate, pitch kept; anything else (a recording) at 1×.
            val rate = dev.jeromeswannack.chineselearning.lab.data.ListeningSpeedStore.rateFor(id)
            mp.setOnPreparedListener {
                if (player === it && PlaybackBus.mayPlay()) {
                    if (rate != 1.0) runCatching { it.playbackParams = it.playbackParams.setSpeed(rate.toFloat()).setPitch(1f) }
                    it.start()
                }
            }
            mp.setOnCompletionListener { if (player === it) { _playingKey.value = null; it.release(); player = null } }
            mp.setOnErrorListener { p, _, _ ->
                if (player === p) { p.release(); player = null; speak(fallbackText) }
                true
            }
            mp.prepareAsync()
        } catch (e: Exception) {
            mp.release()
            player = null
            speak(fallbackText)
        }
    }

    /**
     * The clip itself and nothing else (Hard mode's "Sentences by ear": a listening exercise in the device voice
     * teaches nothing): the downloaded file, else streamed when online, at [speed] with the pitch kept. No source,
     * or the player fails before it ever played → [onUnavailable] (the exercise becomes a read one).
     */
    fun playClip(key: String?, online: Boolean, speed: Double = 1.0, onUnavailable: () -> Unit = {}, listening: Boolean = true) {
        stop()
        if (!PlaybackBus.mayPlay()) return
        val file = repo.cachedAudio(key)
        val source = when {
            file != null -> file.absolutePath
            !key.isNullOrBlank() && online && !dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore.forcedOffline(context) -> Config.audioUrl(key, repo.api.baseUrl)
            else -> null
        }
        if (source == null || key == null) { onUnavailable(); return }
        val mp = MediaPlayer()
        player = mp
        _playingKey.value = key
        var started = false
        try {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            if (file == null) mp.setDataSource(context, android.net.Uri.parse(source), repo.api.mediaHeaders(source))
            else mp.setDataSource(source)
            // 1× here is his listening speed for this clip (data/ListeningSpeedStore); [speed] slows that (🐢).
            val rate = speed * (if (listening) dev.jeromeswannack.chineselearning.lab.data.ListeningSpeedStore.rateFor(key) else 1.0)
            mp.setOnPreparedListener {
                started = true
                if (rate != 1.0) runCatching { it.playbackParams = it.playbackParams.setSpeed(rate.toFloat()).setPitch(1f) }
                it.start()
            }
            mp.setOnCompletionListener { if (player === it) { _playingKey.value = null; it.release(); player = null } }
            mp.setOnErrorListener { p, _, _ ->
                if (player === p) { p.release(); player = null; _playingKey.value = null; if (!started) onUnavailable() }
                true
            }
            mp.prepareAsync()
        } catch (e: Exception) {
            mp.release()
            player = null
            _playingKey.value = null
            onUnavailable()
        }
    }

    /** The clip is on this device (offline it can play). */
    fun hasClip(key: String?): Boolean = repo.cachedAudio(key) != null

    /**
     * Plays a local file under [key] (lights the ▶ whose key matches) — a clip the app keeps
     * itself, e.g. the tutor's model recording (data/audio/ModelRecordings.kt). No voice fallback.
     */
    fun playFile(key: String, file: java.io.File) {
        stop()
        if (!PlaybackBus.mayPlay()) return
        val mp = MediaPlayer()
        player = mp
        _playingKey.value = key
        try {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnPreparedListener { it.start() }
            mp.setOnCompletionListener { if (player === it) { _playingKey.value = null; it.release(); player = null } }
            mp.setOnErrorListener { p, _, _ ->
                if (player === p) { p.release(); player = null; _playingKey.value = null }
                true
            }
            mp.prepareAsync()
        } catch (e: Exception) {
            mp.release()
            player = null
            _playingKey.value = null
        }
    }

    private fun speak(text: String) {
        if (text.isBlank() || !PlaybackBus.mayPlay()) { _playingKey.value = null; return }
        _playingKey.value = "tts:$text"
        val engine = tts
        if (engine == null) {
            pendingSpeech = text
            tts = TextToSpeech(context) { status ->
                ttsReady = status == TextToSpeech.SUCCESS
                tts?.language = Locale.SIMPLIFIED_CHINESE
                tts?.setSpeechRate(dev.jeromeswannack.chineselearning.lab.core.ChatVoice.DEVICE_SPEECH_RATE.toFloat())
                pendingSpeech?.let { tts?.speak(it, TextToSpeech.QUEUE_FLUSH, null, "lab") }
                pendingSpeech = null
            }
        } else if (ttsReady) {
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lab")
        }
    }

    fun stop() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
        pendingSpeech = null
        tts?.stop()
        _playingKey.value = null
    }

    fun release() {
        stop()
        tts?.shutdown()
        tts = null
    }
}
