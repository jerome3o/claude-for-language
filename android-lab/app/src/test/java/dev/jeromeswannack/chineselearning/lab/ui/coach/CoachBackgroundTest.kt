package dev.jeromeswannack.chineselearning.lab.ui.coach

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import kotlin.test.assertEquals
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachBackgroundSamples as B

/** Coach replies written in the background, no quick actions (docs/CHAT.md "Chat ↔ Coach"). */
class CoachBackgroundTest : dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest() {

    @Test fun pendingAnalysisIsTheLoadingCard() {
        compose.setContent { LabTheme { CoachConversationPreview(CoachChatUi(thread = Loadable(B.pendingAnalysis)), CoachChatActions()) } }
        compose.onNodeWithTag(COACH_REPLY_PENDING_TAG).assertIsDisplayed()
        compose.onNodeWithText("Checking your sentence…").assertIsDisplayed()
    }

    @Test fun failedReplyRetries() {
        var retried: String? = null
        compose.setContent { LabTheme { CoachConversationPreview(CoachChatUi(thread = Loadable(B.failedReply), followUp = "x"), CoachChatActions(onRetryReply = { retried = it })) } }
        compose.onNodeWithText("Claude is busy right now — try again in a moment.").assertIsDisplayed()
        compose.onNodeWithText("Retry").performClick()
        assertEquals("p4", retried)
    }

    @Test fun noQuickActionsOrDeckPicker() {
        compose.setContent { LabTheme { CoachConversationPreview(B.quickActions, CoachChatActions()) } }
        compose.onNodeWithText("Yesterday I went to the shop to buy things.").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithTextCount("Cards go to"))
        assertEquals(0, compose.onAllNodesWithTextCount("➕ Add new words (2)"))
        assertEquals(0, compose.onAllNodesWithTextCount("🃏 Card for this sentence"))
        assertEquals(0, compose.onAllNodesWithTextCount("💬 More examples"))
        assertEquals(0, compose.onAllNodesWithTextCount("📝 Card for the whole sentence"))
    }

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextCount(text: String): Int =
        onAllNodes(androidx.compose.ui.test.hasText(text), useUnmergedTree = true).fetchSemanticsNodes().size
}
