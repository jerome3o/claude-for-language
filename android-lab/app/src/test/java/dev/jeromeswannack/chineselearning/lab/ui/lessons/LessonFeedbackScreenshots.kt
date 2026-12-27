package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.AnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.ExerciseAnswer
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.core.LessonFeedback
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.LessonWord
import dev.jeromeswannack.chineselearning.lab.core.SentenceFeedback
import dev.jeromeswannack.chineselearning.lab.core.SentenceMakingExercise
import dev.jeromeswannack.chineselearning.lab.core.TranslateExercise
import dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckResult
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachPractiseTags
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Test
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The answer screen's feedback (core LessonFeedback; Jerome's own examples): the model answer + his marked
 * answer at once with "Claude is checking…" BELOW the buttons, the verdict landing there without moving the
 * answer, an exact match felt once, 🎤 Say it again's result row, and sentence making's Claude fix with its
 * own practice row.
 */
class LessonFeedbackScreenshots : LabScreenshotTest() {
    private val brother = TranslateExercise(
        "How come your brother suddenly went back to London?", "你哥哥怎么突然回伦敦了？", "Nǐ gēge zěnme tūrán huí Lúndūn le?",
    )
    private val almost = AnswerCheck(
        verdict = "almost",
        headline = "Nearly — 了 marks the change: he has gone back.",
        corrected = "你哥哥怎么突然回伦敦了？",
        correctedPinyin = "nǐ gēge zěnme tūrán huí Lúndūn le?",
        suggested = "missed_it",
    )
    private val job = SentenceMakingExercise(
        words = listOf(LessonWord("怎么", "zěnme", "how come"), LessonWord("了", "le", "(change)")),
        task = "Structure ① — a friend has suddenly changed something (job, hair, city). Ask why, surprised.",
        example = LessonSentence("你怎么换工作了？", "Nǐ zěnme huàn gōngzuò le?", "How come you changed jobs?"),
    )

    private fun answerWith(text: String) {
        val typeButtons = compose.onAllNodesWithTag(dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldTags.TYPE)
        if (typeButtons.fetchSemanticsNodes().isNotEmpty()) {
            typeButtons.onFirst().performClick()
            compose.mainClock.advanceTimeBy(300)
        }
        compose.onNode(hasSetTextAction()).performTextInput(text)
        compose.mainClock.advanceTimeBy(300)
        compose.onAllNodesWithTag(dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldTags.SUBMIT).onLast().performClick()
        compose.mainClock.advanceTimeBy(400)
    }

    private fun exercise(content: @Composable () -> Unit) {
        compose.setContent { LabTheme { Column(Modifier.fillMaxWidth().padding(16.dp)) { content() } } }
        compose.mainClock.advanceTimeBy(800)
    }

    private fun top(text: String): Float =
        compose.onAllNodesWithText(text, substring = true).onFirst().fetchSemanticsNode().boundsInRoot.top

    @Test
    fun claudeLandsBelowWithoutMovingTheAnswer() {
        val reply = CompletableDeferred<AnswerCheckResult>()
        val env = ExerciseEnv(random = Random(7), answerCheck = { reply.await() })
        exercise { ExerciseView(brother, env, null) { _, _, _ -> } }
        answerWith("你哥哥怎么突然回伦敦？")
        compose.onAllNodesWithText(LessonFeedback.CLAUDE_CHECKING_LINE, substring = true).onFirst().assertExists()
        compose.onAllNodesWithTag("lesson-marked-answer").onFirst().assertExists()
        val refBefore = top("你哥哥怎么突然回伦敦了？")
        val buttonsBefore = top("Missed it")
        compose.onRoot().captureRoboImage("screenshots/lesson-feedback-01-checking.png")
        reply.complete(AnswerCheckResult(almost, false))
        compose.mainClock.advanceTimeBy(1_000)
        assertEquals(refBefore, top("你哥哥怎么突然回伦敦了？"))
        assertEquals(buttonsBefore, top("Missed it"))
        runCatching { compose.onAllNodesWithText(almost.headline, substring = true).onFirst().performScrollTo() }
        compose.mainClock.advanceTimeBy(500)
        compose.onRoot().captureRoboImage("screenshots/lesson-feedback-02-verdict-landed.png")
    }

    @Test
    fun exactMatchIsFeltOnce() {
        val feels = mutableListOf<String>()
        var answer: ExerciseAnswer? = null
        val env = ExerciseEnv(random = Random(7), feel = { feels += it })
        exercise { ExerciseView(brother, env, null) { _, a, _ -> answer = a } }
        answerWith("你哥哥怎么突然回伦敦了？")
        compose.mainClock.advanceTimeBy(1_000)
        assertEquals(listOf(HardMode.FEEL_SUCCESS), feels)
        compose.onAllNodesWithTag(LessonFeedbackTags.BURST).onFirst().assertExists()
        compose.onAllNodesWithTag(LessonFeedbackTags.sayAgain("answer")).onFirst().assertExists()
        compose.onRoot().captureRoboImage("screenshots/lesson-feedback-03-exact-felt.png")
        assertEquals(null, answer)
    }

