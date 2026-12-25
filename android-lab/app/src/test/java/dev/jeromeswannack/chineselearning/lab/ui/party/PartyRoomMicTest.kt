package dev.jeromeswannack.chineselearning.lab.ui.party

import android.Manifest
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.party.Party
import dev.jeromeswannack.chineselearning.lab.core.party.PartyHostInfo
import dev.jeromeswannack.chineselearning.lab.core.party.PartySubs
import dev.jeromeswannack.chineselearning.lab.core.party.PartyView
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.Repository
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
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals

/** 🎬 The room opened again in the middle of his turn: the microphone when it is allowed, typing only when it isn't. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33], application = LabApp::class)
class PartyRoomMicTest {
    private lateinit var app: LabApp
    private lateinit var server: MockWebServer
    private val talking = Party.ServerMessage.View(0, PartyView(phase = "talk", phaseAt = 1, game = "subs", round = 1, rounds = 5, host = PartyHostInfo("Sam", 0), subs = PartySubs(startedAt = 1)))

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = "test-session"
        server = MockWebServer().apply { start() }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = MockResponse().setResponseCode(503).setBody("""{"error":"not here"}""")
        }
        app.repo = Repository(app, app.repo.db, Api(server.url("").toString().removeSuffix("/")) { "test-session" }, app.prefs)
    }
    @After fun tearDown() = server.shutdown()

    private fun reopened(): String {
        val vm = PartyRoomViewModel(app, "room-1")
        vm.hear(talking)
        return vm.ui.value.mic.also { vm.end() }
    }

    @Test fun allowedEarlier() {
        shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO)
        assertNotEquals("denied", reopened())
    }

    @Test fun notAllowed() {
        shadowOf(app).denyPermissions(Manifest.permission.RECORD_AUDIO)
        assertEquals("denied", reopened())
    }
}
