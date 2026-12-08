package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSearchResult
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.homework.PassStudyCardScreenshots
import dev.jeromeswannack.chineselearning.lab.ui.study.CardStartState
import dev.jeromeswannack.chineselearning.lab.ui.study.LISTEN_REAL_AROUND_TAG
import dev.jeromeswannack.chineselearning.lab.ui.study.LISTEN_REAL_ROW_TAG
import dev.jeromeswannack.chineselearning.lab.ui.study.LISTEN_ROW_TAG
import dev.jeromeswannack.chineselearning.lab.ui.study.ListenSeeds
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyActions
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyPhase
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyScreen
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * 🎧 Real voices under the sentences (docs/STUDY_SESSION.md "Real voices under the sentences"): a listening card's
 * "Listen in context" lists its full four TTS sentences, then real rows under them — the card's own lesson first,
 * never his own voice, audio only; the answer side opens "Heard in your audio" with those lines first; a reading
 * card's answer side has the section too — in the study session and the homework pass. `real-voices-listen-*.png`.
 * Made-up lines, names and sources only (the phone's search is a preview here, never the network).
 */
class RealVoicesListenScreenshotTest : LabScreenshotTest() {
    private val tutor = RealVoiceMatch(
        id = "call:p1:4:0", src = "call:p1", kind = "call", source_id = "p1", title = "Minghui in your lesson", label = "3 Oct",
        playable = "clip", segment_count = 60, group_id = "c1", preferred = true,
        segment = RealVoiceSegment(4, 62_000, 66_500, "服务员，我们要点菜。", null, "Waiter, we'd like to order.", "Minghui"),
        char_start = 0, char_end = 3, word_start_ms = 62_100, word_end_ms = 63_000, approx = true, exact = true,
    )
    private val mine = tutor.copy(
        id = "call:p2:9:2", src = "call:p2", source_id = "p2", title = "Jerome in your lesson", own_voice = true,
        segment = RealVoiceSegment(9, 140_000, 143_000, "那个，呃，服务员。", null, "That, um, waiter.", "Jerome"),
        char_start = 5, char_end = 8, word_start_ms = 141_900, word_end_ms = 142_600,
    )
    private val podcast = RealVoiceMatch(
        id = "podcast:pe_1:3:2", src = "podcast:pe_1", kind = "podcast", source_id = "pe_1",
        title = "Episode 3: Eating out", label = "Made-up Mandarin Chat", playable = "clip", segment_count = 40,
        segment = RealVoiceSegment(3, 15_000, 18_800, "那个服务员很热情。", null, "That waiter is very friendly.", "1"),
        char_start = 2, char_end = 5, word_start_ms = 15_600, word_end_ms = 16_400, exact = true,
    )
    private val result = RealVoiceSearchResult("服务员", listOf(tutor, podcast, mine), 3, 3)

    @Before fun setUp() {
        ListenSeeds.fixed = "rv-test"
        RealVoicesStore.enabled.value = true
        RealVoicesStore.preview = mapOf("服务员" to result)
    }

    @After fun tearDown() {
        ListenSeeds.fixed = null
        RealVoicesStore.enabled.value = false
        RealVoicesStore.preview = null
    }

    // The card's sentence + four set sentences: more than the four a showing offers.
    private val sentences = PassStudyCardScreenshots.sentences + listOf(
        SentenceEntity("s3", "n1", 2, "服务员，请给我一杯水。", "fúwùyuán, qǐng gěi wǒ yì bēi shuǐ.", "Waiter, a glass of water, please.", null, "core", null),
        SentenceEntity("s4", "n1", 3, "这家店的服务员都很年轻。", "zhè jiā diàn de fúwùyuán dōu hěn niánqīng.", "The waiters in this shop are all young.", null, "collocation", null),
    )

    private fun ui(type: String) = StudyUi(StudyPhase.Showing(PassStudyCardScreenshots.view(type).copy(sentences = sentences)), PassStudyCardScreenshots.ui().counts, online = true)

    /** The real rows sit under every TTS sentence row. */
    private fun assertRealUnderSentences() {
        val tts = compose.onAllNodesWithTag(LISTEN_ROW_TAG).fetchSemanticsNodes()
        val real = compose.onAllNodesWithTag(LISTEN_REAL_ROW_TAG).fetchSemanticsNodes()
        assertEquals(4, tts.size)
        assertEquals(2, real.size)
        assertTrue(real.minOf { it.boundsInRoot.top } >= tts.maxOf { it.boundsInRoot.bottom })
    }

    private fun show(type: String, revealed: Boolean, pass: Boolean, name: String) {
        compose.setContent {
            LabTheme {
                StudyScreen(
                    ui(type), playingKey = null, actions = StudyActions(), cardStart = CardStartState(flipped = revealed), autoplay = false,
                    pass = if (pass) PassStudyCardScreenshots.pass() else null,
                )
            }
        }
        repeat(6) {
            compose.mainClock.advanceTimeBy(400)
            compose.waitForIdle()
        }
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    @Test fun studyListeningQuestion() {
        show(CardTypes.AUDIO_TO_HANZI, revealed = false, pass = false, name = "real-voices-listen-01-question")
        // Four TTS sentences, then the lesson's line and the podcast's — never his own; no text anywhere.
        assertRealUnderSentences()
        compose.onNodeWithText("🎧 Real · lesson · 3 Oct · Minghui").assertExists()
        // Which podcast it came from (Dec 2026): the show and the episode — neither says 服务员.
        compose.onNodeWithText("🎧 Real · Made-up Mandarin Chat · Episode 3: Eating out").assertExists()
        // ⟲ Around: the line with the one before and after, audio only — on both rows.
        assertEquals(2, compose.onAllNodesWithTag(LISTEN_REAL_AROUND_TAG).fetchSemanticsNodes().size)
        compose.onNodeWithText("服务员，我们要点菜。", substring = true).assertDoesNotExist()
    }

    @Test fun studyListeningAnswer() {
        show(CardTypes.AUDIO_TO_HANZI, revealed = true, pass = false, name = "real-voices-listen-02-answer")
        // Collapsed until tapped (Dec 2026: the example sentences come first); a tap opens it.
        compose.onNodeWithText("Your own voice (1)").assertDoesNotExist()
        compose.onNodeWithText("Heard in your audio", substring = true).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()
        compose.onNodeWithText("Your own voice (1)").assertExists()
        // Each line's source is a link to it at that moment (the transcript around it).
        assertTrue(compose.onAllNodesWithTag("real-voice-source-link").fetchSemanticsNodes().isNotEmpty())
        compose.onRoot().captureRoboImage("screenshots/real-voices-listen-05-answer-open.png")
    }

    @Test fun passListeningQuestion() {
        show(CardTypes.AUDIO_TO_HANZI, revealed = false, pass = true, name = "real-voices-listen-03-pass-question")
        assertRealUnderSentences()
    }

    @Test fun passReadingAnswer() {
        show(CardTypes.HANZI_TO_MEANING, revealed = true, pass = true, name = "real-voices-listen-04-pass-reading-answer")
        // A reading card's question never has real rows; its answer has the section, open on the lesson.
        assertEquals(0, compose.onAllNodesWithTag(LISTEN_REAL_ROW_TAG).fetchSemanticsNodes().size)
        compose.onAllNodesWithTag("real-voices-section").fetchSemanticsNodes().let { assertEquals(1, it.size) }
    }
}
