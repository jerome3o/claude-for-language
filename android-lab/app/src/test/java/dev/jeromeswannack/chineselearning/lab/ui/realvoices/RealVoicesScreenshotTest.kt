package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ContextState
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test

/** 🎧 Real voices (docs/REAL_VOICES.md): `real-voices-*.png`. Made-up lines and sources only. */
class RealVoicesScreenshotTest : LabScreenshotTest() {
    private fun seg(i: Int, text: String, english: String?, speaker: String? = "1") =
        RealVoiceSegment(i, i * 5000L, i * 5000L + 3800, text, null, english, speaker)

    private val podcast = RealVoiceMatch(
        id = "podcast:pe_1:3:5", src = "podcast:pe_1", kind = "podcast", source_id = "pe_1",
        title = "Episode 3: Errands", label = "Made-up Mandarin Chat", playable = "clip", segment_count = 40,
        segment = seg(3, "我们今天去银行取钱吧。", "Let's go to the bank to get money today."),
        char_start = 5, char_end = 7, word_start_ms = 16_250, word_end_ms = 16_730, exact = true,
    )
    private val podcast2 = podcast.copy(
        id = "podcast:pe_2:12:2", src = "podcast:pe_2", source_id = "pe_2", title = "Episode 7: Money talk", label = "Slow Chinese Made Up",
        segment = seg(12, "你的银行卡在哪里？", "Where is your bank card?", "2"), char_start = 2, char_end = 4, approx = true, exact = false,
    )
    private val video = RealVoiceMatch(
        id = "video:abc:4:1", src = "video:abc", kind = "video", source_id = "abc", title = "A made-up family drama, episode 1",
        label = "Made-up Channel", playable = "youtube", segment_count = 30,
        segment = seg(4, "你去银行了吗？", null, null), char_start = 2, char_end = 4, word_start_ms = 20_600, word_end_ms = 21_100, approx = true, exact = true,
    )
    private val matches = listOf(podcast, video, podcast2)

    @Test fun explorerSection() = shoot("real-voices-01-section") {
        Column(Modifier.padding(16.dp)) {
            RealVoicesContent(RealVoicesUi(RealVoicesState.Ready(matches), playing = "${podcast.id}:word"), RealVoicesActions())
        }
    }

    @Test fun moreContext() = shoot("real-voices-02-more-context") {
        val ctx = RowContext(ContextState(1, 1), mapOf(2 to seg(2, "明天下午有空吗？", null, "2"), 4 to seg(4, "好的，我们一起去吧。", null)))
        Column(Modifier.padding(16.dp)) {
            RealVoicesContent(RealVoicesUi(RealVoicesState.Ready(listOf(podcast)), context = mapOf(podcast.id to ctx)), RealVoicesActions())
        }
    }

    @Test fun questionSide() = shoot("real-voices-03-question-side") {
        Column(Modifier.padding(16.dp)) {
            Text("LISTEN IN CONTEXT", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth())
            RealVoiceQuestionContent(RealVoices.questionSide(matches), playing = null, played = setOf("${podcast.id}:sentence"), notice = null, onPlay = { _, _, _, _ -> })
        }
    }

    @Test fun emptyAndSettings() = shoot("real-voices-04-empty-and-setting") {
        Column(Modifier.padding(16.dp)) {
            RealVoicesSettingsView(on = true) {}
            RealVoicesContent(RealVoicesUi(RealVoicesState.Ready(emptyList()), showEmpty = true), RealVoicesActions(), Modifier.padding(top = 16.dp))
        }
    }
}
