package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.runtime.CompositionLocalProvider
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorerController
import dev.jeromeswannack.chineselearning.lab.ui.explorer.LocalExplorer
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * 🗺️ The summary's places open the word explorer (Jerome: "make these clickable so I can pull up the characters") — one tap
 * away on the place's card: its 汉字. The in-call map's own tap (any region, a tiny one's ring, a city dot) names the
 * place. The web's twin is in e2e/tests/geography-explore.spec.ts.
 */
class GeographyLookUpTest : LabScreenshotTest() {
    private val map = ChinaMapData.map

    @Test
    fun aTapOnTheMapFindsThePlace() {
        for (r in map.regions.filter { !it.dot }) {
            assertEquals(r.id, geoPlaceAt(map, null, r.label[0].toFloat(), r.label[1].toFloat(), 4f), r.hanzi)
        }
        val hk = map.regions.first { it.id == "xianggang" }
        assertEquals("xianggang", geoPlaceAt(map, null, hk.label[0].toFloat() + 1f, hk.label[1].toFloat(), 10f))
        assertNull(geoPlaceAt(map, null, 2f, 830f, 4f)) // the sea in a corner
        val chengdu = map.regions.first { it.id == "sichuan" }.cities.first { it.hanzi == "成都" }
        assertEquals(chengdu.id, geoPlaceAt(map, "sichuan", chengdu.x.toFloat() + 0.5f, chengdu.y.toFloat(), 3f))
        assertNull(geoPlaceAt(map, "sichuan", 0f, 0f, 3f))
    }

    @Test
    fun aToLearnNameOpensItsCard() {
        var r = Geography.start("provinces", "china", 1_766_000_000_000L)
        r = Geography.answer(r, "广东 四川", 1_766_000_001_000L).round
        r = Geography.end(r, 1_766_000_002_000L, gaveUp = true)
        val tapped = mutableListOf<String>()
        compose.setContent {
            LabTheme { GeographyScreen(GeographyUi(screen = GeoScreen.END, round = r, today = "2026-12-19"), GeographyActions(onOpenPlace = { id, via -> tapped += "$id $via" })) }
        }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-missed-fujian").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(listOf("fujian chip"), tapped)
    }

    @Test
    fun theGameOpensTheExplorerOnTheShortName() {
        val controller = ExplorerController(track = { _, _ -> })
        val h = FakeGeographyHost()
        val state = GeographyState(h)
        compose.setContent { LabTheme { CompositionLocalProvider(LocalExplorer provides controller) { GeographyGame(state, onBack = {}) } } }
        compose.waitForIdle()
        compose.runOnIdle {
            state.start("cities", "sichuan")
            state.submit("成都")
            state.giveUp()
        }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-missed-sichuan.mianyang").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals("sichuan.mianyang", state.place)
        compose.onNodeWithTag("geo-place-characters").performClick()
        compose.waitForIdle()
        assertEquals(ExplorerItem.Word("绵阳", "Miányáng", "Mianyang"), controller.stack.lastOrNull())
    }
}
