package dev.jeromeswannack.chineselearning.es.data

import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The Spanish app's database holds UNSYNCED REVIEW EVENTS, so every schema change is a real migration that
 * keeps them. Builds a v1 database from the exported schema (schemas/…/1.json — what v1 of the app made),
 * fills it, opens it with the current EsDatabase + EsMigrations.ALL (Room validates every table against
 * the entities and throws on a mismatch) and checks nothing was lost. Same method as the Lab's MigrationTest.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class EsMigrationTest {
    private val name = "es-migration-test.db"
    private val context get() = ApplicationProvider.getApplicationContext<android.app.Application>()

    private fun createFromExportedSchema(version: Int): SQLiteDatabase {
        val export = File("schemas/dev.jeromeswannack.chineselearning.es.data.EsDatabase/$version.json")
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

    @Test fun v1ToV2KeepsUnsyncedRatingsAndAddsTheEnglishGlosses() {
        createFromExportedSchema(1).use { db ->
            db.execSQL("INSERT INTO decks (id, name, description, newCardsPerDay, secondaryCardsPerDay, studyPriority, createdAt) VALUES ('d1', '我的西语卡片', NULL, 3, 6, 0, '2026-12-01 10:00:00')")
            db.execSQL("INSERT INTO notes (id, deckId, hanzi, pinyin, english, createdAt) VALUES ('n1', 'd1', 'la cita previa', '', '预约', '2026-12-01 10:00:00')")
            db.execSQL("INSERT INTO cards (id, noteId, deckId, cardType, queue, stability, difficulty, scheduledDays, reps, lapses, easeFactor) VALUES ('c1', 'n1', 'd1', 'hanzi_to_meaning', 1, 0.4, 5.0, 0, 1, 0, 2.5)")
            db.execSQL("INSERT INTO review_events (id, cardId, rating, reviewedAt, timeSpentMs, userAnswer, synced) VALUES ('e1', 'c1', 2, '2026-12-08T20:00:00.000Z', 3000, NULL, 0)")
        }
        val room = Room.databaseBuilder(context, EsDatabase::class.java, name)
            .addMigrations(*EsMigrations.ALL)
            .allowMainThreadQueries()
            .build()
        runBlocking {
            val dao = room.dao()
            assertEquals(1, dao.unsyncedCount())
            assertEquals("la cita previa", dao.note("n1")!!.hanzi)
            dao.upsertGlosses(listOf(EsNoteGlossEntity("n1", "appointment")))
            assertEquals(listOf(EsNoteGlossEntity("n1", "appointment")), dao.glosses(listOf("n1")))
        }
        room.close()
    }
}
