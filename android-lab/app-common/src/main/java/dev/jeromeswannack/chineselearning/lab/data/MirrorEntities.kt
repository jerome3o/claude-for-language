package dev.jeromeswannack.chineselearning.lab.data

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import dev.jeromeswannack.chineselearning.lab.core.ComputedCardState
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.QueueDeck
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue

/*
 * The core local mirror (web: frontend/src/db/database.ts): decks, notes, cards and review events. Moved
 * unchanged from the Lab app's data/Db.kt (same package, same columns) so every app on this API keeps its
 * account in the same shape — the Lab's LabDatabase and the Spanish app's EsDatabase both list these.
 * Review events are the source of truth; the scheduling columns on CardEntity are a cache recomputed from
 * them (CardScheduler.computeCardState). Changing a column here changes BOTH databases' schema: each app
 * then needs its own Room migration.
 */

@Entity(tableName = "decks")
data class DeckEntity(
    @PrimaryKey val id: String,
    val name: String,
    val description: String?,
    val newCardsPerDay: Int,
    val secondaryCardsPerDay: Int?,
    val studyPriority: Int,
    val createdAt: String,
    /** The deck's folder (server decks.folder_id, migration 0105; core Folders.kt), null = Unfiled. v5. */
    val folderId: String? = null,
    /** A source deck's key (server decks.source_key, migration 0150; core SourceDecks.kt), null = an ordinary deck. v13. */
    val sourceKey: String? = null,
) {
    fun toQueueDeck() = QueueDeck(id, studyPriority, createdAt, newCardsPerDay, secondaryCardsPerDay ?: StudyQueue.DEFAULT_SECONDARY_CAP)
}

@Entity(tableName = "notes", indices = [Index("deckId")])
data class NoteEntity(
    @PrimaryKey val id: String,
    val deckId: String,
    val hanzi: String,
    val pinyin: String,
    val english: String,
    val audioUrl: String?,
    val funFacts: String?,
    val context: String?,
    val sentenceClue: String?,
    val sentenceCluePinyin: String?,
    val sentenceClueTranslation: String?,
    val sentenceClueAudioUrl: String?,
    /** JSON array of accepted typed answers. */
    val alternatives: String?,
    val createdAt: String?,
    /**
     * The learner's "Add to my long-term review" choice (core LongTerm.kt, notes.long_term):
     * 1 in, 0 out, null = follow the deck. v3.
     */
    val longTerm: Int? = null,
    /**
     * Word checks (notes.check_issues): the JSON array of possible issues — "⚠ Possible issue"
     * on the deck page (core CardCheck.parseCheckIssues / liveCheckIssues). v4.
     */
    val checkIssues: String? = null,
    /**
     * AI word tags (notes.word_tags): the JSON verdict — transitivity, register… — merged under
     * the lexicon's word tags (core WordTagsAi). v7.
     */
    val wordTags: String? = null,
    /**
     * The note's picture (notes.image_key / image_source / image_status, migration 0123; core
     * cards/NoteImage.kt): R2 key, generated | upload, pending | failed. v9.
     */
    val imageKey: String? = null,
    val imageSource: String? = null,
    val imageStatus: String? = null,
    /**
     * ✨ The recording the note was made from (notes.recording_ref / recording_at_ms / recording_title, server
     * migration 0168; core RecordingCards): "📺 From <title> · 12:34 ›" on the card's answer. v15.
     */
    val recordingRef: String? = null,
    val recordingAtMs: Long? = null,
    val recordingTitle: String? = null,
)

@Entity(tableName = "cards", indices = [Index("noteId"), Index("deckId")])
data class CardEntity(
    @PrimaryKey val id: String,
    val noteId: String,
    val deckId: String,
    val cardType: String,
    val queue: Int = 0,
    val stability: Double = 0.0,
    val difficulty: Double = 0.0,
    val scheduledDays: Long = 0,
    val reps: Int = 0,
    val lapses: Int = 0,
    val nextReviewAt: String? = null,
    val dueTimestamp: Long? = null,
    val lastReviewedAt: String? = null,
    val easeFactor: Double = 1.3,
) {
    fun state() = ComputedCardState(
        queue = queue, stability = stability, difficulty = difficulty, scheduledDays = scheduledDays,
        reps = reps, lapses = lapses, nextReviewAt = nextReviewAt, dueTimestamp = dueTimestamp,
        lastReviewedAt = lastReviewedAt, easeFactor = easeFactor, interval = scheduledDays,
        repetitions = reps, learningStep = 0,
    )

    fun toQueueCard() = QueueCard(id, noteId, deckId, cardType, state())

    fun withState(s: ComputedCardState) = copy(
        queue = s.queue, stability = s.stability, difficulty = s.difficulty, scheduledDays = s.scheduledDays,
        reps = s.reps, lapses = s.lapses, nextReviewAt = s.nextReviewAt, dueTimestamp = s.dueTimestamp,
        lastReviewedAt = s.lastReviewedAt, easeFactor = s.easeFactor,
    )
}

@Entity(tableName = "review_events", indices = [Index("cardId"), Index("synced"), Index(value = ["cardId", "reviewedAt"])])
data class ReviewEventEntity(
    @PrimaryKey val id: String,
    val cardId: String,
    val rating: Int,
    /** ISO string exactly as created (the FSRS replay parses it). */
    val reviewedAt: String,
    val timeSpentMs: Long?,
    val userAnswer: String?,
    val synced: Boolean,
)

/** A synced review the learner undid: DELETE /api/reviews/:id on the next sync. */
@Entity(tableName = "pending_deletions")
data class PendingDeletionEntity(@PrimaryKey val eventId: String)
