package dev.jeromeswannack.chineselearning.lab.data

import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Google Play's pre-launch robot (Firebase Test Lab) never sends a sign-in request (data/TestLabDevice.kt):
 * it filled the weekly security report with made-up addresses and random codes.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class TestLabDeviceTest {
    private val context = ApplicationProvider.getApplicationContext<android.app.Application>()
    private val server = MockWebServer().apply { start() }
    private val api = Api(server.url("").toString().trimEnd('/')) { null }

    @After fun tearDown() {
        TestLabDevice.active = false
        server.shutdown()
    }

    @Test fun detectsTestLabOnlyByItsSystemSetting() {
        assertFalse(TestLabDevice.detect(context))
        Settings.System.putString(context.contentResolver, TestLabDevice.SETTING, "false")
        assertFalse(TestLabDevice.detect(context))
        Settings.System.putString(context.contentResolver, TestLabDevice.SETTING, "true")
        assertTrue(TestLabDevice.detect(context))
    }

    @Test fun onATestLabDeviceEmailSignInSendsNothing() = runBlocking {
        TestLabDevice.active = true
        assertEquals(EmailSignIn.StartOutcome.Refused(TestLabDevice.REASON), EmailSignIn.start(api, "test@example.com", "c".repeat(43)))
        assertEquals(EmailSignIn.VerifyOutcome.Refused(TestLabDevice.REASON), EmailSignIn.verify(api, "test@example.com", "123456", "c".repeat(43)))
        assertEquals(0, server.requestCount)
        assertEquals(TestLabDevice.MESSAGE, EmailSignIn.errorMessage(TestLabDevice.REASON))
    }

    @Test fun anyOtherPhoneSignsInAsBefore() = runBlocking {
        server.enqueue(okhttp3.mockwebserver.MockResponse().setBody("""{"ok":true}"""))
        assertEquals(EmailSignIn.StartOutcome.Sent, EmailSignIn.start(api, "mei@example.com", "c".repeat(43)))
        assertEquals(1, server.requestCount)
    }
}
