package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import kotlin.test.assertEquals

/**
 * Practice per example sentence in the Lab app (docs/STUDY_SESSION.md "Sentence practice history"; core
 * SentenceHistory): the answer side's list leaves hidden sentences out, ⋯ → Show hidden (N) → Show again brings one
 * back; screenshots.
 */
class SentenceHistoryUiTest : LabScreenshotTest() {
    private val note = Samples.note.copy(
        id = "n1", hanzi = "银行", pinyin = "yínháng", english = "bank",
        sentenceClue = "我去银行取钱。", sentenceCluePinyin = "Wǒ qù yínháng qǔ qián.", sentenceClueTranslation = "I go to the bank to get money.",
    )
    private val set = listOf(
        SentenceEntity("s1", "n1", 0, "银行在哪儿？", "Yínháng zài nǎr?", "Where is the bank?", null, "core", null),
        SentenceEntity("s2", "n1", 1, "这家银行几点开门？", "Zhè jiā yínháng jǐ diǎn kāimén?", "What time does this bank open?", null, "core", null),
        SentenceEntity("s3", "n1", 2, "我哥哥在银行工作了十年。", "Wǒ gēge zài yínháng gōngzuòle shí nián.", "My older brother has worked at a bank for ten years.", null, "complex", null),
    )
    private val hiddenS3 = SentenceHistory.Stats(hidden = SentenceHistory.Hidden("2026-10-21T08:00:00.000Z", "too_rare"))

    private fun list(stats: Map<String, SentenceHistory.Stats>, onHide: (String, String) -> Unit = { _, _ -> }, onUnhide: (String) -> Unit = {}) {
        compose.setContent {
            LabTheme {
                Column(Modifier.padding(16.dp)) {
                    SentenceList(note, set, 1, true, null, SentenceActions(), { _, _ -> }, history = SentenceListHistory(stats, onHide, onUnhide))
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
    }

    @Test fun hideAsksForAReason() {
        val hidden = mutableListOf<Pair<String, String>>()
        list(emptyMap(), onHide = { k, r -> hidden += k to r })
        // Long-press the first row (the card's own sentence) → its menu.
        compose.onAllNodesWithTag(SENTENCE_ROW_TAG)[0].performTouchInput { longClick() }
        compose.mainClock.advanceTimeBy(800)
        compose.onNodeWithTag("${SentenceHideTags.REASON}-weird", useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(500)
        assertEquals(listOf(cardRowKey("n1") to "weird"), hidden)
    }

    @Test fun listLeavesHiddenOutUntilShowHidden() {
        val unhidden = mutableListOf<String>()
        list(mapOf("s3" to hiddenS3), onUnhide = { unhidden += it })
        assertEquals(3, compose.onAllNodesWithTag(SENTENCE_ROW_TAG).fetchSemanticsNodes().size)
        compose.onNodeWithText("⋯").performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithText(SentenceHistory.showHiddenLabel(1)).performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithTag(SentenceHideTags.UNHIDE, useUnmergedTree = true).performClick()
        assertEquals(listOf("s3"), unhidden)
    }

    // ---- screenshots

    @Test fun shotHideSheet() = shoot("sentence-history-02-hide-sheet") {
        Column(Modifier.padding(vertical = 24.dp)) {
            androidx.compose.material3.Text("🙈 ${SentenceHistory.HIDE_TITLE}", color = dev.jeromeswannack.chineselearning.lab.ui.theme.Lab.colors.ink, style = androidx.compose.material3.MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
            SentenceHideBody("这家银行几点开门？", "What time does this bank open?", {}, {})
        }
    }

    @Test fun shotShowHidden() {
        list(mapOf("s3" to hiddenS3))
        compose.onNodeWithText("⋯").performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithText(SentenceHistory.showHiddenLabel(1)).performClick()
        compose.mainClock.advanceTimeBy(800)
        compose.onRoot().captureRoboImage("screenshots/sentence-history-03-show-hidden.png")
    }
}
