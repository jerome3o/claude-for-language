package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatSenderDto
import dev.jeromeswannack.chineselearning.lab.data.chat.LinkPreviewDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant
import kotlin.math.abs
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Nothing jumps (docs/CHAT.md "The Lab chat: look and smoothness"): at the end the end stays in view whatever comes —
 * a message, the keyboard, a picture; scrolled up, what is being read stays where it is and a pill says what is new.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class ChatListPlaceTest {
    @get:Rule val compose = createComposeRule()

    private fun name(n: Int) = "Line %03d".format(n)
    private fun msg(n: Int, text: String = name(n)) =
        ChatMessageDto("m$n", sender_id = if (n % 7 < 4) "t1" else "me", sender = ChatSenderDto("t1", "林老师"), content = text, created_at = Instant.parse("2026-12-20T02:00:00Z").plusSeconds(n * 240L).toString())
    private fun ui(to: Int) = ChatUi(loading = false, otherName = "林老师", myId = "me", messages = (1..to).map { msg(it) })

    private var state by mutableStateOf(ui(40))
    private var height by mutableStateOf(915.dp)
    private fun show(actions: ChatActions = ChatActions()) {
        compose.setContent { LabTheme { Box(Modifier.fillMaxWidth().height(height)) { ChatScreen(state, actions) } } }
        compose.waitForIdle()
    }

    private fun line(n: Int) = compose.onNodeWithText(name(n), substring = true, useUnmergedTree = true)
    private fun bottomOf(n: Int): Dp = line(n).getUnclippedBoundsInRoot().bottom
    private fun boxTop(): Dp = compose.onNodeWithTag("chat-attach").getUnclippedBoundsInRoot().top
    private fun scrollUp() { compose.onNodeWithTag("chat-messages").performTouchInput { swipeDown() }; compose.waitForIdle() }
    private fun near(a: Dp, b: Dp, what: String) = assertTrue(abs((a - b).value) < 1.5f, "$what: $a, $b")

    @Test fun aNewMessageAtTheEndIsSeen_andTheOneBeforeMovesUp() {
        show()
        val before = bottomOf(40)
        state = ui(41)
        compose.waitForIdle()
        line(41).assertIsDisplayed()
        near(before, bottomOf(41), "it takes the last one's place")
        assertTrue(bottomOf(40) < before)
        compose.onAllNodesWithTag("chat-new-pill").assertCountEquals(0)
    }

    @Test fun readingAboveNothingMoves_aPillSaysWhatIsNew() {
        var atBottom = true
        show(ChatActions(onAtBottom = { atBottom = it }))
        scrollUp()
        assertEquals(false, atBottom)
        val top = compose.onAllNodesWithTag("chat-message").fetchSemanticsNodes().map { it.positionInRoot.y }
        state = ui(43).copy(newBelow = 3, typing = true)
        compose.waitForIdle()
        assertEquals(top, compose.onAllNodesWithTag("chat-message").fetchSemanticsNodes().map { it.positionInRoot.y })
        compose.onNodeWithTag("chat-new-pill").assertIsDisplayed()
        compose.onNodeWithText("3 new messages", useUnmergedTree = true).assertIsDisplayed()
    }

    @Test fun theKeyboardLiftsTheEndWithTheBox_inTheSameFrame() {
        show()
        val gap = boxTop() - bottomOf(40)
        compose.mainClock.autoAdvance = false
        for (h in listOf(880, 760, 640, 560)) {
            height = h.dp
            compose.mainClock.advanceTimeByFrame()
            compose.mainClock.advanceTimeByFrame()
            near(gap, boxTop() - bottomOf(40), "at $h dp")
        }
    }

    @Test fun readingAboveTheKeyboardKeepsTheLowestLine() {
        show()
        scrollUp()
        val low = (1..40).last { n -> compose.onAllNodes(androidx.compose.ui.test.hasText(name(n), substring = true), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty() && bottomOf(n) < boxTop() }
        val gap = boxTop() - bottomOf(low)
        height = 560.dp
        compose.waitForIdle()
        near(gap, boxTop() - bottomOf(low), "Line $low")
    }

    /** A link's picture has its room before it comes, and one that can't be had gives it back without moving the end. */
    @Test fun aPictureLoadingMovesNothing() {
        val url = "https://example.com/snow"
        val picture = CompletableDeferred<ImageBitmap?>()
        state = ui(39).let { it.copy(messages = it.messages + msg(40, "Line 040 $url"), linkPreviews = mapOf(url to LinkPreviewDto(url, "Snow", null, "https://example.com/snow.jpg", "Example"))) }
        show(ChatActions(loadLinkImage = { _, _ -> picture.await() }))
        val row = compose.onNodeWithTag("chat-link-preview").getUnclippedBoundsInRoot()
        val above = bottomOf(39)
        picture.complete(ImageBitmap(191, 100))
        compose.waitForIdle()
        assertEquals(row, compose.onNodeWithTag("chat-link-preview").getUnclippedBoundsInRoot())
        assertEquals(above, bottomOf(39))
    }

    /** The bubble that says 🕓 and the server's copy of it are one row: it doesn't leave and come back. */
    @Test fun mySentMessageKeepsItsPlace() {
        val sent = Instant.parse("2026-12-20T08:00:00Z")
        val waiting = ui(40).copy(pending = listOf(PendingBubble("cid", "text", "On my way!", sent.toEpochMilli())))
        val there = ui(40).let { it.copy(messages = it.messages + msg(41, "On my way!").copy(sender_id = "me", client_id = "cid", created_at = sent.toString())) }
        assertEquals(waiting.rows().last().key, there.rows().last().key)
        state = waiting
        show()
        val before = compose.onNodeWithText("On my way!", substring = true, useUnmergedTree = true).getUnclippedBoundsInRoot()
        compose.mainClock.autoAdvance = false
        state = there
        compose.mainClock.advanceTimeByFrame()
        compose.mainClock.advanceTimeByFrame()
        assertEquals(before.bottom, compose.onNodeWithText("On my way!", substring = true, useUnmergedTree = true).getUnclippedBoundsInRoot().bottom)
    }

    /** It opens with the first unread high on the screen and some of what came before over it. */
    @Test fun opensAtTheNewMessages() {
        state = ui(60).copy(unreadId = "m40", scrollTo = ScrollRequest("m40", 1, animate = false))
        show()
        line(40).assertIsDisplayed()
        line(39).assertIsDisplayed()
        val divider = compose.onNodeWithTag("chat-unread-divider").getUnclippedBoundsInRoot().top
        assertTrue(divider > 100.dp && divider < 500.dp, "$divider")
    }

    // ---------------- the box ----------------

    @Test fun aLongDraftTakesTheWholeWidth() {
        state = ui(5).copy(draft = "好", voicePreview = VoiceDictationUi(mode = "type"))
        show()
        val short = compose.onNodeWithTag("chat-input").getUnclippedBoundsInRoot()
        val send = compose.onNodeWithTag("chat-send").getUnclippedBoundsInRoot()
        assertTrue(short.right <= send.left, "beside the buttons")
        state = state.copy(draft = "好的老师，我明天下午三点准时上课。我还有一个问题想问您。")
        compose.waitForIdle()
        val long = compose.onNodeWithTag("chat-input").getUnclippedBoundsInRoot()
        assertTrue(long.right - long.left > 340.dp, "over them: ${long.right - long.left}")
        assertTrue(long.bottom <= compose.onNodeWithTag("chat-send").getUnclippedBoundsInRoot().top + 2.dp)
    }
}
