package dev.jeromeswannack.chineselearning.lab.ui.study

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.core.ContextScenes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.SceneLine
import dev.jeromeswannack.chineselearning.lab.core.SceneSpeaker
import dev.jeromeswannack.chineselearning.lab.core.SentencePractise
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.contextscenes.ContextSceneStore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.delay
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 💬 Context mode on the study card (docs/STUDY_SESSION.md "Context mode"): the question says nothing of the Chinese — on
 * screen or to TalkBack —, ★ on the word's line, the conversation alone (the word only on a tap), what stops it, a card without one, the
 * answer's text, and when the 💬 chip is there.
 */
class ContextSceneUiTest : LabScreenshotTest() {
    private val prefs get() = StudyPrefs.get(ApplicationProvider.getApplicationContext())
    private val scene = ContextScene(
        noteId = Samples.note.id, word = "打算", situation = "Two coworkers chat by the lift on a Friday afternoon.",
        speakers = listOf(SceneSpeaker("Xiao Lin", "female"), SceneSpeaker("Coworker", "male")),
        lines = listOf(
            SceneLine(0, "终于下班了！", "Zhōngyú xiàbān le!", "Work is finally over!"),
            SceneLine(1, "是啊，你周末打算做什么？", "Shì a, nǐ zhōumò dǎsuàn zuò shénme?", "Yeah, what do you plan to do this weekend?"),
            SceneLine(0, "我想去爬山，你呢？", "Wǒ xiǎng qù páshān, nǐ ne?", "I want to go hiking, and you?"),
            SceneLine(1, "我太累了，在家睡觉。", "Wǒ tài lèi le, zài jiā shuìjiào.", "I'm too tired, I'll sleep at home."),
        ),
        imageKey = "note-images/scene.png",
    )
    /** What played, with the clock: "0", "1", …, "word". */
    private val log = ArrayList<Pair<String, Long>>()
    private val heard get() = log.map { it.first }
    private val words = ArrayList<Boolean>()
    private var playingKey by mutableStateOf<String?>(null)
    private val lineMs = 1_000L

    @Before fun setUp() {
        PlaybackBus.resetForTests()
        prefs.setContextMode(true)
        ContextSceneStore.preview = mapOf(scene.noteId to scene)
        ContextSceneStore.previewPlay = { _, i ->
            log += "$i" to compose.mainClock.currentTime
            delay(lineMs)
            true
        }
    }

    @After fun tearDown() {
        prefs.setContextMode(false)
        ContextSceneStore.preview = null
        ContextSceneStore.previewPlay = null
        PlaybackBus.resetForTests()
    }

    private fun view(type: String = CardTypes.AUDIO_TO_HANZI, picture: ImageBitmap? = null): CardView {
        val now = Js.parseDate("2027-01-01T09:30:00.000Z")
        val state = CardScheduler.initialCardState()
        val note = Samples.note.copy(audioUrl = "generated/n1.mp3")
        return CardView(QueueCard("c1", note.id, "d1", type, state), note, Samples.sentences, CardScheduler.intervalPreviews(state, now), emptyList(), 1, "HSK 3", true, picturePreview = picture)
    }

    private fun screen(
        autoplay: Boolean = false, online: Boolean = true, practice: PracticeUi? = null, type: String = CardTypes.AUDIO_TO_HANZI,
        picture: ImageBitmap? = null, dark: Boolean = false, start: CardStartState? = null, practise: SentencePractiseState? = null,
    ) {
        val ui = StudyUi(StudyPhase.Showing(view(type, picture)), Samples.counts, SessionStats(reviews = 5, correct = 4), canUndo = true, online = online, practice = practice)
        val actions = StudyActions(onPlayWord = { advance -> words += advance; log += "word" to compose.mainClock.currentTime })
        compose.setContent { LabTheme(dark = dark) { StudyScreen(ui, playingKey = playingKey, actions = actions, autoplay = autoplay, cardStart = start, sentencePractisePreview = practise) } }
        compose.mainClock.advanceTimeBy(if (autoplay) 100 else 600)
    }

    private fun count(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size
    private fun showAnswer() {
        compose.onNodeWithText("Show answer", substring = true, ignoreCase = true).performClick()
        compose.mainClock.advanceTimeBy(1_500)
    }

    /** Everything on screen or read out, as one text. */
    private fun everythingSaid(): String = compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true).fetchSemanticsNodes().joinToString("\n") { n ->
        listOfNotNull(
            n.config.getOrNull(SemanticsProperties.Text)?.joinToString { it.text },
            n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString(),
            n.config.getOrNull(SemanticsProperties.StateDescription),
            n.config.getOrNull(SemanticsProperties.EditableText)?.text,
        ).joinToString(" ")
    }

