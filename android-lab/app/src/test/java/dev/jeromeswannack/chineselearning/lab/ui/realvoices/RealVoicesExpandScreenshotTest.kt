package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Tap the text to read it all (docs/REAL_VOICES.md "Where it shows"; web RealVoices.test.tsx): collapsed, a match past
 * the first two lines shows as a window around it ("…上班，到现在已经五年了，他的工作态度一直很好…"); a tap on the text opens
 * the row (the whole line and its English); ▶ / Word / ⋯ don't. `real-voices-expand-*.png`. Made-up lines and sources.
 */
class RealVoicesExpandScreenshotTest : LabScreenshotTest() {
    private val long = "他大学毕业以后去北京的一家大医院上班，到现在已经五年了，他的工作态度一直很好，同事们都很喜欢他。"
    private fun match(id: String, i: Int, text: String, word: String, en: String) = RealVoiceMatch(
        id = id, src = "podcast:pe_1", kind = "podcast", source_id = "pe_1",
        title = "Episode 7: Work and life", label = "Made-up Mandarin Chat", playable = "clip", segment_count = 40,
        segment = RealVoiceSegment(i, i * 5_000L, i * 5_000L + 4_500, text, null, en, "1"),
        char_start = text.indexOf(word), char_end = text.indexOf(word) + word.length,
        word_start_ms = i * 5_000L + 2_000, word_end_ms = i * 5_000L + 2_600, exact = true,
    )
    private val first = match(
        "podcast:pe_1:12:30", 12, long, "态度",
        "After graduating he went to work at a big hospital in Beijing; it's been five years, his attitude at work has always been good and his colleagues all like him.",
    )
    private val short = match("podcast:pe_1:20:2", 20, "你的态度很重要。", "态度", "Your attitude matters.")
    private val matches = listOf(first, short)

    private fun render(name: String, after: () -> Unit = {}) {
        compose.setContent {
            var expanded by remember { mutableStateOf(setOf<String>()) }
            LabTheme {
                Box(Modifier.fillMaxSize().background(Lab.colors.card).padding(16.dp)) {
                    RealVoicesContent(
                        RealVoicesUi(state = RealVoicesState.Ready(matches), open = true, expanded = expanded),
                        RealVoicesActions(onToggleText = { m -> expanded = if (m.id in expanded) expanded - m.id else expanded + m.id }),
                    )
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
        after()
        compose.mainClock.advanceTimeBy(600)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    @Test fun collapsedShowsTheMatch() {
        render("real-voices-expand-01-collapsed")
        val zh = compose.onAllNodesWithTag("real-voice-zh", useUnmergedTree = true).onFirst()
        val text = zh.fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text }
        assertTrue(text, text.startsWith("…") && text.contains("工作态度"))
        // The short line shows whole (never a window).
        val short = compose.onAllNodesWithTag("real-voice-zh", useUnmergedTree = true)[1]
            .fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text }
        assertEquals("你的态度很重要。", short)
    }

    @Test fun tapOpensAndCloses() {
        render("real-voices-expand-02-expanded") {
            compose.onAllNodesWithTag("real-voice-expand").onFirst().performClick()
        }
        compose.onAllNodesWithTag("real-voice-zh", useUnmergedTree = true).onFirst().assertTextEquals(long)
        compose.onAllNodesWithTag("real-voice-expand").onFirst().performClick()
        compose.waitForIdle()
        val text = compose.onAllNodesWithTag("real-voice-zh", useUnmergedTree = true).onFirst()
            .fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text }
        assertTrue(text, text.startsWith("…"))
    }

    @Test fun buttonsDontToggle() {
        render("real-voices-expand-03-buttons") {
            compose.onAllNodesWithTag("real-voice-play-word").onFirst().performClick()
            compose.onAllNodesWithTag("real-voice-play-sentence").onFirst().performClick()
        }
        val text = compose.onAllNodesWithTag("real-voice-zh", useUnmergedTree = true).onFirst()
            .fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text }
        assertTrue(text, text.startsWith("…"))
    }
}
