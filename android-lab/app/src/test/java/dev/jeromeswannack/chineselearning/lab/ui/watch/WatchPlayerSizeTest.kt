package dev.jeromeswannack.chineselearning.lab.ui.watch

import android.view.ViewGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.IntSize
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * 📺 Watch, the black picture (docs/WATCH.md "The black picture"): on Jerome's Pixel the YouTube iframe was
 * 443 × 0 px (`watch.player_ready { frame_h: 0 }`) — the WebView came in with WRAP_CONTENT LayoutParams,
 * which makes Chromium lay the page out 0 px tall. The player must have a definite height at every level:
 * the screen's box, the WebView's own LayoutParams, and the page's pixel sizing.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class WatchPlayerSizeTest {
    @get:Rule val compose = createComposeRule()

    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun reset() = DeviceWords.setForTests(null)

    private val silent = object : YouTubeListener {
        override fun onReady(diag: YouTubePlayerDiag) {}
        override fun onTick(positionMs: Long, durationMs: Long, state: Int, title: String) {}
        override fun onError(code: Int) {}
    }

    @Test fun theScreenGivesThePlayerARealHeight() {
        var size = IntSize.Zero
        compose.setContent {
            LabTheme { WatchPlayerScreen(WatchSamples.player(positionMs = 0), WatchPlayerActions()) { m -> Box(m.onSizeChanged { size = it }) } }
        }
        compose.waitForIdle()
        assertTrue(size.width > 0, "width $size")
        assertTrue(size.height > 0, "height $size")
        // 16:9 of the width (at least 200 dp).
        assertEquals(size.width * 9f / 16f, size.height.toFloat(), size.width * 0.02f)
    }

    @Test fun theWebViewFillsItsBoxAndIsNeverWrapContent() {
        val controller = YouTubeController()
        compose.setContent {
            LabTheme {
                Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f)) {
                    YouTubePlayerView("dQw4w9WgXcQ", 0, 1.0, controller, silent, Modifier.fillMaxWidth().aspectRatio(16f / 9f))
                }
            }
        }
        compose.waitForIdle()
        val web = assertNotNull(controller.web, "the WebView was made")
        val lp = assertNotNull(web.layoutParams)
        assertEquals(ViewGroup.LayoutParams.MATCH_PARENT, lp.height, "a WRAP_CONTENT height = a page 0 px tall")
        assertEquals(ViewGroup.LayoutParams.MATCH_PARENT, lp.width)
        assertEquals("match", layoutParamsLabel(lp))
        // (Robolectric's WebView stub measures itself 0 × 0, so the box's size is checked in the test above.)
        // The platform's usual video overlay by default (no hardware layer).
        assertEquals(android.view.View.LAYER_TYPE_NONE, web.layerType)
    }

    @Test fun layoutParamsLabels() {
        assertEquals("none", layoutParamsLabel(null))
        assertEquals("wrap", layoutParamsLabel(ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)))
        assertEquals("fixed", layoutParamsLabel(ViewGroup.LayoutParams(100, 200)))
        assertEquals("match", layoutParamsLabel(playerLayoutParams()))
    }

    @Test fun thePageSizesThePlayerInPixels() {
        val html = YouTubePage.html("dQw4w9WgXcQ", 12_000, 0.75)
        assertTrue("name=\"viewport\" content=\"width=device-width,initial-scale=1" in html)
        // Fixed-position fallback, never a height relative to a parent that may be auto / 0.
        assertTrue("#p,iframe{position:fixed;top:0;left:0;width:100vw;height:100vh" in html)
        assertFalse("height:100%" in html, "no percentage heights")
        assertFalse("height:'100%'" in html, "YT.Player gets numbers")
        // Numbers at creation, setSize on resize and on every size Kotlin pushes.
        assertTrue("width:d[0],height:d[1]" in html)
        assertTrue("player.setSize(d[0],d[1])" in html)
        assertTrue("window.addEventListener('resize',fit)" in html)
        assertTrue("function labSize(w,h){kw=w;kh=h;fit();}" in html)
        // Never 0 tall: no height known → 16:9 of the width.
        assertTrue("if(h<2)h=Math.round(w*9/16)" in html)
        // Diagnostics: the frame + innerHeight at ready and again 3 s later.
        assertTrue("LabWatch.onReady(s[0],s[1],s[2])" in html)
        assertTrue("LabWatch.onSize(s[0],s[1],s[2]);},3000)" in html)
        assertTrue("start:12," in html && "setPlaybackRate(0.75)" in html)
        assertEquals("try{labSize(443,249)}catch(e){}", YouTubePage.sizeCall(443, 249))
    }
}
