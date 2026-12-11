package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.core.BuiltQueue
import dev.jeromeswannack.chineselearning.lab.core.CardQueue
import dev.jeromeswannack.chineselearning.lab.core.ComputedCardState
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.StudyCutoff
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import kotlin.random.Random

/**
 * One sitting over today's queue (built once by `StudyQueue.build`), picking each card with core
 * `StudyQueue.selectNext` — the web's / Lab's card priority: learning cards due now → new + review mix →
 * learning cards on cooldown due today, shown at once (no waiting screen); ⚡ bumped cards ("first today",
 * set by her own Claude) lead the new + review mix. After a rating the card's new
 * state (replayed from its events) decides: still learning and due before the study day ends → back in the
 * queue; otherwise done for today. Pure: no Android, no database.
 */
class EsStudySession(queue: BuiltQueue, private val cutoff: StudyCutoff, private val random: Random = Random.Default) {
    private val cards = queue.dueCards.toMutableList()
    private val reviewedNoteIds = queue.reviewedNoteIds.toMutableSet()
    private val recentNoteIds = ArrayList<String>()
    private var lastRatedCardId: String? = null
    /** "⚡ first today" (her Claude's es_study_today): these cards come first, as in the Lab app and the web. */
    private val bumpedCardIds: Set<String> = queue.bumped.mapTo(HashSet()) { it.id }

    val remaining: Int get() = cards.size

    fun next(nowMs: Long): QueueCard? =
        StudyQueue.selectNext(cards, reviewedNoteIds, recentNoteIds, lastRatedCardId, nowMs, cutoff, random, bumpedCardIds)

    /** [card] was rated; [state] = its state replayed from all its events (null = the card is gone). */
    fun rated(card: QueueCard, state: ComputedCardState?) {
        cards.removeAll { it.id == card.id }
        lastRatedCardId = card.id
        reviewedNoteIds += card.noteId
        recentNoteIds.remove(card.noteId)
        recentNoteIds.add(0, card.noteId)
        while (recentNoteIds.size > RECENT_NOTES) recentNoteIds.removeAt(recentNoteIds.size - 1)
        if (state != null && CardQueue.isLearning(state.queue) && (state.dueTimestamp ?: Long.MAX_VALUE) <= cutoff.ts) {
            cards += card.copy(state = state)
        }
    }

    private companion object {
        /** The web's "last 5 rated notes" (non-learning cards of these wait while anything else is due). */
        const val RECENT_NOTES = 5
    }
}
