package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test

/**
 * 🎧 Real voices — recorded lessons (docs/REAL_VOICES.md "Lessons"): `real-voices-lesson-*.png`.
 * A card made in a lesson hears that lesson first. Made-up lines, names and sources only.
 */
class RealVoicesLessonScreenshotTest : LabScreenshotTest() {
    private val tutor = RealVoiceMatch(
        id = "call:p1:4:3", src = "call:p1", kind = "call", source_id = "p1", title = "Minghui in your lesson", label = "3 Oct",
        playable = "clip", segment_count = 60, group_id = "c1", preferred = true,
        segment = RealVoiceSegment(4, 62_000, 66_500, "我们明天去银行开个账户吧。", null, "Let's open an account at the bank tomorrow.", "Minghui"),
        char_start = 5, char_end = 7, word_start_ms = 63_300, word_end_ms = 63_800, approx = true, exact = true,
    )
    private val mine = tutor.copy(
        id = "call:p2:9:2", src = "call:p2", source_id = "p2", title = "Jerome in your lesson", own_voice = true,
        segment = RealVoiceSegment(9, 140_000, 143_000, "我想去银行取钱。", null, "I want to go to the bank to take out money.", "Jerome"),
        char_start = 3, char_end = 5, word_start_ms = 140_900, word_end_ms = 141_400,
    )
    private val podcast = RealVoiceMatch(
        id = "podcast:pe_1:3:5", src = "podcast:pe_1", kind = "podcast", source_id = "pe_1",
        title = "Episode 3: Errands", label = "Made-up Mandarin Chat", playable = "clip", segment_count = 40,
        segment = RealVoiceSegment(3, 15_000, 18_800, "我们今天去银行取钱吧。", null, "Let's go to the bank to get money today.", "1"),
        char_start = 5, char_end = 7, word_start_ms = 16_250, word_end_ms = 16_730, exact = true,
    )
    private val matches = RealVoices.order(listOf(podcast, mine, tutor), 12)

    @Test fun lessonFirst() = shoot("real-voices-lesson-01-card") {
        Column(Modifier.padding(16.dp)) {
            RealVoicesContent(RealVoicesUi(RealVoicesState.Ready(matches)), RealVoicesActions())
        }
    }

    @Test fun questionSide() = shoot("real-voices-lesson-02-question-side") {
        Column(Modifier.padding(16.dp)) {
            Text("LISTEN IN CONTEXT", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth())
            RealVoiceQuestionContent(RealVoices.questionSide(matches), playing = null, played = emptySet(), notice = null, onPlay = { _, _, _, _ -> })
        }
    }
}
