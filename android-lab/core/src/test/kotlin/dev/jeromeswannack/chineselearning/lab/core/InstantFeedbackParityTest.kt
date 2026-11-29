package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** Instant feedback reproduces shared/instant-feedback (parity/fixtures/instant-feedback.ts). */
class InstantFeedbackParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "instant-feedback.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    private fun signals(o: JsonObject) = InstantFeedback.Signals(
        meaning = o["meaning"]!!.str!!,
        p_meaning_yes = o["p_meaning_yes"]!!.jsonPrimitive.double,
        understandable = o["understandable"]!!.jsonPrimitive.int,
        natural = o["natural"]!!.jsonPrimitive.int,
        errors = o["errors"]!!.str!!,
        p_better = o["p_better"]!!.jsonPrimitive.double,
    )

    private fun assertResult(expected: JsonElement, got: InstantFeedback.Result?, ctx: String) {
        if (expected is JsonNull) { assertEquals<InstantFeedback.Result?>(null, got, ctx); return }
        val e = expected.jsonObject
        assertEquals(e["route"]!!.str, got?.route, ctx)
        assertEquals<List<String?>?>(e["flags"]!!.jsonArray.map { it.str }, got?.flags, ctx)
        assertEquals(signals(e["signals"]!!.jsonObject), got?.signals, ctx)
    }

    @Test
    fun routesViewsAndProblems() {
        val routes = fixture()["routes"]!!.jsonArray
        assertTrue(routes.size > 1000)
        val seen = mutableSetOf<String>()
        for (r in routes) {
            val o = r.jsonObject
            val result = InstantFeedback.route(signals(o["signals"]!!.jsonObject))
            assertResult(o["result"]!!, result, o["signals"].toString())
            seen += result.route
            assertEquals(o["problem"]!!.str, InstantFeedback.fixProblem(result), o.toString())
            for (v in o["views"]!!.jsonArray) {
                val vo = v.jsonObject
                val view = InstantFeedback.view(result, vo["claudeChecking"]!!.jsonPrimitive.boolean, vo["allowFinal"]!!.jsonPrimitive.boolean)!!
                val ev = vo["view"]!!.jsonObject
                val chips = ev["chips"]!!.jsonArray.map { c -> c.jsonObject.let { InstantFeedback.Chip(it["id"]!!.str!!, it["label"]!!.str!!, it["tone"]!!.str!!) } }
                assertEquals(chips, view.chips, vo.toString())
                assertEquals(ev["improve"]!!.jsonPrimitive.boolean, view.improve, vo.toString())
                assertEquals(ev["coach"]!!.str, view.coach, vo.toString())
                assertEquals(ev["final"]!!.jsonPrimitive.boolean, view.final, vo.toString())
                assertEquals(ev["label"]!!.str, view.label, vo.toString())
            }
        }
        assertEquals(setOf("clean", "flagged", "unsure"), seen)
        assertEquals<InstantFeedback.View?>(null, InstantFeedback.view(null))
        assertEquals("", InstantFeedback.fixProblem(null))
    }

    @Test
    fun storedResultsReadBack() {
        for (c in fixture()["parsed"]!!.jsonArray) {
            val o = c.jsonObject
            val raw = o["raw"]!!.jsonObject
            val s = raw["signals"]?.takeIf { it !is JsonNull }?.jsonObject
            // Kotlin receives typed DTOs: a field of the wrong type never deserialises (null), the rest is checked here.
            val sig = s?.let {
                val meaning = it["meaning"]?.str
                val errors = it["errors"]?.str
                val u = it["understandable"]?.jsonPrimitive?.intOrNull
                val n = it["natural"]?.jsonPrimitive?.intOrNull
                val pm = it["p_meaning_yes"]?.jsonPrimitive?.doubleOrNull
                val pb = it["p_better"]?.jsonPrimitive?.doubleOrNull
                if (meaning == null || errors == null || u == null || n == null || pm == null || pb == null) null
                else InstantFeedback.Signals(meaning, pm, u, n, errors, pb)
            }
            assertResult(o["result"]!!, InstantFeedback.parse(sig), o.toString())
        }
    }

    @Test
    fun sentenceAttempts() {
        val cases = fixture()["attempts"]!!.jsonArray
        var yes = 0
        for (c in cases) {
            val o = c.jsonObject
            val cmp = o["comparison"]?.takeIf { it !is JsonNull }?.jsonObject
            val got = InstantFeedback.isSentenceAttempt(
                o["cardType"]!!.str!!, o["hanzi"]!!.str!!, o["transcript"]!!.str!!,
                cmp?.get("isMatch")?.jsonPrimitive?.boolean, cmp?.get("containsExpected")?.jsonPrimitive?.boolean,
            )
            assertEquals(o["attempt"]!!.jsonPrimitive.boolean, got, o.toString())
            if (got) yes++
        }
        assertTrue(yes >= 5)
    }

    @Test
    fun tipsTasksAndLabels() {
        val f = fixture()
        for (c in f["tips"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["shows"]!!.jsonPrimitive.boolean, InstantFeedback.tipShows(o["shown"]!!.jsonPrimitive.int, o["used"]!!.jsonPrimitive.boolean), o.toString())
        }
        for (c in f["tasks"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["task"]!!.str, InstantFeedback.readSentenceTask(o["hanzi"]!!.str!!, o["english"]!!.str), o.toString())
        }
        val labels = f["labels"]!!.jsonObject
        assertEquals(labels["chips"]!!.jsonObject.mapValues { it.value.str }, InstantFeedback.CHIP_LABEL)
        assertEquals(labels["coach"]!!.str, InstantFeedback.COACH_LABEL)
        assertEquals(labels["more"]!!.str, InstantFeedback.MORE_LABEL)
        assertEquals(labels["sayBetter"]!!.str, InstantFeedback.SAY_BETTER_LABEL)
        assertEquals(labels["tip"]!!.str, InstantFeedback.SENTENCE_TIP)
        assertEquals(labels["usedInSentence"]!!.str, InstantFeedback.USED_IN_SENTENCE)
    }
}
