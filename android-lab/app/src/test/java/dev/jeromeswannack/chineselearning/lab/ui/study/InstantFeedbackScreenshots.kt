package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.SentenceFix
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * A read card's word used in a sentence (docs/INSTANT_FEEDBACK.md): "✓ Used in a sentence" + Jev's instant read —
 * nothing at all when nothing is wrong (the box ✓ green: "Quiet when clear"), ≈ Could be more natural with ✨ Say it better /
 * Open in Coach (the box ≈ yellow), ✗ when it makes no sense, the rewrite with its why and ▶ + 🎤 Say it. The word's ✓ is a
 * green pill inside the box, the box the SENTENCE's colour (core InstantFeedback.sentenceTone). The web's
 * read-card-sentence.spec.ts screenshots.
 */
class InstantFeedbackScreenshots : LabScreenshotTest() {
    private val cleanSignals = InstantFeedback.Signals("yes", 0.96, 4, 4, "none", 0.06)
    private fun read(s: InstantFeedback.Signals) = InstantRead(InstantFeedback.route(s), cached = false, ms = 90)
    private val fix = SentenceFix("我明天去银行。", "Wǒ míngtiān qù yínháng.", "I’m going to the bank tomorrow.", "Time (明天) goes before the verb, and 了 isn’t used for the future.")

    @Composable
    private fun Box(said: String, line: InstantLineUi, example: Boolean = false) {
        Column(Modifier.fillMaxSize().background(Lab.colors.background).padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("银行", fontSize = 56.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink)
            YouSaidBox(
                Transcription.compare(said, "银行"), onCoach = {}, sentence = true, expected = "银行",
                footer = if (example) null else ({ InstantSentenceLine(said, "银行", "bank", "session", onCoach = {}, preview = line) }),
                sentenceTone = InstantFeedback.sentenceTone(example, line.read?.result, line.state == "loading"),
                sentenceExample = example,
            )
            Text("yínháng", fontSize = 22.sp, color = Lab.colors.accent)
            Text("bank", fontSize = 22.sp, color = Lab.colors.ink)
        }
    }

    @Test fun clean() = shoot("instant-01-sentence-clean") { Box("我今天下午要去银行取钱", InstantLineUi("done", read(cleanSignals))) }
    @Test fun cleanDark() = shoot("instant-02-sentence-clean-dark", dark = true) { Box("我今天下午要去银行取钱", InstantLineUi("done", read(cleanSignals))) }
    @Test fun flagged() = shoot("instant-03-sentence-flagged") { Box("银行我去了明天", InstantLineUi("done", read(cleanSignals.copy(natural = 2, p_better = 0.85)))) }
    @Test fun fixed() = shoot("instant-04-say-it-better") { Box("银行我去了明天", InstantLineUi("done", read(cleanSignals.copy(natural = 2, p_better = 0.85)), fixState = "done", fix = fix)) }
    @Test fun fixedDark() = shoot("instant-05-say-it-better-dark", dark = true) { Box("银行我去了明天", InstantLineUi("done", read(cleanSignals.copy(natural = 2, p_better = 0.85)), fixState = "done", fix = fix)) }
    @Test fun unclear() = shoot("instant-08-sentence-unclear") { Box("我乱银行去吗吗", InstantLineUi("done", read(cleanSignals.copy(understandable = 1, errors = "serious", natural = 1, p_better = 0.97)))) }
    @Test fun exampleSaid() = shoot("instant-09-sentence-example") { Box("我去银行取钱", InstantLineUi("none"), example = true) }
    @Test fun reading() = shoot("instant-10-sentence-reading") { Box("我今天下午要去银行取钱", InstantLineUi("loading")) }

    /** Rollout (docs/INSTANT_FEEDBACK.md): the instant read under "Claude is checking…" in a lesson — chips only. */
    @Test fun whileChecking() = shoot("instant-07-while-claude-checks") {
        Column(Modifier.fillMaxSize().background(Lab.colors.background).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Please put the book on the table.", fontSize = 20.sp, color = Lab.colors.ink)
            Text("请你把书放桌子上吗", fontSize = 22.sp, color = Lab.colors.ink)
            dev.jeromeswannack.chineselearning.lab.ui.lessons.ClaudeCheckingRow()
            val body = instantBodyOf(dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput("Please put the book on the table.", "请把书放在桌子上。", answer = "请你把书放桌子上吗", exerciseType = "translate", input = "spoken"))
            InstantWhileChecking(body, checking = true, preview = read(cleanSignals.copy(natural = 2, p_better = 0.85)))
            InstantWhileChecking(body, checking = true, preview = read(cleanSignals))
        }
    }

