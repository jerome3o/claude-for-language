package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** A reply carrying a check card as JSON reproduces shared/coach/jsonReply.ts (parity/fixtures/coach-json-reply.ts). */
class CoachJsonReplyParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "coach-json-reply.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun constants() {
        val c = fixture()["constants"]!!.jsonObject
        assertEquals(c["cutOff"]!!.str, CoachJsonReply.CUT_OFF)
        assertEquals(c["updating"]!!.str, CoachJsonReply.UPDATING)
        assertEquals(c["preview"]!!.str, CoachJsonReply.PREVIEW)
    }

    @Test
    fun ids() {
        for (e in fixture()["ids"]!!.jsonArray) {
            val o = e.jsonObject
            val id = o["id"]!!.str!!
            assertEquals(o["embedded"]!!.str, CoachJsonReply.embeddedId(id), id)
            assertEquals(o["owner"]!!.str, CoachJsonReply.embeddedOwner(id), id)
        }
    }

    @Test
    fun splits() {
        val cases = fixture()["cases"]!!.jsonArray
        assertTrue(cases.size > 50)
        val kinds = mutableSetOf<String>()
        for (e in cases) {
            val o = e.jsonObject
            val raw = o["raw"]!!.str!!
            val split = CoachJsonReply.split(raw)
            kinds += split.kind
            assertEquals(o["kind"]!!.str, split.kind, "kind of: $raw")
            val want = o["analysis"]!!
            if (want is JsonNull) assertEquals(null, split.analysis, "analysis of: $raw")
            else assertEquals(want, Json.parseToJsonElement(split.analysis ?: fail("no analysis for: $raw")), "analysis of: $raw")
            if (split.kind != "none") assertEquals(o["text"]!!.str, split.text, "text of: $raw")
            assertEquals(o["prose"]!!.str, CoachJsonReply.prose(raw), "prose of: $raw")
        }
        assertEquals(setOf("none", "analysis", "partial"), kinds)
    }
}
