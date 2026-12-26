package dev.jeromeswannack.chineselearning.lab.ui.chats

import android.os.Looper
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.Repository
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListLastMessage
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListPerson
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListResponse
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListRow
import dev.jeromeswannack.chineselearning.lab.data.api.RelationshipDto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreadDoc
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreads
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatMakeoverSamples
import dev.jeromeswannack.chineselearning.lab.ui.chat.chatGraph
import dev.jeromeswannack.chineselearning.lab.ui.connections.ConnectionsKeys
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals

/** Unfolded, the list stays beside the open chat (ChatsPane.kt): the real routes, list and chats from the phone. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = LabApp::class, qualifiers = LabScreenshotTest.UNFOLDED)
class ChatsBesideAppTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var app: LabApp
    private lateinit var controller: NavHostController
    private lateinit var nav: LabNav

    private fun row(id: String, name: String, text: String, at: String, unread: Int = 0) = ChatListRow(
        "c$id", "rel$id", null, false, ChatListPerson("t$id", name, null), "tutor", ChatListLastMessage("x$id", "t$id", text, at), unread = unread, lastActivityAt = at,
    )

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = "test-session"
        // Nothing here may reach a real server: a port nobody listens on.
        app.repo = Repository(app, app.repo.db, Api("http://127.0.0.1:9") { "test-session" }, app.prefs)
        DeviceWords.preload()
        val thread = ChatMakeoverSamples.thread.filter { it.attachment == null }
        val last = thread.last()
        runBlocking {
            app.cache.put(ConnectionsKeys.ME, ConnectionsKeys.KIND, "me")
            for ((id, name) in listOf("1" to "林老师", "2" to "张老师")) {
                app.cache.put(ConnectionsKeys.relationship("rel$id"), ConnectionsKeys.KIND, RelationshipDto("rel$id", "me", "t$id", "student", "active", recipient = dev.jeromeswannack.chineselearning.lab.data.api.UserSummaryDto("t$id", name = name)))
            }
            app.cache.put(ChatThreads.key("c1"), ChatThreads.KIND, ChatThreadDoc("me", thread, cursor = last.created_at, read_me = last.created_at, read_other = last.created_at))
            app.cache.put(ChatThreads.key("c2"), ChatThreads.KIND, ChatThreadDoc("me", listOf(last.copy(id = "z1", conversation_id = "c2", sender_id = "t2", content = "好的，明天见！")), cursor = last.created_at, read_me = last.created_at))
            app.cache.put(ChatsKeys.LIST, ChatsKeys.KIND, ChatListResponse(conversations = listOf(row("1", "林老师", last.content, last.created_at, unread = 2), row("2", "张老师", "好的，明天见！", "2026-10-02T19:03:00Z"))))
        }
    }

    @org.junit.After fun tearDown() = DeviceWords.setForTests(null)

    private fun settle(what: String, check: () -> Boolean) {
        repeat(600) {
            shadowOf(Looper.getMainLooper()).idle()
            compose.waitForIdle()
            if (check()) return
            Thread.sleep(10)
        }
        error("timed out waiting for $what")
    }

    private fun open(dark: Boolean = false) {
        compose.setContent {
            LabTheme(dark = dark) {
                val c = rememberNavController().also { controller = it }
                nav = androidx.compose.runtime.remember(c) { LabNav(app, c, handoff = {}) }
                NavHost(c, startDestination = Routes.HOME_ROUTE) {
                    composable(Routes.route("/")) {}
                    chatsGraph(nav)
                    chatGraph(nav)
                }
            }
        }
        compose.runOnIdle { nav.open("/chats") }
        settle("the list") { compose.onAllNodesWithTag(ChatsTags.item("h:c1")).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun shows(text: String) = compose.onAllNodes(hasText(text, substring = true) and hasAnyAncestor(hasTestTag("chat-messages")), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    @Test fun aRowOpensInTheOtherOnesPlace_andBackLeavesTheChats() {
        open()
        compose.onNodeWithTag("chats-pane").assertDoesNotExist()
        compose.onNodeWithTag(ChatsTags.item("h:c1")).performClick()
        settle("the first chat") { nav.currentPath() == "/connections/rel1/chat/c1" && shows("不会") }
        compose.onNodeWithTag("chats-pane").assertIsDisplayed()

        compose.onNode(hasTestTag(ChatsTags.item("h:c2"))).performClick()
        settle("the second") { nav.currentPath() == "/connections/rel2/chat/c2" && compose.onAllNodesWithTag("chat-message").fetchSemanticsNodes().size == 1 }
        compose.onNodeWithTag("chats-pane").assertIsDisplayed()
        // One chat on the stack: ← goes to the list, not through every chat looked at.
        compose.runOnIdle { nav.back() }
        settle("the list again") { nav.currentPath() == "/chats" }
    }

    @Config(sdk = [34], application = LabApp::class, qualifiers = LabScreenshotTest.PHONE)
    @Test fun foldedThereIsOnlyTheChat() {
        open()
        compose.onNodeWithTag(ChatsTags.item("h:c1")).performClick()
        settle("the chat") { shows("不会") }
        compose.onAllNodesWithTag("chats-pane").assertCountEquals(0)
    }

    private fun shot(name: String, dark: Boolean) {
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as kotlinx.coroutines.flow.MutableStateFlow<Boolean>).value = true
        open(dark)
        compose.onNodeWithTag(ChatsTags.item("h:c1")).performClick()
        settle("the chat") { shows("不会") && compose.onAllNodesWithTag("chats-pane").fetchSemanticsNodes().isNotEmpty() }
        // Nothing answers here; drawn as it is with a connection.
        val vm = androidx.lifecycle.ViewModelProvider(controller.currentBackStackEntry!!, object : androidx.lifecycle.ViewModelProvider.Factory {})["chat-c1", dev.jeromeswannack.chineselearning.lab.ui.chat.ChatViewModel::class.java]
        @Suppress("UNCHECKED_CAST")
        val state = vm.javaClass.getDeclaredField("_ui").apply { isAccessible = true }.get(vm) as kotlinx.coroutines.flow.MutableStateFlow<dev.jeromeswannack.chineselearning.lab.ui.chat.ChatUi>
        compose.runOnIdle { state.value = state.value.copy(online = true, behind = false, offlineHistory = false) }
        compose.mainClock.advanceTimeBy(1_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    @Test fun shotBeside() = shot("makeover-15-beside", dark = false)
    @Test fun shotBesideDark() = shot("makeover-16-beside-dark", dark = true)
}
