package dev.jeromeswannack.chineselearning.lab.ui.coach

import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/**
 * Roborazzi shots for "a new sentence gets a new page" (docs/CHAT.md "⚡ Quick check (beta)"; behaviour in
 * [CoachQuickNewSentenceTest]): before — what the old app made of a sentence from the Chats box (try 3 of an unrelated
 * chain, its hints kept); after — the same sentence on a fresh page with New sentence; New sentence → an empty page.
 * Made-up sentences.
 */
class CoachQuickNewSentenceShots : LabScreenshotTest() {
    private val off = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 4, 2, "none", 0.85))
    private val red = InstantFeedback.route(InstantFeedback.Signals("partly", 0.4, 3, 2, "minor", 0.9))
    private val newText = "住在新西兰怎么感受？"

    private val before = CoachQuickUi(
        chain = CoachQuick.Chain(
            attempts = listOf(CoachQuick.Attempt("我很期待要中国的爱好", off), CoachQuick.Attempt("我很期待学中国的爱好", off), CoachQuick.Attempt(newText, red)),
            hints = listOf(
                CoachQuick.Hint(1, "Look at 期待 + 要.", 1),
                CoachQuick.Hint(2, "期待 takes a noun or a clause — no 要.", 2),
            ),
        ),
        meaning = "I'm looking forward to a Chinese hobby",
        meaningOpen = true,
        composing = false,
    )
    private val after = CoachQuickUi(chain = CoachQuick.Chain(attempts = listOf(CoachQuick.Attempt(newText, red))), composing = false)

    @Test fun shotBefore() = shoot("coach-quick-new-01-before-old-hints") { CoachQuickScreen(before, CoachQuickActions()) }

    @Test fun shotAfter() = shoot("coach-quick-new-02-after-fresh-page") { CoachQuickScreen(after, CoachQuickActions()) }

    @Test fun shotWiped() = shoot("coach-quick-new-03-new-sentence-wiped") { CoachQuickScreen(CoachQuickUi(), CoachQuickActions()) }

    @Test fun shotAfterDark() = shoot("coach-quick-new-04-after-fresh-page-dark", dark = true) { CoachQuickScreen(after, CoachQuickActions()) }
}
