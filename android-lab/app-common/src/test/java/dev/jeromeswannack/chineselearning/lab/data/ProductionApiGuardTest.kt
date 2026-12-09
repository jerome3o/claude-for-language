package dev.jeromeswannack.chineselearning.lab.data

import dev.jeromeswannack.chineselearning.lab.data.api.send
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/**
 * Unit tests never reach the production API (ProductionApiGuard): Dec 2026's first weekly security report found
 * the Lab's Robolectric tests sending placeholder requests (/api/notes/n1/audio …) to production from CI.
 */
class ProductionApiGuardTest {
    @Test fun everyTestJvmRunsWithTheGuard() {
        // Set for every Test task in android-lab/build.gradle.kts.
        assertEquals("true", System.getProperty(ProductionApiGuard.PROPERTY))
    }

    @Test fun ourHostsAndOnlyThem() {
        assertTrue(ProductionApiGuard.isProduction(ServerConfig.API_BASE.removePrefix("https://")))
        assertTrue(ProductionApiGuard.isProduction(ServerConfig.API_BASE_FALLBACK.removePrefix("https://")))
        assertTrue(ProductionApiGuard.isProduction("zh.jeromelanguage.com"))
        assertTrue(ProductionApiGuard.isProduction("chinese-learning-2x9.pages.dev"))
        assertTrue(ProductionApiGuard.isProduction("API.JEROMELANGUAGE.COM."))
        assertFalse(ProductionApiGuard.isProduction("127.0.0.1"))
        assertFalse(ProductionApiGuard.isProduction("localhost"))
        assertFalse(ProductionApiGuard.isProduction("repo.maven.apache.org"))
        assertFalse(ProductionApiGuard.isProduction("jeromelanguage.com.example.org"))
        assertFalse(ProductionApiGuard.isProduction(null))
    }

    @Test fun theAppsDefaultApiNeverLeavesTheMachine() = runBlocking {
        val api = Api { "tok" } // production: primary + workers.dev fallback
        val started = System.nanoTime()
        val error = runCatching { api.send("GET", "/api/notes/n1/audio") }.exceptionOrNull()
        assertTrue("a connection error, as offline: $error", error is IOException && error !is HttpException)
        assertTrue("refused at once", System.nanoTime() - started < 5_000_000_000L)
        assertTrue("api.jeromelanguage.com" in ProductionApiGuard.blocked)
        // The workers.dev fallback is one of our hosts too: a request sent there is refused the same way.
        val fallback = Api(ServerConfig.API_BASE_FALLBACK, null) { "tok" }
        assertTrue(runCatching { fallback.send("GET", "/api/relationships/rel1") }.exceptionOrNull().let { it is IOException && it !is HttpException })
        assertTrue(ProductionApiGuard.blocked.any { it.endsWith(".workers.dev") })
    }

    @Test fun aLocalServerStillWorks() = runBlocking {
        val server = MockWebServer().apply { start() }
        try {
            server.enqueue(MockResponse().setBody("[]"))
            val api = Api(server.url("").toString().trimEnd('/')) { "tok" }
            assertEquals(emptyList<DeckDto>(), api.decks())
            assertEquals(1, server.requestCount)
        } finally {
            server.shutdown()
        }
    }
}
