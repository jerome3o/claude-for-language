package dev.jeromeswannack.chineselearning.lab.data

import dev.jeromeswannack.chineselearning.lab.Config
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLHandshakeException

/**
 * The API's two hosts (data/ApiHosts.kt): the app starts on the custom domain and moves to the
 * original workers.dev host for the rest of the run only when the custom domain can't be reached
 * at the network level — with the SAME session (one worker, one database), so nobody signs in again.
 */
class ApiHostsTest {
    private lateinit var fallback: MockWebServer
    private val token = "session-123"

    @Before fun setUp() {
        fallback = MockWebServer().apply { start() }
    }

    @After fun tearDown() = fallback.shutdown()

    private fun fallbackBase() = fallback.url("").toString().trimEnd('/')

    /** A base URL whose port nothing listens on: connecting fails (ConnectException). */
    private fun deadBase(): String {
        val dead = MockWebServer().apply { start() }
        val base = dead.url("").toString().trimEnd('/')
        dead.shutdown()
        return base
    }

    private class Listener : Api.AuthListener {
        var unauthorized = 0
        var authorized = 0
        override fun unauthorized(path: String) { unauthorized++ }
        override fun authorized(path: String) { authorized++ }
    }

    @Test fun `the app starts on the custom domain with workers dev as its fallback`() {
        val api = Api { token }
        assertEquals("https://api.jeromelanguage.com", Config.API_BASE)
        assertEquals("https://chinese-learning-api.jeromeswannack.workers.dev", Config.API_BASE_FALLBACK)
        assertEquals(Config.API_BASE, api.baseUrl)
        assertEquals(Config.API_BASE_FALLBACK, api.hosts.fallback)
        assertFalse(api.hosts.usingFallback)
        // Any other base (tests, a dev server) has no fallback.
        assertNull(Api("http://localhost:8787") { null }.hosts.fallback)
    }

    @Test fun `an unreachable primary moves the run to the fallback with the same session, no sign-in`() = runBlocking {
        val api = Api(deadBase(), fallbackBase()) { token }
        val listener = Listener().also { api.authListener = it }
        fallback.enqueue(MockResponse().setBody("[]"))
        fallback.enqueue(MockResponse().setBody("[]"))

        assertEquals(emptyList<DeckDto>(), api.decks())
        val first = fallback.takeRequest(1, TimeUnit.SECONDS)!!
        assertEquals("/api/decks", first.path)
        assertEquals("Bearer $token", first.getHeader("Authorization"))
        assertTrue(api.hosts.usingFallback)
        assertEquals(fallbackBase(), api.baseUrl)
        assertTrue(api.hosts.fallbackReason!!.startsWith("ConnectException"))
        // The session still counts as signed in: no 401, no signed-out state.
        assertEquals(1, listener.authorized)
        assertEquals(0, listener.unauthorized)

        // Sticky: the next call goes straight to the fallback (URLs built from baseUrl too).
        api.decks()
        assertEquals("Bearer $token", fallback.takeRequest(1, TimeUnit.SECONDS)!!.getHeader("Authorization"))
        assertTrue(api.mediaHeaders("${api.baseUrl}/api/audio/recordings/r1.webm").isNotEmpty())
        assertTrue(api.mediaHeaders("${api.hosts.primary}/api/audio/recordings/r1.webm").isNotEmpty())
        assertTrue(api.mediaHeaders("https://example.com/x.mp3").isEmpty())

        val report = apiHostJson(api.hosts)
        assertTrue(report["fallback_active"]!!.jsonPrimitive.boolean)
        assertEquals(fallbackBase(), report["base"]!!.jsonPrimitive.content)
    }

    @Test fun `a DNS failure falls back too`() = runBlocking {
        val api = Api("http://api.does-not-exist.invalid", fallbackBase()) { token }
        fallback.enqueue(MockResponse().setBody("[]"))
        api.decks()
        assertTrue(api.hosts.usingFallback)
        assertTrue(api.hosts.fallbackReason!!.startsWith("UnknownHostException"))
    }

    @Test fun `an HTTP error from the primary is an answer, never a reason to switch`() = runBlocking {
        val primary = MockWebServer().apply { start() }
        try {
            val api = Api(primary.url("").toString().trimEnd('/'), fallbackBase()) { token }
            primary.enqueue(MockResponse().setResponseCode(503).setBody("busy"))
            val failure = runCatching { api.decks() }.exceptionOrNull()
            assertTrue(failure is HttpException)
            primary.enqueue(MockResponse().setResponseCode(401))
            assertTrue(runCatching { api.decks() }.exceptionOrNull() is UnauthorizedException)
            assertFalse(api.hosts.usingFallback)
            assertEquals(0, fallback.requestCount)
        } finally {
            primary.shutdown()
        }
    }

    @Test fun `no connection at all (both unreachable) keeps the primary`() = runBlocking {
        val api = Api(deadBase(), deadBase()) { token }
        val failure = runCatching { api.decks() }.exceptionOrNull()
        assertTrue(failure is ConnectException)
        assertFalse(api.hosts.usingFallback)
        assertEquals(api.hosts.primary, api.baseUrl)
    }

    @Test fun `network level means DNS, connect or TLS`() {
        assertTrue(ApiHosts.isNetworkLevel(UnknownHostException("x")))
        assertTrue(ApiHosts.isNetworkLevel(ConnectException("refused")))
        assertTrue(ApiHosts.isNetworkLevel(SSLHandshakeException("bad cert")))
        assertTrue(ApiHosts.isNetworkLevel(SocketTimeoutException("failed to connect to host after 15000ms")))
        assertFalse(ApiHosts.isNetworkLevel(SocketTimeoutException("timeout")))
        assertFalse(ApiHosts.isNetworkLevel(IOException("Canceled")))
        assertFalse(ApiHosts.isNetworkLevel(HttpException(500, "x")))
    }
}
