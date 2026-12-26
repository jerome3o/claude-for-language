package dev.jeromeswannack.chineselearning.lab.ui.chat

import android.os.Looper
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.ViewModelProvider
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.ChatAttachmentDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReactionDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReactionUserDto
import dev.jeromeswannack.chineselearning.lab.data.api.RelationshipDto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreadDoc
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreads
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.Recompositions
import dev.jeromeswannack.chineselearning.lab.ui.connections.ConnectionsKeys
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatMakeoverSamples as S

/**
 * How much of the chat runs again when one small thing changes, counted on the real screen (its route, its
 * ChatViewModel, the phone's copy of a 200-message chat) with the Compose compiler's own trace events — one per
 * composable that ran, none for one that was skipped.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class, qualifiers = "w412dp-h915dp-xxhdpi")
class ChatRecompositionTest {
    @get:Rule val compose = createComposeRule()

    private lateinit var app: LabApp
    private lateinit var controller: NavHostController

    private val recompositions = Recompositions()

    private val history = S.long(200).let { l ->
        l.dropLast(1) + l.last().copy(content = "", attachment = ChatAttachmentDto("voice", duration_ms = 9_000, mime = "audio/mp4", transcript_status = "failed"), media_url = "/api/chat-media/v")
    }

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = "test-session"
        DeviceWords.preload()
        runBlocking {
            app.cache.put(ConnectionsKeys.ME, ConnectionsKeys.KIND, "me")
            app.cache.put(ConnectionsKeys.relationship("rel1"), ConnectionsKeys.KIND, RelationshipDto("rel1", "me", "t1", "student", "active"))
            app.cache.put(ChatThreads.key("c1"), ChatThreads.KIND, ChatThreadDoc("me", history, cursor = history.last().created_at, read_me = history.last().created_at))
        }
    }

    @After fun tearDown() { recompositions.stop(); DeviceWords.setForTests(null) }

    private fun settle(what: String = "", check: () -> Boolean = { true }) {
        repeat(600) {
            shadowOf(Looper.getMainLooper()).idle()
            compose.waitForIdle()
            if (check()) return
            Thread.sleep(10)
        }
        error("timed out waiting for $what")
    }

    private lateinit var vm: ChatViewModel

    private fun open() {
        compose.setContent {
            LabTheme {
                val c = rememberNavController().also { controller = it }
                val nav = androidx.compose.runtime.remember(c) { LabNav(app, c, handoff = {}) }
                NavHost(c, startDestination = Routes.HOME_ROUTE) {
                    composable(Routes.route("/")) {}
                    chatGraph(nav)
                }
            }
        }
        compose.runOnIdle { controller.navigate(Routes.routeForPath(Routes.chat("rel1", "c1"))) }
        settle("the chat") { compose.onAllNodes(hasTestTag("chat-message")).fetchSemanticsNodes().isNotEmpty() }
        vm = ViewModelProvider(controller.currentBackStackEntry!!, object : ViewModelProvider.Factory {})["chat-c1", ChatViewModel::class.java]
        // The first request (nothing answers here) and its notices are over.
        repeat(30) { settle(); Thread.sleep(10) }
    }

    private data class Count(val all: Int, val bubbles: Int, val texts: Int) {
        override fun toString() = "$all composables, $bubbles bubbles, $texts message texts"
    }

    private fun count(name: String, change: () -> Unit): Count {
        settle()
        recompositions.start()
        change()
        settle()
        val got = recompositions.stop()
        val c = Count(got.names.size, got.of("MessageBubbleRow", "PendingBubbleRow", "AlbumBubbleRow", "SystemMessageRow"), got.of("ChineseWords"))
        println("RECOMPOSE $name: $c")
        if (System.getenv("CHAT_TRACE") == "1") println(got)
        return c
    }

    @Suppress("UNCHECKED_CAST")
    private fun state() = ChatViewModel::class.java.getDeclaredField("_ui").apply { isAccessible = true }.get(vm) as MutableStateFlow<ChatUi>

    private fun arrives(m: ChatMessageDto) = check((ChatThreads.arrived as kotlinx.coroutines.flow.MutableSharedFlow<ChatThreads.Arrived>).tryEmit(ChatThreads.Arrived("c1", listOf(m))))

    /**
     * Before (Dec 2026), every line here ran all 15 bubbles on screen and 1,700–1,950 composables: each letter
     * typed, each of a voice message's twenty ticks a second, each reaction.
     */
    @Test fun onlyWhatChangedIsDrawnAgain() {
        open()
        val shown = compose.onAllNodes(hasTestTag("chat-message")).fetchSemanticsNodes().size
        println("RECOMPOSE on screen: $shown bubbles of ${history.size}")
        assertTrue(shown > 8)
        // (Offline the composer types already.)
        if (compose.onAllNodes(hasTestTag("chat-type")).fetchSemanticsNodes().isNotEmpty()) compose.onNodeWithTag("chat-type").performClick()
        settle()
        compose.onNodeWithTag("chat-input").performTextInput("我")
        assertEquals(0, count("one letter typed") { compose.onNodeWithTag("chat-input").performTextInput("们") }.bubbles)

        val last = history.last()
        count("a voice message starts") { state().value = state().value.copy(voice = VoicePlayback(last.id, 1_000, 9_000, playing = true)) }
        assertEquals(0, count("a tick of its playing") { state().value = state().value.copy(voice = VoicePlayback(last.id, 1_050, 9_000, playing = true)) }.bubbles)

        val target = history[history.size - 4]
        assertEquals(1, count("a reaction added") { arrives(target.copy(reactions = listOf(ReactionDto("❤️", listOf(ReactionUserDto("t1", "林老师")), 1)), updated_at = "2027-01-01T00:00:00.000Z")) }.bubbles)
        assertEquals(0, count("typing… on") { state().value = state().value.copy(typing = true) }.bubbles)
        count("typing… off") { state().value = state().value.copy(typing = false) }
        assertEquals(0, count("a notice") { state().value = state().value.copy(notice = Notice("Copied.", false)) }.bubbles)

        val new = last.copy(id = "new1", attachment = null, media_url = null, content = "明天见！", created_at = "2026-12-20T09:00:00.000Z", updated_at = null)
        // The new one, and (when it joins its group) the one above it.
        assertTrue(count("one message arrives") { arrives(new) }.bubbles in 1..2)
        assertEquals(0, count("the same message again") { arrives(new) }.all)
    }

    @Test fun aLongChatsRowsAreQuickToWorkOut() {
        for (n in listOf(200, 2_000)) {
            val l = S.long(n)
            repeat(20) { ChatUi(messages = l, myId = "me").rows() }
            val t = System.nanoTime()
            repeat(20) { ChatUi(messages = l, myId = "me").rows() }
            println("ROWS $n messages: ${(System.nanoTime() - t) / 20 / 1000} µs")
        }
    }
}
