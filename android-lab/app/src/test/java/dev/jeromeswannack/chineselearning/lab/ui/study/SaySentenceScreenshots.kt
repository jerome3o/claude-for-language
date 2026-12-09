package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.SaySentence
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 🎤 Say it — the word or a sentence on the listening card's answer side (docs/STUDY_SESSION.md "Say it in a sentence
 * (the listening card)"; core SaySentence; the web's listen-card-say-sentence.spec.ts screenshots): the answer side with
 * the pill under Play, the word said with tones off, a clean sentence, a flagged one with the instant line, a take without
 * the word, offline. `study-say-sentence-NN-*`.
 */
class SaySentenceScreenshots : LabScreenshotTest() {
    private val now = Js.parseDate("2026-12-09T09:30:00.000Z")
    private val bank = Samples.note.copy(
        id = "n-bank", hanzi = "银行", pinyin = "yínháng", english = "bank",
        funFacts = "**银** (yín) silver + **行** (háng) a firm — a silver firm: a bank.",
        sentenceClue = "我去银行取钱。", sentenceCluePinyin = "Wǒ qù yínháng qǔ qián.", sentenceClueTranslation = "I’m going to the bank to get money.",
    )
    private val clean = InstantFeedback.Signals("yes", 0.96, 4, 4, "none", 0.06)
    private fun read(s: InstantFeedback.Signals) = InstantRead(InstantFeedback.route(s), cached = false, ms = 90)

    private fun ui(): StudyUi {
        val state = CardScheduler.initialCardState()
        val card = QueueCard("c-listen", bank.id, "d1", CardTypes.AUDIO_TO_HANZI, state)
        val view = CardView(card, bank, emptyList(), CardScheduler.intervalPreviews(state, now), emptyList(), 1, "Everyday words", true, start = CardStartState(flipped = true, answer = "银行"))
        return StudyUi(StudyPhase.Showing(view), Samples.counts, SessionStats(reviews = 14, correct = 12), canUndo = true, online = true, forcedOffline = false)
    }

    @Test fun answerSide() {
        shoot("study-say-sentence-01-answer-side") { StudyScreen(ui(), playingKey = null, actions = StudyActions(), autoplay = false) }
        compose.onNodeWithTag(SaySentenceTags.MIC).assertExists()
        compose.onNodeWithText("🎤 ${SaySentence.LABEL}").assertExists()
        // One microphone on the card: no separate 🎤 Say it practice pill.
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("🎤 Say it", substring = false)).fetchSemanticsNodes().size)
    }

    private fun take(text: String): SaySentenceTake {
        val t = SaySentence.take("银行", emptyList(), "yínháng", text)
        return SaySentenceTake(text, AnswerKey.tidySpokenTranscript(text, "银行"), t.kind, t.verdict, 1)
    }

    @Composable
    private fun block(
        take: SaySentenceTake?,
        ui: VoiceDictationUi = VoiceDictationUi(),
        tone: String? = null,
        outcome: String? = null,
        line: InstantLineUi? = null,
    ) {
        Column(Modifier.fillMaxWidth().background(Lab.colors.card).padding(16.dp)) {
            SaySentenceContent(
                ui = ui, take = take, word = "银行", tone = tone, exampleMatch = false, outcome = outcome, onMic = {}, onRetry = {},
                line = { t -> if (line != null) InstantSentenceLine(t.sentence, "银行", "bank", "session", onCoach = {}, preview = line) },
            )
        }
    }

    @Test fun wordTonesOff() {
        val t = take("音航")
        assertEquals(SaySentence.WORD, t.kind)
        shoot("study-say-sentence-02-word") { block(t, outcome = SaySentence.outcome(t.kind, t.verdict, false, SaySentence.Read.Idle)) }
        compose.onNodeWithTag("${SaySentenceTags.RESULT}-word").assertExists()
    }

    @Test fun sentenceClean() {
        val t = take("我每天都去银行。")
        assertEquals(SaySentence.SENTENCE, t.kind)
        val r = read(clean)
        shoot("study-say-sentence-03-sentence-clean") {
            block(t, tone = InstantFeedback.sentenceTone(false, r.result, false), outcome = "clean", line = InstantLineUi("done", r))
        }
        compose.onNodeWithTag("${SaySentenceTags.OUTCOME}-clean").assertExists()
    }

    @Test fun sentenceFlagged() {
        val t = take("银行我去了明天。")
        val r = read(clean.copy(natural = 2, p_better = 0.85))
        shoot("study-say-sentence-04-sentence-flagged") {
            block(t, tone = InstantFeedback.sentenceTone(false, r.result, false), outcome = "flagged", line = InstantLineUi("done", r))
        }
        compose.onNodeWithTag("${SaySentenceTags.OUTCOME}-flagged").assertExists()
    }

    @Test fun noWord() {
        val t = take("我去商店买东西。")
        assertEquals(SaySentence.NO_WORD, t.kind)
        shoot("study-say-sentence-05-no-word") { block(t, outcome = "no_word") }
        compose.onNodeWithText(SaySentence.noWord("银行")).assertExists()
    }

    @Test fun listening() {
        shoot("study-say-sentence-06-listening") { block(null, ui = VoiceDictationUi(phase = "listening", finalText = "我每天", partialText = "都去")) }
        compose.onNodeWithTag(SaySentenceTags.LIVE).assertExists()
    }

    @Test fun offline() {
        shoot("study-say-sentence-07-offline") { block(null, ui = VoiceDictationUi(blocked = "offline")) }
        compose.onNodeWithText(SaySentence.OFFLINE).assertExists()
    }

    @Test fun sentenceFlaggedDark() {
        val t = take("银行我去了明天。")
        val r = read(clean.copy(natural = 2, p_better = 0.85))
        shoot("study-say-sentence-08-sentence-flagged-dark", dark = true) {
            block(t, tone = InstantFeedback.sentenceTone(false, r.result, false), outcome = "flagged", line = InstantLineUi("done", r))
        }
    }
}
