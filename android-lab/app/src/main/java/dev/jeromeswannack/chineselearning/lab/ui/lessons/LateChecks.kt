package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.runtime.staticCompositionLocalOf
import dev.jeromeswannack.chineselearning.lab.core.SentenceFeedback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred

/**
 * A Claude check that outlives its exercise (web components/lessons/LateVerdicts.ts; docs/INSTANT_FEEDBACK.md "Make a
 * sentence: instant ✓ first"): a "Make a sentence" continued on Jev's instant ✓ hands its still-running check to the
 * [LessonPlayer], which applies the verdict when it lands (core LessonRun.applyLateVerdict: agreed → nothing changes;
 * overturned → the retry round, or missed first time once the run is through).
 */

/** Claude's verdict on the sentence: [right] = SentenceCheck.view(…).right. */
data class LateSentenceVerdict(val right: Boolean, val feedback: SentenceFeedback)

/** The check handed off on Continue: null when no verdict comes (offline, a failure). [started] = when Check was tapped. */
class LateCheck(val verdict: Deferred<LateSentenceVerdict?>, val started: Long, val input: String)

/**
 * The player's sink. [scope] outlives the exercise on screen (the player's), so the exercise runs its check there;
 * [handOff] right BEFORE `onNext(true, …)` attaches the check to the answer the player records next.
 */
class LateChecks(val scope: CoroutineScope) {
    private var pending: LateCheck? = null
    fun handOff(check: LateCheck) { pending = check }
    fun take(): LateCheck? = pending.also { pending = null }
}

/** Null outside a lesson player (the editor preview, screenshots): the instant ✓ then simply stands. */
val LocalLateChecks = staticCompositionLocalOf<LateChecks?> { null }
