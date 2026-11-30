package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.ui.test.hasTestTag
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.SentenceFix
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * "Or say a sentence" on the English → 汉字 card (docs/STUDY_SESSION.md "Say the answer"; core ProductionSentence; the
 * web's production-card-sentence.spec.ts screenshots): the question with the five English examples, one picked, and the
 * answer side of a spoken sentence with the word — ✓ Used in a sentence, the example to compare, ✓ Natural (a reason
 * open), Jerome's own 你需要请假 for 请假, a flagged sentence with ✨ Say it better's rewrite. `study-production-NN-*`.
 */
class ProductionSentenceScreenshots : LabScreenshotTest() {
    private val now = Js.parseDate("2026-11-29T09:30:00.000Z")
    private val bank = Samples.note.copy(
        id = "n-bank", hanzi = "银行", pinyin = "yínháng", english = "bank",
        funFacts = "**银** (yín) silver + **行** (háng) a firm — a silver firm: a bank.",
        sentenceClue = "我去银行取钱。", sentenceCluePinyin = "Wǒ qù yínháng qǔ qián.", sentenceClueTranslation = "I’m going to the bank to get money.",
    )
    private val bankSet = listOf(
        SentenceEntity("n-bank-s1", "n-bank", 0, "银行几点开门？", "Yínháng jǐ diǎn kāimén?", "What time does the bank open?", null, "core", null),
        SentenceEntity("n-bank-s2", "n-bank", 1, "我姐姐在银行工作。", "Wǒ jiějie zài yínháng gōngzuò.", "My older sister works at a bank.", null, "core", null),
        SentenceEntity("n-bank-s3", "n-bank", 2, "这附近有银行吗？", "Zhè fùjìn yǒu yínháng ma?", "Is there a bank near here?", null, "collocation", null),
        SentenceEntity("n-bank-s4", "n-bank", 3, "周末银行也开门吗？", "Zhōumò yínháng yě kāimén ma?", "Is the bank open at the weekend too?", null, "complex", null),
    )
    private val leave = Samples.note.copy(
        id = "n-leave", hanzi = "请假", pinyin = "qǐngjià", english = "to ask for time off",
        funFacts = "**请** (qǐng) to ask + **假** (jià) time off.",
        sentenceClue = "我明天想请假。", sentenceCluePinyin = "Wǒ míngtiān xiǎng qǐngjià.", sentenceClueTranslation = "I want to ask for time off tomorrow.",
    )
    private val clean = InstantFeedback.Signals("yes", 0.96, 4, 4, "none", 0.06)
    private fun read(s: InstantFeedback.Signals) = InstantRead(InstantFeedback.route(s), cached = false, ms = 90)
    private val fix = SentenceFix("我明天去银行。", "Wǒ míngtiān qù yínháng.", "I’m going to the bank tomorrow.", "Time (明天) goes before the verb, and 了 isn’t used for the future.")

    private fun ui(note: NoteEntity, sentences: List<SentenceEntity>, start: CardStartState, spoken: SpokenUi = SpokenUi(), preview: InstantLineUi? = null): StudyUi {
        val state = CardScheduler.initialCardState()
        val card = QueueCard("c-${note.hanzi}", note.id, "d1", CardTypes.MEANING_TO_HANZI, state)
        val view = CardView(card, note, sentences, CardScheduler.intervalPreviews(state, now), emptyList(), 1, "Everyday words", true, start = start, instantPreview = preview)
        return StudyUi(StudyPhase.Showing(view), Samples.counts, SessionStats(reviews = 14, correct = 12), canUndo = true, online = true, forcedOffline = false, extras = CardExtras(spoken = spoken))
    }

    private fun said(text: String) = SpokenUi(result = SpokenResult(text, submit = true, seq = 1))
    private val actions = StudyActions(onYouSaidCoach = { _, _ -> }, onYouSaidPlay = {})

    private fun card(name: String, ui: StudyUi, dark: Boolean = false) =
        shoot(name, dark = dark) { StudyScreen(ui, playingKey = null, actions = actions, autoplay = false) }

    @Test fun question() = card("study-production-01-question", ui(bank, bankSet, CardStartState()))
    @Test fun picked() = card("study-production-02-picked", ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card")))
    @Test fun pickedDark() = card("study-production-03-picked-dark", ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card")), dark = true)
    @Test fun answerClean() = card(
        "study-production-04-answer-clean",
        ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card"), said("我要去银行拿钱。"), InstantLineUi("done", read(clean))),
    )
    @Test fun freeSentence() = card(
        "study-production-05-free-sentence",
        ui(leave, emptyList(), CardStartState(), said("你需要请假。"), InstantLineUi("done", read(clean))),
    )
    @Test fun flagged() = card(
        "study-production-06-flagged",
        ui(bank, bankSet, CardStartState(), said("银行我去了明天。"), InstantLineUi("done", read(clean.copy(natural = 2, p_better = 0.85)))),
    )
    @Test fun sayItBetter() = card(
        "study-production-07-say-it-better",
        ui(bank, bankSet, CardStartState(), said("银行我去了明天。"), InstantLineUi("done", read(clean.copy(natural = 2, p_better = 0.85)), fixState = "done", fix = fix)),
    )
    @Test fun sayItBetterDark() = card(
        "study-production-08-say-it-better-dark",
        ui(bank, bankSet, CardStartState(), said("银行我去了明天。"), InstantLineUi("done", read(clean.copy(natural = 2, p_better = 0.85)), fixState = "done", fix = fix)),
        dark = true,
    )

    private fun count(tag: String) = compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size

    @Test fun questionOffersTheEnglishOnly() {
        compose.setContent { LabTheme { StudyScreen(ui(bank, bankSet, CardStartState()), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(1_000)
        assertEquals(1, count(ProductionSentenceTags.LIST))
        // Five to choose from (the card's sentence + the set's four; Jerome: "about four, maybe more").
        for (i in 0 until 5) assertEquals(1, count("${ProductionSentenceTags.ITEM}-$i"))
        assertEquals(0, count("${ProductionSentenceTags.ITEM}-5"))
        assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("我去银行取钱。", substring = true), useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun freeSentenceIsRightWithTheReadCardsSurface() {
        compose.setContent { LabTheme { StudyScreen(ui(leave, emptyList(), CardStartState(), said("你需要请假。"), InstantLineUi("done", read(clean))), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-sentence"))
        assertEquals(1, count("${ProductionSentenceTags.RESULT}-read_sentence"))
        assertEquals(0, count(ProductionSentenceTags.EXAMPLE))
        assertEquals(1, count("${InstantFeedbackTags.CHIP}-natural"))
    }

    @Test fun pickedExampleIsTheTranslateSurface() {
        compose.setContent { LabTheme { StudyScreen(ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card"), said("我要去银行拿钱。"), InstantLineUi("done", read(clean))), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-sentence"))
        assertEquals(1, count("${ProductionSentenceTags.RESULT}-translate"))
        assertEquals(1, count(ProductionSentenceTags.EXAMPLE))
    }

    @Test fun noWordIsJudgedAsBefore() {
        compose.setContent { LabTheme { StudyScreen(ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card"), said("我去商店买东西。")), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-wrong"))
        assertEquals(0, count("${ProductionSentenceTags.RESULT}-translate"))
        assertEquals(0, count("${ProductionSentenceTags.RESULT}-read_sentence"))
    }
}
