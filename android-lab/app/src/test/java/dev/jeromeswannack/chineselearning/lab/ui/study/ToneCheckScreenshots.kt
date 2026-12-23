package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.settings.ToneCheckSettingsView
import org.junit.Test

/**
 * The tone check on a spoken answer (docs/STUDY_SESSION.md "Tone check"): 只有 said and heard as 只有, but Azure scores
 * 只's final low → ≈ "Tones: 只 may be off — should be zhǐ (3rd)", each character a bar to its score with the pass
 * line; a near miss just under the line; every tone right → ✓ Match with "Tones ✓"; a tile tapped → its numbers; the
 * check couldn't run → ✓ Match + "Tones not checked"; and Settings → Cards & answers → Tone check.
 * `study-tone-check-NN-*`.
 */
class ToneCheckScreenshots : LabScreenshotTest() {
    private val now = Js.parseDate("2026-12-10T09:30:00.000Z")
    private val zhiyou = Samples.note.copy(
        hanzi = "只有", pinyin = "zhǐyǒu", english = "only",
        funFacts = "**只** (zhǐ) only + **有** (yǒu) to have — \"only (there is)\".\n- 只有你知道。Only you know.\n- 只 is 3rd tone here; 一只猫 uses the measure word zhī (1st).",
    )

    private fun ui(note: NoteEntity, tone: ToneCheckUi?): StudyUi {
        val state = CardScheduler.initialCardState()
        val card = QueueCard("c-${note.hanzi}", note.id, "d1", CardTypes.MEANING_TO_HANZI, state)
        val view = CardView(card, note, Samples.sentences, CardScheduler.intervalPreviews(state, now), emptyList(), 1, "副词 · HSK 2", true, start = CardStartState())
        val spoken = SpokenUi(result = SpokenResult(note.hanzi, submit = true, seq = 1, takePath = "take-1"))
        return StudyUi(
            StudyPhase.Showing(view), Samples.counts, SessionStats(reviews = 14, correct = 12), canUndo = true, online = true, forcedOffline = false,
            extras = CardExtras(spoken = spoken, toneChecks = if (tone != null) mapOf("take-1" to tone) else emptyMap()),
        )
    }

    private val actions = StudyActions(onYouSaidCoach = { _, _ -> }, onYouSaidPlay = {})

    private fun judged(zhi: ToneCheck.CharScore) = ToneCheckUi(
        "done", "只有", ToneCheck.FUSSY, ms = 900,
        result = ToneCheck.judge("Success", listOf(zhi, ToneCheck.CharScore("有", 96.0, "None", true, 97.0, 95.0, 3)), ToneCheck.FUSSY, listOf("zhǐ", "yǒu")),
    )
    private val toneOff = judged(ToneCheck.CharScore("只", 62.0, "None", true, 95.0, 41.0, 3))
    private val nearMiss = judged(ToneCheck.CharScore("只", 81.0, "None", true, 96.0, 70.0, 3)) // under its 82 line (a 3rd tone), over Normal's 80
    private val allRight = judged(ToneCheck.CharScore("只", 93.0, "None", true, 97.0, 90.0, 3))
    private val notChecked = ToneCheckUi("unchecked", "只有", ToneCheck.FUSSY, reason = "timeout", ms = 4000)

    private fun card(name: String, tone: ToneCheckUi?, dark: Boolean = false) =
        shoot(name, dark = dark) { StudyScreen(ui(zhiyou, tone), playingKey = null, actions = actions, autoplay = false) }

    @Test fun toneWrong() {
        card("study-tone-check-01-tone-wrong", toneOff)
        compose.onNodeWithTag("$TONE_CHECK_TAG-fail", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("$SPOKEN_RESULT_TAG-close", useUnmergedTree = true).assertExists()
    }
    @Test fun toneWrongDark() = card("study-tone-check-02-tone-wrong-dark", toneOff, dark = true)
    @Test fun nearMiss() {
        card("study-tone-check-06-near-miss", nearMiss)
        compose.onNodeWithTag("$TONE_CHECK_TAG-fail", useUnmergedTree = true).assertExists()
    }
    @Test fun numbers() {
        card("study-tone-check-01-tone-wrong", toneOff)
        compose.onNodeWithTag("$TONE_CHECK_CHAR_TAG-tone", useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithTag(TONE_CHECK_DETAIL_TAG, useUnmergedTree = true).assertExists()
        compose.onRoot().captureRoboImage("screenshots/study-tone-check-07-numbers.png")
    }
    @Test fun right() {
        card("study-tone-check-03-right", allRight)
        compose.onNodeWithTag("$TONE_CHECK_TAG-pass", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("$SPOKEN_RESULT_TAG-match", useUnmergedTree = true).assertExists()
    }
    @Test fun notChecked() {
        card("study-tone-check-04-not-checked", notChecked)
        compose.onNodeWithTag("$TONE_CHECK_TAG-unchecked", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("$SPOKEN_RESULT_TAG-match", useUnmergedTree = true).assertExists()
    }
    @Test fun setting() = shoot("study-tone-check-05-setting") {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ToneCheckSettingsView(ToneCheck.FUSSY) {}
        }
    }
}
