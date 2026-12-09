package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.core.analytics.AnalyticsEvents
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

/** The Spanish app's usage events: catalogue `es.*` lines, the privacy filter, platform es-android, offline queue. */
class EsAnalyticsTest {
    private val dir = Files.createTempDirectory("es-analytics").toFile()

    @Test fun theCatalogueHasTheSpanishAppAndItsEvents() {
        assertTrue("es-android" in AnalyticsEvents.PLATFORMS)
        for (e in listOf("es.sign_in", "es.study_start", "es.card_rated", "es.study_end", "es.audio_play", "es.debug_report", "es.sign_out")) {
            assertTrue(e, AnalyticsEvents.isClientEvent(e))
        }
        assertFalse(AnalyticsEvents.isClientEvent("es.note_created")) // the server's
    }

    @Test fun onlyKnownClientEventsWithCleanPropsAreQueuedThenUploaded() = runBlocking {
        val a = EsAnalytics(dir, "0.3") { true }
        a.track("es.card_rated", mapOf("rating" to 2, "card_type" to "hanzi_to_meaning", "time_ms" to 4200, "answer" to "la cita previa"))
        a.track("es.note_created", mapOf("filled" to true)) // server event: refused
        a.track("not.an_event")
        val q = a.queued()
        assertEquals(1, q.size)
        val row = q.single()
        assertEquals("es-android", row["platform"]!!.jsonPrimitive.content)
        assertEquals("0.3", row["app_version"]!!.jsonPrimitive.content)
        val props = row["props"]!!.jsonObject
        assertEquals(setOf("rating", "card_type", "time_ms"), props.keys) // "answer" is not a prop of the event

        val server = MockWebServer().apply { start() }
        try {
            server.enqueue(MockResponse().setBody("""{"accepted":1,"stored":1,"rejected":0}"""))
            a.flush(Api(server.url("").toString().trimEnd('/')) { "tok" })
            val req = server.takeRequest()
            assertEquals("/api/me/usage-events", req.path)
            val sent = Json.parseToJsonElement(req.body.readUtf8()).jsonObject["events"]!!.jsonArray
            assertEquals("es.card_rated", sent.single().jsonObject["event"]!!.jsonPrimitive.content)
            assertTrue(a.queued().isEmpty())
        } finally {
            server.shutdown()
        }
    }

    @Test fun nothingIsRecordedWhenTheAccountDoesNotShareUsageData() {
        val a = EsAnalytics(dir, "0.3") { false }
        a.track("es.sign_in", mapOf("outcome" to "ok"))
        assertTrue(a.queued().isEmpty())
    }
}
