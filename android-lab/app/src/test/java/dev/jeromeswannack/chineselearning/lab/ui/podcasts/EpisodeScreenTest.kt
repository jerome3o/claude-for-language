package dev.jeromeswannack.chineselearning.lab.ui.podcasts

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts.Reveal
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The podcast episode's segment cards (docs/PODCASTS.md "The player"): the whole card reveals, ▶ plays from there, 🎤 practises. */
class EpisodeScreenTest : LabScreenshotTest() {
    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun reset() = DeviceWords.setForTests(null)

    private val revealed = mutableListOf<Int>()
    private val played = mutableListOf<Int>()
    private val words = mutableListOf<String>()
    private val mics = mutableListOf<Int>()

    private fun show(ui: EpisodeUi, practise: EpisodePractise = EpisodePractise({ SegmentPractiseUi() }, onMic = { mics += it })) {
        compose.setContent {
            LabTheme {
                EpisodeScreen(
                    ui,
                    EpisodeActions(onReveal = { revealed += it }, onPlay = { played += it }, onWord = { w, _ -> words += w.text }),
                    practise = practise,
                )
            }
        }
        compose.waitForIdle()
    }

    /** A tap near the card's bottom edge: the open space under the text, no button there. */
    private fun tapBottomOf(i: Int) {
        compose.onNodeWithTag(EpisodeTags.segment(i)).performTouchInput { click(Offset(centerX, height - 12f)) }
    }

    @Test fun theEmptyBottomOfACoveredCardReveals() {
        show(PodcastSamples.player())
        tapBottomOf(0)
        assertEquals(listOf(0), revealed)
        assertTrue(played.isEmpty())
    }

    @Test fun theEmptyBottomOfAnOpenCardRevealsTheNextLine() {
        show(PodcastSamples.player(reveals = mapOf(0 to Reveal.HANZI)))
        tapBottomOf(0)
        // The header row's empty middle too.
        compose.onNodeWithTag(EpisodeTags.segment(0)).performTouchInput { click(Offset(centerX, 30f)) }
        assertEquals(listOf(0, 0), revealed)
    }

    @Test fun aWordChipOpensTheExplorerAndRevealsNothing() {
        show(PodcastSamples.player(reveals = mapOf(0 to Reveal.HANZI)))
        compose.onAllNodes(hasTestTag("chat-word-chip"), useUnmergedTree = true).onFirst().performClick()
        assertEquals(1, words.size)
        assertTrue(words[0].startsWith("大"))
        assertTrue(revealed.isEmpty())
    }

    @Test fun cornerPlayPlaysFromThereAndRevealsNothing() {
        show(PodcastSamples.player())
        compose.onNodeWithTag(EpisodeTags.segmentPlay(1)).performClick()
        assertEquals(listOf(1), played)
        assertTrue(revealed.isEmpty())
    }

    @Test fun againAndWordsAreGone() {
        show(PodcastSamples.player(current = 1, reveals = mapOf(1 to Reveal.ENGLISH)))
        for (gone in listOf("↻ Again", "➕ Words", "Keep playing")) {
            assertEquals(0, compose.onAllNodes(hasText(gone, substring = true), useUnmergedTree = true).fetchSemanticsNodes().size, gone)
        }
    }

    @Test fun micBesidePlayOnlyOnceTheChineseShows() {
        show(PodcastSamples.player(reveals = mapOf(1 to Reveal.HANZI)))
        assertEquals(0, compose.onAllNodesWithTag(EpisodeTags.segmentMic(0)).fetchSemanticsNodes().size)
        compose.onNodeWithTag(EpisodeTags.segmentMic(1)).assertIsDisplayed().performClick()
        assertEquals(listOf(1), mics)
        assertTrue(revealed.isEmpty())
    }

    @Test fun nowPlayingShowsOnTheCurrentSegmentEvenCovered() {
        show(PodcastSamples.player(current = 0, playing = true), EpisodePractise.preview(emptyMap()))
        compose.onNodeWithTag(EpisodeTags.nowPlaying(0), useUnmergedTree = true).assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithTag(EpisodeTags.nowPlaying(1), useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun aPractisedLongSegmentShowsYouSaidAndTheScore() {
        show(PodcastSamples.player(current = 1, reveals = mapOf(1 to Reveal.ENGLISH)), EpisodePractise.preview(mapOf(1 to PodcastSamples.practised)))
        compose.onNodeWithTag(EpisodeTags.practiseResult(1), useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag(EpisodeTags.practiseScore(1), useUnmergedTree = true).assertIsDisplayed()
    }

    @Test fun aPractisedResultStaysHiddenWhileTheSegmentIsCovered() {
        show(PodcastSamples.player(current = 1), EpisodePractise.preview(mapOf(1 to PodcastSamples.practised)))
        assertEquals(0, compose.onAllNodesWithTag(EpisodeTags.practiseResult(1), useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun aTapOnTheCardWhileRecordingStopsTheTakeInsteadOfRevealing() {
        var stopped = 0
        show(
            PodcastSamples.player(reveals = mapOf(0 to Reveal.HANZI)),
            EpisodePractise({ SegmentPractiseUi() }, stopIfListening = { stopped++; true }),
        )
        tapBottomOf(0)
        assertEquals(1, stopped)
        assertTrue(revealed.isEmpty())
    }
}
