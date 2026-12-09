package dev.jeromeswannack.chineselearning.es.ui.shadow

import android.media.MediaPlayer
import android.media.PlaybackParams
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

/**
 * 跟读's player: one clip (or a list, one after the other — the original, then her take) at a speed (0.75× slows it
 * without lowering the voice: PlaybackParams keeps the pitch). One at a time; [stop] ends the whole list.
 * [playing] names what plays ("model" / "mine" / "both"), null when nothing does.
 */
class ShadowPlayer {
    private var player: MediaPlayer? = null
    private var queue: List<Pair<File, Float>> = emptyList()
    private var onDone: () -> Unit = {}
    /** Bumped by every [play] / [stop]: a callback of an older list never starts the next clip. */
    private var generation = 0

    private val _playing = MutableStateFlow<String?>(null)
    val playing: StateFlow<String?> = _playing.asStateFlow()

    /**
     * Plays [clips] (file + speed) in order; [what] is shown in [playing]; [done] runs once the last one ends (not when
     * stopped). False when the first can't be played.
     */
    fun play(what: String, clips: List<Pair<File, Float>>, done: () -> Unit = {}): Boolean {
        stop()
        if (clips.isEmpty()) return false
        queue = clips
        onDone = done
        _playing.value = what
        return next(++generation, 0)
    }

    private fun next(gen: Int, i: Int): Boolean {
        if (gen != generation) return false
        val (file, speed) = queue.getOrNull(i) ?: run {
            _playing.value = null
            val d = onDone
            onDone = {}
            runCatching { d() }
            return true
        }
        val p = MediaPlayer()
        return try {
            p.setDataSource(file.absolutePath)
            p.prepare()
            if (speed != 1f) runCatching { p.playbackParams = PlaybackParams().setSpeed(speed).setPitch(1f) }
            p.setOnCompletionListener {
                it.release()
                if (player === it) player = null
                // A short pause between the original and her take: two voices, not one run-on sentence.
                if (gen == generation) android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ next(gen, i + 1) }, if (i + 1 < queue.size) GAP_MS else 0)
            }
            p.start()
            player = p
            true
        } catch (e: Exception) {
            p.release()
            if (gen == generation) {
                _playing.value = null
                queue = emptyList()
            }
            false
        }
    }

    fun stop() {
        generation++
        player?.let { p -> runCatching { if (p.isPlaying) p.stop() }; p.release() }
        player = null
        queue = emptyList()
        onDone = {}
        _playing.value = null
    }

    companion object {
        const val GAP_MS = 400L
    }
}
