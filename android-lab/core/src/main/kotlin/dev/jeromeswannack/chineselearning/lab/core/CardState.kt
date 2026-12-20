package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/scheduler/compute-state.ts — card state is derived from review
 * events, never stored as truth. Same inputs → same outputs as the web app; the
 * parity tests (core/src/test/.../ParityTest.kt) hold this to the TypeScript.
 */

/** Legacy rating: 0 = again, 1 = hard, 2 = good, 3 = easy (FSRS grade = rating + 1). */
object Rating {
    const val AGAIN = 0
    const val HARD = 1
    const val GOOD = 2
    const val EASY = 3
    val ALL = listOf(AGAIN, HARD, GOOD, EASY)
}

/** CardQueue: NEW 0, LEARNING 1, REVIEW 2, RELEARNING 3 (same values as FsrsState). */
object CardQueue {
    const val NEW = 0
    const val LEARNING = 1
    const val REVIEW = 2
    const val RELEARNING = 3

    fun isLearning(queue: Int) = queue == LEARNING || queue == RELEARNING
}

/**
 * A review event. [forget] = "Forget this card" (shared/scheduler `kind: 'forget'`): the card is NEW
 * again from [reviewedAt] and every earlier event stops counting; [rating] is ignored.
 */
data class ReviewEventInput(val id: String, val cardId: String, val rating: Int, val reviewedAt: String, val forget: Boolean = false)

/** One stored "Forget this card" (shared/scheduler `CardForget`). */
data class CardForget(val id: String, val cardId: String, val forgottenAt: String)

/** Port of shared/scheduler's forget helpers. */
object Forgets {
    fun asEvent(f: CardForget): ReviewEventInput = ReviewEventInput(f.id, f.cardId, 0, f.forgottenAt, forget = true)

    /** `withForgetEvents`: reviews + forgets sorted by time; at the same instant a forget comes after the reviews. */
    fun merge(events: List<ReviewEventInput>, forgets: List<CardForget>): List<ReviewEventInput> {
        if (forgets.isEmpty()) return events
        return (events + forgets.map(::asEvent)).sortedWith(
            compareBy<ReviewEventInput>({ it.reviewedAt }, { if (it.forget) 1 else 0 }, { it.id })
        )
    }

    /** `lastForgetAt`. */
    fun lastAt(forgets: List<CardForget>): String? = forgets.maxOfOrNull { it.forgottenAt }

    /** `reviewsSinceForget`: the events strictly after [forgottenAt] (all of them when null). */
    fun <E> since(events: List<E>, forgottenAt: String?, at: (E) -> String): List<E> =
        if (forgottenAt == null) events else events.filter { at(it) > forgottenAt }
}

data class ComputedCardState(
    val queue: Int,
    val stability: Double,
    val difficulty: Double,
    val scheduledDays: Long,
    val reps: Int,
    val lapses: Int,
    val nextReviewAt: String?,
    val dueTimestamp: Long?,
    val lastReviewedAt: String?,
    val easeFactor: Double,
    val interval: Long,
    val repetitions: Int,
    val learningStep: Int,
)

data class IntervalPreview(val rating: Int, val intervalText: String, val intervalDays: Double, val nextState: Int)

object CardScheduler {
    /** FSRS_DEFAULT_W in compute-state.ts (w3 lowered to 2 days for Easy). */
    val DEFAULT_W: List<Double> = listOf(
        0.212, 1.2931, 2.3065, 2.0,
        6.4133, 0.8334, 3.0194, 0.001,
        1.8722, 0.1666, 0.796, 1.4835,
        0.0614, 0.2629, 1.6483, 0.6014,
        1.8729, 0.5425, 0.0912, 0.0658,
        0.1542,
    )

    /** DEFAULT_DECK_SETTINGS — deckSettingsFromDb always returns these, so every deck uses them. */
    private val fsrs = Fsrs(
        FsrsParameters.generate(
            requestRetention = 0.9,
            maximumInterval = 36500.0,
            w = DEFAULT_W,
            enableFuzz = true,
            enableShortTerm = true,
        ),
    )

    /** `initialCardState()`: a card that has never been reviewed. */
    fun initialCardState(): ComputedCardState = toComputed(emptyCard(System.currentTimeMillis()), null)

    private fun emptyCard(now: Long) = FsrsCard(
        due = now, stability = 0.0, difficulty = 0.0, elapsedDays = 0, scheduledDays = 0,
        learningSteps = 0, reps = 0, lapses = 0, state = FsrsState.New, lastReview = null,
    )

