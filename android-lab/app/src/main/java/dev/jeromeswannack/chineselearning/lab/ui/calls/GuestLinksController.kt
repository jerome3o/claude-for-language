package dev.jeromeswannack.chineselearning.lab.ui.calls

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.createGuestLink
import dev.jeromeswannack.chineselearning.lab.data.api.guestLink
import dev.jeromeswannack.chineselearning.lab.data.api.inviteGuestToApp
import dev.jeromeswannack.chineselearning.lab.data.api.revokeGuestLink
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * 🔗 The host's guest link for this call (web GuestInviteSheet's data side; docs/VIDEO_CALLS.md "Guest links"):
 * load / make / turn off the link, invite a guest who was in the call to the app. The link's address carries its
 * secret token — the server shows it ONCE and keeps only a hash — so it is kept here, in memory, for this screen.
 */
class GuestLinksController(private val api: () -> Api, private val scope: CoroutineScope, private val callId: String) {
    private val _ui = MutableStateFlow(GuestLinksUi())
    val ui: StateFlow<GuestLinksUi> = _ui.asStateFlow()

    fun refresh() {
        scope.launch {
            runCatching { api().guestLink(callId) }
                .onSuccess { r ->
                    _ui.update { u ->
                        u.copy(
                            link = r.link,
                            url = u.url.takeIf { r.link != null && u.link?.id == r.link.id },
                            loaded = true,
                            error = null,
                            canInvite = r.can_invite,
                            // Someone declined / removed is never invited from here (the server refuses too).
                            pastGuests = r.guests.filter { it.admitted_at != null && it.status == "admitted" },
                        )
                    }
                }
                .onFailure { e -> _ui.update { it.copy(loaded = true, error = e.userMessage()) } }
        }
    }

    fun setMaxGuests(n: Int) = _ui.update { it.copy(maxGuests = n.coerceIn(1, dev.jeromeswannack.chineselearning.lab.core.calls.CallGuests.MAX_MAX_GUESTS)) }

    fun make(where: String) {
        val max = _ui.value.maxGuests
        _ui.update { it.copy(busy = true, error = null) }
        scope.launch {
            runCatching { api().createGuestLink(callId, max) }
                .onSuccess { r ->
                    Analytics.track("call.guest_link_created", mapOf("max_guests" to r.link.max_guests, "where" to where))
                    _ui.update { it.copy(link = r.link, url = r.url, busy = false) }
                }
                .onFailure { e -> _ui.update { it.copy(busy = false, error = e.userMessage()) } }
        }
    }

    fun revoke() {
        _ui.update { it.copy(busy = true, error = null) }
        scope.launch {
            runCatching { api().revokeGuestLink(callId) }
                .onSuccess {
                    Analytics.track("call.guest_link_action", mapOf("action" to "revoke"))
                    _ui.update { it.copy(link = null, url = null, busy = false) }
                    refresh()
                }
                .onFailure { e -> _ui.update { it.copy(busy = false, error = e.userMessage()) } }
        }
    }

    /** "✓ Copied" for two seconds (the screen puts [url] on the clipboard). */
    fun copied() {
        Analytics.track("call.guest_link_action", mapOf("action" to "copy"))
        _ui.update { it.copy(copied = true) }
        scope.launch { delay(2_000); _ui.update { it.copy(copied = false) } }
    }

    fun shared() = Analytics.track("call.guest_link_action", mapOf("action" to "share"))

    fun inviteToApp(guestId: String) {
        scope.launch {
            runCatching { api().inviteGuestToApp(callId, guestId) }
                .onSuccess { r ->
                    Analytics.track("call.guest_link_action", mapOf("action" to "invite"))
                    _ui.update { it.copy(inviteNotes = it.inviteNotes + (guestId to if (r.delivered) "Sent — it shows on their page." else "Invite made — it shows on their page while it is open.")) }
                    refresh()
                }
                .onFailure { e -> _ui.update { it.copy(inviteNotes = it.inviteNotes + (guestId to e.userMessage())) } }
        }
    }
}
