package dev.jeromeswannack.chineselearning.es

import android.net.Uri
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.lab.data.ServerConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The Spanish app's sign-in link, its endpoint and its Chinese wording. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class EsRulesTest {
    @Test fun signInAsksForTheSpanishAccountWithPkce() {
        val url = Uri.parse(MainActivity.signInUrl(EsConfig.API_BASE, "nonce-1", "challenge-1"))
        assertEquals("/api/auth/login", url.path)
        assertEquals("es", url.getQueryParameter("app"))
        assertEquals("es", url.getQueryParameter("client"))
        assertEquals("nonce-1", url.getQueryParameter("nonce"))
        assertEquals("challenge-1", url.getQueryParameter("challenge"))
        // Never a session token or verifier in the link.
        assertTrue(url.queryParameterNames.none { it.contains("token") || it.contains("verifier") })
    }

    @Test fun itsOwnSchemeAndTheCustomDomainWithTheWorkersFallback() {
        assertNotEquals("chineselearning-lab", EsConfig.AUTH_REDIRECT_SCHEME)
        val api = dev.jeromeswannack.chineselearning.lab.data.Api(EsConfig.API_BASE, EsConfig.API_FALLBACK) { null }
        assertEquals("https://api.jeromelanguage.com", api.baseUrl)
        assertEquals("https://chinese-learning-api.jeromeswannack.workers.dev", api.hosts.fallback)
        assertEquals(ServerConfig.API_BASE_FALLBACK, EsConfig.API_FALLBACK)
    }

    @Test fun intervalsReadInChinese() {
        assertEquals("1 分钟", Zh.interval("1m"))
        assertEquals("6 小时", Zh.interval("6h"))
        assertEquals("2 天", Zh.interval("2d"))
        assertEquals("1.5 周", Zh.interval("1.5w"))
        assertEquals("3 个月", Zh.interval("3mo"))
        assertEquals("1 年", Zh.interval("1y"))
        assertEquals("<10 分钟", Zh.interval("<10m"))
        assertEquals("?", Zh.interval("?"))
    }

    @Test fun syncLineAndRefusals() {
        val now = 10_000_000L
        assertEquals("已同步 · 刚刚", Zh.syncLine(false, now - 5_000, 0, null, now))
        assertEquals("已同步 · 3 分钟前 · 2 条待上传", Zh.syncLine(false, now - 180_000, 2, null, now))
        assertEquals("正在同步…", Zh.syncLine(true, now, 2, null, now))
        assertEquals("登录超时了，请重新登录。", Zh.signInFailed("expired"))
        assertEquals("需要邀请才能使用。请用收到邀请的邮箱登录。", Zh.signInFailed("invite_only"))
    }
}
