package dev.jeromeswannack.chineselearning.lab.data.chat

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dev.jeromeswannack.chineselearning.lab.LabApp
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
 * notification (read on another device). Data-only messages, so this runs for every push.
 */
class LabMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        val app = application as? LabApp ?: return
        app.scope.launch { runCatching { PushRegistration.register(app, token) } }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val app = application as? LabApp ?: return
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
                    withTimeoutOrNull(ChatPush.BUDGET_MS) {
                        runCatching { ChatNotifier.notifyIncoming(app, event.chat, Connections.myId(app.cache)) }
                        fetch.join()
                    }
                }
            }
            null -> Unit
        }
    }
}

/** A `chat_message` push, in the ~10 s Android gives `onMessageReceived`. */
object ChatPush {
    const val BUDGET_MS = 8_000L

    suspend fun onMessage(app: LabApp, event: PushEvent.Message) {
        val conv = event.chat.conversationId
        val me = Connections.myId(app.cache)
        // For someone who used this phone before: neither shown nor kept.
        if (event.recipientId != null && me != null && event.recipientId != me) return
        withTimeoutOrNull(BUDGET_MS) {
            // The message itself first, when the push carries it: whoever taps finds it, offline too.
            if (event.whole != null && me != null && event.recipientId == me) runCatching { ChatThreads.keepPushed(app, event.whole) }
            app.chatLive.nudge(conv)
            // Everything else (a photo, a hidden or long text, a reply's quote, word chips, an edit made
            // meanwhile) is fetched while the notification goes up.
            val fetch = fetchInBackground(app, conv)
            runCatching { ChatNotifier.notifyIncoming(app, event.chat, me) }
            fetch.join()
        }
    }

    /** On the app's scope: a slow answer outlives the push's time. No connection → as soon as there is one. */
    fun fetchInBackground(app: LabApp, conversationId: String): Job = app.scope.launch {
        if (!app.repo.isSignedIn) return@launch
        runCatching { ChatThreads.catchUp(app, conversationId) }.onFailure { runCatching { ChatCheckWorker.soon(app) } }
    }
}
