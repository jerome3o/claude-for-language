package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatSenderDto
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import kotlin.math.abs
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Older messages in the list (docs/CHAT.md "Opening a chat fast"): asked for before the top, put on top without moving what is read. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class ChatOlderComposeTest {
    @get:Rule val compose = createComposeRule()

    // All on one day, so the day pill at the top moves up with every older page.
    private fun msg(n: Int) = ChatMessageDto("m$n", sender_id = if (n % 7 < 4) "t1" else "me", sender = ChatSenderDto("t1", "王老师"), content = "Line $n", created_at = Instant.parse("2026-12-20T02:00:00Z").plusSeconds(n * 240L).toString())
    private fun ui(from: Int, to: Int, older: Boolean) = ChatUi(loading = false, otherName = "王老师", myId = "me", messages = (from..to).map(::msg), hasOlder = older)

    private fun line(n: Int) = compose.onNodeWithText("Line $n", substring = true, useUnmergedTree = true)

    @Test fun scrollingUpAsksForOlderMessages_andTheListKeepsItsPlace() {
        var state by mutableStateOf(ui(101, 140, older = true))
        var asked = 0
        compose.setContent { LabTheme { ChatScreen(state, ChatActions(onLoadOlder = { asked++ })) } }
        compose.waitForIdle()
        assertEquals(0, asked, "opening at the end asks for nothing")
        repeat(6) { compose.onNodeWithTag("chat-messages").performTouchInput { swipeDown() }; compose.waitForIdle() }
        assertTrue(asked > 0)

        // At the very top: the day pill is the first row, and its day grows above it.
        val before = line(101).getUnclippedBoundsInRoot().top
        compose.runOnIdle { state = ui(41, 140, older = false) }
        compose.waitForIdle()
        val after = line(101).getUnclippedBoundsInRoot().top
        assertTrue(abs((after - before).value) < 2f, "$before → $after")
        line(100).assertExists() // right above it now
    }

    @Test fun notUpToDateIsSaid_butNotForAQuickOpen() {
        var state by mutableStateOf(ui(101, 140, older = false).copy(behind = true))
        compose.mainClock.autoAdvance = false
        compose.setContent { LabTheme { ChatScreen(state, ChatActions()) } }
        compose.mainClock.advanceTimeBy(400)
        compose.onNodeWithTag("chat-behind").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(800)
        compose.onNodeWithTag("chat-behind").assertExists()
        compose.onNodeWithText("Not up to date yet").assertExists()
        compose.mainClock.autoAdvance = true
        compose.runOnIdle { state = state.copy(behind = false) }
        compose.waitForIdle()
        compose.onNodeWithTag("chat-behind").assertDoesNotExist()
    }

    @Test fun atTheEndNothingMovesEither() {
        var state by mutableStateOf(ui(101, 140, older = true))
        compose.setContent { LabTheme { ChatScreen(state, ChatActions()) } }
        compose.waitForIdle()
        val before = line(140).getUnclippedBoundsInRoot().top
        compose.runOnIdle { state = ui(41, 140, older = false) } // the quiet fill
        compose.waitForIdle()
        assertTrue(abs((line(140).getUnclippedBoundsInRoot().top - before).value) < 2f)
    }
}
