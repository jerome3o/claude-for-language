package dev.jeromeswannack.chineselearning.lab.ui.admin

import android.os.Looper
import dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.TtsJson
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** /admin/audio's ViewModel against a fake API: live validation gates Save, the draft goes up whole, server problems, samples, the paid backlog actions. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class AdminAudioViewModelTest {
    private lateinit var server: MockWebServer
    private lateinit var api: Api
    private val requests = CopyOnWriteArrayList<Pair<String, String>>()
    private val routes = HashMap<String, (String) -> MockResponse>()
    private val tracked = CopyOnWriteArrayList<Pair<String, Map<String, Any?>>>()
    private val played = CopyOnWriteArrayList<String>()

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val key = "${request.method} ${request.path}"
                val body = request.body.readUtf8()
                requests += key to body
                return routes[key]?.invoke(body) ?: MockResponse().setResponseCode(404).setBody("""{"error":"no route $key"}""")
            }
        }
        server.start()
        api = Api(server.url("").toString().removeSuffix("/")) { "t" }
    }

    @After fun tearDown() = server.shutdown()

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    private fun await(what: String, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + 5_000
        while (!cond()) {
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(50))
            if (System.currentTimeMillis() > end) throw AssertionError("timed out waiting for $what; requests=${requests.map { it.first }}")
            Thread.sleep(10)
        }
    }

    private fun view(c: TtsSettings.Config = TtsSettings.DEFAULT) =
        """{"settings":${TtsJson.encode(c)},"providers":[{"id":"minimax","configured":true},{"id":"azure","configured":false,"missing":["AZURE_SPEECH_KEY"]},{"id":"google","configured":true}],"effective":{"stored_order":["minimax"],"live_order":["minimax","google"]},"updated_at":"2026-12-10T10:00:00Z"}"""

    private fun vm(): AdminAudioViewModel {
        routes["GET /api/admin/audio/settings"] = { json(view()) }
        routes["GET /api/admin/audio/backfill"] = { json("""{"backlog":12,"kinds":{"word":{"missing":10,"waiting_retry":2}},"eta_minutes":3}""") }
        val vm = AdminAudioViewModel(AdminDeps(api, track = { e, p -> tracked += e to p }), SamplePlayer { key, _, _ -> played += key })
        await("load") { vm.ui.value.draft != null && vm.ui.value.backlog != null }
        return vm
    }

    @Test fun liveValidationGatesSaveAndTheWholeDraftGoesUp() {
        val vm = vm()
        assertFalse(vm.ui.value.dirty)
        vm.setNumber("azure", "max_rpm", "")
        assertTrue(vm.ui.value.dirty)
        assertEquals(listOf("providers.azure.max_rpm must be a whole number 1–600"), vm.ui.value.problems)
        vm.save()
        Thread.sleep(100)
        assertTrue(requests.none { it.first.startsWith("PUT") }, "never saved with problems")

        vm.setNumber("azure", "max_rpm", "20")
        vm.setCardSpeed(0.7)
        vm.togglePool("Chinese (Mandarin)_Gentleman", true)
        assertEquals(emptyList(), vm.ui.value.problems)
        var saved: TtsSettings.Config? = null
        routes["PUT /api/admin/audio/settings"] = { body -> saved = TtsJson.decode(Json.parseToJsonElement(body).jsonObject); json(view(saved!!)) }
        vm.save()
        await("saved") { vm.ui.value.notice != null }
        assertEquals("Saved — the new settings apply to the next clip.", vm.ui.value.notice)
        assertEquals(20.0, saved!!.provider("azure").maxRpm)
        assertEquals(0.7, saved!!.cardSpeed)
        assertEquals(listOf("Chinese (Mandarin)_Radio_Host", "Chinese (Mandarin)_Gentleman"), saved!!.voicePool.map { it.id })
        assertTrue(requests.first { it.first.startsWith("PUT") }.second.contains("\"max_rpm\":20,"), "whole numbers go as integers")
        assertFalse(vm.ui.value.dirty)
        assertEquals("admin.audio_settings" to mapOf<String, Any?>("action" to "save"), tracked.last())
    }

    @Test fun serverProblemsAreShownAndResetGoesBackToTheDefaults() {
        val vm = vm()
        vm.setVoice("google", "male", "cmn-CN-Wavenet-D")
        routes["PUT /api/admin/audio/settings"] = { body ->
            if (body.contains("\"reset\":true")) json(view()) else json("""{"error":"Invalid settings","problems":["providers.google.voices.male: not available"]}""", 400)
        }
        vm.save()
        await("refused") { vm.ui.value.notice != null }
        assertEquals("Couldn't save: Invalid settings", vm.ui.value.notice)
        assertEquals(listOf("providers.google.voices.male: not available"), vm.ui.value.allProblems)
        vm.reset()
        await("reset") { vm.ui.value.notice == "Back to the default settings." }
        assertEquals(TtsSettings.DEFAULT, vm.ui.value.draft)
        assertEquals(emptyList(), vm.ui.value.allProblems)
    }

    @Test fun samplesArePlayedAndPoolSamplesAreKeptForTheVisit() {
        val vm = vm()
        routes["POST /api/admin/audio/sample"] = { json("""{"audio_base64":"AAAA","content_type":"audio/mpeg"}""") }
        routes["POST /api/admin/audio/pool-sample"] = { json("""{"audio_base64":"BBBB","content_type":"audio/mpeg"}""") }
        vm.playRoleSample("minimax", "female")
        await("role sample") { played.size == 1 }
        val body = Json.parseToJsonElement(requests.first { it.first == "POST /api/admin/audio/sample" }.second).jsonObject
        assertEquals("Chinese (Mandarin)_Kind-hearted_Antie", body["voice"]!!.jsonPrimitive.content)
        vm.playPoolSample("Chinese (Mandarin)_Radio_Host")
        await("pool") { played.size == 2 }
        vm.playPoolSample("Chinese (Mandarin)_Radio_Host")
        await("replay") { played.size == 3 }
        assertEquals(1, requests.count { it.first == "POST /api/admin/audio/pool-sample" }, "a replay costs nothing")

        routes["POST /api/admin/audio/sample"] = { json("""{"error":"busy","rate_limited":true}""", 429) }
        vm.playRoleSample("google", "male")
        await("busy") { vm.ui.value.sampleError != null }
        assertEquals("google" to "Google is busy — try again in a minute.", vm.ui.value.sampleError)
    }

    @Test fun backlogRetryAndRun() {
        val vm = vm()
        routes["POST /api/admin/audio/retry-failed"] = { json("""{"reset":3,"account_probe_now":true,"pump_started":true}""") }
        routes["POST /api/admin/audio/backfill/run"] = { json("""{"queued":1,"pump_started":false}""") }
        vm.retryFailed()
        await("retry") { vm.ui.value.backlogResult != null && vm.ui.value.backlogBusy == null }
        assertEquals("3 failed clips due again now · probing the accounts · backfill running.", vm.ui.value.backlogResult)
        vm.runBackfill()
        await("run") { vm.ui.value.backlogResult?.startsWith("Queued") == true && vm.ui.value.backlogBusy == null }
        assertEquals("Queued 1 clip.", vm.ui.value.backlogResult)
        assertEquals("""{"limit":100}""", requests.first { it.first == "POST /api/admin/audio/backfill/run" }.second)
        assertEquals(listOf("retry", "run"), tracked.filter { it.first == "admin.audio_backfill" }.map { it.second["action"] })
    }

    @Test fun jsonRoundTripKeepsTheDraft() {
        val c = TtsSettings.DEFAULT.copy(upgradeBackupWindowDays = 7.0, voicePool = listOf(TtsSettings.PoolVoice("Chinese (Mandarin)_Radio_Host", 1.15)))
        assertEquals(c, TtsJson.decode(TtsJson.encode(c)))
    }
}