    private fun toComputed(card: FsrsCard, reviewedAt: String?): ComputedCardState {
        val isNew = card.state == FsrsState.New
        return ComputedCardState(
            queue = card.state.value,
            stability = card.stability,
            difficulty = card.difficulty,
            scheduledDays = card.scheduledDays,
            reps = card.reps,
            lapses = card.lapses,
            nextReviewAt = if (isNew) null else Js.toIsoString(card.due),
            dueTimestamp = if (isNew) null else card.due,
            lastReviewedAt = reviewedAt ?: card.lastReview?.let { Js.toIsoString(it) },
            easeFactor = stabilityToEaseFactor(card.stability),
            interval = card.scheduledDays,
            repetitions = card.reps,
            learningStep = 0,
        )
    }

    private fun stabilityToEaseFactor(stability: Double): Double {
        val ease = 1.3 + (stability / 30) * 1.2
        return Math.max(1.3, Math.min(3.0, ease))
    }

    // FSRS's own bounds on a REVIEWED card: every state the scheduler produces lies inside them,
    // so clamping never changes a valid state.
    private const val STABILITY_MIN = S_MIN
    private const val STABILITY_MAX = 36500.0
    private const val DIFFICULTY_MIN = 1.0
    private const val DIFFICULTY_MAX = 10.0
    private const val FALLBACK_DIFFICULTY = 5.0

    /** [x] clamped to [min, max]; not a finite number (NaN, ±Infinity) → [fallback]. */
    private fun usableNumber(x: Double, min: Double, max: Double, fallback: Double): Double =
        if (!x.isFinite()) fallback else Math.min(Math.max(x, min), max)

    /** A stored timestamp, or null when it is missing or unparseable. */
    private fun usableDate(iso: String?): Long? =
        if (iso.isNullOrEmpty()) null else try { Js.parseDate(iso) } catch (_: RuntimeException) { null }

    /**
     * `computedStateToFsrsCard` (shared/scheduler/compute-state.ts). A corrupt / legacy stored row —
     * a reviewed card with stability 0, negative, NaN or ±Infinity, a queue that is no FSRS state, a
     * garbage date — threw here (`Js.toFixed8` of NaN, `FsrsState.of`, the date parser) while the
     * study screen worked out the card's rating previews, so the card never appeared. Such a card is
     * scheduled from the nearest usable values instead, exactly like the web: stability clamped to
     * [0.001, 36500] (not finite → 0.001: "forgotten", short intervals), difficulty to [1, 10] (not
     * finite → 5), an unknown queue = NEW, an unparseable date = missing. A NEW card's stability /
     * difficulty are not used by FSRS and pass through. Valid states are untouched (parity-tested:
     * parity/fixtures/fsrs-degenerate.ts → FsrsDegenerateParityTest).
     */
    private fun toFsrsCard(state: ComputedCardState, currentTime: String): FsrsCard {
        val now = Js.parseDate(currentTime)
        val fsrsState = FsrsState.entries.firstOrNull { it.value == state.queue } ?: FsrsState.New
        val isNew = fsrsState == FsrsState.New
        val due = if (isNew) now else usableDate(state.nextReviewAt) ?: now
        return FsrsCard(
            due = due,
            stability = if (isNew) state.stability else usableNumber(state.stability, STABILITY_MIN, STABILITY_MAX, STABILITY_MIN),
            difficulty = if (isNew) state.difficulty else usableNumber(state.difficulty, DIFFICULTY_MIN, DIFFICULTY_MAX, FALLBACK_DIFFICULTY),
            elapsedDays = 0,
            scheduledDays = state.scheduledDays,
            learningSteps = 0,
            reps = state.reps,
            lapses = state.lapses,
            state = fsrsState,
            lastReview = usableDate(state.lastReviewedAt),
        )
    }

    /** `applyReview(state, rating, DEFAULT_DECK_SETTINGS, reviewedAt)`. */
    fun applyReview(state: ComputedCardState, rating: Int, reviewedAt: String): ComputedCardState {
        val card = toFsrsCard(state, reviewedAt)
        val next = fsrs.next(card, Js.parseDate(reviewedAt), rating + 1)
        return toComputed(next, reviewedAt)
    }

