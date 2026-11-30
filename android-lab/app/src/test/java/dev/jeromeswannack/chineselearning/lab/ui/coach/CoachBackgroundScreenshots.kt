package dev.jeromeswannack.chineselearning.lab.ui.coach

import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachBackgroundSamples as B

/** docs/CHAT.md "Chat ↔ Coach": replies that keep going in the background. */
class CoachBackgroundScreenshots : LabScreenshotTest() {
    @Test fun pendingAnalysis() = shoot("coach-bg-01-pending-analysis", settleMs = 600) {
        CoachConversationPreview(CoachChatUi(thread = Loadable(B.pendingAnalysis)), CoachChatActions())
    }

    @Test fun pendingReply() = shoot("coach-bg-02-thinking", settleMs = 600) {
        CoachConversationPreview(CoachChatUi(thread = Loadable(B.pendingReply)), CoachChatActions())
    }

    @Test fun failedReply() = shoot("coach-bg-03-failed-retry") {
        CoachConversationPreview(CoachChatUi(thread = Loadable(B.failedReply)), CoachChatActions())
    }

    @Test fun readyNoChips() = shoot("coach-bg-05-no-chips") { CoachConversationPreview(B.quickActions, CoachChatActions()) }
}
