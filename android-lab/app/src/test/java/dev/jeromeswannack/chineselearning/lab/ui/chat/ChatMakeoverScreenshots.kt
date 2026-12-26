package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.ImageBitmap
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.chats.ChatsActions
import dev.jeromeswannack.chineselearning.lab.ui.chats.ChatsScreen
import dev.jeromeswannack.chineselearning.lab.ui.claude.ClaudeThreadActions
import dev.jeromeswannack.chineselearning.lab.ui.claude.ClaudeThreadSamples
import dev.jeromeswannack.chineselearning.lab.ui.claude.ClaudeThreadScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRules
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import org.junit.Test
import org.robolectric.annotation.Config
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatMakeoverSamples as S

/** The chat as a whole, folded and unfolded, light and dark (docs/CHAT.md "The Lab chat: look and smoothness"). */
class ChatMakeoverScreenshots : LabScreenshotTest() {
    // Words as on the phone: the shipped lists are loaded at app start.
    @org.junit.Before fun words() = dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.preload()

    @org.junit.After fun wordsOff() = dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.setForTests(null)

    private fun picture(seed: String): ImageBitmap = ChatAlbumScreenshots.scene(seed.last())

    private val actions = ChatActions(loadImage = { m, _ -> picture(m.id) }, loadLocalImage = { p, _ -> picture(p) })
    private val typing = VoiceDictationUi(mode = "type")

    @Composable private fun Chat(ui: ChatUi) = ChatScreen(ui.copy(known = setOf("老师", "我", "你", "好", "今天", "明天", "作业", "三点", "周末")), actions)
    private fun at(id: String) = ScrollRequest(id, 1, animate = false)

    @Test fun end() = shoot("makeover-01-end") { Chat(S.person) }
    @Test fun endDark() = shoot("makeover-02-end-dark", dark = true) { Chat(S.person) }
    @Test fun middle() = shoot("makeover-03-middle") { Chat(S.person.copy(messages = S.yesterday + S.morning)) }
    @Test fun middleDark() = shoot("makeover-04-middle-dark", dark = true) { Chat(S.person.copy(messages = S.yesterday + S.morning)) }
    @Test fun start() = shoot("makeover-05-start") { Chat(S.person.copy(messages = S.yesterday + S.morning.take(3))) }
    @Test fun unread() = shoot("makeover-06-unread") { Chat(S.person.copy(unreadId = "n1", newBelow = 3, messages = S.thread.dropLast(4), scrollTo = at("n1"))) }
    @Test fun typing() = shoot("makeover-07-typing") {
        Chat(S.person.copy(typing = true, draft = "好的老师，我明天下午三点准时上课。\n我还有一个问题想问您：「把」字句什么时候不能用？", replyingTo = S.noon[5]))
    }
    @Test fun composerEmpty() = shoot("makeover-08-composer-empty") { Chat(S.person.copy(voicePreview = typing)) }
    @Test fun empty() = shoot("makeover-09-empty") { Chat(S.person.copy(messages = emptyList())) }
    @Test fun loading() = shoot("makeover-10-loading") { Chat(ChatUi(loading = true, otherName = "林老师", myId = "me")) }
    @Test fun failed() = shoot("makeover-11-failed") { Chat(ChatUi(loading = false, otherName = "林老师", myId = "me", loadError = "The connection timed out.")) }
    @Test fun offline() = shoot("makeover-12-offline") {
        Chat(
            S.person.copy(
                online = false, offlineHistory = true,
                pending = listOf(PendingBubble("a", "text", "我在地铁上，没有信号。", System.currentTimeMillis()), PendingBubble("b", "text", "晚一点发给您！", System.currentTimeMillis(), failed = true)),
            ),
        )
    }

    @Config(qualifiers = UNFOLDED) @Test fun unfolded() = shoot("makeover-13-unfolded") { Chat(S.person) }
    @Config(qualifiers = UNFOLDED) @Test fun unfoldedDark() = shoot("makeover-14-unfolded-dark", dark = true) { Chat(S.person.copy(messages = S.yesterday + S.morning)) }

    /** The phone's text at 1.8×: nothing cut, every button still there. */
    @Config(fontScale = 1.8f) @Test fun largeText() = shoot("makeover-17-large-text") { Chat(S.person.copy(typing = true, draft = "好的老师，我明天下午三点准时上课。", replyingTo = S.noon[5])) }
    @Config(fontScale = 1.8f) @Test fun largeTextIdle() = shoot("makeover-18-large-text-idle") { Chat(S.person.copy(messages = S.yesterday + S.morning)) }
    @Config(fontScale = 1.8f) @Test fun claudeLargeText() = shoot("makeover-23-claude-large-text", settleMs = 600) { ClaudeThreadScreen(ClaudeThreadSamples.cardThread, ClaudeThreadActions()) }

    @Test fun claude() = shoot("makeover-20-claude", settleMs = 600) { ClaudeThreadScreen(ClaudeThreadSamples.cardThread, ClaudeThreadActions()) }
    @Test fun claudeDark() = shoot("makeover-21-claude-dark", dark = true, settleMs = 600) { ClaudeThreadScreen(ClaudeThreadSamples.generalStreaming, ClaudeThreadActions()) }
    @Config(qualifiers = UNFOLDED) @Test fun claudeUnfolded() = shoot("makeover-22-claude-unfolded", settleMs = 600) { ClaudeThreadScreen(ClaudeThreadSamples.generalStreaming, ClaudeThreadActions()) }

    private val tabs = NavRules.tabsFor(NavRole(hasTutor = true, loaded = true))
    @Test fun inbox() = shootInShell("makeover-30-inbox", TabId.CHATS, tabs) { ChatsScreen(ChatMakeoverInbox.ui, ChatsActions()) }
    @Test fun inboxDark() = shootInShell("makeover-31-inbox-dark", TabId.CHATS, tabs, dark = true) { ChatsScreen(ChatMakeoverInbox.ui, ChatsActions()) }
    @Config(qualifiers = UNFOLDED) @Test fun inboxUnfolded() = shootInShell("makeover-32-inbox-unfolded", TabId.CHATS, tabs) { ChatsScreen(ChatMakeoverInbox.ui, ChatsActions()) }
}
