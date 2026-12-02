package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.LessonWord
import dev.jeromeswannack.chineselearning.lab.core.SentenceFeedback
import dev.jeromeswannack.chineselearning.lab.core.SentenceInstant
import dev.jeromeswannack.chineselearning.lab.core.SentenceMakingExercise
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test
import kotlin.test.assertTrue

/**
 * "Make a sentence: instant ✓ first" (core SentenceInstant; docs/INSTANT_FEEDBACK.md): a read clean on every question with
 * every target word correct shows "✓ Looks natural" + Continue while Claude checks; Claude's card then replaces it. An
 * unsure read with nothing wrong says its soft "might"; the self-check waits behind "Don't wait". A spoken 住得 + 离 heard
 * as 住的里 keeps both chips ✓ with "heard as …". Made-up sentences.
 */
class SentenceInstantScreenshots : LabScreenshotTest() {
    private val hope = SentenceMakingExercise(
        words = listOf(LessonWord("对", "duì", "towards; about"), LessonWord("有希望", "yǒu xīwàng", "to have hope")),
        task = "Say what you have (or don’t have) hope for.",
        example = LessonSentence("我对明年的比赛很有希望。", "Wǒ duì míngnián de bǐsài hěn yǒu xīwàng.", "I have high hopes for next year’s match."),
    )
    private val said = "我对我们的足球队还有希望"
    private fun read(pBetter: Double, target: String? = "correct") =
        InstantRead(InstantFeedback.route(InstantFeedback.Signals("yes", 0.96, 4, 4, "none", pBetter, target)), cached = false, ms = 120)
    private val right = SentenceFeedback(
        verdict = "correct", usesAllWords = true, comment = "", grade = "right",
        headline = "Clear and natural use of 对…有希望", reason = "You say what you still have hope for, and 对 introduces it naturally.", fixable = false,
    )

    @androidx.compose.runtime.Composable
    private fun body(content: @androidx.compose.runtime.Composable () -> Unit) =
        Column(Modifier.fillMaxSize().background(Lab.colors.background).verticalScroll(rememberScrollState()).padding(16.dp)) { content() }

    @Test
    fun instantOkWhileClaudeChecks() {
        shoot("sentence-instant-01-looks-natural") {
            body { SentenceMakingView(hope, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview(said, source = "spoken", checking = true, instant = read(0.05))) }
        }
        assertTrue(compose.onAllNodesWithTag(SentenceCheckTags.INSTANT_OK).fetchSemanticsNodes().isNotEmpty())
        assertTrue(compose.onAllNodesWithText("✓ ${SentenceInstant.OK_LABEL}").fetchSemanticsNodes().isNotEmpty())
        assertTrue(compose.onAllNodesWithText("Continue").fetchSemanticsNodes().isNotEmpty())
        // No self-check competing with it.
        assertTrue(compose.onAllNodesWithText("✓ Got it").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun claudesCardLands() {
        shoot("sentence-instant-02-claude-lands") {
            body { SentenceMakingView(hope, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview(said, source = "spoken", feedback = right, instant = read(0.05))) }
        }
        assertTrue(compose.onAllNodesWithTag(SentenceCheckTags.INSTANT_OK).fetchSemanticsNodes().isEmpty())
        assertTrue(compose.onAllNodesWithTag(SentenceCheckTags.VERDICT).fetchSemanticsNodes().isNotEmpty())
    }

    @Test
    fun unsureReadSaysTheSoftLine() {
        shoot("sentence-instant-03-soft-line") {
            body { SentenceMakingView(hope, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview("其实$said", source = "spoken", checking = true, instant = read(0.4))) }
        }
        assertTrue(compose.onAllNodesWithTag("instant-chip-soft").fetchSemanticsNodes().isNotEmpty())
    }

    @Test
    fun spokenWordsFoundBySound() {
        val live = SentenceMakingExercise(
            words = listOf(LessonWord("住得", "zhù de", "to live (so that…)"), LessonWord("离", "lí", "from; away from")),
            task = "Where do you want to live: close to or far from what?",
        )
        shoot("sentence-instant-04-heard-as") {
            body { SentenceMakingView(live, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview("我想住的里学校很近因为我不想早起", source = "spoken", checking = true)) }
        }
        assertTrue(compose.onAllNodesWithTag("word-chip-heard", useUnmergedTree = true).fetchSemanticsNodes().size == 2)
        assertTrue(compose.onAllNodesWithText("✗ 离").fetchSemanticsNodes().isEmpty())
    }
}
