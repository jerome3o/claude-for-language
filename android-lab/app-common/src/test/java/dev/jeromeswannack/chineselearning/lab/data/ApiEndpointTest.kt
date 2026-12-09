package dev.jeromeswannack.chineselearning.lab.data

import kotlinx.coroutines.runBlocking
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
import java.net.ServerSocket
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException
import dev.jeromeswannack.chineselearning.lab.data.api.send

/** The API's fallback base URL (ApiEndpoint): network-level failures only, sticky for the run. */
class ApiEndpointTest {
    private lateinit var fallback: MockWebServer
    private lateinit var dead: String

    @Before fun setUp() {
        fallback = MockWebServer().apply { start() }
        // A port nothing listens on: connection refused (a ConnectException), like an unreachable domain.
        dead = ServerSocket(0).use { "http://127.0.0.1:${it.localPort}" }
    }

    @After fun tearDown() = fallback.shutdown()

    private fun base(server: MockWebServer) = server.url("").toString().trimEnd('/')

    @Test fun aConnectFailureRetriesOnTheFallbackAndStaysThere() = runBlocking {
        val endpoint = ApiEndpoint(dead, base(fallback))
        var switchedTo: String? = null
        endpoint.onSwitch = { switchedTo = it }
        val api = Api(endpoint) { "tok" }
        fallback.enqueue(MockResponse().setBody("""{"id":"u1","email":"learner@example.com"}"""))
        fallback.enqueue(MockResponse().setBody("[]"))

        assertEquals("u1", api.me().id)
        assertTrue(endpoint.usingFallback)
        assertEquals(base(fallback), api.baseUrl)
        assertEquals(base(fallback), switchedTo)
        val first = fallback.takeRequest()
        assertEquals("/api/auth/me", first.path)
        assertEquals("Bearer tok", first.getHeader("Authorization"))
        // Sticky: the next request goes straight to the fallback.
        assertEquals(emptyList<DeckDto>(), api.decks())
        assertEquals("/api/decks", fallback.takeRequest().path)
        // The session goes with media on either base.
        assertEquals(mapOf("Authorization" to "Bearer tok"), api.mediaHeaders("$dead/api/audio/x.mp3"))
        assertEquals(mapOf("Authorization" to "Bearer tok"), api.mediaHeaders("${base(fallback)}/api/audio/x.mp3"))
        assertEquals(emptyMap<String, String>(), api.mediaHeaders("https://elsewhere.example/x.mp3"))
    }

    @Test fun anHttpErrorNeverSwitches() = runBlocking {
        val primary = MockWebServer().apply { start() }
        try {
            val endpoint = ApiEndpoint(base(primary), base(fallback))
            val api = Api(endpoint) { "tok" }
            primary.enqueue(MockResponse().setResponseCode(503).setBody("down"))
            val e = runCatching { api.decks() }.exceptionOrNull()
            assertTrue(e is HttpException && e.code == 503)
            assertFalse(endpoint.usingFallback)
            assertEquals(0, fallback.requestCount)
        } finally {
            primary.shutdown()
        }
    }

    @Test fun withoutAFallbackAFailureIsThrownAsBefore() = runBlocking {
        val api = Api(dead) { "tok" }
        assertTrue(runCatching { api.decks() }.exceptionOrNull() is IOException)
        assertEquals(dead, api.baseUrl)
    }