    @Test
    fun sayItAgainResult() = shoot("lesson-feedback-04-say-again") {
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            Reference(LessonSentence(brother.referenceHanzi, brother.referencePinyin), ExerciseEnv())
            SayItAgainRow(brother.referenceHanzi, "translate", "answer", ExerciseEnv(), preview = PractiseUi(result = CoachPractise.practise("你哥哥怎么突然回伦敦了", brother.referenceHanzi)))
            SayItAgainRow(brother.referenceHanzi, "translate", "answer", ExerciseEnv(), preview = PractiseUi(result = CoachPractise.practise("你哥哥怎么突然回轮蹲了", brother.referenceHanzi)))
        }
    }

    /** 🙈 From memory: the answer, what he said and Claude's check go (nothing read aloud either), the question and the row stay; all back afterwards. */
    @Test
    fun fromMemoryHidesTheAnswerSide() {
        val doctor = TranslateExercise("The doctor said I have to make an appointment a week in advance.", "医生说我得提前一个星期预约。", "Yīshēng shuō wǒ děi tíqián yí gè xīngqī yùyuē.")
        val feels = mutableListOf<String>()
        val env = ExerciseEnv(random = Random(7), feel = { feels += it }, answerCheck = { AnswerCheckResult(almost.copy(headline = "Use 得 here: you have to.", corrected = null, correctedPinyin = null), false) })
        exercise { ExerciseView(doctor, env, null) { _, _, _ -> } }
        answerWith("医生说我需要提前一个星期预约会。")
        compose.mainClock.advanceTimeBy(1_000)
        fun count(text: String) = compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size
        val before = top("Say it again")
        val answers = count("提前")
        assertTrue(answers >= 1)
        assertEquals(1, count("Use 得 here"))
        compose.onRoot().captureRoboImage("screenshots/lesson-feedback-06-from-memory-button.png")

        compose.onAllNodesWithTag(CoachPractiseTags.memory("lesson-say-answer")).onFirst().performClick()
        compose.mainClock.advanceTimeBy(1_000)
        assertEquals(0, count("提前"))
        assertEquals(0, count("Use 得 here"))
        assertEquals(0, compose.onAllNodes(SemanticsMatcher("says the answer") { n -> n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { "提前" in it } }).fetchSemanticsNodes().size)
        assertEquals(1, count("The doctor said"))
        assertTrue(top("Say it again") < before)
        compose.onAllNodesWithTag(CoachPractiseTags.memory("lesson-say-answer")).assertCountEquals(0)
        compose.onRoot().captureRoboImage("screenshots/lesson-feedback-07-from-memory-hidden.png")

        compose.onAllNodesWithTag(CoachPractiseTags.show("lesson-say-answer")).onFirst().performClick()
        compose.mainClock.advanceTimeBy(1_000)
        assertEquals(answers, count("提前"))
        assertEquals(1, count("Use 得 here"))
        assertEquals(before, top("Say it again"))
        assertEquals(emptyList<String>(), feels)
    }

    /** The row's own states: recording from memory, and the result. */
    @Test
    fun fromMemoryRow() = shoot("lesson-feedback-08-from-memory-listening") {
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            PhaseLabel("Say it in Chinese")
            PromptText("The doctor said I have to make an appointment a week in advance.")
            SayItAgainRow("医生说我得提前一个星期预约。", "translate", "answer", ExerciseEnv(), preview = PractiseUi(phase = "listening", finalText = "医生说我得"), recall = Recall().apply { on = true })
        }
    }

    /**
     * Jerome, Nov 2026 (a scramble's 🎤 Say it again): he said 有点儿, the recogniser wrote 有点 — now a Match, not
     * "Missing 儿" (core Erhua). Below: a real slip beside a dropped 儿 (the 儿 quiet, only the tone named), and 女儿
     * said as 女 — that 儿 is a syllable of its own, still missing.
     */
    @Test
    fun sayItAgainErhua() = shoot("lesson-feedback-05-say-again-erhua") {
        val jerome = "我妈妈做的菜有点儿偏淡。"
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            Reference(LessonSentence(jerome, "Wǒ māma zuò de cài yǒudiǎnr piāndàn."), ExerciseEnv())
            SayItAgainRow(jerome, "scramble", "answer", ExerciseEnv(), preview = PractiseUi(result = CoachPractise.practise("我妈妈做的菜有点偏淡。", jerome)))
            SayItAgainRow(jerome, "scramble", "answer", ExerciseEnv(), preview = PractiseUi(result = CoachPractise.practise("我妈妈做的菜有点偏单。", jerome)))
            SayItAgainRow("我的女儿在这儿。", "scramble", "answer", ExerciseEnv(), preview = PractiseUi(result = CoachPractise.practise("我的女在这。", "我的女儿在这儿。")))
        }
    }
}
