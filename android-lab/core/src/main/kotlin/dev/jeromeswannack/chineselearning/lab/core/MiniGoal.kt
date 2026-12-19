package dev.jeromeswannack.chineselearning.lab.core

/**
 * 🎯 Mini goals in the study session — port of shared/study/miniGoal.ts (parity-tested, parity/fixtures/mini-goal.ts;
 * docs/STUDY_SESSION.md "Mini goals"). A small celebration every [chunk] cards reviewed in the study day (10 / 20 / 30,
 * 0 = Off, 20 by default — `users.mini_goal`), with a chance to take a break.
 *
 * What counts: the study day's review events on the phone (another device's, once synced, too), so leaving and coming
 * back carries on — 13 done, away, back → the next milestone is still 20. A card shown again after Again counts again
 * (each rating is a review); Undo takes one back. Each milestone is celebrated once a study day ([Mark]).
 */
object MiniGoal {
    const val OFF = 0
    val CHOICES = listOf(10, 20, 30)
    const val DEFAULT = 20

    fun isChoice(v: Int?): Boolean = v != null && (v == OFF || v in CHOICES)

    /** The chunk that applies for a stored value (NULL / anything unknown → the default). */
    fun chunk(stored: Int?): Int = if (isChoice(stored)) stored!! else DEFAULT

    /** [done] within the current chunk of [of]; [chunks] whole chunks today; [next] = today's count at the next milestone. */
    data class Progress(val done: Int, val of: Int, val chunks: Int, val next: Int)

    /** Today's progress (null when Off). */
    fun progress(reviewsToday: Int, chunk: Int): Progress? {
        if (chunk <= 0) return null
        val n = maxOf(0, reviewsToday)
        val chunks = n / chunk
        return Progress(n - chunks * chunk, chunk, chunks, (chunks + 1) * chunk)
    }

    /** The last milestone celebrated: the study day (YYYY-MM-DD) and today's count at it. */
    data class Mark(val day: String, val reached: Int)

    /** The milestone a rating just reached ([before] → [after]), or null (none crossed, Off, or already celebrated today). */
    fun reached(before: Int, after: Int, chunk: Int, mark: Mark?, day: String): Int? {
        if (chunk <= 0 || after <= before) return null
        val milestone = Math.floorDiv(after, chunk) * chunk
        if (milestone <= 0 || milestone <= before) return null
        if (mark != null && mark.day == day && mark.reached >= milestone) return null
        return milestone
    }

    /** "7 / 20". */
    fun label(p: Progress): String = "${p.done} / ${p.of}"

    /** "Mini goal: 7 of 20 cards". */
    fun a11y(p: Progress): String = "Mini goal: ${p.done} of ${p.of} cards"

    /** "🎯 20 done". */
    fun title(chunk: Int): String = "🎯 $chunk done"

    /** "2 chunks today · 47 left today". */
    fun line(reached: Int, chunk: Int, leftToday: Int): String {
        val chunks = if (chunk > 0) Math.floorDiv(reached, chunk) else 0
        val left = maxOf(0, leftToday)
        return "$chunks ${if (chunks == 1) "chunk" else "chunks"} today · ${if (left == 0) "nothing" else "$left"} left today"
    }

    fun chipLabel(chunk: Int): String = if (chunk == OFF) "Off" else "$chunk"

    fun settingLabel(chunk: Int): String = if (chunk == OFF) "Off" else "Every $chunk cards"

    fun summary(chunk: Int): String = if (chunk == OFF) "No mini goals: study runs straight through to the end."
        else "A small celebration every $chunk cards you review today, with a chance to take a break. Your count carries on when you come back."
}
