package dev.jeromeswannack.chineselearning.es.ui.monologue

import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsZh
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.ApiResponse
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.nio.file.Files
import java.time.LocalDate

/**
 * 一分钟独白 + 我的常见错误 on the phone: the topics and the tags are the server's (shared/es/monologue.ts,
 * shared/es/errors.ts) with the same day rotation; her history merges the server's list with what still waits on the
 * phone; the trend and "听听进步" pick the right recordings; the outbox keeps a take until the server has it; an upload
 * sends every field, and answers are read as the screen needs them.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class MonologueRulesTest {
    private fun repoFile(path: String): File? =
        generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, path) }.firstOrNull { it.exists() }

    @Test fun theTopicsAndTheirRotationAreTheServers() {
        val ts = repoFile("shared/es/monologue.ts")?.readText() ?: return
        val ids = Regex("""\{ id: '([a-z_]+)', emoji: '[^']+', zh: '([^']+)', es: '([^']+)', level: '(A2|B1)' \}""").findAll(ts)
            .map { listOf(it.groupValues[1], it.groupValues[2], it.groupValues[3], it.groupValues[4]) }.toList()
        assertEquals(ids, MonologueZh.TOPICS.map { listOf(it.id, it.zh, it.es, it.level) })
        assertTrue(ts.contains("ES_MONOLOGUE_MAX_MS = 75_000;"))
        assertEquals(75_000L, MonologueZh.MAX_MS)
        assertTrue(ts.contains("ES_MONOLOGUE_MIN_MS = 5_000;"))
        // esMonologueTopicFor: days since 1970-01-01 (+ skips) mod the list.
        val day = "2026-12-09"
        assertEquals(MonologueZh.TOPICS[(LocalDate.parse(day).toEpochDay() % MonologueZh.TOPICS.size).toInt()], MonologueZh.topicFor(day))
        assertEquals(MonologueZh.topicFor("2026-12-10"), MonologueZh.topicFor(day, 1))
        assertEquals(MonologueZh.topicFor(day), MonologueZh.topicFor(day, MonologueZh.TOPICS.size))
    }

    @Test fun theErrorTagsAreTheServers() {
        val ts = repoFile("shared/es/errors.ts")?.readText() ?: return
        val tags = Regex("""ES_ERROR_TAGS = \[([^\]]+)\]""").find(ts)!!.groupValues[1].split(",").map { it.trim().trim('\'') }
        assertEquals(tags, ErrorsZh.TYPES.map { it.tag })
        for (t in ErrorsZh.TYPES) {
            assertTrue(t.tag, ts.contains("title_zh: '${t.title}'"))
            assertTrue(t.tag, ts.contains("desc_zh: '${t.desc}'"))
        }
        assertTrue(ts.contains("ES_FOCUS_REVIEW_MAX = ${dev.jeromeswannack.chineselearning.es.ui.errors.FOCUS_REVIEW_MAX};"))
    }

    private fun dto(id: String, at: String, wpm: Int?, status: String = "ready") =
        MonologueDto(id, topic_id = "weekend", study_day = at.take(10), recorded_at = at, duration_ms = 60_000, status = status, fluency = FluencyDto(words = 80, wpm = wpm, pauses = 3))

    @Test fun historyTrendAndAWeekAgo() {
        val server = listOf(dto("m3", "2026-12-09T19:00:00.000Z", 96), dto("m2", "2026-12-04T19:00:00.000Z", 88), dto("m1", "2026-12-01T19:00:00.000Z", 71), dto("mf", "2026-12-08T19:00:00.000Z", null, "failed"))
        val local = listOf(
            LocalMonologue("w1", "plato", "2026-12-09", "2026-12-09T21:00:00Z", 40_000),
            // Uploaded already: the server's row is shown, never twice.
            LocalMonologue("m3", "weekend", "2026-12-09", "2026-12-09T19:00:00Z", 60_000, uploaded = true),
        )
        val h = MonologueRules.history(server, local)
        assertEquals(listOf("w1", "m3", "mf", "m2", "m1"), h.map { it.id })
        assertEquals("local", h[0].status)
        // Oldest first, analysed ones only.
        assertEquals(listOf(71, 88, 96), MonologueRules.trend(h))
        val (past, now) = MonologueRules.weekPair(h)!!
        assertEquals("m1" to "m3", past.id to now.id)
        assertEquals("比一周前每分钟多说 25 个词 🎉", MonologueZh.compareLine(71, 96))
        assertNull(MonologueRules.weekPair(h.filter { it.id != "m1" }))
        // Offline (no server list): what is on the phone.
        assertEquals(listOf("w1", "m3"), MonologueRules.history(null, local).map { it.id })
        assertTrue(MonologueRules.tooShort(4_999))
        assertFalse(MonologueRules.tooShort(5_000))
    }

    @Test fun onlyAnAnswerCarryingTheMonologueTakesATakeOutOfTheOutbox() {
        fun stored(code: Int, body: String) = MonologueWire.storedOnServer(MonologueWire.outcome(ApiResponse(code, body)))
        // The cost guard's 429, the es router's bodiless 500, a 502 without a body: the server kept nothing.
        assertFalse(stored(429, """{"error":"Daily AI budget reached"}"""))
        assertFalse(stored(500, """{"error":"Something went wrong — please try again.","code":"es_error"}"""))
        assertFalse(stored(502, ""))
        assertFalse(stored(415, """{"error":"Unsupported audio type"}"""))
        // The route's own failure carries the monologue: kept on the server, 重试 there.
        assertTrue(stored(503, """{"error":"没能生成反馈，请点「重试」。","retryable":true,"monologue":{"id":"x","status":"failed"}}"""))
        assertTrue(stored(202, """{"monologue":{"id":"x","status":"pending"}}"""))
        assertTrue(stored(201, """{"monologue":{"id":"x","status":"ready"}}"""))
    }

    @Test fun theOutboxKeepsATakeUntilTheServerHasIt() {
        val dir = Files.createTempDirectory("mono").toFile()
        val store = MonologueStore(dir)
        val take = File(dir, "take.wav").apply { writeBytes(ByteArray(100) { 1 }) }
        store.add(LocalMonologue("id-1", "weekend", "2026-12-09", "2026-12-09T19:00:00Z", 30_000, transcript = "Hola"), take)
        assertFalse(take.exists())
        assertEquals(100L, store.fileOf("id-1").length())
        assertEquals(listOf("id-1"), MonologueStore(dir).pending().map { it.id })
        store.update("id-1") { it.copy(uploaded = true) }
        assertTrue(MonologueStore(dir).pending().isEmpty())
        // Still on the phone for ▶ (the newest are kept).
        assertTrue(store.fileOf("id-1").exists())
        store.remove("id-1")
        assertTrue(store.all().isEmpty())
        assertFalse(store.fileOf("id-1").exists())
    }

    @Test fun anUploadSendsEveryFieldAndAnswersAreReadAsTheScreenNeeds() = runBlocking {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"monologue":{"id":"id-1","topic_id":"weekend","status":"ready","fluency":{"words":80,"wpm":92,"fillers":2,"pauses":3,"longest_pause_ms":1800,"duration_ms":61000,"speech_ms":52000},"feedback":{"overall":"很好","corrections":[{"said":"soy cansada","better":"Estoy cansada","meaning":"我很累","why":"状态用 estar。","tag":"ser_estar"}]},"added":[]}}"""))
        server.start()
        val api = Api(server.url("").toString().trimEnd('/')) { "tok-es" }
        val file = Files.createTempFile("m", ".wav").toFile().apply { writeBytes(ByteArray(64)) }
        val out = ApiMonologueBackend(api).upload(LocalMonologue("id-1", "weekend", "2026-12-09", "2026-12-09T19:00:00Z", 61_000, transcript = "Estoy muy bien", unsure = listOf("muy")), file)
        val ready = out as MonologueOutcome.Ready
        assertEquals(92, ready.monologue.fluency?.wpm)
        assertEquals("ser_estar", ready.monologue.feedback!!.corrections[0].tag)
        val req = server.takeRequest()
        val body = req.body.readUtf8()
        assertEquals("/api/es/monologue", req.path)
        for (f in listOf("name=\"id\"", "id-1", "name=\"topic_id\"", "name=\"study_day\"", "2026-12-09", "name=\"duration_ms\"", "61000", "name=\"transcript\"", "Estoy muy bien", "name=\"unsure\"", "[\"muy\"]", "name=\"audio\"")) {
            assertTrue(f, body.contains(f))
        }
        server.shutdown()

        assertTrue(MonologueWire.outcome(ApiResponse(202, """{"monologue":{"id":"x","status":"pending"}}""")) is MonologueOutcome.Busy)
        val failed = MonologueWire.outcome(ApiResponse(503, """{"error":"没能生成反馈，请点「重试」。","retryable":true,"monologue":{"id":"x","status":"failed"}}""")) as MonologueOutcome.Failed
        assertEquals("没能生成反馈，请点「重试」。", failed.message)
        assertTrue(failed.retryable)
        assertNotNull(MonologueWire.outcome(ApiResponse(415, """{"error":"Unsupported audio type"}""")) as? MonologueOutcome.Refused)
    }
}
