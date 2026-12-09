package dev.jeromeswannack.chineselearning.es.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.PendingDeletionEntity
import dev.jeromeswannack.chineselearning.lab.data.ReviewEventEntity

/*
 * The Spanish app's local mirror: the SAME entities as the Lab app's (:app-common data/MirrorEntities.kt —
 * decks, notes, cards, review events), in its own database file. A Spanish note uses the note columns as
 * docs/SPANISH_APP.md says: hanzi = the Spanish text, english = the meaning in Chinese, fun_facts = the
 * Chinese explanation, sentence_clue = a short Spanish sentence, pinyin = ''.
 */

data class CardPlacementRow(val id: String, val noteId: String, val deckId: String)

/** The columns of a review event the FSRS replay reads. */
data class ReplayRow(val id: String, val cardId: String, val rating: Int, val reviewedAt: String)

data class FirstReviewRow(val cardId: String, val firstAt: String)

/** A card's first and latest rating (the ⚡ pocket: a bumped card is done once rated after the bump). */
data class ReviewSpanRow(val cardId: String, val firstAt: String, val lastAt: String)

/**
 * A Spanish note's English gloss (server notes.english_gloss, migration 0176), shown small under the
 * Chinese meaning. The Spanish app's own table: the note entity is shared with the Lab app, which has
 * no use for it. Replaced whole with the notes on every sync.
 */
@Entity(tableName = "es_note_glosses")
data class EsNoteGlossEntity(@PrimaryKey val noteId: String, val english: String)

@Dao
interface EsDao {
    @Query("SELECT * FROM decks") suspend fun decks(): List<DeckEntity>
    @Upsert suspend fun upsertDecks(decks: List<DeckEntity>)
    @Query("DELETE FROM decks") suspend fun clearDecks()

    @Query("SELECT * FROM notes WHERE id = :id") suspend fun note(id: String): NoteEntity?
    @Query("SELECT * FROM notes WHERE id IN (:ids)") suspend fun notes(ids: List<String>): List<NoteEntity>
    @Query("SELECT * FROM notes") suspend fun allNotes(): List<NoteEntity>
    @Query("SELECT COUNT(*) FROM notes") suspend fun noteCount(): Int
    @Upsert suspend fun upsertNotes(notes: List<NoteEntity>)
    @Query("DELETE FROM notes") suspend fun clearNotes()

    @Query("SELECT * FROM cards") suspend fun cards(): List<CardEntity>
    @Query("SELECT * FROM cards WHERE id = :id") suspend fun card(id: String): CardEntity?
    @Query("SELECT id FROM cards") suspend fun cardIds(): List<String>
    @Query("SELECT * FROM cards WHERE id IN (:ids)") suspend fun cardsByIds(ids: List<String>): List<CardEntity>
    @Query("SELECT id, noteId, deckId FROM cards") suspend fun cardPlacements(): List<CardPlacementRow>
    @Query("UPDATE cards SET noteId = :noteId, deckId = :deckId WHERE id = :id") suspend fun placeCard(id: String, noteId: String, deckId: String)
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun insertCardsIfMissing(cards: List<CardEntity>)
    @Upsert suspend fun upsertCards(cards: List<CardEntity>)
    @Query("DELETE FROM cards WHERE id IN (:ids)") suspend fun deleteCards(ids: List<String>)

    @Query("SELECT * FROM review_events WHERE cardId = :cardId ORDER BY reviewedAt, id") suspend fun eventsForCard(cardId: String): List<ReviewEventEntity>
    @Query("SELECT id, cardId, rating, reviewedAt FROM review_events WHERE cardId IN (:cardIds) ORDER BY cardId, reviewedAt, id")
    suspend fun replayEventsForCards(cardIds: List<String>): List<ReplayRow>
    @Query("SELECT * FROM review_events WHERE synced = 0 ORDER BY reviewedAt LIMIT :limit") suspend fun unsyncedEvents(limit: Int): List<ReviewEventEntity>
    @Query("SELECT COUNT(*) FROM review_events WHERE synced = 0") suspend fun unsyncedCount(): Int
    @Query("SELECT COUNT(*) FROM review_events") suspend fun eventCount(): Int
    @Query("SELECT id FROM review_events WHERE id IN (:ids)") suspend fun existingEventIds(ids: List<String>): List<String>
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun insertEvents(events: List<ReviewEventEntity>)
    @Query("UPDATE review_events SET synced = 1 WHERE id IN (:ids)") suspend fun markSynced(ids: List<String>)
    /** Events the server refused (`orphan_event_ids`): `synced = -1`, never uploaded again (as the Lab and the web). */
    @Query("UPDATE review_events SET synced = -1 WHERE id IN (:ids)") suspend fun markRejected(ids: List<String>)
    @Query("SELECT cardId, MIN(reviewedAt) AS firstAt FROM review_events GROUP BY cardId") suspend fun firstReviews(): List<FirstReviewRow>
    @Query("SELECT COUNT(*) FROM review_events WHERE reviewedAt >= :sinceIso AND synced != -1") suspend fun reviewsSince(sinceIso: String): Int

    @Query("SELECT cardId, MIN(reviewedAt) AS firstAt, MAX(reviewedAt) AS lastAt FROM review_events WHERE cardId IN (:cardIds) AND synced != -1 GROUP BY cardId")
    suspend fun reviewSpans(cardIds: List<String>): List<ReviewSpanRow>
    @Query("SELECT id FROM cards WHERE noteId IN (:noteIds)") suspend fun cardIdsOfNotes(noteIds: List<String>): List<String>

    @Query("SELECT * FROM es_note_glosses WHERE noteId IN (:noteIds)") suspend fun glosses(noteIds: List<String>): List<EsNoteGlossEntity>
    @Upsert suspend fun upsertGlosses(glosses: List<EsNoteGlossEntity>)
    @Query("DELETE FROM es_note_glosses") suspend fun clearGlosses()
}

/*
 * Schema migrations. The database holds UNSYNCED REVIEW EVENTS, so a schema change is always a real
 * Migration (never destructive): bump `version`, add MIGRATION_N_N+1 here and to ALL, build once so Room
 * exports schemas/<N+1>.json (commit it), copy its CREATE statements into the migration and extend
 * EsMigrationTest.
 */
object EsMigrations {
    /** v2: es_note_glosses — the English gloss of a Spanish note (server migration 0176). */
    val MIGRATION_1_2 = object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS `es_note_glosses` (`noteId` TEXT NOT NULL, `english` TEXT NOT NULL, PRIMARY KEY(`noteId`))")
        }
    }

    val ALL = arrayOf(MIGRATION_1_2)
}

@Database(
    entities = [DeckEntity::class, NoteEntity::class, CardEntity::class, ReviewEventEntity::class, PendingDeletionEntity::class, EsNoteGlossEntity::class],
    version = 2,
    exportSchema = true,
)
abstract class EsDatabase : RoomDatabase() {
    abstract fun dao(): EsDao

    companion object {
        /** Never destructive: unsynced review events live here. A schema change = a Room migration. */
        fun open(context: Context): EsDatabase = Room.databaseBuilder(context, EsDatabase::class.java, "es.db").addMigrations(*EsMigrations.ALL).build()

        fun inMemory(context: Context): EsDatabase = Room.inMemoryDatabaseBuilder(context, EsDatabase::class.java).build()
    }
}
