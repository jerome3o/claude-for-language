package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.ContextScenes
import dev.jeromeswannack.chineselearning.lab.core.ConversationVoices
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * A scene's sound (💬 Context mode; the web's `useSceneAudio`): every line in turn, or one on its own. ONE thing plays at
 * a time: starting stops every other player (PlaybackBus.stopAll), and a run ends — the gaps between lines and before
 * the word included — as soon as something else starts ([stop]), everything is stopped (moving on) or a microphone opens.
 */
@Stable
class ScenePlayer(
    private val scope: CoroutineScope,
    private val lineCount: Int,
    /** One line, awaited: true when it finished; false when it was stopped or its clip can't be had. */
    private val playLine: suspend (Int) -> Boolean,
    /** Stop the line that is playing. */
    private val stopClip: () -> Unit = {},
    /** Something that isn't ours is playing now (asked only after a line ended early). */
    private val othersPlaying: () -> Boolean = { false },
) {
    /** The whole conversation is playing (the button says ■ Stop). */
    var playing by mutableStateOf(false)
        private set
    /** The line being said. */
    var line by mutableStateOf<Int?>(null)
        private set
    /** No line of the last run could be played. */
    var failed by mutableStateOf(false)
        private set

    private var run = 0
    private var generation = -1

    private fun over(mine: Int) = run != mine || PlaybackBus.generation.value != generation || !PlaybackBus.mayPlay()

    private fun begin(): Int? {
        PlaybackBus.stopAll()
        run++
        playing = false
        line = null
        if (!PlaybackBus.mayPlay()) return null
        generation = PlaybackBus.generation.value
        failed = false
        return run
    }

    private fun end(mine: Int) {
        if (run != mine) return
        playing = false
        line = null
    }

    /** Every line in turn, then — when it played to the end — [thenWord] after a short gap (false = nothing may play now). */
    fun playAll(thenWord: (() -> Unit)? = null): Boolean {
        val mine = begin() ?: return false
        playing = true
        scope.launch {
            var missed = 0
            for (i in 0 until lineCount) {
                line = i
                if (!playLine(i)) {
                    missed++
                    if (!over(mine) && othersPlaying()) { end(mine); run++; return@launch }
                }
                if (i < lineCount - 1 && !over(mine)) delay(ConversationVoices.LINE_GAP_MS)
                if (over(mine)) return@launch end(mine)
            }
            failed = missed == lineCount
            end(mine)
            if (thenWord == null) return@launch
            delay(ContextScenes.WORD_GAP_MS)
            if (!over(mine)) thenWord()
        }
        return true
    }

    /** One line on its own. */
    fun playOne(i: Int) {
        val mine = begin() ?: return
        line = i
        scope.launch {
            val ok = playLine(i)
            if (!ok && !over(mine) && !othersPlaying()) failed = true
            end(mine)
        }
    }

    /** Stop, a gap included. Never touches a sound that isn't this scene's. */
    fun stop() {
        val mine = line != null && PlaybackBus.generation.value == generation
        run++
        playing = false
        line = null
        if (mine) stopClip()
    }
}
