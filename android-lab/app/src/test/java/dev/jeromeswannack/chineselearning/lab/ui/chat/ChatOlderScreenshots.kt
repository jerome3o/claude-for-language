package dev.jeromeswannack.chineselearning.lab.ui.chat

import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** Older messages on their way (docs/CHAT.md "Opening a chat fast"): the pill over the list, the search over all of the history. */
class ChatOlderScreenshots : LabScreenshotTest() {
    private val base = ChatScreenshots.base.copy(draft = "", hasOlder = true)

    @Test fun older() = shoot("chat-fast-01-older") { ChatScreen(base.copy(loadingOlder = true), ChatActions()) }

    /** Opened from the phone's copy while the server fails: messages may be missing. */
    @Test fun behind() = shoot("chat-fast-03-behind") { ChatScreen(base.copy(behind = true), ChatActions()) }

    @Test fun searching() = shoot("chat-fast-02-searching", dark = true) {
        ChatScreen(base.copy(search = ChatSearchUi("词", listOf("m3", "m2", "m1"), 0, loadingOlder = true), highlightId = "m3"), ChatActions())
    }
}
