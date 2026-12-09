package dev.jeromeswannack.chineselearning.lab.core.es

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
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

/** 跟读 reproduces shared/es/shadow.ts (parity/fixtures/es-shadow.ts). */
class EsShadowParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "es-shadow.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    private val notes by lazy {
        fixture["notes"]!!.jsonArray.map { n ->
            val o = n.jsonObject
            EsShadow.Note(
                o["id"]!!.str!!, o["spanish"]!!.str!!, o["meaning"]!!.str!!, o["audio"]!!.str, o["sentence"]!!.str,
                o["sentenceTranslation"]!!.str, o["sentenceAudio"]!!.str, o["studied"]!!.jsonPrimitive.boolean,
            )
        }
    }

    private fun record(e: JsonElement): EsShadow.Record = e.jsonObject.let {
        EsShadow.Record(it["at"]!!.jsonPrimitive.long, it["again"]!!.jsonPrimitive.boolean, it["times"]!!.jsonPrimitive.int)
    }

    @Test
    fun items() {
        val want = fixture["items"]!!.jsonArray.map { i ->
            val o = i.jsonObject
            EsShadow.Item(o["key"]!!.str!!, o["noteId"]!!.str!!, o["text"]!!.str!!, o["zh"]!!.str, o["audio"]!!.str!!, o["studied"]!!.jsonPrimitive.boolean)
        }
        assertTrue(want.size >= 5)
        assertEquals(want, EsShadow.items(notes))
    }

    @Test
    fun orderAndRate() {
        val items = EsShadow.items(notes)
        val today = fixture["today"]!!.jsonPrimitive.long
        for (o in fixture["orders"]!!.jsonArray) {
            val obj = o.jsonObject
            val records = obj["records"]!!.jsonObject.mapValues { record(it.value) }
            val limit = obj["limit"]!!.jsonPrimitive.int
            val want = obj["keys"]!!.jsonArray.map { it.str!! }
            assertEquals(want, EsShadow.order(items, records, today, limit).map { it.key }, "limit $limit, ${records.size} records")
        }
        for (r in fixture["rates"]!!.jsonArray) {
            val o = r.jsonObject
            val prev = o["prev"]!!.let { if (it is JsonNull) null else record(it) }
            assertEquals(record(o["out"]!!), EsShadow.rate(prev, o["again"]!!.jsonPrimitive.boolean, o["now"]!!.jsonPrimitive.long))
        }
    }
}
