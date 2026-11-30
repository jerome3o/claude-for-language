package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.InstantPills
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.LessonWord
import dev.jeromeswannack.chineselearning.lab.core.SentenceCheck
import dev.jeromeswannack.chineselearning.lab.core.SentenceFeedback
import dev.jeromeswannack.chineselearning.lab.core.SentenceIssue
import dev.jeromeswannack.chineselearning.lab.core.SentenceMakingExercise
import dev.jeromeswannack.chineselearning.lab.data.api.ClaudePills
import dev.jeromeswannack.chineselearning.lab.data.api.CoachAnalysisDto
import dev.jeromeswannack.chineselearning.lab.data.api.CoachExercise
import dev.jeromeswannack.chineselearning.lab.data.api.CoachLine
import dev.jeromeswannack.chineselearning.lab.data.api.CoachPill
import dev.jeromeswannack.chineselearning.lab.data.api.CoachResultDto
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.coach.AnalysisView
import dev.jeromeswannack.chineselearning.lab.ui.study.InstantPillTags
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The sentence_making grade, Nov 2026 (docs/STUDY_SESSION.md "Sentence making: an honest verdict"; docs/INSTANT_FEEDBACK.md
 * "Pills Claude sees"): the Coach's own checker, the pills kept with Claude's word on each (tap = a reason), a garbled
 * sentence never ✓, punctuation never a problem (Jerome's 除非…否则), and 💬 Open in Coach — the web's
 * e2e/tests/lesson-sentence-verdict.spec.ts screenshots.
 */
class SentenceGradingScreenshots : LabScreenshotTest() {
    private val dingxialai = SentenceMakingExercise(
        words = listOf(LessonWord("定下来", "dìng xiàlái", "to settle, to fix")),
        task = "Structure ④ — talk about a plan whose date isn't fixed yet.",
        example = LessonSentence("我们去旅行的时间还没定下来。", "Wǒmen qù lǚxíng de shíjiān hái méi dìng xiàlái.", "The date of our trip isn't fixed yet."),
    )
    private val clean = InstantFeedback.Signals("yes", 0.95, 4, 4, "none", 0.05, target = "correct")
    private fun read(s: InstantFeedback.Signals) = InstantRead(InstantFeedback.route(s), cached = false, ms = 80)
    private fun claude(s: InstantFeedback.Signals, vararg review: InstantPills.Review, checkedAgain: List<String> = emptyList()) =
        ClaudePills(InstantFeedback.route(s), InstantPills.Reply(review = review.toList(), checked_again = checkedAgain))

    @Composable
    private fun screen(content: @Composable () -> Unit) = Column(Modifier.fillMaxSize().background(Lab.colors.background).verticalScroll(rememberScrollState()).padding(16.dp)) { content() }

    /** A garbled sentence the old check passed: Claude agreed with "Hard to follow" → ≈, never ✓; Open in Coach. */
    @Test fun garbledIsFlagged() {
        val said = "定下来乱我的东西去不吃了"
        val garbled = clean.copy(meaning = "partly", p_meaning_yes = 0.3, understandable = 1, natural = 1, errors = "serious", p_better = 0.97)
        val fb = SentenceFeedback(
            verdict = "minor", usesAllWords = true, comment = "", grade = "needs_work", headline = "After 乱 the sentence can’t be followed",
            fixable = true, issues = listOf(SentenceIssue("grammar", null, "After 乱 the sentence can’t be followed")),
        )
        assertFalse(SentenceCheck.view(fb, listOf("定下来")).right)
        shoot("sentence-grading-01-garbled-flagged") {
            screen {
                SentenceMakingView(dingxialai, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview(
                    said, source = "spoken", feedback = fb,
                    claude = claude(garbled, InstantPills.Review("hard_to_follow", true, "After 乱 the sentence can’t be followed"), InstantPills.Review("something_off", true, "去不吃了 doesn’t fit")),
                    panel = SentenceCheckPreview(pills = read(garbled)),
                ))
            }
        }
        assertTrue(compose.onAllNodesWithTag(SentenceCheckTags.OPEN_COACH).fetchSemanticsNodes().isNotEmpty())
    }

    /** A long spoken sentence graded right; the instant read found nothing wrong, so no pill (docs/INSTANT_FEEDBACK.md "Quiet when clear"). */
    @Test fun longSpokenRight() = shoot("sentence-grading-02-long-spoken-right") {
        val said = "我们打算明年去中国旅行但是具体的时间还没定下来因为我妹妹的工作还不确定"
        val fb = SentenceFeedback(verdict = "correct", usesAllWords = true, comment = "", grade = "right", headline = "定下来 used naturally — a clear, connected plan", reason = "还没定下来 says the dates aren’t fixed, and 因为 gives the reason.", issues = emptyList())
        screen {
            SentenceMakingView(dingxialai, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview(
                said, source = "spoken", feedback = fb, claude = claude(clean, InstantPills.Review("clear", true, "")), panel = SentenceCheckPreview(pills = read(clean)),
            ))
        }
    }

    /** Jev flagged "Could be more natural"; Claude disagrees (struck, its note) — and the pill's reason opened. */
    @Test fun claudeCorrectsAPill() {
        val said = "定下来的时间我们还不知道"
        val awkward = clean.copy(natural = 2, p_better = 0.85)
        val fb = SentenceFeedback(verdict = "correct", usesAllWords = true, comment = "", grade = "right", headline = "Natural — 定下来的时间 as the topic works", issues = emptyList())
        shoot("sentence-grading-03-claude-corrects-a-pill") {
            screen {
                SentenceMakingView(dingxialai, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview(
                    said, source = "spoken", feedback = fb, claude = claude(awkward, InstantPills.Review("more_natural", false, "Topic first is natural here")),
                    panel = SentenceCheckPreview(pills = read(awkward), reason = "more_natural" to "Actually this is fine: putting 定下来的时间 first as the topic is natural spoken Chinese."),
                ))
            }
        }
        assertEquals(1, compose.onAllNodesWithTag("${InstantPillTags.NOTE}-more_natural").fetchSemanticsNodes().size)
        assertEquals(1, compose.onAllNodesWithTag(InstantPillTags.REASON).fetchSemanticsNodes().size)
    }

    /** Jerome's 除非…否则 said without a pause: the old "missing comma" verdict shows right. */
    @Test fun noCommaIsRight() {
        val ex = SentenceMakingExercise(words = listOf(LessonWord("除非", "chúfēi", "unless"), LessonWord("否则", "fǒuzé", "otherwise")), task = "Say something you would never do, unless one thing happens.")
        val fb = SentenceFeedback(
            verdict = "minor", usesAllWords = true, comment = "", grade = "needs_work", headline = "除非…否则 structure wrong — missing comma between clauses",
            reason = "The 除非…否则 structure needs a pause/comma between the condition and consequence for clarity.",
        )
        assertTrue(SentenceCheck.view(fb, listOf("除非", "否则")).right)
        shoot("sentence-grading-04-no-comma-right") {
            screen { SentenceMakingView(ex, ExerciseEnv(), { _, _ -> }, SentenceMakingPreview("除非我爸爸妈妈搬到英国去否则我不会住在伦敦", source = "spoken", feedback = fb)) }
        }
    }

    /** "Open in Coach": the thread's analysis IS the lesson's check — the same verdict, the exercise, the pills. */
    @Test fun coachCarriesTheCheck() = shoot("sentence-grading-05-coach-carries-the-check") {
        val a = CoachAnalysisDto(
            kind = "chinese",
            coach = CoachResultDto(
                originalInput = "定下来乱我的东西去不吃了", isCorrect = false, grade = "needs_work", headline = "After 乱 the sentence can’t be followed",
                exercise = CoachExercise(listOf("定下来"), "Structure ④ — talk about a plan whose date isn't fixed yet."),
                pills = listOf(CoachPill("hard_to_follow", "Hard to follow", true), CoachPill("something_off", "Something’s off", true)),
                corrected = CoachLine("我的计划还没定下来。", "Wǒ de jìhuà hái méi dìng xiàlái.", "My plan isn’t settled yet."),
                critique = "After 乱 the sentence can’t be followed. Say what isn't fixed yet, e.g. 我的计划还没定下来.",
            ),
        )
        screen { AnalysisView(a, online = true, lesson = null, onAdd = {}) }
    }
}
