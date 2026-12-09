package dev.jeromeswannack.chineselearning.es.data.captures

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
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
import java.util.concurrent.CopyOnWriteArrayList

/**
 * 「我没说出口的话」offline-first: a capture is kept on the phone at once, uploaded by sync (typed as JSON, a recording
 * made offline as multipart), the list comes down; a refusal stays with its reason, a busy server / no network keeps it
 * waiting; ✓ 用上了 and deletions go up later too; the file survives a restart.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class CaptureStoreTest {
    private lateinit var server: MockWebServer
    private lateinit var api: Api
    private lateinit var dir: File
    private val requests = CopyOnWriteArrayList<Pair<String, String>>()
    /** What the server holds (its list answer). */
    private val serverRows = linkedMapOf<String, String>()
    private var postStatus = 201
    private var usedBody = ""

    private fun row(id: String, text: String, status: String = "pending", spanish: String? = null, usedAt: String? = null) =
        """{"id":"$id","text":"$text","source":"typed","captured_at":"2026-12-09T10:00:00.000Z","status":"$status","spanish":${spanish?.let { "\"$it\"" } ?: "null"},"audio_url":null,"used_at":${usedAt?.let { "\"$it\"" } ?: "null"}}"""

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                val body = request.body.readUtf8()
                requests += "${request.method} $path" to body
                return when {
                    path == "/api/es/captures" && request.method == "GET" -> MockResponse().setBody("""{"captures":[${serverRows.values.joinToString(",")}],"used":[$usedBody]}""")
                    path == "/api/es/captures" && request.method == "POST" -> {
                        if (postStatus !in 200..299) return MockResponse().setResponseCode(postStatus).setBody("""{"error":"太长了：最多 300 个字。"}""")
                        val spoken = request.getHeader("Content-Type").orEmpty().startsWith("multipart/")
                        val id = if (spoken) Regex("name=\"id\"(?:\\r\\n[^\\r\\n]+)*\\r\\n\\r\\n([^\\r\\n]+)").find(body)!!.groupValues[1].trim()
                        else Json.parseToJsonElement(body).jsonObject["id"]!!.jsonPrimitive.content
                        val text = if (spoken) "我想说我对青霉素过敏" else Json.parseToJsonElement(body).jsonObject["text"]!!.jsonPrimitive.content
                        serverRows[id] = row(id, text)
                        MockResponse().setResponseCode(201).setBody("""{"capture":${serverRows[id]}}""")
                    }
                    path.endsWith("/used") && request.method == "PUT" -> {
                        val id = path.removePrefix("/api/es/captures/").removeSuffix("/used")
                        val used = Json.parseToJsonElement(body).jsonObject["used_at"]?.jsonPrimitive?.content?.takeIf { it != "null" }
                        serverRows[id] = row(id, "x", "ready", "Vale.", used)
                        MockResponse().setBody("""{"capture":${serverRows[id]}}""")
                    }
                    request.method == "DELETE" -> {
                        serverRows.remove(path.removePrefix("/api/es/captures/"))
                        MockResponse().setBody("""{"deleted":true}""")
                    }
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        api = Api(server.url("").toString().trimEnd('/')) { "tok-es" }
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        dir = File(ctx.cacheDir, "captures-test-${System.nanoTime()}").apply { mkdirs() }
    }

    @After fun tearDown() {
        runCatching { server.shutdown() }
    }

    @Test fun savedOfflineThenUploadedAndListed() = runBlocking {
        val store = CaptureStore(dir)
        val p = store.add("  想跟药剂师说   我对青霉素过敏 ", "typed")
        // On the phone at once, before any network.
        val local = store.all().single()
        assertTrue(local.local)
        assertEquals("想跟药剂师说 我对青霉素过敏", local.text)
        assertEquals(1, CaptureRules.waiting(store.all()))
        assertEquals(1, store.waitingUploads())

        val r = store.sync(api)
        assertEquals(1, r.uploaded)
        assertTrue(r.refreshed)
        assertNull(r.stoppedBy)
        val up = Json.parseToJsonElement(requests.first { it.first == "POST /api/es/captures" }.second).jsonObject
        assertEquals(p.id, up["id"]!!.jsonPrimitive.content)
        assertEquals("typed", up["source"]!!.jsonPrimitive.content)
        val listed = store.all().single()
        assertFalse(listed.local)
        assertEquals(Capture.STATUS_PENDING, listed.status)
        assertEquals(0, store.waitingUploads())

        // A restart reads the same state back.
        assertEquals(store.state.value, CaptureStore(dir).state.value)
    }

    @Test fun noNetworkKeepsItWaiting_aBusyServerToo() = runBlocking {
        val store = CaptureStore(dir)
        store.add("我想说我迟到了", "typed")
        server.shutdown()
        val offline = store.sync(api)
        assertEquals(0, offline.uploaded)
        assertNotNull(offline.stoppedBy)
        assertTrue(store.all().single().local)
        assertNull(store.all().single().problem)
    }

    @Test fun aRefusalStaysWithItsReason() = runBlocking {
        val store = CaptureStore(dir)
        store.add("长".repeat(10), "typed")
        postStatus = 400
        store.sync(api)
        val c = store.all().single()
        assertTrue(c.local)
        assertEquals("太长了：最多 300 个字。", c.problem)
        // It is not retried by later syncs (nothing would change); deleting it removes it for good.
        postStatus = 201
        store.sync(api)
        assertEquals(1, requests.count { it.first == "POST /api/es/captures" })
        store.delete(c.id)
        assertTrue(store.all().isEmpty())
    }

    @Test fun aRecordingMadeOfflineGoesUpAsMultipartAndIsDeletedAfterwards() = runBlocking {
        val store = CaptureStore(dir)
        val audio = File(store.audioDir, "capture-test.m4a").apply { writeBytes(ByteArray(32) { 1 }) }
        store.add("", "spoken", audio = audio)
        assertTrue(store.all().single().awaitingTranscript)
        store.sync(api)
        assertEquals("我想说我对青霉素过敏", store.all().single().text)
        assertFalse(audio.exists())
    }

    @Test fun usedAndDeletedGoUpLater() = runBlocking {
        serverRows["c1"] = row("c1", "我想说可以刷卡吗", "ready", "¿Puedo pagar con tarjeta?")
        serverRows["c2"] = row("c2", "我想说我在排队", "ready", "Estoy en la cola.")
        val store = CaptureStore(dir)
        store.sync(api)
        server.shutdown()
        store.markUsed("c1", true, nowMs = 1_765_300_000_000)
        store.delete("c2")
        // Offline: shown at once.
        assertTrue(store.all().first { it.id == "c1" }.used)
        assertTrue(store.all().none { it.id == "c2" })
        assertEquals(2, store.waitingUploads())
        // Back online: both go up; the list agrees.
        val again = MockWebServer().apply { dispatcher = server.dispatcher; start() }
        try {
            val r = store.sync(Api(again.url("").toString().trimEnd('/')) { "tok-es" })
            assertTrue(r.refreshed)
            assertEquals(0, store.waitingUploads())
            assertTrue(store.all().single { it.id == "c1" }.used)
            assertTrue(store.all().none { it.id == "c2" })
        } finally {
            again.shutdown()
        }
    }

    @Test fun aLostRecordingIsRefusedAndNeverBlocksTheRest() = runBlocking {
        val store = CaptureStore(dir)
        val gone = File(store.audioDir, "gone.m4a")
        store.add("", "spoken", audio = gone, nowMs = 1_765_300_000_000)
        store.add("我想说我在排队", "typed", nowMs = 1_765_300_100_000)
        val r = store.sync(api)
        assertEquals(1, r.uploaded)
        val lost = store.all().single { it.local }
        assertEquals(CaptureStore.AUDIO_GONE, lost.problem)
        // Refused ones wait for her: not counted as waiting, not uploaded in the background, but in the sign-out warning.
        assertEquals(0, CaptureRules.waiting(store.all().filter { it.local }))
        assertEquals(0, store.waitingUploads())
        assertEquals(1, store.notUploaded())
    }

    @Test fun aStuckPendingOneIsMarkedAndEveryTickCountsUncapped() = runBlocking {
        serverRows["s1"] = row("s1", "我想说门坏了").replace("\"used_at\":null", "\"used_at\":null,\"updated_at\":\"2026-12-09 09:00:00\"")
        usedBody = (1..305).joinToString(",") { "{\"id\":\"u$it\",\"used_at\":\"2026-11-01T10:00:00.000Z\"}" }
        val store = CaptureStore(dir)
        store.sync(api)
        val s1 = CaptureStore.mergedCaptures(store.state.value, nowMs = java.time.Instant.parse("2026-12-09T09:11:00Z").toEpochMilli()).single()
        assertTrue(s1.stuck)
        assertEquals(0, CaptureRules.waiting(listOf(s1)))
        assertEquals(305, CaptureRules.usedCount(store.usedTimes()))
        // A tick not uploaded yet counts at once; taking one back removes it.
        store.markUsed("s1", true)
        store.markUsed("u1", false)
        assertEquals(305, CaptureRules.usedCount(store.usedTimes()))
    }

    @Test fun clearForgetsEverything() = runBlocking {
        val store = CaptureStore(dir)
        store.add("我想说谢谢", "typed")
        File(store.audioDir, "x.m4a").writeText("x")
        store.clear()
        assertTrue(store.all().isEmpty())
        assertTrue(store.audioDir.listFiles().isNullOrEmpty())
        assertTrue(CaptureStore(dir).all().isEmpty())
    }
}
