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

/** 🎤 Say it in a sentence reproduces shared/study/saySentence.ts (parity/fixtures/say-sentence.ts). */
class SaySentenceParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "say-sentence.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content
    private fun strings(e: JsonElement?): List<String> = e?.takeIf { it !is JsonNull }?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList()

    @Test
    fun labels() {
        val l = fixture()["labels"]!!.jsonObject
        assertEquals(l["cardType"].str, SaySentence.CARD_TYPE)
        assertEquals(l["label"].str, SaySentence.LABEL)
        assertEquals(l["again"].str, SaySentence.AGAIN)
        assertEquals(l["stop"].str, SaySentence.STOP)
        assertEquals(l["checking"].str, SaySentence.CHECKING)
        assertEquals(l["offline"].str, SaySentence.OFFLINE)
        assertEquals(l["empty"].str, SaySentence.EMPTY)
        assertEquals(l["note"].str, SaySentence.NOTE)
        assertEquals(l["listening"].str, SaySentence.listening(" 银行 "))
        assertEquals(strings(l["outcomes"]), SaySentence.OUTCOMES)
    }

    @Test
    fun applies() {
        val cases = fixture()["applies"]!!.jsonArray
        assertTrue(cases.size > 20)
        for (c in cases) {
            val o = c.jsonObject
            assertEquals(o["applies"]!!.jsonPrimitive.boolean, SaySentence.applies(o["cardType"].str!!, o["hanzi"].str!!), o.toString())
        }
    }

    @Test
    fun takes() {
        val cases = fixture()["takes"]!!.jsonArray
        assertTrue(cases.size > 50)
        val kinds = mutableSetOf<String>()
        for (c in cases) {
            val o = c.jsonObject
            val word = o["word"].str!!
            val got = SaySentence.take(word, strings(o["alternatives"]), o["pinyin"].str, o["transcript"].str!!)
            val want = o["take"]!!.jsonObject
            assertEquals(want["kind"].str, got.kind, o.toString())
            assertEquals(want["verdict"].str, got.verdict.name.lowercase(), o.toString())
            assertEquals(o["hint"].str, SaySentence.hint(got.kind, word), o.toString())
            kinds += got.kind
        }
        assertEquals(setOf(SaySentence.SENTENCE, SaySentence.WORD, SaySentence.NO_WORD), kinds)
    }

    private fun read(o: JsonObject): SaySentence.Read = when (o["status"].str) {
        "idle" -> SaySentence.Read.Idle
        "loading" -> SaySentence.Read.Loading
        "none" -> SaySentence.Read.None
        else -> SaySentence.Read.Done(o["route"].str)
    }

    @Test
    fun outcomes() {
        val cases = fixture()["outcomes"]!!.jsonArray
        assertTrue(cases.size > 30)
        for (c in cases) {
            val o = c.jsonObject
            val got = SaySentence.outcome(o["kind"].str!!, AnswerKey.Verdict.valueOf(o["verdict"].str!!.uppercase()), o["exampleMatch"]!!.jsonPrimitive.boolean, read(o["read"]!!.jsonObject))
            assertEquals(o["outcome"].str, got, o.toString())
        }
    }

    @Test
    fun logs() {
        val cases = fixture()["logs"]!!.jsonArray
        for (c in cases) {
            val o = c.jsonObject
            val tries = o["tries"]!!.jsonArray.map { SaySentence.Try(it.jsonObject["cardId"].str!!, it.jsonObject["outcome"].str!!) }
            val id = o["cardId"].str!!
            assertEquals(o["natural"]!!.jsonPrimitive.boolean, SaySentence.practisedNaturally(tries, id), o.toString())
            assertEquals(o["attempts"]!!.jsonPrimitive.int, SaySentence.attempts(tries, id), o.toString())
        }
    }
}
