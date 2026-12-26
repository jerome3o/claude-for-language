package dev.jeromeswannack.chineselearning.lab.data.chat

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatViewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/**
 * Listening mode's changes are made one at a time, and never wait for the screen that asked. The lock used to be
 * given back on the main thread: a chat whose main thread had moved on (the test before, in the same process — why
 * `ChatListeningAppTest.revealPersistsAcrossScreens` timed out now and then) kept it for ever.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33], application = LabApp::class)
class ChatListeningLockTest {
    /** Long: a held lock is never given back, and a busy machine takes its time to open the database. */
    private val WAIT_MS = 60_000L
    private val app: LabApp get() = ApplicationProvider.getApplicationContext()

    /** Away from the main thread, which stands still here (paused, as after a test has ended). */
    private fun <T> withTheMainThreadStill(block: suspend () -> T): T = runBlocking { withContext(Dispatchers.IO) { block() } }

    @Test fun aChangeMadeByAScreenThatStoppedDoesNotHoldUpTheNext() {
        val screen = CoroutineScope(Dispatchers.Main.immediate + Job())
        screen.launch { ChatListeningStore.setConversation(app, "c1", true, null) }
        // It has started (this is the main thread), and never gets the main thread again.
        val revealed = withTheMainThreadStill { withTimeoutOrNull(WAIT_MS) { ChatListeningStore.reveal(app.cache, "c1", "m3") } }
        assertEquals(listOf("m3"), revealed)
        screen.cancel()
    }

    /** The same for what he was typing (`OneChatPerPairAppTest` stood still on it for ever). */
    @Test fun aDraftBeingSavedByAChatThatStoppedDoesNotHoldUpTheNext() {
        val screen = CoroutineScope(Dispatchers.Main.immediate + Job())
        screen.launch { ChatViewModel.saveDraft(app, "c1", "明天见") }
        val saved = withTheMainThreadStill { withTimeoutOrNull(WAIT_MS) { ChatViewModel.saveDraft(app, "c2", "你好"); ChatViewModel.loadDrafts(app).map { it.conversationId }.toSet() } }
        assertEquals(setOf("c1", "c2"), saved)
        screen.cancel()
    }

    @Test fun whatWasRevealedJustBeforeLeavingIsKept() {
        val screen = CoroutineScope(Dispatchers.Main.immediate + Job())
        screen.launch { ChatListeningStore.reveal(app.cache, "c2", "m9") }
        screen.cancel() // the chat closes while the write is on its way
        val kept = withTheMainThreadStill { withTimeoutOrNull(WAIT_MS) { while (ChatListeningStore.revealed(app.cache, "c2").isEmpty()) kotlinx.coroutines.delay(10); ChatListeningStore.revealed(app.cache, "c2") } }
        assertEquals(listOf("m9"), kept)
    }
}
