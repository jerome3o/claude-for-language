package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * The sign-in's check that the new session is the SPANISH account (GET /api/es/me): only a clear "no"
 * (403 wrong_app, 404, another app) refuses it; a server hiccup is an error, never "not a Spanish account".
 */
class EsSignInCheckTest {
    private lateinit var server: MockWebServer
    private lateinit var api: Api

    @Before fun setUp() {
        server = MockWebServer().apply { start() }
        api = Api(server.url("").toString().trimEnd('/')) { null }
    }

    @After fun tearDown() = server.shutdown()

    @Test fun theSpanishAccountIsAccepted() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"id":"u-es","app":"es","study_lang":"es","support_lang":"zh","voices":[]}"""))
        assertEquals("u-es", api.esMeWith("tok")!!.id)
        assertEquals("Bearer tok", server.takeRequest().getHeader("Authorization"))
    }

    @Test fun aClearNoRefusesIt() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(403).setBody("""{"error":"Not available in this app","code":"wrong_app"}"""))
        assertNull(api.esMeWith("tok"))
        server.enqueue(MockResponse().setResponseCode(404))
        assertNull(api.esMeWith("tok"))
        server.enqueue(MockResponse().setBody("""{"id":"u-zh","app":"zh"}"""))
        assertNull(api.esMeWith("tok"))
    }

    @Test fun aServerHiccupIsAnErrorNotARefusal() = runBlocking {
        for (code in listOf(500, 503, 429, 408)) {
            server.enqueue(MockResponse().setResponseCode(code).setBody("busy"))
            if (code == 408) server.enqueue(MockResponse().setResponseCode(code).setBody("busy")) // OkHttp repeats a 408 once by itself
            val e = runCatching { api.esMeWith("tok") }.exceptionOrNull()
            assertTrue("$code", e is HttpException && e.code == code)
        }
    }
}
