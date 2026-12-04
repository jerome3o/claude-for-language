package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardSentence
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.ListenContext
import dev.jeromeswannack.chineselearning.lab.core.NewCharacters
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.UnseenWords
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

/**
 * "Has a word you haven't studied" (core UnseenWords; docs/STUDY_SESSION.md): on a listening card's question the
 * rows whose sentence holds a word with a never-studied character carry "!" / "!2" — how many, never which (no
 * Chinese on screen); on the answer side those words are dotted. Made-up note and sentences. Screenshots
 * `study-unseen-*`.
 */
class UnseenWordsUiTest : LabScreenshotTest() {
    private val note = Samples.note.copy(
        id = "n9", hanzi = "结婚", pinyin = "jiéhūn", english = "to get married", funFacts = null,
        sentenceClue = "我朋友下个月结婚。", sentenceCluePinyin = "Wǒ péngyou xià ge yuè jiéhūn.", sentenceClueTranslation = "My friend is getting married next month.",
    )
    private val sentences = listOf(
        SentenceEntity("u1", "n9", 0, "他们的婚礼非常热闹。", "Tāmen de hūnlǐ fēicháng rènao.", "Their wedding was very lively.", null, "core", null),
        SentenceEntity("u2", "n9", 1, "你打算什么时候结婚？", "Nǐ dǎsuàn shénme shíhou jiéhūn?", "When do you plan to get married?", null, "core", null),
        SentenceEntity("u3", "n9", 2, "结婚以后，他们搬到了上海。", "Jiéhūn yǐhòu, tāmen bān dào le Shànghǎi.", "After getting married, they moved to Shanghai.", null, "core", null),
    )
    /** The hanzi of his reviewed notes (made up): 礼 热 闹 搬 are characters he has never had on a card. */
    private val seen = NewCharacters.seenCharactersOf(listOf("我", "朋友", "下个月", "你", "打算", "什么时候", "以后", "他们", "到", "了", "上海", "的", "非常", "明年"))

    private fun view(): CardView {
        val now = Js.parseDate("2026-12-03T09:30:00.000Z")
        val state = CardScheduler.initialCardState()
        val card = QueueCard("c9", note.id, "d1", CardTypes.AUDIO_TO_HANZI, state)
        return CardView(card, note, sentences, CardScheduler.intervalPreviews(state, now), emptyList(), 1, "HSK 3", true, seenChars = seen)
    }

    @Before fun setUp() {
        ListenSeeds.fixed = "unseen-test"
        // The shipped word lists, read before the screen (the session loads them off the main thread).
        UnseenWords.shipped
    }
    @After fun unpinSeed() { ListenSeeds.fixed = null }

    private fun screen(dark: Boolean = false) {
        val ui = StudyUi(StudyPhase.Showing(view()), Samples.counts, SessionStats(), online = true)
        compose.setContent { LabTheme(dark = dark) { StudyScreen(ui, playingKey = null, actions = StudyActions(), autoplay = false) } }
        compose.mainClock.advanceTimeBy(600)
    }

    private fun shot(name: String) {
        compose.mainClock.advanceTimeBy(1_200)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    @Test fun questionFlagsHowManyNeverWhich() {
        screen()
        val rows = ListenContext.pick(listenRows(view()), emptyMap(), "unseen-test", note.hanzi).rows
        assertEquals(setOf(CardSentence.id("n9"), "u1", "u2", "u3"), rows.map { it.key }.toSet())
        // u1: 婚礼 + 热闹 → "!2"; u3: 搬 → "!"; the card sentence and u2 (only words he has) → none.
        compose.onAllNodesWithContentDescription("Has 2 words you haven't studied", useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(1, it.size) }
        compose.onAllNodesWithContentDescription("Has a word you haven't studied", useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(1, it.size) }
        assertEquals(2, compose.onAllNodesWithTag(LISTEN_UNSEEN_TAG, useUnmergedTree = true).fetchSemanticsNodes().size)
        // Which words: never on the question (no Chinese at all).
        compose.onNodeWithText("婚礼", substring = true).assertDoesNotExist()
        compose.onNodeWithText("搬", substring = true).assertDoesNotExist()
        shot("study-unseen-01-question")
    }

    @Test fun answerDotsTheWords() {
        screen()
        compose.onNodeWithText("Show answer", substring = true, ignoreCase = true).performClick()
        compose.mainClock.advanceTimeBy(800)
        compose.onNodeWithText("Show all").performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(600)
        // The rows with unseen words are drawn by the dotted text; the others stay plain.
        assertEquals(2, compose.onAllNodesWithTag(SENTENCE_UNSEEN_TAG, useUnmergedTree = true).fetchSemanticsNodes().size)
        // The end of the list on screen: the last rows (both dotted sentences among them).
        compose.onNodeWithText("+ 5 more sentences").performScrollTo()
        compose.mainClock.advanceTimeBy(400)
        shot("study-unseen-02-answer")
    }

    @Test fun darkQuestion() {
        screen(dark = true)
        shot("study-unseen-03-dark")
    }
}
