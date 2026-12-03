package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * "Or say a sentence" (the English → 汉字 card's question): the English examples hold still for the showing (core
 * ProductionSentence.shownKeys). Jerome (Dec 2026, this app): "Sometimes when I click the first one to select it,
 * another one pops up on top of it." The card's own sentence (written / its English fetched a moment later) and a
 * top-up's new row arriving mid-showing must never be inserted: the row he tapped stays where it was, selected.
 */
class ProductionExamplesStableUiTest : LabScreenshotTest() {
    private val now = Js.parseDate("2026-12-02T09:30:00.000Z")
    // No card sentence yet (the background fill writes one while the card is up).
    private val note = Samples.note.copy(
        id = "n-connect", hanzi = "连接", pinyin = "liánjiē", english = "to connect",
        sentenceClue = null, sentenceCluePinyin = null, sentenceClueTranslation = null,
    )
    private val set = listOf(
        SentenceEntity("n-connect-s1", "n-connect", 0, "这座桥连接两个城市。", null, "This bridge connects the two cities.", null, "core", null),
        SentenceEntity("n-connect-s2", "n-connect", 1, "这条路连接两个村子。", null, "This road connects two villages.", null, "core", null),
        SentenceEntity("n-connect-s3", "n-connect", 2, "请连接无线网络。", null, "Please connect to the wifi.", null, "collocation", null),
    )
    private val topUp = SentenceEntity("n-connect-s0", "n-connect", -1, "手机连接蓝牙了。", null, "The phone connected to Bluetooth.", null, "core", null)

    private fun ui(n: NoteEntity, sentences: List<SentenceEntity>, start: CardStartState = CardStartState()): StudyUi {
        val state = CardScheduler.initialCardState()
        val card = QueueCard("c-connect", n.id, "d1", CardTypes.MEANING_TO_HANZI, state)
        val view = CardView(card, n, sentences, CardScheduler.intervalPreviews(state, now), emptyList(), 1, "Everyday words", true, start = start)
        return StudyUi(StudyPhase.Showing(view), Samples.counts, SessionStats(reviews = 3, correct = 3), canUndo = false, online = true, forcedOffline = false)
    }

    private fun row(i: Int) = compose.onNodeWithTag("${ProductionSentenceTags.ITEM}-$i")
    private fun rows() = (0 until 8).count { i -> compose.onAllNodes(hasTestTag("${ProductionSentenceTags.ITEM}-$i")).fetchSemanticsNodes().isNotEmpty() }

    @Test fun tapRowOneThenATopUpArrivesRowOneStaysFirstAndSelected() {
        val shown = mutableListOf<List<String>>()
        val picked = mutableListOf<String?>()
        val actions = StudyActions(onCardProductionShown = { _, keys -> shown += keys }, onCardExample = { _, key -> picked += key })
        var state by mutableStateOf(ui(note, set))
        compose.setContent { LabTheme { StudyScreen(state, playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(3, rows())
        row(0).assertTextContains("This bridge connects the two cities.", substring = true)

        row(0).performClick()
        compose.mainClock.advanceTimeBy(500)
        row(0).assertIsSelected()

        // Mid-showing: the card's own sentence is written (it would go FIRST) and the top-up's row lands ahead of the set.
        state = ui(
            note.copy(sentenceClue = "我的电脑连接不上网络。", sentenceClueTranslation = "My computer can’t connect to the network."),
            listOf(topUp) + set,
        )
        compose.mainClock.advanceTimeBy(1_000)
        assertEquals(3, rows())
        row(0).assertTextContains("This bridge connects the two cities.", substring = true).assertIsSelected()
        row(1).assertTextContains("This road connects two villages.", substring = true).assertIsNotSelected()
        row(2).assertTextContains("Please connect to the wifi.", substring = true).assertIsNotSelected()
        assertEquals(listOf("n-connect-s1", "n-connect-s2", "n-connect-s3"), shown.last())
        assertEquals("n-connect-s1", picked.last())

        // A second tap on the same row clears it (by key).
        row(0).performClick()
        compose.mainClock.advanceTimeBy(500)
        row(0).assertIsNotSelected()
        assertEquals(null, picked.last())
    }

    /**
     * No tap at all (Jerome, Dec 2026: he saw the row appear on top without touching anything): the card's own sentence
     * has no English on the note, so it is fetched online while the question is up — the live pick would put it FIRST
     * when it lands. The list shown before it stays as it was.
     */
    @Test fun theCardSentencesEnglishLandingLateNeverPushesTheListDown() {
        val lateClue = note.copy(sentenceClue = "我的电脑连接不上网络。", sentenceClueTranslation = null)
        val actions = StudyActions(
            sentences = SentenceActions(
                cachedTranslation = { null },
                translate = { kotlinx.coroutines.delay(1_500); "My computer can’t connect to the network." },
            ),
        )
        val state = ui(lateClue, set)
        compose.setContent { LabTheme { StudyScreen(state, playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(300)
        assertEquals(3, rows())
        row(0).assertTextContains("This bridge connects the two cities.", substring = true)
        compose.mainClock.advanceTimeBy(3_000)
        assertEquals(3, rows())
        row(0).assertTextContains("This bridge connects the two cities.", substring = true).assertIsNotSelected()
        row(1).assertTextContains("This road connects two villages.", substring = true)
        row(2).assertTextContains("Please connect to the wifi.", substring = true)
    }

    @Test fun aResumedCardShowsTheListItShowedWithItsPick() {
        val start = CardStartState(productionShown = listOf("n-connect-s3", "n-connect-s1"), exampleKey = "n-connect-s1")
        val state = ui(note, listOf(topUp) + set, start)
        compose.setContent { LabTheme { StudyScreen(state, playingKey = null, actions = StudyActions(), autoplay = false) } }
        compose.mainClock.advanceTimeBy(500)
        assertEquals(2, rows())
        row(0).assertTextContains("Please connect to the wifi.", substring = true).assertIsNotSelected()
        row(1).assertTextContains("This bridge connects the two cities.", substring = true).assertIsSelected()
    }
}
