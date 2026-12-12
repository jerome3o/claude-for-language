package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull

/**
 * 🔗 Guest links for video calls — port of the host side of shared/calls/guests.ts (docs/VIDEO_CALLS.md
 * "Guest links"; parity-tested by CallGuestsParityTest against parity/fixtures/calls-guests.ts).
 *
 * The host makes a link for one of his own solo calls; someone without an account opens it (the web's /g page —
 * the Lab app is the host's side only), types a name and waits; the host admits / declines / removes them.
 */
object CallGuests {
    /** A link works this long after it was made. */
    const val GUEST_LINK_TTL_MS = 2L * 60 * 60 * 1000
    const val DEFAULT_MAX_GUESTS = 1
    const val MAX_MAX_GUESTS = 4
    const val GUEST_NAME_MAX = 40
    const val GUEST_USER_PREFIX = "guest:"

    enum class LinkState(val wire: String) { ACTIVE("active"), EXPIRED("expired"), REVOKED("revoked"), FULL("full");
        companion object { fun of(wire: String?): LinkState? = entries.firstOrNull { it.wire == wire } }
    }

    /** Port of guestLinkState(): revoked wins over expired, expired over full. */
    fun linkState(expiresAt: Long, revokedAt: Long?, maxGuests: Int, admittedCount: Int, now: Long): LinkState = when {
        revokedAt != null -> LinkState.REVOKED
        expiresAt <= now -> LinkState.EXPIRED
        admittedCount >= maxGuests -> LinkState.FULL
        else -> LinkState.ACTIVE
    }

    /** Port of clampMaxGuests() for numbers: 1–4 (whole), anything else → 1. */
    fun clampMaxGuests(raw: Double?): Int {
        if (raw == null || raw.isNaN() || raw.isInfinite()) return DEFAULT_MAX_GUESTS
        return kotlin.math.floor(raw).coerceIn(1.0, MAX_MAX_GUESTS.toDouble()).toInt()
    }

    fun isGuestUserId(id: String?): Boolean = id != null && id.startsWith(GUEST_USER_PREFIX)

    enum class Status(val wire: String) { WAITING("waiting"), IN_CALL("in_call"), HELD("held");
        companion object { fun of(wire: String?): Status? = entries.firstOrNull { it.wire == wire } }
    }

    /** One guest as the host sees it (room message `guests`; web GuestEntry). */
    data class Entry(val id: String, val name: String, val status: Status, val since: Long, val invited: Boolean = false)

    fun parseEntry(el: JsonElement?): Entry? {
        val o = el as? JsonObject ?: return null
        val id = (o["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        val status = Status.of((o["status"] as? JsonPrimitive)?.takeIf { it.isString }?.content) ?: return null
        return Entry(
            id = id,
            name = (o["name"] as? JsonPrimitive)?.takeIf { it.isString }?.content.orEmpty(),
            status = status,
            since = (o["since"] as? JsonPrimitive)?.longOrNull ?: 0L,
            invited = (o["invited"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true,
        )
    }

    fun parseEntries(el: JsonElement?): List<Entry> = (el as? JsonArray)?.mapNotNull { parseEntry(it) }.orEmpty()

    /** The status words of the host's list (web GuestInviteSheet). */
    fun statusLabel(status: Status): String = when (status) {
        Status.WAITING -> "waiting"
        Status.IN_CALL -> "in the call"
        Status.HELD -> "waiting for room"
    }

    /** Port of the waiting prompt's line: "<name> is waiting" (+N more). */
    fun waitingLine(guests: List<Entry>): String? {
        val waiting = guests.filter { it.status == Status.WAITING }
        if (waiting.isEmpty()) return null
        return "${waiting[0].name} is waiting" + if (waiting.size > 1) " (+${waiting.size - 1})" else ""
    }
}
