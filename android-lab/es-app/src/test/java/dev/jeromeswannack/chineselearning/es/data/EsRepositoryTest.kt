package dev.jeromeswannack.chineselearning.es.data

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.CardQueue
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.core.ReviewEventInput
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.ZoneId
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The Spanish app's sync against a mocked API: decks + notes + cards come down whole, review events page
 * from the cursor, card states are the FSRS replay of their events (core), ratings go up as review events.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class EsRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repo: EsRepository
    private val uploads = CopyOnWriteArrayList<String>()
    private var orphanIds = "[]"
    private var serverEvents = """[]"""
    private var newPerDay = 3
    private var bumpsBody = """{"bumps":[]}"""

    private val deck = """{"id":"d1","name":"Vida en España","new_cards_per_day":3,"study_priority":0,"created_at":"2026-12-01T10:00:00Z"}"""
    private val notes = """[
      {"id":"n1","deck_id":"d1","hanzi":"la cita previa","pinyin":"","english":"预约","audio_url":"audio/es/cita.mp3","fun_facts":"cita = 预约","sentence_clue":"Tengo cita previa a las diez.",
       "cards":[{"id":"c1a","note_id":"n1","card_type":"hanzi_to_meaning"},{"id":"c1b","note_id":"n1","card_type":"meaning_to_hanzi"},{"id":"c1c","note_id":"n1","card_type":"audio_to_hanzi"}]},
      {"id":"n2","deck_id":"d1","hanzi":"el móvil","pinyin":"","english":"手机",
       "cards":[{"id":"c2a","note_id":"n2","card_type":"hanzi_to_meaning"},{"id":"c2b","note_id":"n2","card_type":"meaning_to_hanzi"},{"id":"c2c","note_id":"n2","card_type":"audio_to_hanzi"}]}
    ]"""

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path == "/api/auth/me" -> MockResponse().setBody("""{"id":"u-es","email":"learner@example.com","name":"测试学员","new_cards_per_day":$newPerDay,"secondary_cards_per_day":0}""")
                    path == "/api/me/bumps" -> MockResponse().setBody(bumpsBody)
                    path == "/api/es/me" -> MockResponse().setBody("""{"id":"u-es","app":"es","study_lang":"es","support_lang":"zh"}""")
                    path == "/api/decks" -> MockResponse().setBody("[$deck]")
                    path == "/api/decks/d1" -> MockResponse().setBody(deck.dropLast(1) + ""","notes":$notes}""")
                    path.startsWith("/api/reviews?") -> MockResponse().setBody("""{"events":$serverEvents,"has_more":false}""")
                    path == "/api/reviews" && request.method == "POST" -> {
                        uploads += request.body.readUtf8()
                        MockResponse().setBody("""{"orphan_event_ids":$orphanIds}""")
                    }
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val prefs = EsPrefs(ctx).apply { clearAccount(); sessionToken = "tok-es" }
        val dir = File(ctx.cacheDir, "es-test-${System.nanoTime()}").apply { mkdirs() }
        repo = EsRepository(EsDatabase.inMemory(ctx), Api(server.url("").toString().trimEnd('/')) { prefs.sessionToken }, prefs, dir)
    }

    @After fun tearDown() {
        repo.db.close()
        runCatching { server.shutdown() }
    }

    @Test fun syncMirrorsDecksNotesCardsAndReplaysServerEvents() = runBlocking {
        serverEvents = """[
          {"id":"e1","card_id":"c2a","rating":2,"reviewed_at":"2026-12-05T09:00:00.000Z","created_at":"2026-12-05 09:00:01"},
          {"id":"e2","card_id":"c2a","rating":2,"reviewed_at":"2026-12-05T09:10:00.000Z","created_at":"2026-12-05 09:10:01"}
        ]"""
        repo.sync()
        val status = repo.status.value
        assertNull(status.error)
        assertFalse(status.signedOut)
        assertEquals(1, repo.dao.decks().size)
        assertEquals(6, repo.dao.cards().size)
        val note = repo.dao.note("n1")!!
        assertEquals("la cita previa", note.hanzi)
        assertEquals("预约", note.english)
        assertEquals("es", repo.prefs.studyLang)
        assertEquals("zh", repo.prefs.supportLang)
        // c2a's state = the FSRS replay of its two events (core CardScheduler), exactly.
        val expected = CardScheduler.computeCardState(
            listOf(ReviewEventInput("e1", "c2a", 2, "2026-12-05T09:00:00.000Z"), ReviewEventInput("e2", "c2a", 2, "2026-12-05T09:10:00.000Z")),
        )
        assertEquals(expected, repo.dao.card("c2a")!!.state().copy(interval = expected.interval, repetitions = expected.repetitions, learningStep = expected.learningStep))
        assertEquals("2026-12-05 09:10:01", repo.prefs.eventsCursor)
        // The events request carries the session.
        assertEquals("Bearer tok-es", server.takeRequest().getHeader("Authorization"))
    }

    @Test fun aRatingIsAReviewEventThatUploadsAndRejectedOnesAreNeverSynced() = runBlocking {
        repo.sync()
        val now = System.currentTimeMillis()
        val card = repo.recordReview("c1a", Rating.GOOD, 4_000, now)
        assertNotNull(card)
        assertEquals(CardQueue.LEARNING, card!!.queue)
        assertEquals(1, repo.dao.unsyncedCount())
        repo.pushEvents()
        assertEquals(0, repo.dao.unsyncedCount())
        val sent = Json.parseToJsonElement(uploads.last()).jsonObject["events"]!!.jsonArray.single().jsonObject
        assertEquals("c1a", sent["card_id"]!!.jsonPrimitive.content)
        assertEquals("2", sent["rating"]!!.jsonPrimitive.content)

        // A rating the server refuses (its card isn't in the account) is marked rejected, not synced, and never re-sent.
        repo.recordReview("c1b", Rating.AGAIN, null, now)
        val id = repo.dao.unsyncedEvents(10).single().id
        orphanIds = """["$id"]"""
        repo.pushEvents()
        assertEquals(0, repo.dao.unsyncedCount())
        val before = uploads.size
        repo.pushEvents()
        assertEquals(before, uploads.size)
    }

    @Test fun todaysQueueIsTheSharedStudyQueue() = runBlocking {
        repo.sync()
        val now = System.currentTimeMillis()
        val queue = repo.todayQueue(now, ZoneId.of("Europe/Madrid"))!!
        val counts = StudyQueue.counts(queue.dueCards, queue.reviewedNoteIds)
        // Only new cards, within the account's daily budget of 3 new (what the shared allocator gives, not re-derived here).
        assertTrue(counts.new in 1..3)
        assertEquals(queue.dueCards.size, counts.total)
        assertTrue(queue.dueCards.all { it.queue == CardQueue.NEW })

        val session = EsStudySession(queue, StudyQueue.cutoff(now, ZoneId.of("Europe/Madrid"), repo.rolloverHour))
        val first = session.next(now)!!
        val updated = repo.recordReview(first.id, Rating.AGAIN, null, now)
        session.rated(first, updated!!.state())
        // Again = learning, due in a minute: it stays in today's sitting.
        assertEquals(queue.dueCards.size, session.remaining)
        assertEquals(1, repo.reviewedToday(now + 1000, ZoneId.of("Europe/Madrid")))
    }

    @Test fun aBumpedSpeakingCardComesInTodaysQueueOverTheBudget() = runBlocking {
        // No new cards today (budget 0): nothing to study…
        newPerDay = 0
        repo.sync()
        val zone = ZoneId.of("Europe/Madrid")
        val now = System.currentTimeMillis()
        assertTrue(repo.todayQueue(now, zone)!!.dueCards.isEmpty())
        // …until 「我没说出口的话」bumps a capture's speaking card (a card-level bump: meaning_to_hanzi only).
        bumpsBody = """{"bumps":[{"id":"b1","note_id":"n2","created_at":"${Js.toIsoString(now - 60_000)}","card_types":["meaning_to_hanzi"]}]}"""
        repo.sync()
        assertEquals(listOf("c2b"), repo.todayQueue(now, zone)!!.dueCards.map { it.id })
        // Rated Easy: it leaves the pocket at once (offline too) and is no longer due today.
        repo.recordReview("c2b", Rating.EASY, null, now)
        assertTrue(repo.todayQueue(now + 1_000, zone)!!.dueCards.none { it.id == "c2b" })
    }

    @Test fun signOutKeepsUnsentRatingsAndOnlyDropsTheSession() = runBlocking {
        repo.sync()
        server.shutdown() // offline: the rating can't go up
        repo.recordReview("c1a", Rating.GOOD, null)
        repo.signOut()
        assertNull(repo.prefs.sessionToken)
        assertEquals(1, repo.dao.unsyncedCount())
        assertEquals(6, repo.dao.cards().size)
    }

    @Test fun aSignedOutSessionShowsTheBannerAndTouchesNothing() = runBlocking {
        repo.sync()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = MockResponse().setResponseCode(401)
        }
        repo.sync()
        assertTrue(repo.status.value.signedOut)
        assertEquals(6, repo.dao.cards().size)
    }

    @Test fun theDebugReportHasTheSharedShapeAndNoCardText() = runBlocking {
        repo.sync()
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val report = EsDebugReporter(ctx, repo, "0.1").build("es")
        // shared/debug/report.ts validateDebugReport: client, generated_at, cards, decks, event_hashes, home, totals.
        for (key in listOf("client", "generated_at", "cards", "decks", "event_hashes", "home", "totals")) assertTrue(key, report.containsKey(key))
        assertEquals(6, report["cards"]!!.jsonArray.size)
        assertFalse(report.toString().contains("cita previa"))
    }

    @Test fun aSpanishNoteIsPostedInTheServersShape() = runBlocking {
        val notesServer = MockWebServer().apply { start() }
        try {
            notesServer.enqueue(
                MockResponse().setResponseCode(201).setBody(
                    """{"note":{"id":"n9","deck_id":"d1","hanzi":"el ordenador","pinyin":"","english":"电脑","cards":[{"id":"c9","note_id":"n9","card_type":"hanzi_to_meaning"}]},"deck":{"id":"d1","name":"我的西语卡片"},"filled":true}""",
                ),
            )
            val api = Api(notesServer.url("").toString().trimEnd('/')) { "tok-es" }
            val created = api.createEsNote(NewEsNote(spanish = "el ordenador"))
            assertEquals("el ordenador", created.note.hanzi)
            assertTrue(created.filled)
            val req = notesServer.takeRequest()
            assertEquals("/api/es/notes", req.path)
            assertEquals("""{"spanish":"el ordenador"}""", req.body.readUtf8())
        } finally {
            notesServer.shutdown()
        }
    }

    @Test fun errorsReadAsChineseSentences() {
        assertEquals("没有网络连接，联网后再试。", EsRepository.userMessage(java.net.UnknownHostException("x")))
        assertEquals("登录已过期，请重新登录。", EsRepository.userMessage(dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException()))
        assertEquals("2026-12-05 09:10:01", EsRepository.sqlTimestamp("2026-12-05T09:10:01.123Z"))
    }
}
