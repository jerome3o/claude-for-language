package dev.jeromeswannack.chineselearning.lab.data.podcasts

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.PowerManager
import dev.jeromeswannack.chineselearning.lab.data.readers.ReaderPlaybackSpeed
import dev.jeromeswannack.chineselearning.lab.data.readers.asSpeedPlayer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File

/**
 * Plays a podcast episode straight through (docs/PODCASTS.md "The player"): one [MediaPlayer] over the
 * saved file. [play] seeks and plays on — there is no stop at a segment's end any more (Jerome, Dec 2026:
 * "the chopping and deciding when to cut the audio isn't quite right"); the screen follows the position
 * ([state] ticks every 40 ms while playing) to highlight the segment playing. Speed at playback with the
 * pitch kept, like the reader ([ReaderPlaybackSpeed]). A partial wake lock is held while it plays, so it
 * goes on with the screen off for as long as the app's process lives (there is no media service /
 * lock-screen controls for podcasts yet — the audio lessons' AudioLessonService has them).
 */
class EpisodePlayer(private val scope: CoroutineScope, private val context: Context? = null) {
    data class State(val playing: Boolean = false, val positionMs: Long = 0, val durationMs: Long = 0, val loaded: Boolean = false)

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    /** Called once when playback reaches the end of the file. */
    var onEnded: (() -> Unit)? = null

    private var player: MediaPlayer? = null
    private var file: File? = null
    /** Where [play] seeked to: the position only counts once the player reports one near it
     *  (right after a seek it can still report the old one, which would flash the old segment). */
    private var seekedTo: Long? = null
    private var seekedAt = 0L
    private var ticker: Job? = null

    /** Load [f] (a no-op when it is already loaded). False when the file can't be played. */
    fun load(f: File): Boolean {
        if (file == f && player != null) return true
        release()
        val mp = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                context?.let { runCatching { setWakeMode(it.applicationContext, PowerManager.PARTIAL_WAKE_LOCK) } }
                setDataSource(f.absolutePath)
                prepare()
                setOnCompletionListener {
                    stopTicker()
                    _state.update { it.copy(playing = false, positionMs = it.durationMs) }
                    onEnded?.invoke()
                }
            }
        }.getOrNull() ?: return false
        player = mp
        file = f
        _state.value = State(loaded = true, durationMs = runCatching { mp.duration.toLong() }.getOrDefault(0))
        return true
    }

    /** Seek to [fromMs] and play on at [speed]. */
    fun play(fromMs: Long, speed: Double) {
        val mp = player ?: return
        markSeek(fromMs)
        runCatching {
            mp.seekTo(fromMs, MediaPlayer.SEEK_CLOSEST)
            ReaderPlaybackSpeed.start(mp.asSpeedPlayer(), speed)
        }.onFailure { return }
        _state.update { it.copy(playing = true, positionMs = fromMs) }
        startTicker()
    }

    /** Continue from where it is, at [speed]. */
    fun resume(speed: Double) {
        val mp = player ?: return
        runCatching { ReaderPlaybackSpeed.start(mp.asSpeedPlayer(), speed) }.onFailure { return }
        _state.update { it.copy(playing = true) }
        startTicker()
    }

    fun setSpeed(speed: Double) {
        player?.let { ReaderPlaybackSpeed.change(it.asSpeedPlayer(), speed) }
    }

    fun pause() {
        runCatching { player?.pause() }
        stopTicker()
        _state.update { it.copy(playing = false, positionMs = if (seekedTo != null) it.positionMs else position()) }
    }

    /** Move to [ms] without changing whether it plays. */
    fun seek(ms: Long) {
        if (player == null) return
        markSeek(ms)
        runCatching { player?.seekTo(ms, MediaPlayer.SEEK_CLOSEST) }
        _state.update { it.copy(positionMs = ms) }
    }

    fun release() {
        stopTicker()
        runCatching { player?.release() }
        player = null
        file = null
        _state.value = State()
    }

    private fun markSeek(ms: Long) {
        seekedTo = ms
        seekedAt = System.currentTimeMillis()
    }

    private fun position(): Long = runCatching { player?.currentPosition?.toLong() }.getOrNull() ?: _state.value.positionMs

    private fun startTicker() {
        ticker?.cancel()
        ticker = scope.launch {
            while (isActive) {
                val pos = position()
                val target = seekedTo
                val settled = target == null || (pos >= target - 400 && pos < target + 5_000) || System.currentTimeMillis() - seekedAt > 2_000
                if (settled) seekedTo = null
                if (settled) _state.update { it.copy(positionMs = pos) }
                delay(40)
            }
        }
    }

    private fun stopTicker() {
        ticker?.cancel()
        ticker = null
    }
}
