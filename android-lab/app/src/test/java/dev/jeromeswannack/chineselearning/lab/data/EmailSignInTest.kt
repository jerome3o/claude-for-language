package dev.jeromeswannack.chineselearning.lab.data

import dev.jeromeswannack.chineselearning.lab.ui.home.EmailSignInController
import dev.jeromeswannack.chineselearning.lab.ui.home.EmailStep
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Sign in with an e-mail code (data/EmailSignIn.kt + ui/home/EmailSignInPanel.kt's controller), the
 * port of shared/auth/emailSignIn.ts + the web's EmailSignIn: no session sent, the verifier kept on the
 * phone (only its challenge goes out, the SAME challenge on start and verify), refusals as the web's
 * sentences, the resend countdown.
 */
class EmailSignInTest {
    private lateinit var server: MockWebServer
    private lateinit var api: Api
    private var token: String? = null
    private val tracked = mutableListOf<Pair<String, String>>()

    @Before fun setUp() {
        server = MockWebServer().apply { start() }
        api = Api(server.url("").toString().trimEnd('/')) { token }
        tracked.clear()
    }

    @After fun tearDown() = server.shutdown()

    private fun body(req: okhttp3.mockwebserver.RecordedRequest) = Json.parseToJsonElement(req.body.readUtf8()).jsonObject

    @Test fun rulesMatchTheWeb() {
        assertEquals("mei.lin+zh@example.com", EmailSignIn.normalize("  Mei.Lin+zh@Example.COM \n"))
        for (ok in listOf("a@b.co", "x@mail.qq.com", "ming@163.com")) assertTrue(ok, EmailSignIn.isPlausible(ok))
        for (bad in listOf("", "nobody", "@example.com", "a@", "a@b", "a@@b.com", "a b@example.com", "a@example..com", "\"a\"@example.com", "claude@system.local", "x@host.test", "x@a.invalid", "x@b.example", "x@c.localhost")) {
            assertFalse(bad, EmailSignIn.isPlausible(bad))
        }
        assertEquals("123456", EmailSignIn.cleanCode(" 123 456 "))
        assertEquals("123456", EmailSignIn.cleanCode("123-456"))
        assertNull(EmailSignIn.cleanCode("12345"))
        assertNull(EmailSignIn.cleanCode("12345a"))
        assertEquals(60, EmailSignIn.resendSecondsLeft(0, 0))
        assertEquals(1, EmailSignIn.resendSecondsLeft(0, 59_001))
        assertEquals(0, EmailSignIn.resendSecondsLeft(0, 60_000))
        assertEquals(0, EmailSignIn.resendSecondsLeft(null, 5))
        assertEquals("Too many tries for now. Please wait a few minutes and try again.", EmailSignIn.errorMessage("rate_limited"))
    }

    @Test fun fullFlowSendsOnlyTheChallengeAndNoSession() = runBlocking {
        token = "an-old-session"
        var now = 1_000_000L
        val c = EmailSignInController(api, "", now = { now }) { s, o -> tracked += s to o }
        c.onEmailChange("  Mei@Example.com ")
        server.enqueue(MockResponse().setBody("""{"ok":true,"message":"If this address can sign in…"}"""))
        c.send()
        val start = server.takeRequest()
        assertEquals("/api/auth/email/start", start.path)
        assertNull(start.getHeader("Authorization"))
        val sb = body(start)
        assertEquals("mei@example.com", sb["email"]!!.jsonPrimitive.content)
        val challenge = sb["challenge"]!!.jsonPrimitive.content
        assertTrue(Regex("^[A-Za-z0-9_-]{43}$").matches(challenge))
        assertEquals(EmailStep.CODE, c.ui.step)
        assertEquals(60, c.ui.resendIn)
        now += 30_000; c.tick()
        assertEquals(30, c.ui.resendIn)

        // Six digits typed → ready to verify.
        assertEquals("123456", c.onCodeChange("123 456"))
        server.enqueue(MockResponse().setBody("""{"code":"one-time","path":""}"""))
        val ready = c.verify("123456")
        assertNotNull(ready)
        val verify = server.takeRequest()
        assertEquals("/api/auth/email/verify", verify.path)
        assertNull(verify.getHeader("Authorization"))
        val vb = body(verify)
        assertEquals("123456", vb["code"]!!.jsonPrimitive.content)
        assertEquals(challenge, vb["challenge"]!!.jsonPrimitive.content)
        assertEquals("lab", vb["client"]!!.jsonPrimitive.content)
        assertEquals("one-time", ready!!.code)
        // The verifier is what the challenge was made from; it never left the phone.
        assertEquals(challenge, AuthExchange.challengeFor(ready.verifier))
        assertFalse(start.body.toString().contains(ready.verifier))
        assertEquals(listOf("start" to "sent", "verify" to "ok"), tracked)
    }

    @Test fun resendKeepsTheSameChallenge() = runBlocking {
        var now = 0L
        val c = EmailSignInController(api, "mei@example.com", now = { now })
        server.enqueue(MockResponse().setBody("""{"ok":true}"""))
        c.send()
        val first = body(server.takeRequest())["challenge"]!!.jsonPrimitive.content
        now += 61_000; c.tick()
        server.enqueue(MockResponse().setBody("""{"ok":true}"""))
        c.send()
        assertEquals(first, body(server.takeRequest())["challenge"]!!.jsonPrimitive.content)
        // A different address starts over with a new verifier.
        c.changeEmail()
        server.enqueue(MockResponse().setBody("""{"ok":true}"""))
        c.send()
        assertTrue(first != body(server.takeRequest())["challenge"]!!.jsonPrimitive.content)
    }

    @Test fun refusalsReadAsSentences() = runBlocking {
        val c = EmailSignInController(api, "mei@example.com") { s, o -> tracked += s to o }
        server.enqueue(MockResponse().setResponseCode(429).setBody("""{"error":"x","reason":"rate_limited"}"""))
        c.send()
        assertEquals(EmailStep.EMAIL, c.ui.step)
        assertEquals(EmailSignIn.errorMessage("rate_limited"), c.ui.error)
        server.enqueue(MockResponse().setBody("""{"ok":true}"""))
        c.send()
        server.takeRequest(); server.takeRequest()
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"reason":"invalid_code"}"""))
        assertNull(c.verify("000000"))
        assertEquals(EmailSignIn.errorMessage("invalid_code"), c.ui.error)
        assertEquals(EmailStep.CODE, c.ui.step)
        assertEquals(listOf("start" to "rate_limited", "start" to "sent", "verify" to "invalid_code"), tracked)
    }

    @Test fun aBadAddressNeverReachesTheServer() = runBlocking {
        val c = EmailSignInController(api, "mei-at-example")
        c.send()
        assertEquals(0, server.requestCount)
        assertTrue(c.ui.error!!.contains("whole e-mail address"))
    }

    @Test fun offlineSaysSo() = runBlocking {
        server.shutdown()
        val c = EmailSignInController(api, "mei@example.com")
        c.send()
        assertEquals(EmailSignIn.errorMessage("network"), c.ui.error)
    }
}
