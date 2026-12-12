package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🔗 Calls: CallGuests reproduces the host side of shared/calls/guests.ts (parity/fixtures/calls-guests.ts). */
class CallGuestsParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "calls-guests.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content

    @Test fun constants() {
        val c = root["constants"]!!.jsonObject
        assertEquals(c["GUEST_LINK_TTL_MS"]!!.jsonPrimitive.long, CallGuests.GUEST_LINK_TTL_MS)
        assertEquals(c["DEFAULT_MAX_GUESTS"]!!.jsonPrimitive.int, CallGuests.DEFAULT_MAX_GUESTS)
        assertEquals(c["MAX_MAX_GUESTS"]!!.jsonPrimitive.int, CallGuests.MAX_MAX_GUESTS)
        assertEquals(c["GUEST_NAME_MAX"]!!.jsonPrimitive.int, CallGuests.GUEST_NAME_MAX)
        assertEquals(str(c["GUEST_USER_PREFIX"]), CallGuests.GUEST_USER_PREFIX)
    }

    @Test fun linkStates() {
        val cases = root["states"]!!.jsonArray
        assertTrue(cases.size > 20)
        for (el in cases) {
            val o = el.jsonObject
            val got = CallGuests.linkState(
                expiresAt = o["expires_at"]!!.jsonPrimitive.long,
                revokedAt = (o["revoked_at"] as? JsonElement)?.takeIf { it !is JsonNull }?.jsonPrimitive?.long,
                maxGuests = o["max_guests"]!!.jsonPrimitive.int,
                admittedCount = o["admitted_count"]!!.jsonPrimitive.int,
                now = o["now"]!!.jsonPrimitive.long,
            )
            assertEquals(str(o["out"]), got.wire, "$o")
        }
    }

    @Test fun maxGuests() {
        for (el in root["clamp"]!!.jsonArray) {
            val o = el.jsonObject
            val input = (o["in"] as? JsonElement)?.takeIf { it !is JsonNull }?.jsonPrimitive?.double
            assertEquals(o["out"]!!.jsonPrimitive.int, CallGuests.clampMaxGuests(input), "$o")
        }
    }

    @Test fun guestIds() {
        for (el in root["ids"]!!.jsonArray) {
            val o = el.jsonObject
            assertEquals(o["out"]!!.jsonPrimitive.boolean, CallGuests.isGuestUserId(str(o["in"])), "$o")
        }
    }

    @Test fun hostWords() {
        for (el in root["labels"]!!.jsonArray) {
            val o = el.jsonObject
            assertEquals(str(o["out"]), CallGuests.statusLabel(CallGuests.Status.of(str(o["in"]))!!))
        }
        for (el in root["prompts"]!!.jsonArray) {
            val o = el.jsonObject
            val guests = CallGuests.parseEntries(o["guests"])
            assertEquals(o["guests"]!!.jsonArray.size, guests.size)
            assertEquals(str(o["out"]), CallGuests.waitingLine(guests), "$o")
        }
    }
}
