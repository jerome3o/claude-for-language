package dev.jeromeswannack.chineselearning.lab.core

/**
 * 🎯 Mini goals in the study session — port of shared/study/miniGoal.ts (parity-tested, parity/fixtures/mini-goal.ts;
 * docs/STUDY_SESSION.md "Mini goals"). A small celebration every [chunk] cards FINISHED for the study day (10 / 20 / 30,
 * 0 = Off, 20 by default — `users.mini_goal`). It never stops him: the next card is up at once, a banner rides on top.
 *
 * What counts: distinct cards a rating left no longer due today — the derived state after it ([CardScheduler.computeCardDues])
 * due after the queue's own "due today" cutoff ([StudyDay.cutoffMs] at that moment). Again / Hard whose short step brings
 * it back today doesn't count until the card leaves today's queue; a card counts once a day; Undo of the finishing
 * rating takes it back off. Rebuilt from the day's review events on every visit (another device's, once synced, too),
 * so leaving and coming back carries on. Each milestone is celebrated once a study day ([Mark]).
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
    fun progress(finishedToday: Int, chunk: Int): Progress? {
        if (chunk <= 0) return null
        val n = maxOf(0, finishedToday)
        val chunks = n / chunk
        return Progress(n - chunks * chunk, chunk, chunks, (chunks + 1) * chunk)
    }

    /** One rating as the mini goal sees it: its card, when, and the card's due right after it (derived state; null = none). */
    data class Rated(val id: String, val cardId: String, val reviewedAtMs: Long, val dueMs: Long?)

    /** `miniGoalFinishes`: made within [day], and the card is due after the queue's "due today" cutoff at that moment. */
    fun finishes(reviewedAtMs: Long, dueMs: Long?, day: StudyDayInfo): Boolean {
        if (reviewedAtMs < day.startMs || reviewedAtMs >= day.endMs) return false
        return dueMs != null && dueMs > StudyDay.cutoffMs(reviewedAtMs, day)
    }

    /** `miniGoalFinishedCount`: the distinct cards with at least one rating that finished them within [day]. */
    fun finishedCount(ratings: List<Rated>, day: StudyDayInfo): Int =
        ratings.asSequence().filter { finishes(it.reviewedAtMs, it.dueMs, day) }.map { it.cardId }.toSet().size

    /** `miniGoalRatingsFromHistory`: one card's ratings within [day] with its due after each, replayed from its whole history. */
    fun ratingsFromHistory(events: List<ReviewEventInput>, day: StudyDayInfo): List<Rated> {
        val dues = CardScheduler.computeCardDues(events)
        val out = ArrayList<Rated>()
        events.forEachIndexed { i, e ->
            if (e.forget) return@forEachIndexed
            val at = Js.parseDate(e.reviewedAt)
            if (at < day.startMs || at >= day.endMs) return@forEachIndexed
            out += Rated(e.id, e.cardId, at, dues.getOrNull(i)?.dueMs)
        }
        return out
    }

    /** `miniGoalWithRating`: one more rating (the same id replaces); only [day]'s ratings are kept. */
    fun withRating(ratings: List<Rated>, r: Rated, day: StudyDayInfo): List<Rated> =
        ratings.filter { it.id != r.id && it.reviewedAtMs >= day.startMs && it.reviewedAtMs < day.endMs } + r

    /** `miniGoalWithoutRating`: after Undo of rating [id]. */
    fun withoutRating(ratings: List<Rated>, id: String): List<Rated> = ratings.filter { it.id != id }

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

    /** The banner over the next card at a milestone: "🎯 20 done · 47 left today". */
    fun banner(reached: Int, leftToday: Int): String {
        val left = maxOf(0, leftToday)
        return "🎯 ${maxOf(0, reached)} done · ${if (left == 0) "nothing" else "$left"} left today"
    }

    /** Read aloud when the banner appears. */
    fun bannerA11y(reached: Int, leftToday: Int): String {
        val left = maxOf(0, leftToday)
        return "Mini goal reached: ${maxOf(0, reached)} cards finished today. ${if (left == 0) "Nothing" else "$left"} left today."
    }

    fun chipLabel(chunk: Int): String = if (chunk == OFF) "Off" else "$chunk"

    fun settingLabel(chunk: Int): String = if (chunk == OFF) "Off" else "Every $chunk cards"

    fun summary(chunk: Int): String = if (chunk == OFF) "No mini goals: study runs straight through to the end."
        else "A small celebration every $chunk cards you finish for the day, without stopping you: the next card is already up. Your count carries on when you come back."
}
