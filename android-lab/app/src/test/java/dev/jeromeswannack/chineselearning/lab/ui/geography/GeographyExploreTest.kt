package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.click
import androidx.compose.ui.test.doubleClick
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoViewport
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyExplore
import dev.jeromeswannack.chineselearning.lab.data.geography.GeoPhotoStore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Test
import java.nio.file.Files
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 🗺️ The explorable map in the Lab app — the web's e2e/tests/geography-explore.spec.ts on the phone: after a round a tap on
 * a dot opens its card, another dot changes it, ‹ › and a swipe step through, up = all of it, down / the empty map /
 * ✕ closes it; "Practise these N" asks for only those and keeps nothing; 🔎 Explore from the hub counts nothing.
 */
class GeographyExploreTest : LabScreenshotTest() {
    private fun playedMajor(h: FakeGeographyHost): GeographyState {
        val state = GeographyState(h)
        compose.setContent { LabTheme { GeographyGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.runOnIdle {
            state.start("national", "major")
            state.submit("上海 北京 深圳 成都 杭州 重庆 武汉 西安")
            state.hint() // 广＿
            state.submit("广州")
            state.giveUp()
        }
        compose.waitForIdle()
        assertEquals(GeoScreen.END, state.screen)
        return state
    }

    /** Where a place is on the map as it opened, in pixels: the sheet covers its lower part. */
    private fun dotAt(kind: String, scope: String, id: String): Offset {
        val map = compose.onNodeWithTag("geo-explore-map").getUnclippedBoundsInRoot()
        val sheet = compose.onNodeWithTag("geo-sheet").getUnclippedBoundsInRoot()
        val m = GeographyExplore.map(kind, scope)
        val v = GeoViewport(map.width.value.toDouble(), map.height.value.toDouble(), bottom = minOf(sheet.height.value, map.height.value * 0.6f).toDouble())
        val p = m.points.first { it.id == id }
        val at = GeographyExplore.toScreen(p.x, p.y, GeographyExplore.home(m, v), v)
        val d = compose.density.density
        return Offset(at.x.toFloat() * d, at.y.toFloat() * d)
    }

    private fun tapMap(at: Offset) {
        compose.onNodeWithTag("geo-explore-map").performTouchInput { click(at) }
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
    }

    @Test
    fun aDotOpensItsCardAndTheCardMovesThroughTheRound() {
        val h = FakeGeographyHost()
        val state = playedMajor(h)
        tapMap(dotAt("national", "major", "sichuan.chengdu"))
        assertEquals("sichuan.chengdu", state.place)
        compose.onNodeWithTag("geo-place").assertIsDisplayed()
        compose.onNodeWithTag("geo-place-characters").assertTextContains("成都")
        compose.onNodeWithTag("geo-place-where").assertTextContains("Capital of 四川", substring = true)
        compose.onNodeWithTag("geo-place-outcome").assertExists()
        assertEquals(
            mapOf("round" to "national", "stage" to "major", "place" to "sichuan.chengdu", "via" to "map", "from" to "end", "facts" to 7, "photo" to true),
            h.tracked.last { it.first == "geography.place_open" }.second,
        )
        // The buttons stay where they are, over nothing.
        compose.onNodeWithTag("geo-done").assertIsDisplayed()

        // ‹ › and a sideways swipe: the missed first, then the hinted, then the rest, going round.
        val order = GeographyExplore.order("national", "major", state.round)
        assertEquals("guangdong.guangzhou", order[Geography.summary(state.round!!).missed.size])
        val at = order.indexOf("sichuan.chengdu")
        compose.onNodeWithTag("geo-place-next").performClick()
        compose.waitForIdle()
        assertEquals(order[at + 1], state.place)
        compose.onNodeWithTag("geo-place-where").performTouchInput { swipeLeft() }
        compose.waitForIdle()
        assertEquals(order[at + 2], state.place)
        compose.onNodeWithTag("geo-place-prev").performClick()
        compose.waitForIdle()
        assertEquals(order[at + 1], state.place)

        // Up: all of its facts. Down: back to half, then closed.
        compose.onNodeWithTag("geo-sheet-handle").performTouchInput { swipeUp(startY = centerY, endY = centerY - 200 * density) }
        compose.waitForIdle()
        assertTrue(state.placeFull)
        assertEquals("geography.place_more", h.tracked.last().first)

        // A fact is listened to first; each tap adds a line, one more hides them again.
        val fact = GeographyExplore.card(state.place!!)!!.facts.first()
        val row = compose.onNodeWithTag("geo-place-fact-${fact.id}").performScrollTo()
        fun tapped(shown: List<String>, hidden: List<String>) {
            compose.mainClock.advanceTimeBy(600)
            compose.waitForIdle()
            for (t in shown) compose.onAllNodesWithText(t, useUnmergedTree = true).assertCountEquals(1)
            for (t in hidden) compose.onAllNodesWithText(t, useUnmergedTree = true).assertCountEquals(0)
        }
        tapped(emptyList(), listOf(fact.zh, fact.pinyin, fact.en))
        row.performClick()
        tapped(listOf(fact.zh), listOf(fact.pinyin, fact.en))
        assertEquals("geography.fact_reveal" to mapOf<String, Any?>("place" to state.place, "step" to 1, "all" to false, "from" to "end"), h.tracked.last())
        row.performClick()
        tapped(listOf(fact.zh, fact.pinyin), listOf(fact.en))
        row.performClick()
        tapped(listOf(fact.zh, fact.pinyin, fact.en), emptyList())
        row.performClick()
        tapped(emptyList(), listOf(fact.zh, fact.pinyin, fact.en))
        compose.onNodeWithTag("geo-facts-all").performScrollTo().performClick()
        tapped(GeographyExplore.card(state.place!!)!!.facts.map { it.en }, emptyList())
        compose.onNodeWithTag("geo-facts-all").performClick()
        tapped(emptyList(), listOf(fact.zh))
        compose.onNodeWithTag("geo-sheet-handle").performTouchInput { swipeDown(startY = centerY, endY = centerY + 120 * density) }
        compose.waitForIdle()
        assertFalse(state.placeFull)
        assertNotNull(state.place)
        compose.onNodeWithTag("geo-place-where").performTouchInput { swipeDown(startY = centerY, endY = centerY + 120 * density) }
        compose.waitForIdle()
        assertNull(state.place)
        compose.onNodeWithTag("geo-score").assertIsDisplayed()
    }

    @Test
    fun theEmptyMapClosesTheCardAndADoubleTapZooms() {
        val state = playedMajor(FakeGeographyHost())
        val sea = dotAt("national", "major", "shandong.qingdao") + Offset(60f * compose.density.density, 40f * compose.density.density)
        compose.runOnIdle { state.openPlace("shandong.qingdao", "chip") }
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(1_000)
        compose.onNodeWithTag("geo-explore-map").performTouchInput { click(Offset(8f, 8f)) }
        compose.mainClock.advanceTimeBy(600)
        compose.waitForIdle()
        assertNull(state.place)
        // Two quick taps zoom in and open nothing.
        compose.onNodeWithTag("geo-explore-map").performTouchInput { doubleClick(sea) }
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
        assertNull(state.place)
        compose.onNodeWithTag("geo-zoom-reset").assertIsDisplayed()

        // Tap, then press and slide, as in Google Maps: down zooms in, up zooms out, and no card is left open — on a dot too.
        fun zoom() = compose.onNodeWithTag("geo-explore-map").fetchSemanticsNode().config[SemanticsProperties.StateDescription].removePrefix("zoom ").toDouble()
        fun slide(at: Offset, dy: Float) {
            compose.onNodeWithTag("geo-explore-map").performTouchInput {
                click(at)
                advanceEventTime(120)
                down(at)
                repeat(10) { moveBy(Offset(0f, dy * density / 10)) }
                up()
            }
            compose.mainClock.advanceTimeBy(1_000)
            compose.waitForIdle()
        }
        compose.onNodeWithTag("geo-zoom-reset").performClick()
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
        assertEquals(1.0, zoom(), 0.02)
        slide(sea, 100f)
        assertEquals(2.0, zoom(), 0.25)
        slide(sea, -60f)
        assertEquals(1.3, zoom(), 0.25)
        assertNull(state.place)
        compose.onNodeWithTag("geo-zoom-reset").performClick()
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
        slide(dotAt("national", "major", "shandong.qingdao"), 100f)
        assertNull(state.place)
        assertEquals(2.0, zoom(), 0.25)
    }

    @Test
    fun practiseTheseAsksOnlyForThoseAndKeepsNothing() {
        val h = FakeGeographyHost()
        val state = playedMajor(h)
        assertEquals(1, h.recorded.size)
        val need = Geography.practiceIds(Geography.summary(state.round!!))
        assertEquals(11, need.size)
        compose.onNodeWithTag("geo-practise").assertTextContains("Practise these 11").performClick()
        compose.waitForIdle()
        assertEquals(GeoScreen.PLAY, state.screen)
        assertEquals(need.toSet(), state.round!!.required.toSet())
        assertEquals(true, h.tracked.last { it.first == "geography.round_start" }.second["practice"])
        compose.runOnIdle { state.submit("北京") }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-feedback").assertTextContains("北京 — not one of these 11", substring = true)
        compose.runOnIdle { state.submit(need.joinToString(" ") { Geography.place(it)!!.hanzi }) }
        compose.waitUntil(5_000) { state.screen == GeoScreen.END }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-score").assertTextContains("Got them all", substring = true)
        compose.onNodeWithTag("geo-practice-note").performScrollTo().assertIsDisplayed()
        // Not a perfect day, not a day without one: nothing was kept or uploaded.
        assertEquals(1, h.recorded.size)
        assertEquals(1, state.results.size)
        assertNull(state.pending)
        assertEquals(true, h.tracked.last { it.first == "geography.round_end" }.second["practice"])
        compose.onNodeWithTag("geo-whole").performClick()
        compose.waitForIdle()
        assertEquals(19, state.round!!.required.size)
    }

    @Test
    fun exploreFromTheHubCountsNothing() {
        val h = FakeGeographyHost()
        val state = GeographyState(h)
        compose.setContent { LabTheme { GeographyGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-explore-tier2_south").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(GeoScreen.EXPLORE, state.screen)
        assertEquals("geography.explore_open" to mapOf<String, Any?>("round" to "national", "stage" to "tier2_south"), h.tracked.last())
        tapMap(dotAt("national", "tier2_south", "yunnan.kunming"))
        assertEquals("yunnan.kunming", state.place)
        assertEquals("hub", h.tracked.last().second["from"])
        compose.onNodeWithTag("geo-place-close").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("geo-done").performClick()
        compose.waitForIdle()
        assertEquals(GeoScreen.HUB, state.screen)
        // The provinces' tiles explore too.
        compose.onNodeWithTag("geo-tile-explore").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("geo-city-round-sichuan").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals("cities" to "sichuan", state.explore)
        assertTrue(h.recorded.isEmpty() && state.results.isEmpty())
    }

    @Test
    fun aPictureIsFetchedOnceThenKept() = runBlocking {
        val dir = Files.createTempDirectory("geo-photos").toFile()
        // A picture of its own: the Lab's CI checkout has no frontend/ folder.
        val webp = java.io.ByteArrayOutputStream().also {
            android.graphics.Bitmap.createBitmap(96, 54, android.graphics.Bitmap.Config.ARGB_8888).compress(android.graphics.Bitmap.CompressFormat.WEBP_LOSSY, 80, it)
        }.toByteArray()
        var asked = 0
        var online = true
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            asked++
            if (!online) throw java.io.IOException("offline")
            val known = chain.request().url.encodedPath == "/geography/photos/guangdong-guangzhou-1.webp"
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .header("Content-Type", if (known) "image/webp" else "text/html")
                .body((if (known) webp else "<html>".toByteArray()).toResponseBody((if (known) "image/webp" else "text/html").toMediaType())).build()
        }.build()
        val store = GeoPhotoStore(dir, "https://app.example", http)
        assertEquals(96, assertNotNull(store.image("guangdong-guangzhou-1.webp")).width)
        online = false
        assertNotNull(store.image("guangdong-guangzhou-1.webp"))
        assertEquals(1, asked)
        // Never seen and offline, the app's own page for an unknown path, a path that isn't a picture's: no picture, no crash.
        assertNull(store.image("hubei-wuhan-1.webp"))
        online = true
        assertNull(store.image("nowhere-1.webp"))
        assertNull(store.image("../secret"))
        dir.deleteRecursively()
        Unit
    }
}
