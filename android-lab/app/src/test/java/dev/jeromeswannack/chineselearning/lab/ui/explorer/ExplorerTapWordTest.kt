package dev.jeromeswannack.chineselearning.lab.ui.explorer

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.LessonJson
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.data.api.WordRecordDto
import dev.jeromeswannack.chineselearning.lab.data.chars.WordDict
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseEnv
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonPlayer
import dev.jeromeswannack.chineselearning.lab.ui.lessons.PlayerContext
import dev.jeromeswannack.chineselearning.lab.ui.study.CARD_BACK_TAG
import dev.jeromeswannack.chineselearning.lab.ui.study.CardStartState
import dev.jeromeswannack.chineselearning.lab.ui.study.CardView
import dev.jeromeswannack.chineselearning.lab.ui.study.SessionStats
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyActions
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyPhase
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyScreen
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * A tap opens the WORD the tapped character belongs to (docs/LANGUAGE_EXPLORER.md "Explorable text"). Jerome
 * (Lab, Dec 2026): tapping 签 in a grammar note's 再过半年，我的签证就到期了。 — and on the study card's answer
 * side — opened 签, not 签证. Words come from the device segmenter over the WHOLE sentence, also where it is
 * drawn as coloured structure parts; a one-character word still opens the Character view. The card's own
 * ONE-word hanzi goes by character (Jerome, Dec 2026: 极端 → 极) with "Open 极端" back in the Character view.
 * Screenshots `explorer-tap-01…03` (the real sheet, all windows).
 */
class ExplorerTapWordTest : LabScreenshotTest() {
    private val events = ArrayList<Pair<String, Map<String, Any?>>>()
    private val controller = ExplorerController(track = { e, p -> events += e to p })
    private val visa = WordRecordDto("签证", "qiānzhèng", listOf("qiān", "zhèng"), "visa", listOf("visa", "certificate"), 6120)
    private val env = ExplorerSamples.env(word = WordDict.Lookup.Ok(visa))

    @Before fun load() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun unload() = DeviceWords.setForTests(null)

    private val lesson: CustomLessonSpec = LessonJson.decodeFromString(
        CustomLessonSpec.serializer(),
        """
        {"title":"再过 + 时间","icon":"⏳","sections":[{"exercises":[{"type":"note","title":"Counting forward: 再过","patterns":[{
          "name":"再过 + 时间",
          "pieces":[{"hanzi":"再过","pinyin":"zài guò","english":"in … from now"},{"slot":"Time","zh":"时间"}],
          "meaning":"in (a length of time) from now",
          "examples":[{"hanzi":"再过半年，我的签证就到期了。","pinyin":"Zài guò bànnián, wǒ de qiānzhèng jiù dàoqī le.","english":"In half a year my visa runs out.",
            "parts":[{"text":"再过","piece":0},{"text":"半年","piece":1},{"text":"，我的签证就到期了。"}]}],
          "note":"再过 counts forward from now: 再过三天 · 再过一会儿\n✗ 再三天就到了。\n✓ 再过三天就到了。"
        }]}]}]}
        """.trimIndent(),
    )

    private fun withExplorer(content: @Composable () -> Unit) {
        compose.setContent {
            LabTheme {
                CompositionLocalProvider(LocalExplorer provides controller) {
                    Box(Modifier.fillMaxSize()) {
                        content()
                        ExplorerHost(controller, env)
                    }
                }
            }
        }
        compose.mainClock.advanceTimeBy(2_000)
    }

    private fun lessonNote() = withExplorer {
        LessonPlayer(lesson.title, "⏳", lesson, ExerciseEnv(random = Random(7), playClip = { _, _, _ -> true }), PlayerContext.Lesson(), {}, {})
    }

    private fun textNode(text: String): SemanticsNodeInteraction = compose.onAllNodes(hasText(text), useUnmergedTree = true)[0]

    private fun links(text: String): List<String> {
        val t = textNode(text).fetchSemanticsNode().config[SemanticsProperties.Text].first { it.text == text }
        return t.getLinkAnnotations(0, t.length).map { t.text.substring(it.start, it.end) }
    }

    /** A real tap on the character at [index] of [text] where it is drawn. */
    private fun tapAt(text: String, index: Int) {
        val node: SemanticsNode = textNode(text).fetchSemanticsNode()
        val layouts = ArrayList<TextLayoutResult>()
        node.config[SemanticsActions.GetTextLayoutResult].action!!.invoke(layouts)
        val box = layouts.first().getBoundingBox(index)
        textNode(text).performTouchInput { click(Offset(box.center.x, box.center.y)) }
        compose.mainClock.advanceTimeBy(700)
    }

    @Test fun aGrammarNotesColouredExampleOpensTheWholeWord() {
        lessonNote()
        val part = "，我的签证就到期了。"
        // The plain part keeps its colour; its words are the whole sentence's.
        assertEquals(listOf("我", "的", "签证", "就", "到期", "了"), links(part))
        tapAt(part, part.indexOf('签'))
        assertEquals("签证", (controller.current as ExplorerItem.Word).hanzi)
        assertEquals("explorer.open" to mapOf("source" to "lesson", "kind" to "word"), events.last())
        controller.close()
        compose.mainClock.advanceTimeBy(500)
        // A one-character word opens the Character view as before.
        tapAt(part, part.indexOf('就'))
        assertEquals(ExplorerItem.Char("就"), controller.current)
    }

