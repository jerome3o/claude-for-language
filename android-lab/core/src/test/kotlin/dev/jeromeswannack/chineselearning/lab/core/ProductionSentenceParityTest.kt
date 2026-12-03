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

/** "Or say a sentence" reproduces shared/study/productionSentence.ts (parity/fixtures/production-sentence.ts). */
class ProductionSentenceParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "production-sentence.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content
    private fun strings(e: JsonElement?): List<String> = e?.takeIf { it !is JsonNull }?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList()

    private fun row(o: JsonObject) = ProductionSentence.Row(
        key = o["key"].str!!, hanzi = o["hanzi"].str!!, translation = o["translation"].str, pinyin = o["pinyin"].str,
        focus = o["focus"].str, fromCard = o["fromCard"]?.jsonPrimitive?.boolean ?: false,
    )

    private fun example(e: JsonElement?): ProductionSentence.Example? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return ProductionSentence.Example(o["key"].str!!, o["english"].str!!, o["hanzi"].str!!, o["pinyin"].str, o["fromCard"]!!.jsonPrimitive.boolean)
    }

    private fun verdict(name: String?): AnswerKey.Verdict? = name?.let { AnswerKey.Verdict.valueOf(it.uppercase()) }

    @Test
    fun labels() {
        val l = fixture()["labels"]!!.jsonObject
        assertEquals(l["prompt"].str, ProductionSentence.PROMPT)
        assertEquals(l["chosen"].str, ProductionSentence.CHOSEN)
        assertEquals(l["example"].str, ProductionSentence.EXAMPLE_LABEL)
        assertEquals(l["max"]!!.jsonPrimitive.int, ProductionSentence.EXAMPLES_MAX)
        assertEquals(l["maxChars"]!!.jsonPrimitive.int, ProductionSentence.EXAMPLE_MAX_CHARS)
        assertEquals(l["target"]!!.jsonPrimitive.int, ProductionSentence.EXAMPLES_TARGET)
        assertEquals(l["reason"].str, ProductionSentence.TOPUP_REASON)
    }

    @Test
    fun topUps() {
        val cases = fixture()["topUps"]!!.jsonArray
        assertTrue(cases.size > 100)
        var asked = 0
        for (c in cases) {
            val o = c.jsonObject
            val got = ProductionSentence.topUpWant(
                o["cardType"].str!!, o["word"].str!!, strings(o["alternatives"]), o["rows"]!!.jsonArray.map { row(it.jsonObject) }, strings(o["hiddenKeys"]),
            )
            val w = o["want"]
            val expected = if (w == null || w is JsonNull) null else ProductionSentence.TopUpWant(w.jsonObject["reason"].str!!, w.jsonObject["count"]!!.jsonPrimitive.int)
            assertEquals(expected, got, o.toString())
            if (got != null) asked++
        }
        assertTrue(asked > 20)
        assertTrue(asked < cases.size)
    }

    @Test
    fun examplesOffered() {
        val cases = fixture()["examples"]!!.jsonArray
        assertTrue(cases.size > 100)
        var offered = 0
        for (c in cases) {
            val o = c.jsonObject
            val got = ProductionSentence.examples(
                o["cardType"].str!!, o["word"].str!!, strings(o["alternatives"]), o["rows"]!!.jsonArray.map { row(it.jsonObject) }, strings(o["hiddenKeys"]),
            )
            val expected = o["out"]!!.jsonArray.map { example(it)!! }
            assertEquals(expected, got, o.toString())
            offered += got.size
        }
        assertTrue(offered > 50)
    }

    private fun keysOrNull(e: JsonElement?): List<String>? = if (e == null || e is JsonNull) null else strings(e)

    @Test
    fun shownKeysFreeze() {
        val cases = fixture()["shownKeys"]!!.jsonArray
        assertTrue(cases.size > 100)
        var frozen = 0
        for (c in cases) {
            val o = c.jsonObject
            val got = ProductionSentence.shownKeys(keysOrNull(o["shown"]), o["offered"]!!.jsonArray.map { example(it)!! }, o["ready"]!!.jsonPrimitive.boolean)
            assertEquals(keysOrNull(o["keys"]), got, o.toString())
            if (got != null) frozen++
        }
        assertTrue(frozen > 20)
        assertTrue(frozen < cases.size)
    }

    @Test
    fun shownExamplesHoldStill() {
        val cases = fixture()["shownExamples"]!!.jsonArray
        assertTrue(cases.size > 100)
        var shownAny = 0
        for (c in cases) {
            val o = c.jsonObject
            val got = ProductionSentence.shownExamples(
                o["cardType"].str!!, o["word"].str!!, strings(o["alternatives"]), o["rows"]!!.jsonArray.map { row(it.jsonObject) }, strings(o["hiddenKeys"]),
                keysOrNull(o["shown"]),
            )
            assertEquals(o["out"]!!.jsonArray.map { example(it)!! }, got, o.toString())
            shownAny += got.size
        }
        assertTrue(shownAny > 50)
    }

    @Test
    fun picksByKey() {
        for (c in fixture()["picks"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["next"].str, ProductionSentence.pickKey(o["chosen"].str, o["tapped"].str!!), o.toString())
        }
        for (c in fixture()["chosenOf"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(example(o["out"]), ProductionSentence.chosen(o["examples"]!!.jsonArray.map { example(it)!! }, o["chosen"].str), o.toString())
        }
    }

    @Test
    fun attemptsAndOutcomes() {
        var attempts = 0
        for (c in fixture()["attempts"]!!.jsonArray) {
            val o = c.jsonObject
            val cardType = o["cardType"].str!!
            val hanzi = o["hanzi"].str!!
            val transcript = o["transcript"].str!!
            val expectedVerdict = o["verdict"].str
            // The spoken check itself is parity-tested elsewhere; here it must agree so the rule runs over the same verdicts.
            if (o["outcome"] !is JsonNull) {
                assertEquals(expectedVerdict, AnswerKey.verdictName(AnswerKey.checkSpoken(transcript, hanzi, emptyList(), o["pinyin"].str!!)), o.toString())
            }
            val v = verdict(expectedVerdict)
            val attempt = ProductionSentence.isAttempt(cardType, hanzi, transcript, v)
            assertEquals(o["attempt"]!!.jsonPrimitive.boolean, attempt, o.toString())
            if (attempt) attempts++
            o["outcome"].str?.let { assertEquals(it, ProductionSentence.outcome(attempt, v!!), o.toString()) }
        }
        assertTrue(attempts >= 5)
    }

    @Test
    fun requestsAndTasks() {
        for (c in fixture()["requests"]!!.jsonArray) {
            val o = c.jsonObject
            val ex = example(o["example"])
            val got = ProductionSentence.request(o["word"].str!!, o["english"].str, o["answer"].str!!, ex)
            val r = o["request"]!!.jsonObject
            val expected = ProductionSentence.Request(
                surface = r["surface"].str!!, answer = r["answer"].str!!, input = r["input"].str!!, words = strings(r["words"]),
                task = r["task"].str, promptEn = r["prompt_en"].str, modelAnswer = r["model_answer"].str, modelPinyin = r["model_pinyin"].str,
                exerciseType = r["exercise_type"].str, focus = r["focus"].str,
            )
            assertEquals(expected, got, o.toString())
            assertEquals(o["task"].str, ProductionSentence.fixTask(o["word"].str!!, o["english"].str, ex), o.toString())
        }
    }

    @Test
    fun applies() {
        for (c in fixture()["applies"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["applies"]!!.jsonPrimitive.boolean, ProductionSentence.applies(o["cardType"].str!!, o["hanzi"].str!!), o.toString())
        }
    }
}