    @Test fun theQuestionSaysNothingOfTheChinese() {
        screen()
        assertEquals(1, count(ContextTags.QUESTION))
        assertEquals(0, count(LISTEN_ROW_TAG))
        val said = everythingSaid()
        assertTrue(scene.situation in said)
        for (l in scene.lines) for (t in listOf(l.hanzi, l.pinyin, l.english)) assertTrue(t !in said, "the question says \"$t\"")
        assertTrue(said.replace("Audio → 中文", "").none { it in '\u4e00'..'\u9fff' }, "Chinese on the question: $said")
        // Who says each line; the word's line says so — and nothing more.
        assertEquals(4, count(ContextTags.LINE))
        compose.onNodeWithContentDescription("Play line 1, Xiao Lin").assertExists()
        compose.onNodeWithContentDescription("Play line 2, Coworker. The word is in this line").assertExists()
        compose.onNodeWithContentDescription("Play line 3, Xiao Lin").assertExists()
    }

    @Test fun theConversationPlaysThroughWithoutTheWord() {
        screen(autoplay = true)
        assertEquals(emptyList(), heard)
        compose.mainClock.advanceTimeBy(9_000)
        assertEquals(listOf("0", "1", "2", "3"), heard)
        assertEquals(emptyList(), words) // his to ask for: ▶ The word
        val at = log.map { it.second }
        for (i in 1..3) assertTrue(at[i] - at[i - 1] in 1_200L..1_260L, "line $i after ${at[i] - at[i - 1]} ms")
        compose.onNodeWithText(ContextScenes.Copy.AGAIN).assertExists()
        // ↻ Play again: the conversation alone.
        compose.onNodeWithTag(ContextTags.PLAY).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0", "1", "2", "3", "0", "1", "2", "3"), heard)
        compose.onNodeWithTag(ContextTags.WORD).performScrollTo().performClick()
        assertEquals(listOf(true), words)
    }

    @Test fun stopAndALineOnItsOwn() {
        screen(autoplay = true)
        compose.mainClock.advanceTimeBy(1_500)
        assertEquals(listOf("0", "1"), heard)
        compose.onNodeWithText(ContextScenes.Copy.STOP).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0", "1"), heard)
        compose.onAllNodesWithTag(ContextTags.LINE)[2].performClick()
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0", "1", "2"), heard) // just that line, no word after
        // ▶ The word: the card's own clip (the next recording, as a tap does).
        compose.onNodeWithTag(ContextTags.WORD).performScrollTo().performClick()
        assertEquals(listOf(true), words)
    }

    /** The microphone, moving on and any other play end it — in the gap between two lines too. */
    @Test fun theMicrophoneEndsItInTheGapToo() {
        screen(autoplay = true)
        while (heard.isEmpty()) compose.mainClock.advanceTimeBy(16)
        compose.mainClock.advanceTimeBy(lineMs + 50) // after the first line, before the second
        assertEquals(listOf("0"), heard)
        PlaybackBus.holdMic().close()
        compose.mainClock.advanceTimeBy(3_000)
        assertEquals(listOf("0"), heard)
    }

    @Test fun anotherSoundEndsIt() {
        screen(autoplay = true)
        compose.mainClock.advanceTimeBy(1_500)
        playingKey = "generated/other.mp3"
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0", "1"), heard)
        compose.onNodeWithText(ContextScenes.Copy.AGAIN).assertExists()
    }

    @Test fun movingOnEndsIt() {
        screen(autoplay = true)
        compose.mainClock.advanceTimeBy(1_500)
        PlaybackBus.stopAll()
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0", "1"), heard)
    }

    @Test fun turningTheCardEndsItAndTheAnswerHasTheText() {
        screen(autoplay = true)
        compose.mainClock.advanceTimeBy(1_500)
        showAnswer()
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0", "1", "word"), heard) // the reveal plays the word, as on every card
        assertEquals(1, count(ContextTags.ANSWER))
        // Show all, hide all.
        val texts = scene.lines.flatMap { listOf(it.hanzi, it.pinyin, it.english) }
        everythingSaid().let { said -> for (t in texts) assertTrue(t !in said, "the answer starts with \"$t\"") }
        compose.onNodeWithTag(ContextTags.ANSWER_ALL).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(300)
        everythingSaid().let { said -> for (t in texts) assertTrue(t in said, "the answer doesn't say \"$t\"") }
        compose.onNodeWithTag(ContextTags.ANSWER_ALL).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(300)
        everythingSaid().let { said -> for (t in texts) assertTrue(t !in said, "\"$t\" stayed") }
        // ▶ per line and for all; no word after it here.
        log.clear()
        compose.onNodeWithContentDescription("Play line 3").performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(3_000)
        assertEquals(listOf("2"), heard)
        compose.onNodeWithTag(ContextTags.ANSWER_PLAY).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(8_000)
        assertEquals(listOf("2", "0", "1", "2", "3"), heard)
    }

