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
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** The Spanish answer check reproduces shared/es/answer.ts (parity/fixtures/es-answer.ts). */
class EsAnswerParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "es-answer.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun checks() {
        val cases = fixture()["cases"]!!.jsonArray
        assertTrue(cases.size >= 150, "cases: ${cases.size}")
        for (c in cases) {
            val o = c.jsonObject
            val said = o["said"]!!.str!!
            val expected = o["expected"]!!.str!!
            val want = o["check"]!!.jsonObject
            val got = EsAnswer.check(said, expected)
            val label = "$said → $expected"
            assertEquals(want["verdict"]!!.str, got.verdict.wire, label)
            assertEquals(want["errors"]!!.jsonPrimitive.int, got.errors, label)
            assertEquals(want["matched"]!!.jsonPrimitive.int, got.matched, label)
            assertEquals(want["expectedWords"]!!.jsonPrimitive.int, got.expectedWords, label)
            val words = want["words"]!!.jsonArray.map { w ->
                val x = w.jsonObject
                Triple(x["status"]!!.str, x["said"]!!.str, x["expected"]!!.str)
            }
            assertEquals(words, got.words.map { Triple(it.status.wire, it.said, it.expected) }, label)
            val accents = want["accents"]!!.jsonArray.map { a -> a.jsonObject["said"]!!.str to a.jsonObject["expected"]!!.str }
            assertEquals(accents, got.accents.map { it.said to it.expected }, label)
            assertEquals(got.verdict == EsAnswer.Verdict.RIGHT || got.verdict == EsAnswer.Verdict.ACCENT, EsAnswer.matches(said, expected))
        }
    }

    @Test
    fun wordsAndForms() {
        val f = fixture()
        for (w in f["words"]!!.jsonArray) {
            val o = w.jsonObject
            val a = o["a"]!!.str!!
            val b = o["b"]!!.str!!
            assertEquals(o["match"]!!.str, EsAnswer.wordMatch(a, b)?.wire, "$a ~ $b")
            assertEquals(o["similar"]!!.jsonPrimitive.boolean, EsAnswer.similar(a, b), "$a ≈ $b")
        }
        for (x in f["forms"]!!.jsonArray) {
            val o = x.jsonObject
            val w = o["w"]!!.str!!
            assertEquals(o["fold"]!!.str, EsAnswer.fold(w), w)
            assertEquals(o["base"]!!.str, EsAnswer.base(w), w)
            assertEquals(o["number"]!!.str?.toInt(), EsAnswer.numberValue(w), w)
        }
        fun lists(e: JsonElement) = e.jsonArray.map { l -> l.jsonArray.map { it.str!! } }
        for (x in f["numbers"]!!.jsonArray) {
            val o = x.jsonObject
            val n = o["n"]!!.jsonPrimitive.int
            assertEquals(lists(o["readings"]!!), EsAnswer.numberReadings(n), "$n")
            assertEquals(o["apoc"]!!.jsonArray.map { it.str }, EsAnswer.numberWords(n, EsAnswer.NumberForm.APOC), "$n")
            assertEquals(o["masc"]!!.jsonArray.map { it.str }, EsAnswer.numberWords(n, EsAnswer.NumberForm.MASC), "$n")
            assertEquals(o["fem"]!!.jsonArray.map { it.str }, EsAnswer.numberWords(n, EsAnswer.NumberForm.FEM), "$n")
        }
        for (x in f["times"]!!.jsonArray) {
            val o = x.jsonObject
            assertEquals(lists(o["readings"]!!), EsAnswer.timeReadings(o["h"]!!.jsonPrimitive.int, o["m"]!!.jsonPrimitive.int), o.toString())
        }
        for (x in f["expands"]!!.jsonArray) {
            val o = x.jsonObject
            val words = o["words"]!!.jsonArray.map { it.str!! }
            val other = o["other"]!!.jsonArray.mapTo(HashSet()) { it.str!! }
            assertEquals(o["out"]!!.jsonArray.map { it.str }, EsAnswer.expandNumbers(words, other), o.toString())
        }
        for (x in f["split"]!!.jsonArray) {
            val o = x.jsonObject
            assertEquals(o["words"]!!.jsonArray.map { it.str }, EsAnswer.words(o["text"]!!.str!!), o["text"]!!.str)
        }
    }
}
