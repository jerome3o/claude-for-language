package dev.jeromeswannack.chineselearning.lab.core

/**
 * Fresh words wait — a word the learner has JUST SEEN (bumped ⚡ by him, or created) is not shown straight away:
 * its NEW / REVIEW cards wait until he has rated [FRESH_GAP_CARDS] cards of other notes since the mark, or
 * [FRESH_MAX_WAIT_MS] have passed; meanwhile they come only when nothing else is left (oldest mark first).
 * Port of shared/decks/fresh-cards.ts, parity-tested (parity/fixtures/fresh-cards.ts → FreshCardsParityTest).
 * Jerome, Nov 2026: "add a card / Study today → it immediately comes up" is what he doesn't want.
 */
object FreshCards {
    const val FRESH_GAP_CARDS = 8
    const val FRESH_MAX_WAIT_MS = 5 * 60_000L

    data class Mark(val noteId: String, val sinceMs: Long)
    data class Review(val noteId: String, val atMs: Long)

    /** [why]: "gap" (8 other cards) | "time" (5 min) | null while fresh. */
    data class Status(val fresh: Boolean, val waited: Int, val why: String?)

    /** Port of freshStatus(): a mark a little in the future counts from now; more than 5 min ahead is ignored. */
    fun status(mark: Mark, reviews: List<Review>, nowMs: Long): Status {
        if (mark.sinceMs - nowMs > FRESH_MAX_WAIT_MS) return Status(false, 0, "time")
        val since = minOf(mark.sinceMs, nowMs)
        var waited = 0
        for (r in reviews) {
            if (r.noteId != mark.noteId && r.atMs >= since) waited++
            if (waited >= FRESH_GAP_CARDS) break
        }
        if (waited >= FRESH_GAP_CARDS) return Status(false, waited, "gap")
        if (nowMs - since >= FRESH_MAX_WAIT_MS) return Status(false, waited, "time")
        return Status(true, waited, null)
    }

    /** Port of latestMarks(): the latest mark per note (insertion order of first sight). */
    fun latestMarks(marks: List<Mark>): LinkedHashMap<String, Long> {
        val out = LinkedHashMap<String, Long>()
        for (m in marks) {
            val have = out[m.noteId]
            if (have == null || m.sinceMs > have) out[m.noteId] = m.sinceMs
        }
        return out
    }

    /** Port of freshNotes(): the notes fresh at [nowMs] → their mark. */
    fun freshNotes(marks: List<Mark>, reviews: List<Review>, nowMs: Long): LinkedHashMap<String, Long> {
        val out = LinkedHashMap<String, Long>()
        for ((note, since) in latestMarks(marks)) if (status(Mark(note, since), reviews, nowMs).fresh) out[note] = since
        return out
    }

    /** Port of isFreshWaiting(): a NEW or REVIEW card of a fresh note (learning cards keep their timers). */
    fun isWaiting(noteId: String, queue: Int, fresh: Map<String, Long>?): Boolean =
        fresh != null && noteId in fresh && !CardQueue.isLearning(queue)

    /** Port of splitFreshCards(): [first] = ready (queue order), [second] = waiting (oldest mark first, then queue order). */
    fun <C> split(queue: List<C>, fresh: Map<String, Long>?, noteId: (C) -> String, queueOf: (C) -> Int): Pair<List<C>, List<C>> {
        if (fresh.isNullOrEmpty()) return queue.toList() to emptyList()
        val ready = ArrayList<C>()
        val waiting = ArrayList<IndexedValue<C>>()
        queue.forEachIndexed { i, c -> if (isWaiting(noteId(c), queueOf(c), fresh)) waiting += IndexedValue(i, c) else ready += c }
        waiting.sortWith(compareBy<IndexedValue<C>>({ fresh.getValue(noteId(it.value)) }, { it.index }))
        return ready to waiting.map { it.value }
    }

    /** Port of pruneFreshReviews(): the last 5 minutes only. */
    fun <R> prune(reviews: List<R>, nowMs: Long, atMs: (R) -> Long): List<R> = reviews.filter { nowMs - atMs(it) < FRESH_MAX_WAIT_MS }
}