    private fun tapLine(i: Int) {
        compose.onAllNodesWithTag(ContextTags.ANSWER_LINE)[i].performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(300)
    }
    private val mics get() = count(SentencePractiseTags.MIC)

    /** Sound, then a tap each: Chinese, pinyin, English; one more closes it. 🎤 from the Chinese on. */
    @Test fun aLineOpensOneTapAtATime() {
        val practise = previewSentencePractise()
        screen(practise = practise)
        showAnswer()
        val l = scene.lines[1]
        fun says() = everythingSaid().let { said -> listOf(l.hanzi, l.pinyin, l.english).map { it in said } }
        assertEquals(listOf(false, false, false), says())
        assertEquals(0, mics)
        tapLine(1)
        assertEquals(listOf(true, false, false), says())
        assertEquals(1, mics)
        tapLine(1)
        assertEquals(listOf(true, true, false), says())
        tapLine(1)
        assertEquals(listOf(true, true, true), says())
        compose.onNodeWithTag(SentencePractiseTags.MIC, useUnmergedTree = true).performScrollTo().performClick()
        assertEquals("${SCENE_ROW_PREFIX}1", practise.activeKey)
        assertEquals(SentencePractise.READ, practise.activeMode)
        // Closing it takes its result along.
        practise.takes["${SCENE_ROW_PREFIX}1"] = take(1, "你周末打算做什么")
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithText(l.pinyin).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(300)
        assertEquals(listOf(false, false, false), says())
        assertTrue(practise.takes.isEmpty())
    }

    private fun take(line: Int, said: String) =
        SentenceRowTake(SentencePractise.READ, SentencePractise.take(SentencePractise.READ, said, scene.lines[line].hanzi), null)

    @Test fun aCardWithoutOneHasItsSentencesAndTheLine() {
        ContextSceneStore.preview = emptyMap()
        screen(autoplay = true)
        compose.mainClock.advanceTimeBy(3_000)
        assertEquals(0, count(ContextTags.QUESTION))
        assertTrue(count(LISTEN_ROW_TAG) > 0)
        compose.onNodeWithTag(ContextTags.MISSING).assertExists()
        compose.onNodeWithText(ContextScenes.Copy.MISSING).assertExists()
        showAnswer()
        assertEquals(0, count(ContextTags.ANSWER))
    }

    @Test fun offlineTheLineDoesNotPromiseOne() {
        ContextSceneStore.preview = emptyMap()
        screen(online = false)
        compose.onNodeWithText(ContextScenes.Copy.MISSING_OFFLINE).assertExists()
    }

    @Test fun switchedOnOverAnOpenCardItStartsSwitchedOffItStops() {
        prefs.setContextMode(false)
        screen(autoplay = true)
        compose.mainClock.advanceTimeBy(2_000)
        assertTrue(count(LISTEN_ROW_TAG) > 0)
        assertEquals(0, count(ContextTags.MISSING))
        log.clear()
        compose.onNodeWithTag(ContextTags.CHIP).assertIsOff().performClick()
        compose.mainClock.advanceTimeBy(1_000)
        assertTrue(prefs.contextMode.value)
        compose.onNodeWithTag(ContextTags.CHIP).assertIsOn()
        assertEquals(1, count(ContextTags.QUESTION))
        assertEquals(listOf("0"), heard)
        compose.onNodeWithTag(ContextTags.CHIP).performClick()
        compose.mainClock.advanceTimeBy(6_000)
        assertEquals(listOf("0"), heard)
        assertEquals(0, count(ContextTags.QUESTION))
        assertTrue(count(LISTEN_ROW_TAG) > 0)
    }

    @Test fun theChipIsOnlyThereForAnAccountWithConversations() {
        ContextSceneStore.preview = null // no app here: an account without the mode
        screen()
        assertEquals(0, count(ContextTags.CHIP))
        // The switch was left on, but there is nothing to switch: the card is its usual self, without the line.
        assertTrue(count(LISTEN_ROW_TAG) > 0)
        assertEquals(0, count(ContextTags.MISSING))
    }

    @Test fun neverInTheTutorNotesPractice() {
        screen(practice = PracticeUi())
        assertEquals(0, count(ContextTags.CHIP))
        assertEquals(0, count(ContextTags.QUESTION))
    }

