package dev.jeromeswannack.chineselearning.lab.ui.claude

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import dev.jeromeswannack.chineselearning.lab.core.CoachJsonReply
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.data.api.ClaudeMessageDto
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.claudechat.ClaudeChatMsg
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachSamples
import dev.jeromeswannack.chineselearning.lab.ui.coach.EMBEDDED_ANALYSIS_CUT_TAG
import dev.jeromeswannack.chineselearning.lab.ui.coach.EMBEDDED_ANALYSIS_PENDING_TAG
import dev.jeromeswannack.chineselearning.lab.ui.coach.EMBEDDED_ANALYSIS_TAG
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals

/**
 * A Coach follow-up that came back as a whole check card in raw JSON (core CoachJsonReply; docs/CHAT.md "Coach
 * follow-ups never show JSON"): the thread draws the card and the prose — streaming, stored, cut off — never JSON.
 */
class EmbeddedAnalysisTest : LabScreenshotTest() {
    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun noWords() = DeviceWords.setForTests(null)

    private val card = CoachSamples.ANALYSIS_ZH.replace("\n", "")
    private val prose = "Ah, that makes sense — thanks for clarifying! **了** goes after 买 here."

    private fun mine(id: String, text: String, intent: String = "ask") =
        ClaudeMessageDto(id, "t1", id, "user", "text", text, intent = intent, created_at = "2026-12-05T10:00:0${id.last()}.000Z")

    private fun claude(id: String, text: String, type: String = "text", status: String? = null) =
        ClaudeMessageDto(id, "t1", null, "assistant", type, text, status = status, streaming = status == "pending" && text.isNotEmpty(), answer_lang = "en", created_at = "2026-12-05T10:00:0${id.last()}.000Z")

    private fun thread(reply: ClaudeMessageDto) = ClaudeThreadUi(
        threadId = "t1",
        title = "我昨天去了商店买苹果",
        hasThread = true,
        messages = listOf(
            mine("u1", "我昨天去了商店买苹果", intent = "check"),
            claude("a2", CoachSamples.ANALYSIS_ZH, type = "analysis"),
            mine("u3", "No, I meant I bought them there."),
            reply,
        ),
    )

    private val stored = thread(claude("a4", "$card\n\n$prose"))
    private val streaming = thread(claude("a4", card.take(120), status = "pending"))
    private val cutOff = thread(claude("a4", "Sure.\n\n${card.take(120)}"))

    private fun show(ui: ClaudeThreadUi) {
        compose.setContent { LabTheme { ClaudeThreadScreen(ui, ClaudeThreadActions(), voicePreview = VoiceDictationUi(mode = "type")) } }
        compose.waitForIdle()
    }

    private fun noJson() {
        assertEquals(0, compose.onAllNodesWithText("\"kind\"", substring = true).fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("originalInput", substring = true).fetchSemanticsNodes().size)
    }

    @Test fun expandsAReplyIntoTheCardAndItsProse() {
        val msgs = listOf(ClaudeChatMsg("r1", "assistant", "$card\n\n$prose", "en"))
        val out = expandEmbeddedAnalyses(msgs)
        assertEquals(listOf(CoachJsonReply.embeddedId("r1") to "analysis", "r1" to "text"), out.map { it.id to it.contentType })
        assertEquals(prose, out[1].text)
        val plain = listOf(ClaudeChatMsg("r1", "assistant", prose, "en"))
        assertEquals(plain, expandEmbeddedAnalyses(plain))
        val streamingOut = expandEmbeddedAnalyses(listOf(ClaudeChatMsg("r1", "assistant", card.take(60), "en", status = "pending")))
        assertEquals(listOf("pending"), streamingOut.map { it.status })
    }

    @Test fun aStoredReplyShowsTheCardThenTheProse() {
        show(stored)
        compose.onNodeWithTag(EMBEDDED_ANALYSIS_TAG).assertIsDisplayed()
        compose.onNodeWithText("Ah, that makes sense", substring = true).assertExists()
        noJson()
    }

    @Test fun aStreamingCardSaysItIsUpdating() {
        show(streaming)
        compose.onNodeWithTag(EMBEDDED_ANALYSIS_PENDING_TAG).assertIsDisplayed()
        compose.onNodeWithText(CoachJsonReply.UPDATING).assertExists()
        noJson()
    }

    @Test fun aCutOffCardSaysSo() {
        show(cutOff)
        compose.onNodeWithTag(EMBEDDED_ANALYSIS_CUT_TAG).assertExists()
        compose.onNodeWithText("Sure.", substring = true).assertExists()
        noJson()
    }

    @Test fun shotStored() = shoot("claude-thread-json-reply-01-stored", settleMs = 600) { ClaudeThreadScreen(stored, ClaudeThreadActions()) }
    @Test fun shotStoredDark() = shoot("claude-thread-json-reply-02-stored-dark", dark = true, settleMs = 600) { ClaudeThreadScreen(stored, ClaudeThreadActions()) }
    @Test fun shotStreaming() = shoot("claude-thread-json-reply-03-streaming", settleMs = 600) { ClaudeThreadScreen(streaming, ClaudeThreadActions()) }
}
