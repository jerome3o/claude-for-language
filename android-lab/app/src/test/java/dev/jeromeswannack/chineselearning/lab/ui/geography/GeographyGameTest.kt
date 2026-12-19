package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldTags
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.runBlocking
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * 🗺️ China map in the Lab app — the web's e2e/tests/geography.spec.ts on the phone: typed names (several at once)
 * fill in, a repeat and a city say so, 💡 Hint shows 上＿ then 上海 + pinyin, naming it counts "with a hint", I give up
 * shows the end screen with the missed, and the round is kept + queued; three perfect days (from the server) open
 * 北京's districts.
 */
class GeographyGameTest : LabScreenshotTest() {
    private fun click(tag: String) {
        compose.onNodeWithTag(tag).performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun type(text: String) {
        compose.onNodeWithTag(VoiceTextFieldTags.TEXT).performTextInput(text)
        compose.onNodeWithTag(VoiceTextFieldTags.TEXT).performImeAction()
        compose.waitForIdle()
    }

    @Test
    fun aProvincesRoundFromTheHubToTheEnd() {
        val h = FakeGeographyHost()
        val state = GeographyState(h)
        compose.setContent { LabTheme { GeographyGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-round2").assertTextContains("Opens once you can name all the provinces", substring = true)
        click("geo-start-provinces")
        assertEquals(GeoScreen.PLAY, state.screen)
        assertEquals("geography.round_start" to mapOf("round" to "provinces", "offline" to false), h.tracked.first())

        type("广东省、四川 北京市浙江 成都")
        compose.onNodeWithTag("geo-count").assertTextContains("4 / 34")
        compose.onNodeWithTag("geo-feedback").assertTextContains("✓ 广东 · 四川 · 北京 · 浙江", substring = true)
        compose.onNodeWithTag("geo-feedback").assertTextContains("成都 is a city in 四川", substring = true)
        assertEquals(1, h.rights)
        type("四川")
        compose.onNodeWithTag("geo-feedback").assertTextContains("四川 — already named", substring = true)

        click("geo-hint")
        compose.onNodeWithTag("geo-hint-chip", useUnmergedTree = true).assertTextContains("上＿", substring = true)
        assertEquals("shanghai", state.round?.hint?.id)
        click("geo-hint")
        compose.onNodeWithTag("geo-hint-chip", useUnmergedTree = true).assertTextContains("Shànghǎi", substring = true)
        compose.onNodeWithTag("geo-hint").assertIsNotEnabled()
        type("上海")
        compose.onNodeWithTag("geo-feedback").assertTextContains("✓ 上海 (with a hint)", substring = true)

        click("geo-give-up")
        assertEquals(GeoScreen.END, state.screen)
        compose.onNodeWithTag("geo-stats").assertTextContains("4 unaided", substring = true)
        compose.onNodeWithTag("geo-stats").assertTextContains("1 with a hint", substring = true)
        compose.onNodeWithTag("geo-stats").assertTextContains("29 missed", substring = true)
        compose.onNodeWithTag("geo-missed-xianggang").performScrollTo().assertTextContains("香港", substring = true)

        val kept = assertNotNull(h.recorded.singleOrNull())
        assertEquals(listOf("guangdong", "sichuan", "beijing", "zhejiang"), kept.unaided)
        assertEquals(listOf("shanghai"), kept.hinted)
        assertEquals("2026-12-19", kept.study_day)
        assertEquals("lab", kept.client)
        assertTrue(kept.gave_up)
        assertEquals(1, h.uploads)
        val end = h.tracked.first { it.first == "geography.round_end" }.second
        assertEquals(mapOf("round" to "provinces", "named" to 5, "total" to 34, "hinted" to 1, "hints" to 2, "gave_up" to true, "perfect" to false, "mastered" to false), end)

        compose.onNodeWithTag("geo-done").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("geo-round1-today", useUnmergedTree = true).assertTextContains("5 / 34", substring = true)
    }

    @Test
    fun threePerfectDaysOpenBeijingsDistricts() {
        val h = FakeGeographyHost(remote = GeographySamples.provincesMastered())
        val state = GeographyState(h)
        runBlocking { state.load() }
        compose.setContent { LabTheme { GeographyGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-round1").assertTextContains("Mastered", substring = true)
        click("geo-city-round-beijing")
        assertEquals("beijing", state.round?.scope)
        type("朝阳区 海淀 东城 西城 天津")
        compose.onNodeWithTag("geo-count").assertTextContains("4 / 16")
        compose.onNodeWithTag("geo-feedback").assertTextContains("天津 is a province", substring = true)
    }

    @Test
    fun namingEveryPlaceEndsTheRoundAsPerfect() {
        val h = FakeGeographyHost()
        val state = GeographyState(h)
        compose.mainClock.autoAdvance = false
        compose.setContent { LabTheme { GeographyGame(state, onBack = {}) } }
        compose.mainClock.advanceTimeBy(100)
        state.start("cities", "hainan")
        compose.mainClock.advanceTimeBy(100)
        state.submit("海口 三亚 儋州")
        compose.mainClock.advanceTimeBy(GEO_FINISH_DELAY_MS + 200)
        compose.waitForIdle()
        assertEquals(GeoScreen.END, state.screen)
        assertEquals(1, h.dones)
        compose.onNodeWithTag("geo-score").assertTextContains("Every one, no hints", substring = true)
    }

    @Test
    fun round3LearnAndRecall() {
        val h = FakeGeographyHost()
        val state = GeographyState(h)
        compose.setContent { LabTheme { GeographyGame(state, onBack = {}) } }
        compose.waitForIdle()
        click("geo-facts-round-sichuan")
        assertEquals(GeoScreen.FACTS, state.screen)
        compose.onNodeWithTag("geo-fact-sichuan.capital").assertExists()

        // Learn: a take that matches counts as said (kept + queued); close doesn't.
        state.factOutcome("sichuan.food", "close", "food")
        state.factOutcome("sichuan.capital", "match", "capital")
        compose.waitForIdle()
        compose.onNodeWithTag("geo-fact-said-sichuan.capital", useUnmergedTree = true).assertExists()
        val learn = assertNotNull(h.factsRecorded.lastOrNull())
        assertEquals("facts_learn", learn.kind)
        assertEquals(listOf("sichuan.capital"), learn.facts)
        assertEquals(mapOf("result" to "match", "topic" to "capital", "first" to true), h.tracked.last { it.first == "geography.fact_said" }.second)

        // Recall offline: the message, nothing kept.
        click("geo-facts-recall")
        runBlocking { state.submitRecall("四川的省会是成都") }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-recall-error", useUnmergedTree = true).assertTextContains("needs a connection", substring = true)

        // Recall online: the claims, 3 accurate reached, kept.
        h.check = GeographySamples.sichuanCheck
        runBlocking { state.submitRecall("四川的省会是成都。川菜很麻辣。四川在海边。成都有很多茶馆。四川人很热情") }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-recall-score", useUnmergedTree = true).assertTextContains("3 / 3 accurate", substring = true)
        compose.onNodeWithTag("geo-claim-2").assertTextContains("Sichuan is inland", substring = true)
        val recall = h.factsRecorded.last()
        assertEquals("facts_recall", recall.kind)
        assertEquals(listOf("sichuan.capital", "sichuan.food"), recall.facts)
        assertEquals(5, recall.claims)
        assertEquals(3, recall.accurate)
        assertEquals(1, h.dones)
        assertEquals(mapOf("claims" to 5, "accurate" to 3, "inaccurate" to 1, "unsure" to 1, "facts" to 2, "lang" to "zh"), h.tracked.last { it.first == "geography.fact_check" }.second)
    }
}