    /**
     * `computeCardState(events)`: replay every event (sorted by reviewed_at ascending)
     * from a NEW card. This is the single source of truth for a card's state.
     */
    fun computeCardState(events: List<ReviewEventInput>): ComputedCardState {
        if (events.isEmpty()) return initialCardState()
        var card = toFsrsCard(initialCardState(), events[0].reviewedAt)
        var lastReviewedAt: String? = null
        var forgotten = false
        for (event in events) {
            if (event.forget) {
                card = toFsrsCard(initialCardState(), event.reviewedAt)
                lastReviewedAt = null
                forgotten = true
                continue
            }
            card = fsrs.next(card, Js.parseDate(event.reviewedAt), event.rating + 1)
            lastReviewedAt = event.reviewedAt
            forgotten = false
        }
        if (forgotten) return initialCardState()
        return toComputed(card, lastReviewedAt)
    }

    /** One point of `computeCardTimeline`: the card's queue and stability right after a review. */
    data class TimelinePoint(val reviewedAt: String, val queue: Int, val stability: Double)

    /**
     * Port of `computeCardTimeline(events)`: the same replay as [computeCardState], keeping
     * the state after every event (the Progress tab's "known over time").
     */
    fun computeCardTimeline(events: List<ReviewEventInput>): List<TimelinePoint> {
        if (events.isEmpty()) return emptyList()
        var card = toFsrsCard(initialCardState(), events[0].reviewedAt)
        val out = ArrayList<TimelinePoint>(events.size)
        for (event in events) {
            if (event.forget) {
                card = toFsrsCard(initialCardState(), event.reviewedAt)
                out += TimelinePoint(event.reviewedAt, 0, 0.0)
                continue
            }
            card = fsrs.next(card, Js.parseDate(event.reviewedAt), event.rating + 1)
            out += TimelinePoint(event.reviewedAt, card.state.value, card.stability)
        }
        return out
    }

    /** One point of `computeCardDues`: when the card is due again right after an event (null after a forget). */
    data class DuePoint(val id: String, val reviewedAt: String, val dueMs: Long?)

    /**
     * Port of `computeCardDues(events)`: the same replay as [computeCardState], keeping the due time after every
     * event (the 🎯 mini goal's "did this rating finish the card for today?", core MiniGoal).
     */
    fun computeCardDues(events: List<ReviewEventInput>): List<DuePoint> {
        if (events.isEmpty()) return emptyList()
        var card = toFsrsCard(initialCardState(), events[0].reviewedAt)
        val out = ArrayList<DuePoint>(events.size)
        for (event in events) {
            if (event.forget) {
                card = toFsrsCard(initialCardState(), event.reviewedAt)
                out += DuePoint(event.id, event.reviewedAt, null)
                continue
            }
            card = fsrs.next(card, Js.parseDate(event.reviewedAt), event.rating + 1)
            out += DuePoint(event.id, event.reviewedAt, if (card.state == FsrsState.New) null else card.due)
        }
        return out
    }

    /** `getIntervalPreviews(state, DEFAULT_DECK_SETTINGS, now)` — the labels on the rating buttons. */
    fun intervalPreviews(state: ComputedCardState, nowMs: Long): List<IntervalPreview> {
        val card = toFsrsCard(state, Js.toIsoString(nowMs))
        return Rating.ALL.map { rating ->
            val next = fsrs.next(card, nowMs, rating + 1)
            val intervalMs = next.due - nowMs
            val intervalDays = intervalMs / (1000.0 * 60 * 60 * 24)
            IntervalPreview(
                rating = rating,
                intervalText = formatInterval(intervalDays * 24 * 60),
                intervalDays = intervalDays,
                nextState = next.state.value,
            )
        }
    }

    /** `getRetrievability(state, DEFAULT_DECK_SETTINGS, now)`. */
    fun retrievability(state: ComputedCardState, nowMs: Long): Double {
        if (state.queue == CardQueue.NEW) return 1.0
        return fsrs.retrievability(toFsrsCard(state, Js.toIsoString(nowMs)), nowMs)
    }

    /** `formatInterval(minutes, useLessThan)`. */
    fun formatInterval(minutes: Double, useLessThan: Boolean = false): String {
        if (useLessThan && minutes < 10) return "<10m"
        if (minutes < 60) return "${Js.numberToString(Js.round(minutes))}m"
        if (minutes < 1440) return "${Js.numberToString(Js.round(minutes / 60))}h"
        val days = Js.round(minutes / 1440)
        if (days < 7) return "${Js.numberToString(days)}d"
        fun unit(value: Double, suffix: String) =
            if (value == Math.floor(value)) "${Js.numberToString(value)}$suffix" else "${Js.toFixed(value, 1)}$suffix"
        if (days < 30) return unit(days / 7, "w")
        if (days < 365) return unit(days / 30, "mo")
        return unit(days / 365, "y")
    }
}
