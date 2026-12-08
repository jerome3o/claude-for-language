package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ContextState
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * "🎧 Heard in your audio" rows (docs/REAL_VOICES.md "Where it shows"): compact, like the example-sentence rows —
 * ▶ the sentence · the text · Word · ⋯ (＋ More context, Open in source) over one small line (English · source).
 * `real-voices-rows-*.png`. Made-up lines, names and sources only.
 */
class RealVoicesRowsScreenshotTest : LabScreenshotTest() {
    private fun seg(i: Int, start: Long, text: String, en: String?, speaker: String?) = RealVoiceSegment(i, start, start + 4_000, text, null, en, speaker)

    private val lesson = RealVoiceMatch(
        id = "call:p1:4:0", src = "call:p1", kind = "call", source_id = "p1", title = "明慧 in your lesson", label = "2 Dec",
        playable = "clip", segment_count = 60, group_id = "c1", preferred = true,
        segment = seg(4, 284_000, "你有什么意见可以直接说。", "If you have any opinions, just say so.", "明慧"),
        char_start = 4, char_end = 6, word_start_ms = 284_900, word_end_ms = 285_600, approx = true, exact = true,
    )
    private val lesson2 = lesson.copy(
        id = "call:p1:9:0", segment = seg(9, 301_000, "大家的意见都不一样。", "Everyone's opinions are different.", "明慧"),
        char_start = 3, char_end = 5, word_start_ms = 301_800, word_end_ms = 302_400,
    )
    private val conversation = RealVoiceMatch(
        id = "conversation:k1:2:0", src = "conversation:k1", kind = "conversation", source_id = "k1", title = "Coffee with 小林", label = "28 Nov",
        playable = "clip", segment_count = 30,
        segment = seg(2, 12_000, "我没有意见，你决定吧。", "I don't mind, you decide.", "小林"),
        char_start = 3, char_end = 5, word_start_ms = 12_500, word_end_ms = 13_100, exact = true,
    )
    private val podcast = RealVoiceMatch(
        id = "podcast:pe_1:3:2", src = "podcast:pe_1", kind = "podcast", source_id = "pe_1",
        title = "Episode 3: At work", label = "Made-up Mandarin Chat", playable = "clip", segment_count = 40,
        segment = seg(3, 15_000, "老板很重视大家的意见。", null, "1"),
        char_start = 8, char_end = 10, word_start_ms = 15_600, word_end_ms = 16_400, exact = true,
    )
    private val matches = listOf(lesson, lesson2, conversation, podcast)

    private fun render(ui: RealVoicesUi, name: String, after: () -> Unit = {}) {
        compose.setContent {
            LabTheme {
                Box(Modifier.fillMaxSize().background(Lab.colors.card).padding(16.dp)) {
                    RealVoicesContent(ui, RealVoicesActions(onMoreContext = {}, onOpen = { _, _ -> }))
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
        after()
        compose.mainClock.advanceTimeBy(600)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    private val ready = RealVoicesUi(state = RealVoicesState.Ready(matches), open = true)

    @Test fun rows() {
        render(ready, "real-voices-rows-01-compact")
        val rows = compose.onAllNodesWithTag("real-voice-row").fetchSemanticsNodes()
        assertTrue(rows.size == 4)
        // About two lines a row, like the example sentences — not a big card per match (Jerome: "these blocks are huge").
        for (r in rows) assertTrue("row ${r.boundsInRoot.height}", r.boundsInRoot.height < 110 * r.layoutInfo.density.density)
    }

    @Test fun menuOpen() {
        render(ready, "real-voices-rows-02-menu") {
            compose.onAllNodesWithTag("real-voice-menu").onFirst().performClick()
        }
        compose.onNodeWithTag("real-voice-more-context").assertExists()
        compose.onNodeWithTag("real-voice-open").assertExists()
    }

    @Test fun contextOpen() {
        val ctx = RowContext(
            state = ContextState(1, 1),
            segments = mapOf(
                3 to seg(3, 280_000, "那我们开始讨论吧。", null, "明慧"),
                5 to seg(5, 288_000, "好，我先说。", null, "明慧"),
            ),
        )
        render(ready.copy(context = mapOf(lesson.id to ctx)), "real-voices-rows-03-more-context")
        assertTrue(compose.onAllNodesWithTag("real-voice-context").fetchSemanticsNodes().size == 2)
    }
}
