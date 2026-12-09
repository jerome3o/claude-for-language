package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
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
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * "Or say a sentence" on the English → 汉字 card (docs/STUDY_SESSION.md "Say the answer"; core ProductionSentence; the
 * web's production-card-sentence.spec.ts screenshots): the question with the five English examples, one picked, and the
 * answer side of a spoken sentence with the word — ✓ Used in a sentence, the example to compare, ✓ Natural (a reason
 * open), Jerome's own 你需要请假 for 请假, a flagged sentence with its automatic better version. `study-production-NN-*`.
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
        "study-production-06-flagged-better-ready",
        ui(bank, bankSet, CardStartState(), said("银行我去了明天。"), InstantLineUi("done", read(clean.copy(natural = 2, p_better = 0.85)), fixState = "ready", fix = fix)),
    )
    @Test fun sayItBetter() = card(
        "study-production-07-better-expanded",
        ui(bank, bankSet, CardStartState(), said("银行我去了明天。"), InstantLineUi("done", read(clean.copy(natural = 2, p_better = 0.85)), fixState = "ready", fix = fix, expanded = true)),
    )
    @Test fun sayItBetterDark() = card(
        "study-production-08-better-expanded-dark",
        ui(bank, bankSet, CardStartState(), said("银行我去了明天。"), InstantLineUi("done", read(clean.copy(natural = 2, p_better = 0.85)), fixState = "ready", fix = fix, expanded = true)),
        dark = true,
    )

    private fun count(tag: String) = compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size

    // Jerome's 方面 (Nov 2026): picked 他在学习方面很聪明, said 学习方面他很聪明 — the word ✓, the sentence ≈ (在 dropped).
    private val fangmian = Samples.note.copy(
        id = "n-fm", hanzi = "方面", pinyin = "fāngmiàn", english = "respect; aspect",
        funFacts = "**方** (fāng) side + **面** (miàn) face — a side of something.",
        sentenceClue = "他在学习方面很聪明。", sentenceCluePinyin = "Tā zài xuéxí fāngmiàn hěn cōngmíng.", sentenceClueTranslation = "He is very smart when it comes to studying.",
    )
    private val slip = InstantFeedback.Signals("yes", 0.85, 4, 3, "minor", 0.4)

    @Test fun sentenceToneClose() = card(
        "study-production-09-sentence-close",
        ui(fangmian, emptyList(), CardStartState(exampleKey = "n-fm-card"), said("学习方面他很聪明。"), InstantLineUi("done", read(slip))),
    )
    @Test fun sentenceToneWrong() = card(
        "study-production-10-sentence-wrong",
        ui(bank, bankSet, CardStartState(), said("我乱银行吗吗去。"), InstantLineUi("done", read(clean.copy(understandable = 1, errors = "serious", natural = 1, p_better = 0.97)))),
    )
    @Test fun sentenceIsTheExample() = card(
        "study-production-11-sentence-example",
        ui(fangmian, emptyList(), CardStartState(exampleKey = "n-fm-card"), said("他在学习方面很聪明。"), InstantLineUi("none")),
    )
    @Test fun examplePractised() = shoot("study-production-12-example-practised") {
        androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.background(dev.jeromeswannack.chineselearning.lab.ui.theme.Lab.colors.background).padding(16.dp)) {
            SpokenResultRow("学习方面他很聪明", "方面", dev.jeromeswannack.chineselearning.lab.core.AnswerKey.Verdict.CONTAINS, sentence = true, sentenceTone = "close")
            ProductionSentenceResult(
                word = "方面", english = "respect; aspect", sentence = "学习方面他很聪明",
                example = dev.jeromeswannack.chineselearning.lab.core.ProductionSentence.Example("n-fm-card", "He is very smart when it comes to studying.", "他在学习方面很聪明。", "Tā zài xuéxí fāngmiàn hěn cōngmíng.", true),
                where = "session", onCoach = null, onPlayExample = {},
                preview = InstantLineUi("done", read(slip)),
                practisePreview = dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseUi(result = dev.jeromeswannack.chineselearning.lab.core.CoachPractise.practise("他再学习方面很聪明", "他在学习方面很聪明。")),
            )
        }
    }

    @Test fun fangmianIsWordRightSentenceClose() {
        compose.setContent { LabTheme { StudyScreen(ui(fangmian, emptyList(), CardStartState(exampleKey = "n-fm-card"), said("学习方面他很聪明。"), InstantLineUi("done", read(slip))), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-sentence"))
        assertEquals(1, count("$YOU_SAID_TONE_TAG-close"))
        assertEquals(1, count(YOU_SAID_WORD_TAG))
        // The example is the row's target now (his take diffed against it), never a second copy under the row.
        assertEquals(1, count("$SPOKEN_RESULT_TARGET_TAG-example"))
        assertEquals(0, count(ProductionSentenceTags.EXAMPLE_DIFF))
        assertEquals(1, count("${InstantFeedbackTags.CHIP}-mostly_clear"))
    }

    // Jerome's 困惑 (Dec 2026), with a made-up example: "This maths problem confuses me."
    private val kunhuo = Samples.note.copy(
        id = "n-kh", hanzi = "困惑", pinyin = "kùnhuò", english = "confused; puzzled",
        funFacts = "**困** (kùn) trapped + **惑** (huò) doubt — stuck, not understanding.",
        sentenceClue = "这道数学题让我很困惑。", sentenceCluePinyin = "Zhè dào shùxuétí ràng wǒ hěn kùnhuò.", sentenceClueTranslation = "This maths problem confuses me.",
    )

    @Test fun exampleWordMissed() = card(
        "study-production-13-example-missed",
        ui(kunhuo, emptyList(), CardStartState(exampleKey = "n-kh-card"), said("这道数学题让我很混乱。")),
    )
    @Test fun exampleWordMissedDark() = card(
        "study-production-14-example-missed-dark",
        ui(kunhuo, emptyList(), CardStartState(exampleKey = "n-kh-card"), said("这道数学题让我很混乱。")),
        dark = true,
    )
    @Test fun wordSaidWrong() = card(
        "study-production-15-word-wrong",
        ui(kunhuo, emptyList(), CardStartState(), said("这道数学题让我很混乱。")),
    )

    @Test fun kunhuoIsDiffedAgainstTheExample() {
        compose.setContent { LabTheme { StudyScreen(ui(kunhuo, emptyList(), CardStartState(exampleKey = "n-kh-card"), said("这道数学题让我很混乱。")), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-wrong"))
        assertEquals(1, count("$SPOKEN_RESULT_TARGET_TAG-example"))
        assertEquals(1, count(SPOKEN_RESULT_TARGET_PLAY_TAG))
        compose.onNodeWithText("Used 混乱 instead of 困惑", useUnmergedTree = true).assertExists()
        compose.onAllNodes(androidx.compose.ui.test.hasText("Quite different from the answer"), useUnmergedTree = true).assertCountEquals(0)
        // His own pinyin waits behind a tap on what he said.
        assertEquals(0, count(SPOKEN_RESULT_PINYIN_TAG))
        compose.onNodeWithTag(SPOKEN_RESULT_HANZI_TAG, useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(500)
        assertEquals(1, count(SPOKEN_RESULT_PINYIN_TAG))
    }

    @Test fun noExampleTheAnswerIsTheTarget() {
        compose.setContent { LabTheme { StudyScreen(ui(kunhuo, emptyList(), CardStartState(), said("这道数学题让我很混乱。")), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TARGET_TAG-word"))
        assertEquals(0, count(SPOKEN_RESULT_PINYIN_TAG))
        assertEquals(1, count(SPOKEN_RESULT_TARGET_PINYIN_TAG))
    }

    @Test fun sayingTheExampleIsGreenWithNoRead() {
        compose.setContent { LabTheme { StudyScreen(ui(fangmian, emptyList(), CardStartState(exampleKey = "n-fm-card"), said("他在学习方面很聪明。"), InstantLineUi("none")), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$YOU_SAID_TONE_TAG-right"))
        assertEquals(0, count(ProductionSentenceTags.EXAMPLE_DIFF))
        assertEquals(0, count(InstantFeedbackTags.PILL))
    }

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
        // Nothing wrong found: quiet — the row ✓ green with the word pill, no chip under it.
        assertEquals(0, count("${InstantFeedbackTags.CHIP}-natural"))
        assertEquals(1, count("$YOU_SAID_TONE_TAG-right"))
    }

    @Test fun pickedExampleIsTheTranslateSurface() {
        compose.setContent { LabTheme { StudyScreen(ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card"), said("我要去银行拿钱。"), InstantLineUi("done", read(clean))), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-sentence"))
        assertEquals(1, count("${ProductionSentenceTags.RESULT}-translate"))
        // The example is the row's target (his take diffed against it), not a second copy under the row.
        assertEquals(1, count("$SPOKEN_RESULT_TARGET_TAG-example"))
        assertEquals(0, count(ProductionSentenceTags.EXAMPLE))
    }

    @Test fun noWordIsJudgedAsBefore() {
        compose.setContent { LabTheme { StudyScreen(ui(bank, bankSet, CardStartState(exampleKey = "n-bank-card"), said("我去商店买东西。")), playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(1, count("$SPOKEN_RESULT_TAG-wrong"))
        assertEquals(0, count("${ProductionSentenceTags.RESULT}-translate"))
        assertEquals(0, count("${ProductionSentenceTags.RESULT}-read_sentence"))
    }
}