    @Test fun whileCheckingIsChipsOnly() {
        val body = instantBodyOf(dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput("x", "请把书放在桌子上。", answer = "请你把书放桌子上", exerciseType = "translate", input = "typed"))
        assertEquals("translate", body?.surface)
        assertEquals(null, instantBodyOf(dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput("x", "y", answer = "z", exerciseType = "read_aloud")))
        assertEquals("sentence_making", instantSentenceBody("我去银行", "spoken", listOf("银行"), null)?.surface)
        compose.setContent { LabTheme { InstantWhileChecking(body, checking = true, preview = read(cleanSignals.copy(natural = 2, p_better = 0.85))) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count("${InstantFeedbackTags.CHIP}-more_natural"))
        assertEquals(0, count(InstantFeedbackTags.SAY_BETTER))
        assertEquals(0, count(InstantFeedbackTags.COACH))
    }

    private fun count(tag: String) = compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size

    @Test fun cleanIsQuiet() {
        // Nothing wrong found: the green box alone — the word pill + "✓ Good sentence", no chip, no button, no Coach.
        compose.setContent { LabTheme { Box("我今天下午要去银行取钱", InstantLineUi("done", read(cleanSignals))) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count("$YOU_SAID_TAG-sentence"))
        assertEquals(1, count(YOU_SAID_WORD_TAG))
        assertEquals(1, count("$YOU_SAID_TONE_TAG-right"))
        assertEquals(0, count("${InstantFeedbackTags.CHIP}-natural"))
        assertEquals(0, count("${InstantFeedbackTags.CHIP}-clear"))
        assertEquals(0, count(InstantFeedbackTags.SAY_BETTER))
        assertEquals(0, count(InstantFeedbackTags.COACH))
        assertEquals(0, count(YOU_SAID_COACH_TAG))
    }

    @Test fun unsureButClearIsQuietToo() {
        compose.setContent { LabTheme { Box("我明天要去银行办事", InstantLineUi("done", read(cleanSignals.copy(p_better = 0.3)))) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count("$YOU_SAID_TONE_TAG-right"))
        assertEquals(0, count(InstantFeedbackTags.SAY_BETTER))
        assertEquals(0, count(InstantFeedbackTags.COACH))
    }

    @Test fun aSlipIsMostlyClearAndYellow() {
        compose.setContent { LabTheme { Box("我去了银行取钱", InstantLineUi("done", read(cleanSignals.copy(errors = "minor", p_better = 0.3)))) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count("$YOU_SAID_TONE_TAG-close"))
        assertEquals(1, count("${InstantFeedbackTags.CHIP}-mostly_clear"))
        assertEquals(1, count(InstantFeedbackTags.SAY_BETTER))
        assertEquals(1, count(InstantFeedbackTags.COACH))
    }

    @Test fun flaggedOffersSayItBetterAndTheCoach() {
        compose.setContent { LabTheme { Box("银行我去了明天", InstantLineUi("done", read(cleanSignals.copy(natural = 2, p_better = 0.85)))) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count("${InstantFeedbackTags.CHIP}-more_natural"))
        assertEquals(1, count(InstantFeedbackTags.SAY_BETTER))
        assertEquals(1, count(InstantFeedbackTags.COACH))
        assertEquals(1, count("$YOU_SAID_TONE_TAG-close"))
    }

    @Test fun anExampleIsGreenWithNothingUnder() {
        compose.setContent { LabTheme { Box("我去银行取钱", InstantLineUi("none"), example = true) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count("$YOU_SAID_TONE_TAG-right"))
        assertEquals(0, count(InstantFeedbackTags.SAY_BETTER))
    }

    @Test fun whileCheckingAQuietReadShowsNothing() {
        val body = instantBodyOf(dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput("x", "请把书放在桌子上。", answer = "请把书放在桌子上", exerciseType = "translate", input = "typed"))
        compose.setContent { LabTheme { InstantWhileChecking(body, checking = true, preview = read(cleanSignals)) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(0, count("instant-while-checking"))
    }
}
