package dev.jeromeswannack.chineselearning.lab.ui.watch

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowTags
import androidx.compose.ui.test.onNodeWithContentDescription
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals

/**
 * 📺 Watch (docs/WATCH.md "When the video doesn't play" / "Listen first"): a failed player says why IN
 * the player's place — the player itself is gone, never covered — with Open on YouTube (and Try again
 * when it may help); in listen first a played row stays covered until tapped, and its time plays from it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class WatchPlayerProblemTest {
    @get:Rule val compose = createComposeRule()

    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun reset() = DeviceWords.setForTests(null)

    @Test fun embeddingOffBecomesTheReaderWithTheAppVoice() {
        var opened = 0
        var retried = 0
        var myAudio = 0
        var toggled = 0
        var shadowed = 0
        var playerDrawn = false
        val ui = WatchSamples.player(positionMs = 2_000).copy(ready = false, playing = false, focus = 0, playerProblem = Watch.playerProblem(Watch.PlayerFailure.Error(150)))
        compose.setContent {
            LabTheme {
                WatchPlayerScreen(
                    ui,
                    WatchPlayerActions(onOpenOnYouTube = { opened++ }, onRetryPlayer = { retried++ }, onOpenMyAudio = { myAudio++ }, onToggle = { toggled++ }, onShadow = { shadowed++ }),
                ) { m -> playerDrawn = true; VideoStandIn(m) }
            }
        }
        compose.onNodeWithTag(WatchTags.PROBLEM).assertIsDisplayed()
        compose.onNodeWithText("This video can't play inside the app").assertIsDisplayed()
        compose.onNodeWithText(Watch.READER_REAL_VOICES).assertIsDisplayed()
        compose.onNodeWithText("▶ Watch on YouTube ↗").performClick()
        assertEquals(1, opened)
        compose.onNodeWithText("🎧 My audio").performClick()
        assertEquals(1, myAudio)
        assertEquals(0, compose.onAllNodesWithTextCount("Try again"))
        assertEquals(false, playerDrawn)
        // The line card says whose voice it is; ▶ reads on with the app voice; 🗣 Shadow starts.
        compose.onNodeWithTag(WatchTags.READER_VOICE, useUnmergedTree = true).assertExists()
        compose.onNodeWithContentDescription("Read on with the app voice").performClick()
        assertEquals(1, toggled)
        compose.onNodeWithTag(ShadowTags.START).performClick()
        assertEquals(1, shadowed)
        compose.onNodeWithText("你怎么才回来？饭都凉了。").assertExists()
        assertEquals(0, retried)
    }

    @Test fun didNotLoadOffersTryAgain() {
        var retried = 0
        val ui = WatchSamples.player(positionMs = 0).copy(ready = false, playing = false, playerProblem = Watch.playerProblem(Watch.PlayerFailure.Timeout))
        compose.setContent { LabTheme { WatchPlayerScreen(ui, WatchPlayerActions(onRetryPlayer = { retried++ })) { m -> VideoStandIn(m) } } }
        compose.onNodeWithText("The video didn't load").assertIsDisplayed()
        compose.onNodeWithText("Open on YouTube ↗").assertIsDisplayed()
        compose.onNodeWithText("Try again").performClick()
        assertEquals(1, retried)
    }

    @Test fun listenFirstPlayedRowStaysCoveredUntilTapped() {
        val revealed = mutableListOf<Int>()
        val seeks = mutableListOf<Int>()
        // At 0:13 lines 0–2 have played; none was tapped open.
        val ui = WatchSamples.player(positionMs = 13_400, listenFirst = true)
        compose.setContent { LabTheme { WatchPlayerScreen(ui, WatchPlayerActions(onRevealLine = { revealed += it }, onTapLine = { seeks += it })) { m -> VideoStandIn(m) } } }
        assertEquals(0, compose.onAllNodesWithTextCount("你怎么才回来？饭都凉了。"))
        compose.onNodeWithTag(WatchTags.TRANSCRIPT).performScrollToNode(androidx.compose.ui.test.hasTestTag(WatchTags.line(0)))
        compose.onNodeWithTag(WatchTags.line(0)).performClick() // the row's text → reveal
        assertEquals(listOf(0), revealed)
        compose.onNodeWithTag(WatchTags.lineTime(0)).performClick() // its time → play from there
        assertEquals(listOf(0), seeks)
    }

    @Test fun listenFirstTappedRowShowsWhatWasOpened() {
        val ui = WatchSamples.player(positionMs = 13_400, listenFirst = true).copy(revealed = mapOf(0 to Watch.Reveal.ENGLISH))
        compose.setContent { LabTheme { WatchPlayerScreen(ui, WatchPlayerActions()) { m -> VideoStandIn(m) } } }
        compose.onNodeWithTag(WatchTags.TRANSCRIPT).performScrollToNode(androidx.compose.ui.test.hasTestTag(WatchTags.line(0)))
        compose.onNodeWithText("你怎么才回来？饭都凉了。").assertIsDisplayed()
        compose.onNodeWithText("Why are you only back now? The food's gone cold.").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithTextCount("路上堵车，堵了一个多小时。"))
    }

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextCount(text: String) =
        onAllNodes(androidx.compose.ui.test.hasText(text)).fetchSemanticsNodes().size
}
