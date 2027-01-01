package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** SentenceFocus.kt reproduces shared/study/sentenceFocus.ts (parity/fixtures/sentence-focus.ts). */
class SentenceFocusParityTest {
    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun naturalSentencesMatch() {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        val f: JsonObject = Json.parseToJsonElement(File(dir, "sentence-focus.json").readText()).jsonObject
        assertEquals(f["contrived"]!!.jsonArray.map { it.str!! }, SentenceFocus.CONTRIVED)
        for (x in f["checks"]!!.jsonArray) assertEquals(x.jsonObject["contrived"]!!.jsonPrimitive.boolean, SentenceFocus.isContrived(x.jsonObject["focus"]!!.str), x.toString())
        var moved = 0
        for (x in f["lists"]!!.jsonArray) {
            val o = x.jsonObject
            val rows = o["rows"]!!.jsonArray.map { it.jsonObject["key"]!!.str!! to it.jsonObject["focus"]!!.str }
            val order = o["order"]!!.jsonArray.map { it.str!! }
            assertEquals(order, SentenceFocus.naturalFirst(rows) { it.second }.map { it.first }, o.toString())
            assertEquals(o["count"]!!.jsonPrimitive.int, SentenceFocus.naturalCount(rows) { it.second }, o.toString())
            if (order != rows.map { it.first }) moved++
        }
        assertTrue(moved > 5, "the vectors reorder something")
    }
}
