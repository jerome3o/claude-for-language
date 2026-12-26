package dev.jeromeswannack.chineselearning.lab.data.chat

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.calls.LessonTimePush
import dev.jeromeswannack.chineselearning.lab.ui.connections.Connections
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

/**
 * FCM (only when configured — PushRegistration): `chat_message` → the conversation's
 * notification (and a nudge for an open chat), and the message onto the phone before anyone taps
 * (docs/CHAT.md "Opening a chat fast"); `chat_correction` (PR 3) → a "✏️ <tutor> corrected
 * your message" line in that conversation's notification; `chat_read` → drop that conversation's
 * notification (read on another device); `lesson_calendar` → a lesson-time notification
 * (data/calls/LessonTimePush.kt). Data-only messages, so this runs for every push.
 */
class LabMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        val app = application as? LabApp ?: return
        app.scope.launch { runCatching { PushRegistration.register(app, token) } }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val app = application as? LabApp ?: return
        LessonTimePush.parse(message.data)?.let { return LessonTimePush.onMessage(app, it) }
        when (val event = ChatPushData.parse(message.data)) {
            is PushEvent.Message -> runBlocking { ChatPush.onMessage(app, event) }
            is PushEvent.Read -> {
                ChatNotifier.cancel(app, event.conversationId)
                app.scope.launch { runCatching { ChatThreads.noteRead(app, event.conversationId, me = event.lastReadAt) } }
            }
            is PushEvent.Correction -> {
                // The open chat gets the corrected message over the socket (message_updated); nudge it anyway.
                app.chatLive.nudge(event.chat.conversationId)
                runBlocking {
                    val fetch = ChatPush.fetchInBackground(app, event.chat.conversationId)
                    withTimeoutOrNull(ChatPush.BUDGET_MS) { runCatching { ChatNotifier.notifyIncoming(app, event.chat, Connections.myId(app.cache)) } }
                    ChatPush.waitBriefly(app, fetch)
                }
            }
            null -> Unit
        }
    }
}

/**
 * A `chat_message` push, in the ~10 s Android gives `onMessageReceived` — on ONE thread for every push:
 * the next notification (another chat, a call) waits for this one to return, so a slow fetch is not waited for.
 */
object ChatPush {
    const val BUDGET_MS = 8_000L
    /** Android may stop the app once `onMessageReceived` returns: a quick fetch gets this long to finish. */
    const val FETCH_WAIT_MS = 1_500L

    suspend fun onMessage(app: LabApp, event: PushEvent.Message) {
        val conv = event.chat.conversationId
        val me = Connections.myId(app.cache)
        // For someone who used this phone before: neither shown nor kept.
        if (event.recipientId != null && me != null && event.recipientId != me) return
        var kept = false
        var fetch: Job? = null
        withTimeoutOrNull(BUDGET_MS) {
            // The message itself first, when the push carries it: whoever taps finds it, offline too.
            if (event.whole != null && me != null && event.recipientId == me) kept = runCatching { ChatThreads.keepPushed(app, event.whole) }.getOrDefault(false)
            app.chatLive.nudge(conv)
            // Everything else (a photo, a hidden or long text, a reply's quote, word chips, an edit made
            // meanwhile) is fetched while the notification goes up.
            fetch = fetchInBackground(app, conv)
            runCatching { ChatNotifier.notifyIncoming(app, event.chat, me) }
        }
        // With the message on the phone already, whatever else there is can come with the next open.
        if (!kept) fetch?.let { waitBriefly(app, it) }
    }

    /** A moment for [fetch]; still not done = the worker makes sure of it, should Android stop the app now. */
    suspend fun waitBriefly(app: LabApp, fetch: Job) {
        if (withTimeoutOrNull(FETCH_WAIT_MS) { fetch.join(); true } == null) runCatching { ChatCheckWorker.soon(app) }
    }

    /** On the app's scope: a slow answer outlives the push's time. No connection → as soon as there is one. */
    fun fetchInBackground(app: LabApp, conversationId: String): Job = app.scope.launch {
        if (!app.repo.isSignedIn) return@launch
        runCatching { ChatThreads.catchUp(app, conversationId) }.onFailure { runCatching { ChatCheckWorker.soon(app) } }
    }
}