    @Test fun onlyListeningCards() {
        screen(type = CardTypes.HANZI_TO_MEANING)
        assertEquals(1, count(ContextTags.CHIP))
        assertEquals(0, count(ContextTags.QUESTION))
        assertEquals(0, count(ContextTags.MISSING))
    }

    @Test fun whatIsReported() {
        val card = ContextCard()
        assertNull(card.answeredProps())
        card.on = true
        assertNull(card.answeredProps()) // still looking
        card.done = true
        assertEquals(mapOf("had" to false, "plays" to 0, "line_taps" to 0, "word_plays" to 0, "picture" to false), card.answeredProps())
        card.scene = scene
        card.plays = 2
        card.lineTaps = 3
        card.wordPlays = 1
        assertEquals(mapOf("had" to true, "plays" to 2, "line_taps" to 3, "word_plays" to 1, "picture" to true), card.answeredProps())
    }

    // ---- screenshots

    private fun shot(name: String) = compose.onRoot().captureRoboImage("screenshots/$name.png")

    /** A drawn stand-in for the scene's picture: two people by a lift. */
    private fun picture(): ImageBitmap {
        val b = Bitmap.createBitmap(480, 480, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        fun rect(color: Long, l: Float, t: Float, r: Float, bottom: Float, round: Float = 0f) { p.color = color.toInt(); c.drawRoundRect(l, t, r, bottom, round, round, p) }
        fun circle(color: Long, x: Float, y: Float, r: Float) { p.color = color.toInt(); c.drawCircle(x, y, r, p) }
        rect(0xFFF6E7CF, 0f, 0f, 480f, 480f)
        rect(0xFFD9B98C, 0f, 390f, 480f, 480f)
        rect(0xFF8FA3AD, 150f, 70f, 330f, 390f, 6f)
        rect(0xFFB9C8CF, 160f, 82f, 237f, 390f)
        rect(0xFFB9C8CF, 243f, 82f, 320f, 390f)
        rect(0xFFE08A4B, 205f, 30f, 275f, 58f, 10f)
        rect(0xFF2F6F8F, 52f, 232f, 142f, 400f, 34f)
        circle(0xFFF1C9A5, 97f, 186f, 42f)
        rect(0xFF3A2A22, 54f, 140f, 140f, 176f, 30f)
        rect(0xFFC65D3B, 338f, 218f, 432f, 400f, 34f)
        circle(0xFFE9B98F, 385f, 172f, 44f)
        rect(0xFF241C18, 340f, 122f, 430f, 158f, 26f)
        return b.asImageBitmap()
    }

    @Test fun shotQuestion() {
        screen(picture = picture())
        compose.mainClock.advanceTimeBy(1_500)
        compose.onAllNodesWithTag(ContextTags.LINE)[1].performClick()
        compose.mainClock.advanceTimeBy(500)
        shot("study-context-01-question")
    }

    @Test fun shotQuestionDark() {
        screen(picture = picture(), dark = true)
        compose.mainClock.advanceTimeBy(1_500)
        shot("study-context-02-question-dark")
    }

    @org.robolectric.annotation.Config(qualifiers = UNFOLDED)
    @Test fun shotUnfolded() {
        screen(picture = picture())
        compose.mainClock.advanceTimeBy(1_500)
        shot("study-context-08-question-unfolded")
    }

    /** The longest a scene gets: six lines, on the folded phone. */
    @Test fun shotSixLines() {
        ContextSceneStore.preview = mapOf(scene.noteId to scene.copy(lines = scene.lines + scene.lines.take(2), speakers = listOf(SceneSpeaker("Hotel receptionist", "female"), SceneSpeaker("Delivery driver", "male"))))
        screen(picture = picture())
        compose.mainClock.advanceTimeBy(1_500)
        shot("study-context-09-six-lines")
    }

    @Test fun shotAnswer() {
        screen(picture = picture(), dark = true, practise = previewSentencePractise(takes = mapOf("${SCENE_ROW_PREFIX}1" to take(1, "是啊你周末打算做什么"))))
        showAnswer()
        tapLine(0)
        repeat(3) { tapLine(1) }
        repeat(2) { tapLine(2) }
        compose.onNodeWithContentDescription("Play line 4").performScrollTo()
        compose.mainClock.advanceTimeBy(1_500)
        shot("study-context-03-answer")
    }

    @Test fun shotMissing() {
        ContextSceneStore.preview = emptyMap()
        screen()
        compose.mainClock.advanceTimeBy(1_500)
        shot("study-context-04-missing")
    }

    @Test fun shotChipOff() {
        prefs.setContextMode(false)
        screen()
        compose.mainClock.advanceTimeBy(1_500)
        shot("study-context-05-chip-off")
    }
}
