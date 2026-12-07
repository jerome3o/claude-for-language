package dev.jeromeswannack.chineselearning.lab.data

import androidx.room.Room
import android.database.sqlite.SQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import dev.jeromeswannack.chineselearning.lab.data.platform.OutboxEntity
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import java.io.File
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The database holds UNSYNCED REVIEW EVENTS, so every schema change must be a real
 * migration that keeps them. This builds a v1 database from the exported schema
 * (schemas/…/1.json — exactly what v1 of the app created), fills it, opens it with the
 * current LabDatabase + LabMigrations.ALL (Room then validates every table against the
 * current entities and throws on any mismatch) and checks nothing was lost.
 * For a new version N: add a vNToLatest test built from N.json the same way.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class MigrationTest {
    private val name = "migration-test.db"
    private val context get() = ApplicationProvider.getApplicationContext<android.app.Application>()

    /** Creates the database exactly as schema [version] of the app did (tables, indices, Room's identity row). */
    private fun createFromExportedSchema(version: Int): SQLiteDatabase {
        val export = File("schemas/dev.jeromeswannack.chineselearning.lab.data.LabDatabase/$version.json")
        val schema = Json.parseToJsonElement(export.readText()).jsonObject.getValue("database").jsonObject
        val file = context.getDatabasePath(name).apply { parentFile?.mkdirs(); delete() }
        val db = SQLiteDatabase.openOrCreateDatabase(file, null)
        for (entity in schema.getValue("entities").jsonArray) {
            val t = entity.jsonObject
            val table = t.getValue("tableName").jsonPrimitive.content
            db.execSQL(t.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table))
            t["indices"]?.jsonArray?.forEach { db.execSQL(it.jsonObject.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table)) }
        }
        schema.getValue("setupQueries").jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
        db.version = version
        return db
    }

    @Test fun v1ToV2KeepsEventsCardsAndPendingDeletionsAndIndexesFirstReviews() {
        createFromExportedSchema(1).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt) VALUES ('d1', 'HSK 3', NULL, 3, 6, 5, '2026-09-01 10:00:00')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '打算', 'dǎsuàn', 'to plan', '2026-09-01 10:00:00')")
            db.execSQL(
                "INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, nextReviewAt, dueTimestamp, lastReviewedAt, easeFactor) " +
                    "VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 8.5, 4.2, 8, 3, 0, '2026-09-30T08:00:00.000Z', 1790000000000, '2026-09-22T08:00:00.000Z', 2.5)",
            )
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-09-20T08:00:00.000Z', 4200, NULL, 1)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e2', 'c1', 3, '2026-09-22T08:00:00.000Z', 3100, '打算', 0)")
            db.execSQL("INSERT INTO sentences (id, noteId, position, hanzi) VALUES ('s1', 'n1', 0, '我打算学中文。')")
            db.execSQL("INSERT INTO pending_deletions (eventId) VALUES ('e0')")
        }

        // Opening runs MIGRATION_1_2 and validates every table against the current entities.
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(listOf("e1", "e2"), dao.allEvents().map { it.id })
            assertEquals(1, dao.unsyncedCount())
            assertEquals("打算", dao.allEvents().last().userAnswer)
            val card = dao.cards().single()
            assertEquals(8.5, card.stability, 0.0)
            assertEquals(3, card.reps)
            assertEquals(listOf("e0"), dao.pendingDeletions().map { it.eventId })
            assertEquals(5, dao.decks().single().studyPriority)
            assertEquals(1, dao.noteCount())

            // The index for firstReviews exists and the query plan uses it (no temp B-tree for GROUP BY).
            val indexes = room.query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'review_events'", null).use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }
            assertTrue(indexes.toString(), "index_review_events_cardId_reviewedAt" in indexes)
            val plan = room.query("EXPLAIN QUERY PLAN SELECT cardId, MIN(reviewedAt) AS firstAt FROM review_events GROUP BY cardId", null).use { c -> buildList { while (c.moveToNext()) add(c.getString(3)) } }.joinToString(" | ")
            assertTrue(plan, plan.contains("index_review_events_cardId_reviewedAt") && !plan.contains("TEMP B-TREE"))
            assertEquals(listOf("c1" to "2026-09-20T08:00:00.000Z"), dao.firstReviews().map { it.cardId to it.firstAt })

            // The new tables work.
            val cache = JsonCache(room.platform(), Json)
            cache.put("nav/test", "nav", listOf("a", "b"))
            assertEquals(listOf("a", "b"), cache.get<List<String>>("nav/test"))
            room.platform().insertOutbox(OutboxEntity(id = "o1", kind = "flags", method = "POST", path = "/api/card-flags", bodyJson = "{}", filePath = null, fileField = null, fileName = null, fileMime = null, createdAt = 1))
            assertEquals(1, room.platform().pendingOutboxCount())
        }
        room.close()
    }

    /** v3 adds notes.longTerm ("Add to my long-term review"): existing notes follow their deck (null). */
    @Test fun v2ToV3AddsTheLongTermChoiceAndKeepsEverything() {
        createFromExportedSchema(2).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt) VALUES ('d1', 'Lesson 8', NULL, 0, 0, 1, '2026-09-30 10:00:00')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '刮风', 'guā fēng', 'windy', '2026-09-30 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 0, 0, 0, 0, 0, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-09-30T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO outbox (id, kind, method, path, bodyJson, createdAt, attempts, state) VALUES ('o1', 'card-flag', 'POST', '/api/card-flags', '{}', 1, 0, 'pending')")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(null, dao.notes(listOf("n1")).single().longTerm)
            assertEquals(emptyMap<String, Int>(), dao.noteLongTerm())
            dao.setNoteLongTerm("n1", 1)
            assertEquals(mapOf("n1" to 1), dao.noteLongTerm())
            assertEquals(1, room.platform().pendingOutboxCount())
        }
        room.close()
    }

    /** v4 adds notes.checkIssues (word checks): existing notes have none (null); unsynced events stay. */
    @Test fun v3ToV4AddsCheckIssuesAndKeepsEverything() {
        createFromExportedSchema(3).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt) VALUES ('d1', 'Lesson 9', NULL, 3, 6, 1, '2026-10-01 10:00:00')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt, longTerm) VALUES ('n1', 'd1', '一样', 'yī yàng', 'the same', '2026-10-01 10:00:00', 1)")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 0, 0, 0, 0, 0, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-01T08:00:00.000Z', 4200, NULL, 0)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            val note = dao.notes(listOf("n1")).single()
            assertEquals(null, note.checkIssues)
            assertEquals(1, note.longTerm)
            val issues = """[{"id":"i1","field":"pinyin","kind":"tone_change","current":"yī yàng","proposed":"yí yàng","reason":"r"}]"""
            dao.upsertNotes(listOf(note.copy(checkIssues = issues)))
            assertEquals(issues, dao.notes(listOf("n1")).single().checkIssues)
        }
        room.close()
    }

    /** v5 adds decks.folderId (folders, migration 0105): existing decks are Unfiled (null). */
    @Test fun v4ToV5AddsTheDeckFolderAndKeepsEverything() {
        createFromExportedSchema(4).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt) VALUES ('d1', 'HSK 2', NULL, 3, 6, 4, '2026-10-01 10:00:00')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt, longTerm) VALUES ('n1', 'd1', '文件夹', 'wénjiànjiā', 'folder', '2026-10-01 10:00:00', 1)")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 0, 0, 0, 0, 0, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-02T08:00:00.000Z', 4200, NULL, 0)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(mapOf("n1" to 1), dao.noteLongTerm())
            val deck = dao.decks().single()
            assertEquals(null, deck.folderId)
            assertEquals(4, deck.studyPriority)
            dao.setDeckFolder(listOf("d1"), "f-hsk")
            assertEquals("f-hsk", dao.decks().single().folderId)
            dao.unfileDecks("f-hsk")
            assertEquals(null, dao.decks().single().folderId)
        }
        room.close()
    }

    /** v6 adds study_bumps ("⚡ Study it today"): empty to start; unsynced events and outbox items stay. */
    @Test fun v5ToV6AddsStudyBumpsAndKeepsEverything() {
        createFromExportedSchema(5).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'HSK 3', NULL, 3, 6, 2, '2026-10-01 10:00:00', 'f1')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-10-01 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-03T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO outbox (id, kind, method, path, bodyJson, createdAt, attempts, state) VALUES ('o1', 'note-long-term', 'PUT', '/api/notes/n1/long-term', '{}', 1, 0, 'pending')")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals("f1", dao.decks().single().folderId)
            assertEquals(1, room.platform().pendingOutboxCount())
            assertEquals(emptyList<StudyBumpEntity>(), dao.studyBumps())
            dao.upsertStudyBumps(listOf(StudyBumpEntity("n1", "b1", "2026-10-04 09:00:00", "coach", "Minghui", pending = "add", outboxId = "o2")))
            assertEquals("Minghui", dao.studyBumps().single().bumpedByName)
            assertEquals(listOf(ReviewSpan("c1", "2026-10-03T08:00:00.000Z", "2026-10-03T08:00:00.000Z")), dao.reviewSpans(listOf("c1")))
            assertEquals(listOf("c1"), dao.cardsOfNotes(listOf("n1")).map { it.id })
        }
        room.close()
    }

    /** v7 adds notes.wordTags (AI word tags, migration 0120): existing notes have none (null); unsynced events stay. */
    @Test fun v6ToV7AddsWordTagsAndKeepsEverything() {
        createFromExportedSchema(6).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'HSK 4', NULL, 3, 6, 2, '2026-10-11 10:00:00', NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt, checkIssues) VALUES ('n1', 'd1', '告知', 'gàozhī', 'to inform', '2026-10-11 10:00:00', '[]')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-11T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO study_bumps (noteId, id, createdAt, source, bumpedByName, pending, outboxId) VALUES ('n1', 'b1', '2026-10-11 09:00:00', 'coach', NULL, NULL, NULL)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(1, dao.studyBumps().size)
            val note = dao.notes(listOf("n1")).single()
            assertEquals(null, note.wordTags)
            assertEquals("[]", note.checkIssues)
            val tags = """{"v":1,"transitivity":"transitive","register":"formal","confidence":"high"}"""
            dao.upsertNotes(listOf(note.copy(wordTags = tags)))
            assertEquals(tags, dao.notes(listOf("n1")).single().wordTags)
        }
        room.close()
    }
    /** v8 adds up_next ("Up next", migration 0121): empty to start; bumps and unsynced events stay. */
    @Test fun v7ToV8AddsUpNextAndKeepsEverything() {
        createFromExportedSchema(7).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'HSK 2', NULL, 3, 6, 2, '2026-10-12 10:00:00', NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-10-12 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-12T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO study_bumps (noteId, id, createdAt, source, bumpedByName, pending, outboxId) VALUES ('n1', 'b1', '2026-10-12 09:00:00', 'coach', NULL, NULL, NULL)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(1, dao.studyBumps().size)
            assertEquals(emptyList<UpNextEntity>(), dao.upNext())
            dao.upsertUpNext(listOf(UpNextEntity("n1", "u1", 1, "2026-10-12 09:00:00", "tutor", "Minghui"), UpNextEntity("n2", "u2", 0, "2026-10-12 09:00:00", "search")))
            assertEquals(listOf("n2", "n1"), dao.upNext().map { it.noteId })
            assertEquals("Minghui", dao.upNext().last().addedByName)
        }
        room.close()
    }

    /** v9 adds notes.imageKey / imageSource / imageStatus (pictures on cards, migration 0123): none to start; everything else stays. */
    @Test fun v8ToV9AddsNotePicturesAndKeepsEverything() {
        createFromExportedSchema(8).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'Fruit', NULL, 3, 6, 2, '2026-10-13 10:00:00', NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt, wordTags) VALUES ('n1', 'd1', '苹果', 'píngguǒ', 'apple', '2026-10-13 10:00:00', '{\"v\":1,\"confidence\":\"low\"}')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'meaning_to_hanzi', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-13T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO up_next (noteId, id, position, createdAt, source, addedByName) VALUES ('n1', 'u1', 0, '2026-10-13 09:00:00', 'search', NULL)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(1, dao.upNext().size)
            val note = dao.notes(listOf("n1")).single()
            assertEquals(null, note.imageKey)
            assertEquals("""{"v":1,"confidence":"low"}""", note.wordTags)
            dao.upsertNotes(listOf(note.copy(imageKey = "note-images/abc.png", imageSource = "generated", imageStatus = null)))
            val after = dao.notes(listOf("n1")).single()
            assertEquals("note-images/abc.png", after.imageKey)
            assertEquals("generated", after.imageSource)
        }
        room.close()
    }

    /** v10 adds study_bumps.cardTypes (card-level bumps, migration 0134): existing bumps stay whole-note; events stay. */
    @Test fun v9ToV10AddsBumpCardTypesAndKeepsEverything() {
        createFromExportedSchema(9).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'Fruit', NULL, 3, 6, 2, '2026-10-13 10:00:00', NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '苹果', 'píngguǒ', 'apple', '2026-10-13 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'meaning_to_hanzi', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-13T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO study_bumps (noteId, id, createdAt, source, bumpedByName, pending, outboxId) VALUES ('n1', 'b1', '2026-10-13 09:00:00', 'coach', NULL, NULL, NULL)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            val bump = dao.studyBumps().single()
            assertEquals(null, bump.cardTypes)
            dao.upsertStudyBumps(listOf(bump.copy(cardTypes = "[\"meaning_to_hanzi\"]")))
            assertEquals("[\"meaning_to_hanzi\"]", dao.studyBumps().single().cardTypes)
        }
        room.close()
    }

    /** v11 adds card_holds (Suspend & snooze, migration 0135): empty to start; unsynced events and the rest stay. */
    @Test fun v10ToV11AddsCardHoldsAndKeepsEverything() {
        createFromExportedSchema(10).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'HSK 2', NULL, 3, 6, 2, '2026-10-22 10:00:00', NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt, imageKey) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-10-22 10:00:00', 'note-images/x.png')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-22T08:00:00.000Z', 4200, NULL, 0)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals("note-images/x.png", dao.notes(listOf("n1")).single().imageKey)
            assertEquals(emptyList<CardHoldEntity>(), dao.cardHolds())
            dao.upsertCardHolds(listOf(CardHoldEntity("h1", "c1", "snooze", "2026-10-29", "2026-10-22T10:00:00.000Z", pending = "add", outboxId = "h1")))
            assertEquals("2026-10-29", dao.cardHolds().single().until)
            dao.deleteCardHolds(listOf("h1"))
            assertEquals(0, dao.cardHolds().size)
        }
        room.close()
    }

    /** v12 adds card_forgets ("Forget this card", migration 0136); first reviews start after a live forget. */
    @Test fun v11ToV12AddsCardForgetsAndKeepsEverything() {
        createFromExportedSchema(11).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'HSK 2', NULL, 3, 6, 2, '2026-10-22 10:00:00', NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt, imageKey) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-10-22 10:00:00', NULL)")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-20T08:00:00.000Z', 4200, NULL, 1)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e2', 'c1', 2, '2026-10-22T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO card_holds (id, cardId, kind, until, createdAt) VALUES ('h1', 'c1', 'suspend', NULL, '2026-10-22T10:00:00.000Z')")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(1, dao.cardHolds().size)
            assertEquals(emptyList<CardForgetEntity>(), dao.cardForgets())
            assertEquals("2026-10-20T08:00:00.000Z", dao.firstReviews().single().firstAt)
            dao.upsertCardForgets(listOf(CardForgetEntity("f1", "c1", "2026-10-21T00:00:00.000Z", pending = "add", outboxId = "f1")))
            // A forget: the first review that counts is the first one after it.
            assertEquals("2026-10-22T08:00:00.000Z", dao.firstReviews().single().firstAt)
            assertEquals(1, dao.liveForgetsForCards(listOf("c1")).size)
            dao.upsertCardForgets(listOf(CardForgetEntity("f1", "c1", "2026-10-21T00:00:00.000Z", pending = "undo")))
            assertEquals(0, dao.liveForgetsForCards(listOf("c1")).size)
            assertEquals("2026-10-20T08:00:00.000Z", dao.firstReviews().single().firstAt)
        }
        room.close()
    }

    /** v13 adds decks.sourceKey (source decks — "From readers", …): null on every old deck; nothing else changes. */
    @Test fun v12ToV13AddsTheDeckSourceKeyAndKeepsEverything() {
        createFromExportedSchema(12).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId) VALUES ('d1', 'From my readers', NULL, 3, 6, 2, '2026-10-22 10:00:00', 'f1')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-10-22 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-10-22T08:00:00.000Z', 4200, NULL, 0)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            val deck = dao.decks().single()
            assertEquals(null, deck.sourceKey)
            assertEquals("f1", deck.folderId)
            dao.upsertDecks(listOf(deck.copy(sourceKey = "readers")))
            assertEquals("readers", dao.decks().single().sourceKey)
        }
        room.close()
    }

    /**
     * v14 adds sentences.isCard (the card's own example sentence is one of the note's rows — core CardSentence,
     * server migration 0154): every old row is a set row; the card row arrives with the next sync and is told apart.
     */
    @Test fun v13ToV14MarksTheCardSentenceRowAndKeepsEverything() {
        createFromExportedSchema(13).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId, sourceKey) VALUES ('d1', 'HSK 2', NULL, 3, 6, 2, '2026-11-17 10:00:00', NULL, NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-11-17 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-11-17T08:00:00.000Z', 4200, NULL, 0)")
            db.execSQL("INSERT INTO sentences (id, noteId, position, hanzi, pinyin, translation, audioUrl, focus, focusNote) VALUES ('s1', 'n1', 0, '这是银行。', NULL, 'This is a bank.', NULL, 'core', NULL)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals(listOf(false), dao.sentencesFor("n1").map { it.isCard })
            dao.upsertSentences(listOf(SentenceEntity("n1-card", "n1", -1, "我去银行。", null, null, "generated/c.mp3", null, null, isCard = true)))
            assertEquals(listOf("n1-card" to true, "s1" to false), dao.sentencesFor("n1").sortedBy { it.position }.map { it.id to it.isCard })
            // Clearing the set keeps the card's own row (as on the server).
            dao.deleteSetOf("n1")
            assertEquals(listOf("n1-card"), dao.sentencesFor("n1").map { it.id })
        }
        room.close()
    }

    /** v15 adds notes.recordingRef / recordingAtMs / recordingTitle (✨ cards from a recording, server migration 0168). */
    @Test fun v14ToV15AddsTheRecordingAndKeepsEverything() {
        createFromExportedSchema(14).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt, folderId, sourceKey) VALUES ('d1', 'HSK 2', NULL, 3, 6, 2, '2026-11-17 10:00:00', NULL, NULL)")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank', '2026-11-17 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 2, 5, 5, 5, 2, 0, 1.3)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-11-17T08:00:00.000Z', 4200, NULL, 0)")
        }
        val room = Room.databaseBuilder(context, LabDatabase::class.java, name)
            .addMigrations(*LabMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            val note = dao.note("n1")!!
            assertEquals(null, note.recordingRef)
            dao.upsertNotes(listOf(note.copy(recordingRef = "video:abc", recordingAtMs = 754_000, recordingTitle = "小欢喜 第1集")))
            assertEquals(Triple("video:abc", 754_000L, "小欢喜 第1集"), dao.note("n1")!!.let { Triple(it.recordingRef, it.recordingAtMs, it.recordingTitle) })
        }
        room.close()
    }
}
