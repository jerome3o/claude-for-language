package dev.jeromeswannack.chineselearning.lab.ui.coach

import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onNodeWithTag
import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test

/**
 * ⚡ Quick check — what he said, in English (docs/CHAT.md "⚡ Quick check (beta)"; shared/coach/quick.ts): the quiet
 * translation line under ✓ Natural, and on a not-quite attempt whose mistake changes the meaning, "What you wrote reads
 * as: ‘…’" + why inside that attempt's first hint. Plus the Roborazzi shots (made-up sentences).
 */
class CoachQuickEnglishTest : LabScreenshotTest() {
    private val clean = InstantFeedback.route(InstantFeedback.Signals("yes", 0.96, 4, 4, "none", 0.06))
    private val off = InstantFeedback.route(InstantFeedback.Signals("partly", 0.4, 3, 2, "minor", 0.9))
    private val wrote = "我最近看到了很多YouTube视频"
    private val right = "我最近看了很多YouTube视频"
    private val literal = CoachQuick.Literal(
        reading = "Lately I've caught sight of a lot of YouTube videos.",
        why = "看到 means ‘caught sight of’, so it sounds like you spotted them, not watched them.",
    )

    private val notQuite = CoachQuickUi(
        chain = CoachQuick.Chain(
            attempts = listOf(CoachQuick.Attempt(wrote, off, mapOf("unnatural" to 0.85))),
            hints = listOf(CoachQuick.Hint(1, "Look at the verb.", 1, literal)),
        ),
        composing = false,
        helpState = "done",
        help = CoachQuick.Help(
            explanation = "看到 is the result of looking.", hints = listOf("Look at the verb.", "b", "c"), corrected = "$right。",
            translation = "Lately I've caught sight of a lot of YouTube videos.", literal_reading = literal.reading, literal_why = literal.why,
        ),
    )

    private val natural = CoachQuickUi(
        chain = CoachQuick.Chain(
            attempts = listOf(CoachQuick.Attempt(wrote, off, mapOf("unnatural" to 0.85)), CoachQuick.Attempt(right, clean)),
            hints = listOf(CoachQuick.Hint(1, "Look at the verb.", 1, literal)),
        ),
        composing = false,
        helpState = "done",
        help = CoachQuick.Help(
            explanation = "It reads naturally — nothing to change.", hints = listOf("a", "b", "c"), corrected = right, ok = true,
            translation = "I've been watching a lot of YouTube videos lately.",
        ),
    )

    private fun show(ui: CoachQuickUi) {
        compose.setContent { LabTheme { CoachQuickScreen(ui, CoachQuickActions()) } }
        compose.waitForIdle()
    }

    @Test fun notQuiteShowsTheLiteralReadingInTheHintAndNoTranslation() {
        show(notQuite)
        compose.onNodeWithTag(CoachQuickTags.literal(1)).assertExists()
            .assertTextContains("What you wrote reads as: ‘Lately I've caught sight of a lot of YouTube videos.’")
            .assertTextContains(literal.why)
        compose.onNodeWithTag(CoachQuickTags.TRANSLATION).assertDoesNotExist()
    }

    @Test fun naturalShowsTheEnglishOfWhatHeSaid() {
        show(natural)
        compose.onNodeWithTag(CoachQuickTags.TRANSLATION).assertTextEquals("“I've been watching a lot of YouTube videos lately.”")
    }

    @Test fun naturalWithoutTheHelpYetIsQuiet() {
        show(natural.copy(helpState = "loading", help = null))
        compose.onNodeWithTag(CoachQuickTags.FINISH).assertExists()
        compose.onNodeWithTag(CoachQuickTags.TRANSLATION).assertDoesNotExist()
    }

    @Test fun shotLiteralHint() = shoot("coach-quick-english-01-literal-hint") { CoachQuickScreen(notQuite, CoachQuickActions()) }

    @Test fun shotNaturalTranslation() = shoot("coach-quick-english-02-natural-translation") { CoachQuickScreen(natural, CoachQuickActions()) }

    @Test fun shotNaturalFirstTry() = shoot("coach-quick-english-03-first-try") {
        CoachQuickScreen(
            natural.copy(chain = CoachQuick.Chain(attempts = listOf(CoachQuick.Attempt("我先吃了饭", clean)))).let {
                it.copy(help = it.help!!.copy(translation = "I ate first."))
            },
            CoachQuickActions(),
        )
    }

    @Test fun shotNaturalTranslationDark() = shoot("coach-quick-english-04-natural-translation-dark", dark = true) { CoachQuickScreen(natural, CoachQuickActions()) }
}
