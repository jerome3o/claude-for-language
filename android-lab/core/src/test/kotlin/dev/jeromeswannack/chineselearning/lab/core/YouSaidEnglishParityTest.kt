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

/** "You said" in English reproduces shared/study/youSaidEnglish.ts exactly (parity/fixtures/you-said-english.ts). */
class YouSaidEnglishParityTest {
    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "you-said-english.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content

    @Test
    fun copyAndConstants() {
        val c = data["copy"]!!.jsonObject
        assertEquals(c["label"].str, YouSaidEnglish.LABEL)
        assertEquals(c["show"].str, YouSaidEnglish.SHOW)
        assertEquals(c["hide"].str, YouSaidEnglish.HIDE)
        assertEquals(c["loading"].str, YouSaidEnglish.LOADING)
        assertEquals(c["offline"].str, YouSaidEnglish.OFFLINE)
        assertEquals(c["failed"].str, YouSaidEnglish.FAILED)
        assertEquals(c["also"].str, YouSaidEnglish.ALSO)
        assertEquals(c["alsoLine"].str, YouSaidEnglish.also("I am going to go."))
        assertEquals(data["minHan"]!!.jsonPrimitive.int, YouSaidEnglish.MIN_HAN)
        assertEquals(data["maxChars"]!!.jsonPrimitive.int, YouSaidEnglish.MAX_CHARS)
        assertEquals(data["prefKey"].str, YouSaidEnglish.PREF_KEY)
    }

    @Test
    fun isSentence() {
        val cases = data["sentence"]!!.jsonArray
        assertTrue(cases.size > 50)
        for (e in cases) {
            val o = e.jsonObject
            assertEquals(o["out"]!!.jsonPrimitive.boolean, YouSaidEnglish.isSentence(o["said"].str!!, o["word"].str), "${o["said"]} / ${o["word"]}")
        }
    }

    @Test
    fun text() {
        for (e in data["texts"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["out"].str, YouSaidEnglish.text(o["said"].str!!), "${o["said"]}")
        }
    }

    @Test
    fun parse() {
        for (e in data["parse"]!!.jsonArray) {
            val o = e.jsonObject
            val got = YouSaidEnglish.parse(o["translation"].str, o["alternative"].str)
            val want = o["out"]
            if (want == null || want is JsonNull) assertEquals(null, got, "${o["translation"]}")
            else {
                val w = want.jsonObject
                assertEquals(w["translation"].str, got?.translation, "${o["translation"]}")
                assertEquals(w["alternative"].str, got?.alternative, "${o["translation"]} / ${o["alternative"]}")
            }
        }
    }
}
