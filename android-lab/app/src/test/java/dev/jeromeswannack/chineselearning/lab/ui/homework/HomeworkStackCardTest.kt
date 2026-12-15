package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.ChoiceExercise
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.fx.LocalStudyFeel
import dev.jeromeswannack.chineselearning.lab.fx.StudyFeelPlayer
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseEnv
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import kotlin.random.Random
import kotlin.test.assertEquals

/**
 * 📚 The stack's card turns round and wears its verdict (core HomeworkStack.cardMoment; docs/HOMEWORK.md "The card turns
 * round"): a right answer → ✓ on the card, ONE success feel (the exercise's own feel steps aside) and a small burst; a
 * wrong one → ✗, the miss feel and a shake; Continue moves on at once with nothing felt twice. Screenshots mid-moment:
 * `homework-stack-09-right` (the burst flying) and `homework-stack-10-wrong` (settled: ✗ on the card).
 */
class HomeworkStackCardTest : LabScreenshotTest() {
    private val ba = ChoiceExercise(
        "Which one is a correct 把 sentence?",
        listOf(
            LessonSentence("我把书放在桌子上了。", "Wǒ bǎ shū fàng zài zhuōzi shang le.", "I put the book on the table."),
            LessonSentence("我书把放在桌子上了。", "Wǒ shū bǎ fàng zài zhuōzi shang le.", "(wrong order)"),
        ),
        0,
    )
    private val card = StackCardUi("k", "l", "把字句 · 我把书放好了", "🧩", ba, again = false, canExplain = true, canLater = true)
    private val felt = mutableListOf<String>()
    private val answers = mutableListOf<Boolean?>()

    private fun show() {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            LabTheme {
                CompositionLocalProvider(LocalStudyFeel provides StudyFeelPlayer { felt += it }) {
                    HomeworkStackScreen(
                        HomeworkStackUi(loading = false, left = 9, card = card),
                        ExerciseEnv(random = Random(7)),
                        HomeworkStackActions(onAnswer = { c, _ -> answers += c }),
                    )
                }
            }
        }
        compose.mainClock.advanceTimeBy(2_000)
    }

    @Test fun rightTurnsRoundWithASmallBurst() {
        show()
        assertEquals(0, compose.onAllNodesWithTag(STACK_VERDICT_TAG).fetchSemanticsNodes().size)
        compose.onNodeWithText("我把书放在桌子上了。").performClick()
        compose.mainClock.advanceTimeBy(380)
        compose.onRoot().captureRoboImage("screenshots/homework-stack-09-right.png")
        compose.onNodeWithTag(STACK_VERDICT_TAG).assertTextEquals("✓")
        assertEquals(1, compose.onAllNodesWithTag(STACK_BURST_TAG).fetchSemanticsNodes().size)
        compose.mainClock.advanceTimeBy(2_000)
        assertEquals(listOf(HardMode.FEEL_SUCCESS), felt)
        // Continue: on at once, nothing felt again.
        compose.onNodeWithText("Continue").performClick()
        compose.mainClock.advanceTimeBy(100)
        assertEquals(listOf<Boolean?>(true), answers)
        assertEquals(listOf(HardMode.FEEL_SUCCESS), felt)
    }

    @Test fun wrongShakesWithTheMissFeel() {
        show()
        compose.onNodeWithText("我书把放在桌子上了。").performClick()
        compose.mainClock.advanceTimeBy(400)
        compose.onRoot().captureRoboImage("screenshots/homework-stack-10-wrong.png")
        compose.mainClock.advanceTimeBy(2_000)
        compose.onNodeWithTag(STACK_VERDICT_TAG).assertTextEquals("✗")
        assertEquals(0, compose.onAllNodesWithTag(STACK_BURST_TAG).fetchSemanticsNodes().size)
        assertEquals(listOf(HardMode.FEEL_MISS), felt)
        compose.onNodeWithText("Continue").performClick()
        compose.mainClock.advanceTimeBy(100)
        assertEquals(listOf<Boolean?>(false), answers)
        assertEquals(listOf(HardMode.FEEL_MISS), felt)
    }
}
