package dev.jeromeswannack.chineselearning.lab.data

import dev.jeromeswannack.chineselearning.lab.data.api.send
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.ServerSocket
import javax.net.ssl.SSLException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/**
 * The host fallback's safety rules (ApiHosts in :app-common, shared by the Lab and the Spanish app; the Lab's
 * ApiHostsTest covers the switch itself): only DNS / connect / TLS-handshake failures count, only a request
 * safe to repeat is sent again, and the session only ever goes to the API's own hosts.
 */
class ApiHostsSafetyTest {
    private lateinit var fallback: MockWebServer
    private lateinit var dead: String

    @Before fun setUp() {
        fallback = MockWebServer().apply { start() }
        // A port nothing listens on: connection refused (a ConnectException), like an unreachable domain.
        dead = ServerSocket(0).use { "http://127.0.0.1:${it.localPort}" }
    }

    @After fun tearDown() = fallback.shutdown()

    private fun base(server: MockWebServer) = server.url("").toString().trimEnd('/')

    @Test fun aMidAnswerSslResetIsNotAReasonToSwitch() {
        assertTrue(ApiHosts.isNetworkLevel(SSLHandshakeException("bad cert")))
        assertTrue(ApiHosts.isNetworkLevel(SSLPeerUnverifiedException("no peer certificate")))
        // Conscrypt's reset mid-answer: the server may have acted — never re-sent, never a switch.
        assertFalse(ApiHosts.isNetworkLevel(SSLException("Read error: ssl=0x7b: I/O error during system call, Connection reset by peer")))
        assertTrue(ApiHosts.retrySafe("GET", false))
        assertTrue(ApiHosts.retrySafe("HEAD", false))
        assertTrue(ApiHosts.retrySafe("POST", true))
        assertFalse(ApiHosts.retrySafe("POST", false))
        assertFalse(ApiHosts.retrySafe("PUT", false))
    }

    @Test fun aPostIsNeverSentTwiceTheNextGetMovesTheRun() = runBlocking {
        val api = Api(dead, base(fallback)) { "tok" }
        // e.g. POST /api/auth/exchange (a one-time code) or /api/es/notes: never sent to the fallback.
        assertTrue(runCatching { api.send("POST", "/api/es/notes", "{}") }.exceptionOrNull() is IOException)
        assertEquals(0, fallback.requestCount)
        assertFalse(api.hosts.usingFallback)
        // The next GET reaches the fallback and moves the run; the POST then goes there directly.
        fallback.enqueue(MockResponse().setBody("[]"))
        assertEquals(emptyList<DeckDto>(), api.decks())
        assertTrue(api.hosts.usingFallback)
        fallback.enqueue(MockResponse().setBody("{}"))
        assertEquals(200, api.send("POST", "/api/es/notes", "{}").code)
        fallback.takeRequest()
        assertEquals("/api/es/notes", fallback.takeRequest().path)
    }

    @Test fun reviewUploadsAreIdempotentSoTheyAreRetriedOnTheFallback() = runBlocking {
        val api = Api(dead, base(fallback)) { "tok" }
        fallback.enqueue(MockResponse().setBody("""{"orphan_event_ids":[]}"""))
        assertEquals(emptyList<String>(), api.uploadEvents(listOf(EventDto("e1", "c1", 2, "2026-12-09T10:00:00.000Z"))))
        val req = fallback.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/reviews", req.path)
        assertEquals("Bearer tok", req.getHeader("Authorization"))
        assertTrue(api.hosts.usingFallback)
    }

    @Test fun anHttpErrorNeverSwitches() = runBlocking {
        val primary = MockWebServer().apply { start() }
        try {
            val api = Api(base(primary), base(fallback)) { "tok" }
            primary.enqueue(MockResponse().setResponseCode(503).setBody("down"))
            val e = runCatching { api.decks() }.exceptionOrNull()
            assertTrue(e is HttpException && e.code == 503)
            assertFalse(api.hosts.usingFallback)
            assertEquals(0, fallback.requestCount)
        } finally {
            primary.shutdown()
        }
    }

    @Test fun theTokenOnlyGoesToTheApisOwnHosts() {
        val hosts = ApiHosts("https://api.jeromelanguage.com", "https://x.workers.dev")
        assertTrue(hosts.isOurs("https://api.jeromelanguage.com/api/audio/a.mp3"))
        assertTrue(hosts.isOurs("https://api.jeromelanguage.com"))
        assertTrue(hosts.isOurs("https://x.workers.dev/api/decks"))
        assertFalse(hosts.isOurs("https://api.jeromelanguage.com.evil.tld/api/audio/a.mp3"))
        assertFalse(hosts.isOurs("https://x.workers.dev.evil.tld/x"))
        // The Lab's own URLs as before, nothing else.
        val lab = Api { "tok" }
        assertEquals(mapOf("Authorization" to "Bearer tok"), lab.mediaHeaders("${ServerConfig.API_BASE}/api/audio/generated/n1.mp3"))
        assertEquals(mapOf("Authorization" to "Bearer tok"), lab.mediaHeaders("${ServerConfig.API_BASE_FALLBACK}/api/audio/generated/n1.mp3"))
        assertTrue(lab.mediaHeaders("${ServerConfig.API_BASE}.evil.tld/api/audio/x").isEmpty())
        assertTrue(lab.mediaHeaders("https://example.com/api/audio/x").isEmpty())
    }

    @Test fun withoutAFallbackAFailureIsThrownAsBefore() = runBlocking {
        val api = Api(dead) { "tok" }
        assertTrue(runCatching { api.decks() }.exceptionOrNull() is ConnectException)
        assertEquals(dead, api.baseUrl)
    }
}
