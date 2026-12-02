package dev.jeromeswannack.chineselearning.lab.ui.chat

import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** Links in chat messages (made-up URLs): one underlined link each, wrapping inside the bubble. */
class ChatLinksScreenshots : LabScreenshotTest() {
    @Test fun linksInMessages() = shoot("chat-links-01") { ChatScreen(ChatLinkSamples.chat, ChatActions()) }

    @Test fun linksInMessagesDark() = shoot("chat-links-02-dark", dark = true) { ChatScreen(ChatLinkSamples.chat, ChatActions()) }
}
