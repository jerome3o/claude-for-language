package dev.jeromeswannack.chineselearning.lab.core

/**
 * The "right" moment on the study card — port of shared/study/rightMoment.ts (parity-tested, `moments` in
 * parity/fixtures/study-feel.ts). ONE moment everywhere an answer is judged right: a typed / spoken answer on the
 * answer side, a 🎤 take on a sentence row, a small game's question. A soft green wash that settles to the green result
 * surface ([ResultState]), a SMALL confetti burst, the [StudyFeel]. Small each time. Reduce motion: no confetti, no
 * animation.
 */
object RightMoment {
    const val QUESTION = "question"
    const val SENTENCE_ROW = "sentence_row"
    const val TYPED_ANSWER = "typed_answer"
    val WHERE = listOf(QUESTION, SENTENCE_ROW, TYPED_ANSWER)

    const val PIECES = 12
    const val MS = 700

    data class Moment(val feel: String?, val confetti: Int, val durationMs: Int, val animate: Boolean)

    fun of(where: String, reduceMotion: Boolean = false, celebrated: Boolean = false): Moment {
        val row = where == SENTENCE_ROW
        val feel = if (row) StudyFeel.ROUND_RIGHT else StudyFeel.SUCCESS
        if (celebrated) return Moment(null, 0, MS, false)
        if (reduceMotion) return Moment(feel, 0, MS, false)
        return Moment(feel, if (row) PIECES - 2 else PIECES, MS, true)
    }
}

/**
 * ONE look for every judged result — port of shared/study/resultState.ts (parity-tested, `resultStates`): four states
 * (right ✓ · close ≈ · wrong ✗ · pending …), one colour + one icon each, and ONE surface for all of them (a light 1dp
 * outline in the state colour at [SURFACE_BORDER], a faint tint at [SURFACE_TINT], [SURFACE_RADIUS] corners). The app's
 * `ResultSurface` (ui/study/ResultStateUi.kt) draws it everywhere a verdict is shown.
 */
object ResultState {
    const val RIGHT = "right"
    const val CLOSE = "close"
    const val WRONG = "wrong"
    const val PENDING = "pending"
    val STATES = listOf(RIGHT, CLOSE, WRONG, PENDING)
    val ICON = mapOf(RIGHT to "✓", CLOSE to "≈", WRONG to "✗", PENDING to "…")

    const val SURFACE_BORDER = 0.35f
    const val SURFACE_TINT = 0.08f
    const val SURFACE_BORDER_WIDTH = 1
    const val SURFACE_RADIUS = 10

    private val RIGHT_WORDS = setOf(
        "right", "match", "exact", "correct", "acceptable", "equivalent", "alternative", "punctuation_only",
        "sounds_right", "sounded_right", "sound", "homophone", "accepted", "got_it", "all_right",
    )
    private val CLOSE_WORDS = setOf("close", "contains", "almost", "nearly", "needs_work", "partial", "tones_off", "tone", "near")
    private val WRONG_WORDS = setOf("wrong", "miss", "missed", "incorrect", "didnt_match", "no_match", "failed", "missed_it")

    /** A verdict (any surface's word for it) → its state; anything unknown / waiting → pending. */
    fun of(verdict: String?): String {
        val v = verdict.orEmpty().trim().lowercase()
        return when (v) {
            in RIGHT_WORDS -> RIGHT
            in CLOSE_WORDS -> CLOSE
            in WRONG_WORDS -> WRONG
            else -> PENDING
        }
    }
}
