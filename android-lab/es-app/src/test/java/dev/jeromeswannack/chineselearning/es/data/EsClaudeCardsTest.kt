package dev.jeromeswannack.chineselearning.es.data

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.es.ui.studyCardUi
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.ZoneId
import kotlin.random.Random

/**
 * What her own Claude does through the MCP server's Spanish connector reaches the app (docs/SPANISH_APP.md
 * "Her Claude"): a card's English gloss comes down with the notes and shows under the Chinese meaning, and
 * "⚡ first today" (es_study_today → GET /api/me/bumps) puts those cards at the front of today's session —
 * the whole note for review (even past the daily budget), only the 中文 → 西语 card for speaking.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class EsClaudeCardsTest {
    private lateinit var server: MockWebServer
    private lateinit var repo: EsRepository
    private var bumps: String? = "[]"
    private val zone = ZoneId.of("Europe/Madrid")

    private val deck = """{"id":"d1","name":"我的西语卡片","new_cards_per_day":3,"study_priority":0,"created_at":"2026-12-01T10:00:00Z"}"""

    /** Four new notes (12 new cards) — more than the daily budget of 3 new words. */
    private fun note(id: String, spanish: String, meaning: String, english: String?) =
        """{"id":"$id","deck_id":"d1","hanzi":"$spanish","pinyin":"","english":"$meaning"${english?.let { ""","english_gloss":"$it"""" } ?: ""},
           "cards":[{"id":"${id}a","note_id":"$id","card_type":"hanzi_to_meaning"},{"id":"${id}b","note_id":"$id","card_type":"meaning_to_hanzi"},{"id":"${id}c","note_id":"$id","card_type":"audio_to_hanzi"}]}"""

    private val notes = listOf(
        note("n1", "la cita previa", "预约", "appointment"),
        note("n2", "el móvil", "手机", null),
        note("n3", "empadronarse", "登记户籍", "to register at the town hall"),
        note("n4", "el abono", "交通月票", "travel pass"),
    ).joinToString(",", "[", "]")

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path == "/api/auth/me" -> MockResponse().setBody("""{"id":"u-es","email":"learner@example.com","name":"测试学员","new_cards_per_day":3,"secondary_cards_per_day":6}""")
                    path == "/api/es/me" -> MockResponse().setBody("""{"id":"u-es","app":"es","study_lang":"es","support_lang":"zh"}""")
                    path == "/api/decks" -> MockResponse().setBody("[$deck]")
                    path == "/api/decks/d1" -> MockResponse().setBody(deck.dropLast(1) + ""","notes":$notes}""")
                    path.startsWith("/api/reviews?") -> MockResponse().setBody("""{"events":[],"has_more":false}""")
                    path == "/api/me/bumps" -> bumps?.let { MockResponse().setBody("""{"bumps":$it}""") } ?: MockResponse().setResponseCode(404)
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val prefs = EsPrefs(ctx).apply { clearAccount(); sessionToken = "tok-es" }
        val dir = File(ctx.cacheDir, "es-claude-${System.nanoTime()}").apply { mkdirs() }
        repo = EsRepository(EsDatabase.inMemory(ctx), Api(server.url("").toString().trimEnd('/')) { prefs.sessionToken }, prefs, dir)
    }

    @After fun tearDown() {
        repo.db.close()
        runCatching { server.shutdown() }
    }

    private fun bump(noteId: String, cardTypes: String? = null) =
        """{"id":"b-$noteId","note_id":"$noteId","created_at":"2026-12-01 08:00:00","source":"mcp","card_types":${cardTypes ?: "null"},"hanzi":"x","english":"y","deck_id":"d1","deck_name":"我的西语卡片"}"""

    /** A Random whose every draw is 0: the session takes a ⚡ card whenever one is on offer. */
    private val alwaysFirst = object : Random() { override fun nextBits(bitCount: Int) = 0 }

    @Test fun theEnglishGlossComesDownWithTheNotesAndShowsUnderTheMeaning() = runBlocking {
        repo.sync()
        assertNull(repo.status.value.error)
        assertEquals(mapOf("n1" to "appointment", "n3" to "to register at the town hall", "n4" to "travel pass"), repo.englishGlosses(listOf("n1", "n2", "n3", "n4")))
        val queue = repo.todayQueue(System.currentTimeMillis(), zone)!!
        val card = queue.dueCards.first { it.noteId == "n1" }
        assertEquals("appointment", studyCardUi(card, repo.dao.note("n1"), repo.englishGlosses(listOf("n1"))["n1"]).english)
        assertNull(studyCardUi(queue.dueCards.first(), null).english)
        // Synced again: replaced, not duplicated.
        repo.sync()
        assertEquals(3, repo.englishGlosses(listOf("n1", "n2", "n3", "n4")).size)
    }

    @Test fun reviewFirstTodayPutsTheWholeNoteFirstEvenPastTheBudget() = runBlocking {
        bumps = "[${bump("n4")}]"
        repo.sync()
        val now = System.currentTimeMillis()
        val queue = repo.todayQueue(now, zone)!!
        assertEquals(listOf("n4"), queue.bumpedNoteIds)
        assertEquals(setOf("n4a", "n4b", "n4c"), queue.bumped.map { it.id }.toSet())
        // The pocket is over the daily budget: the budget's 3 new words are still all there.
        assertTrue(queue.dueCards.map { it.id }.containsAll(listOf("n4a", "n4b", "n4c")))
        val counts = StudyQueue.counts(queue.dueCards, queue.reviewedNoteIds)
        assertTrue(counts.total > 3)

        // The session shows the ⚡ cards first.
        val session = EsStudySession(queue, StudyQueue.cutoff(now, zone, repo.rolloverHour), alwaysFirst)
        assertEquals("n4", session.next(now)!!.noteId)
    }

    @Test fun speakingFirstTodayIsOnlyTheChineseToSpanishCard() = runBlocking {
        bumps = "[${bump("n2", """["meaning_to_hanzi"]""")}]"
        repo.sync()
        val now = System.currentTimeMillis()
        val queue = repo.todayQueue(now, zone)!!
        assertEquals(listOf("n2b"), queue.bumped.map { it.id })
        assertEquals(CardTypes.MEANING_TO_HANZI, queue.bumped.single().cardType)
        val first = EsStudySession(queue, StudyQueue.cutoff(now, zone, repo.rolloverHour), alwaysFirst).next(now)!!
        assertEquals("n2b", first.id)

        // Once she has studied it (a rating after the bump), it is no longer first.
        repo.recordReview("n2b", 2, 3_000, now)
        assertTrue(repo.todayQueue(now + 1_000, zone)!!.bumped.isEmpty())
    }

    @Test fun firstTodayWorksOfflineAndAServerWithoutItNeverFailsTheSync() = runBlocking {
        bumps = "[${bump("n3")}]"
        repo.sync()
        bumps = null // an older server: 404 on /api/me/bumps
        repo.sync()
        assertNull(repo.status.value.error)
        server.shutdown() // offline: the stored list still decides
        assertEquals(listOf("n3"), repo.todayQueue(System.currentTimeMillis(), zone)!!.bumpedNoteIds)
    }
}
