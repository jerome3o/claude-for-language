package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** The self-assessment buttons (shared/lesson/selfAssess.ts): which show, which is filled, "Quite different" — as the TS. */
class SelfAssessParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "self-assess.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun matchesTypeScript() {
        val f = fixture()
        val l = f["labels"]!!.jsonObject
        assertEquals(l["dispute"]!!.str, SelfAssessRule.DISPUTE)
        assertEquals(l["ask"]!!.str, SelfAssessRule.DISPUTE_ASK)
        assertEquals(l["yes"]!!.str, SelfAssessRule.DISPUTE_YES)
        var linkOnly = 0
        for (c in f["views"]!!.jsonArray) {
            val o = c.jsonObject
            val v = o["view"]!!.jsonObject
            val got = SelfAssessRule.view(o["suggested"]!!.str, o["verdict"]!!.str, o["checking"]!!.jsonPrimitive.boolean, o["far"]!!.jsonPrimitive.boolean)
            val where = o.toString()
            assertEquals(v["gotIt"]!!.jsonPrimitive.boolean, got.gotIt, where)
            assertEquals(v["primary"]!!.str, got.primary, where)
            assertEquals(v["dispute"]!!.jsonPrimitive.boolean, got.dispute, where)
            if (!got.gotIt) linkOnly++
        }
        assertTrue(linkOnly > 0)
        var farCount = 0
        for (c in f["far"]!!.jsonArray) {
            val o = c.jsonObject
            val got = SelfAssessRule.farOff(o["answer"]!!.str, o["model"]!!.str, o["written"]!!.jsonPrimitive.boolean)
            assertEquals(o["far"]!!.jsonPrimitive.boolean, got, o.toString())
            if (got) farCount++
        }
        assertTrue(farCount > 0, "an answer with English words in it is quite different")
    }
}