    @Test fun theMistakeRowsAndTheUsageLineGoByWord() {
        lessonNote()
        assertTrue("三天" in links("再过三天就到了。"), links("再过三天就到了。").toString())
        val usage = "再过 counts forward from now: 再过三天 · 再过一会儿"
        assertTrue("一会儿" in links(usage), links(usage).toString())
        tapAt(usage, usage.indexOf('会'))
        assertEquals("一会儿", (controller.current as ExplorerItem.Word).hanzi)
    }

    private val sentenceNote = Samples.note.copy(
        id = "n-visa", hanzi = "我的签证下个月到期。", pinyin = "Wǒ de qiānzhèng xià ge yuè dàoqī.", english = "My visa runs out next month.",
        funFacts = "签证 (qiānzhèng) visa. 到期 (dàoqī) to expire. Take your 护照 to renew it.",
    )

    private fun studyCard(note: dev.jeromeswannack.chineselearning.lab.data.NoteEntity) = withExplorer {
        val now = Js.parseDate("2026-12-02T08:00:00.000Z")
        val state = CardScheduler.initialCardState()
        val view = CardView(QueueCard("c1", note.id, "d1", CardTypes.HANZI_TO_MEANING, state), note, emptyList(), CardScheduler.intervalPreviews(state, now), emptyList(), 1, "Travel", true)
        val ui = StudyUi(StudyPhase.Showing(view), Samples.counts, SessionStats(reviews = 5, correct = 4), canUndo = true, online = true)
        StudyScreen(ui, playingKey = null, actions = StudyActions(), cardStart = CardStartState(flipped = true), autoplay = false)
    }

    private fun backChar(ch: String) = compose.onAllNodes(hasText(ch) and hasAnyAncestor(hasTestTag(CARD_BACK_TAG)), useUnmergedTree = true)[0]

    @Test fun theStudyCardsSentenceOpensTheWordATapSitsIn() {
        studyCard(sentenceNote)
        backChar("签").performClick()
        compose.mainClock.advanceTimeBy(700)
        assertEquals("签证", (controller.current as ExplorerItem.Word).hanzi)
        assertEquals("study", events.last().second["source"])
    }

    private val bankNote = sentenceNote.copy(id = "n-bank", hanzi = "银行", pinyin = "yínháng", english = "bank", funFacts = null)

    /** Jerome (Dec 2026): on a ONE-word card a tap opens the tapped CHARACTER; its view offers the word back. */
    @Test fun aOneWordCardOpensTheTappedCharacterWithTheWordOneTapAway() {
        studyCard(bankNote)
        backChar("银").performClick()
        compose.mainClock.advanceTimeBy(700)
        assertEquals(ExplorerItem.Char("银"), controller.current)
        assertEquals("explorer.open" to mapOf("source" to "study", "kind" to "char"), events.last())
        compose.onNode(hasTestTag(EXPLORER_CARD_WORD_TAG)).assertTextContains("Open 银行 — the card's word", substring = true).performClick()
        compose.mainClock.advanceTimeBy(700)
        assertEquals(listOf(ExplorerItem.Char("银"), ExplorerItem.Word("银行")), controller.stack)
    }

    @Test fun aOneCharacterCardHasNoWayBackLink() {
        studyCard(bankNote.copy(hanzi = "好", pinyin = "hǎo", english = "good"))
        backChar("好").performClick()
        compose.mainClock.advanceTimeBy(700)
        assertEquals(ExplorerItem.Char("好"), controller.current)
        compose.onNode(hasTestTag(EXPLORER_CARD_WORD_TAG)).assertDoesNotExist()
    }

    @Test fun theExplanationGoesByWord() {
        studyCard(sentenceNote)
        val line = compose.onAllNodes(hasText("Take your 护照 to renew it.", substring = true) and hasAnyAncestor(hasTestTag(CARD_BACK_TAG)), useUnmergedTree = true)[0]
        val text = line.fetchSemanticsNode().config[SemanticsProperties.Text].first()
        val words = text.getLinkAnnotations(0, text.length).map { text.text.substring(it.start, it.end) }
        assertTrue("护照" in words && "签证" in words, words.toString())
    }

    @OptIn(ExperimentalRoborazziApi::class)
    private fun shootScreen(name: String) {
        compose.mainClock.advanceTimeBy(1_500)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    /** The grammar note: 签 tapped in the coloured example → 签证's Word view. */
    @Test fun lessonNoteScreenshot() {
        lessonNote()
        val part = "，我的签证就到期了。"
        tapAt(part, part.indexOf('签'))
        shootScreen("explorer-tap-01-lesson-note")
    }

    /** A one-word card (银行): 银 tapped → 银's Character view with "Open 银行 — the card's word ›". */
    @Test fun oneWordCardScreenshot() {
        studyCard(bankNote)
        backChar("银").performClick()
        shootScreen("explorer-tap-03-one-word-card")
    }

    /** The study card's answer side: 签 in the sentence → 签证's Word view. */
    @Test fun studyCardScreenshot() {
        studyCard(sentenceNote)
        backChar("签").performClick()
        shootScreen("explorer-tap-02-study-card")
    }
}