    @Test fun onlyDnsConnectAndTlsFailuresCount() {
        assertTrue(ApiEndpoint.isNetworkLevel(UnknownHostException("api.example")))
        assertTrue(ApiEndpoint.isNetworkLevel(ConnectException("refused")))
        assertTrue(ApiEndpoint.isNetworkLevel(SSLHandshakeException("bad cert")))
        assertTrue(ApiEndpoint.isNetworkLevel(SSLPeerUnverifiedException("no peer certificate")))
        // Conscrypt's mid-answer reset: the server may have acted — never a fallback retry.
        assertFalse(ApiEndpoint.isNetworkLevel(SSLException("Read error: ssl=0x7b: I/O error during system call, Connection reset by peer")))
        assertTrue(ApiEndpoint.isNetworkLevel(SocketTimeoutException("connect timed out")))
        assertFalse(ApiEndpoint.isNetworkLevel(SocketTimeoutException("timeout"))) // a read timeout: the server may have acted
        assertFalse(ApiEndpoint.isNetworkLevel(IOException("unexpected end of stream")))
        val e = ApiEndpoint("https://a.example", "https://b.example")
        assertNull(e.retryUrlFor("https://elsewhere.example/x", ConnectException()))
        assertNull(e.retryUrlFor("https://a.example/api/decks", IOException("reset")))
        // A POST is not repeated (the error surfaces) — but the endpoint has switched for the next request.
        assertNull(e.retryUrlFor("https://a.example/api/es/notes", ConnectException(), "POST"))
        assertEquals("https://b.example", e.current)
        assertEquals("https://b.example/api/decks?x=1", e.retryUrlFor("https://a.example/api/decks?x=1", ConnectException(), "GET"))
        assertEquals("https://b.example/api/reviews", e.retryUrlFor("https://a.example/api/reviews", ConnectException(), "POST", idempotent = true))
    }

    @Test fun aPostIsNotResentButTheNextRequestUsesTheFallback() = runBlocking {
        val endpoint = ApiEndpoint(dead, base(fallback))
        val api = Api(endpoint) { "tok" }
        // e.g. POST /api/auth/exchange or /api/es/notes: never sent twice.
        assertTrue(runCatching { api.send("POST", "/api/es/notes", "{}") }.exceptionOrNull() is IOException)
        assertEquals(0, fallback.requestCount)
        assertTrue(endpoint.usingFallback)
        fallback.enqueue(MockResponse().setBody("{}"))
        assertEquals(200, api.send("POST", "/api/es/notes", "{}").code)
        assertEquals("/api/es/notes", fallback.takeRequest().path)
    }

    @Test fun reviewUploadsAreIdempotentSoTheyAreRetriedOnTheFallback() = runBlocking {
        val api = Api(ApiEndpoint(dead, base(fallback))) { "tok" }
        fallback.enqueue(MockResponse().setBody("""{"orphan_event_ids":[]}"""))
        assertEquals(emptyList<String>(), api.uploadEvents(listOf(EventDto("e1", "c1", 2, "2026-12-09T10:00:00.000Z"))))
        val req = fallback.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/reviews", req.path)
    }

    @Test fun theTokenOnlyGoesToTheApisOwnHosts() {
        val e = ApiEndpoint("https://api.jeromelanguage.com", "https://x.workers.dev")
        assertTrue(e.owns("https://api.jeromelanguage.com/api/audio/a.mp3"))
        assertTrue(e.owns("https://api.jeromelanguage.com"))
        assertTrue(e.owns("https://x.workers.dev/api/decks"))
        assertFalse(e.owns("https://api.jeromelanguage.com.evil.tld/api/audio/a.mp3"))
        assertFalse(e.owns("https://x.workers.dev.evil.tld/x"))
        assertNull(e.retryUrlFor("https://api.jeromelanguage.com.evil.tld/x", ConnectException()))
        // The Lab's single base: its own URLs as before, nothing else.
        val lab = Api("https://chinese-learning-api.jeromeswannack.workers.dev") { "tok" }
        assertEquals(mapOf("Authorization" to "Bearer tok"), lab.mediaHeaders("https://chinese-learning-api.jeromeswannack.workers.dev/api/audio/generated/n1.mp3"))
        assertTrue(lab.mediaHeaders("https://chinese-learning-api.jeromeswannack.workers.dev.evil.tld/api/audio/x").isEmpty())
        assertTrue(lab.mediaHeaders("https://example.com/api/audio/x").isEmpty())
    }
}
