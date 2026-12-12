package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/*
 * 🔗 Guest links for video calls — the host's side (web: api/guestCalls.ts; worker routes/guest-calls.ts;
 * docs/VIDEO_CALLS.md "Guest links"). The guest is always the public web page `/g#<token>`.
 */

/** A link as its host sees it (never its token: the server keeps only a hash). */
@Serializable
data class GuestLinkDto(
    val id: String,
    val call_id: String = "",
    val max_guests: Int = 1,
    val admitted_count: Int = 0,
    val created_at: Long = 0,
    val expires_at: Long = 0,
    val revoked_at: Long? = null,
    val state: String = "active",
)

@Serializable
data class CallGuestDto(
    val id: String,
    val display_name: String = "",
    val status: String = "waiting",
    val created_at: Long = 0,
    val admitted_at: Long? = null,
    val invited: Boolean = false,
)

@Serializable data class GuestLinkStatusDto(val link: GuestLinkDto? = null, val guests: List<CallGuestDto> = emptyList(), val can_invite: Boolean = false, val allowed: Boolean = false)
@Serializable data class GuestLinkCreateBody(val max_guests: Int)
/** `url` carries the token in its fragment — shown once; this app keeps it in memory only. */
@Serializable data class GuestLinkCreatedDto(val link: GuestLinkDto, val url: String)
@Serializable data class GuestLinkRevokedDto(val revoked: Int = 0)
@Serializable data class GuestInviteDto(val url: String, val delivered: Boolean = false)

private fun linkPath(callId: String) = "/api/calls/${enc(callId)}/guest-link"

suspend fun Api.guestLink(callId: String): GuestLinkStatusDto = get(linkPath(callId))
suspend fun Api.createGuestLink(callId: String, maxGuests: Int): GuestLinkCreatedDto = post(linkPath(callId), GuestLinkCreateBody(maxGuests))
suspend fun Api.revokeGuestLink(callId: String): GuestLinkRevokedDto = delete(linkPath(callId))
suspend fun Api.inviteGuestToApp(callId: String, guestId: String): GuestInviteDto = post("/api/calls/${enc(callId)}/guests/${enc(guestId)}/invite")
