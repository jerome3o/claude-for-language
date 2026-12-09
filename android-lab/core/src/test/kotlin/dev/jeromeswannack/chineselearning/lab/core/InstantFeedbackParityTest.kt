package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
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
        target = o["target"]?.str,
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
            assertEquals(o["quiet"]!!.jsonPrimitive.boolean, InstantFeedback.isQuiet(result), o.toString())
            for (t in o["tones"]!!.jsonArray) {
                val to = t.jsonObject
                assertEquals(to["tone"]!!.str, InstantFeedback.sentenceTone(to["exampleMatch"]!!.jsonPrimitive.boolean, result, to["reading"]!!.jsonPrimitive.boolean), to.toString() + o["signals"])
            }
            for (v in o["views"]!!.jsonArray) {
                val vo = v.jsonObject
                val view = InstantFeedback.view(result, vo["claudeChecking"]!!.jsonPrimitive.boolean, vo["allowFinal"]!!.jsonPrimitive.boolean)!!
                val ev = vo["view"]!!.jsonObject
                val chips = ev["chips"]!!.jsonArray.map { c -> c.jsonObject.let { InstantFeedback.Chip(it["id"]!!.str!!, it["label"]!!.str!!, it["tone"]!!.str!!) } }
                assertEquals(chips, view.chips, vo.toString())
                assertEquals(ev["quiet"]!!.jsonPrimitive.boolean, view.quiet, vo.toString())
                assertEquals(ev["better"]!!.jsonPrimitive.boolean, view.better, vo.toString())
                assertEquals(ev["coach"]!!.str, view.coach, vo.toString())
                assertEquals(ev["final"]!!.jsonPrimitive.boolean, view.final, vo.toString())
                assertEquals(ev["label"]!!.str, view.label, vo.toString())
            }
        }
        assertEquals(setOf("clean", "flagged", "unsure"), seen)
        assertEquals<InstantFeedback.View?>(null, InstantFeedback.view(null))
        assertEquals("", InstantFeedback.fixProblem(null))
    }

    private fun pill(o: JsonObject) = InstantPills.Pill(
        o["id"]!!.str!!, o["label"]!!.str!!, o["tone"]!!.str!!, o["state"]!!.str!!, o["note"]!!.str!!, o["tappable"]!!.jsonPrimitive.boolean,
    )
    private fun review(e: JsonElement) = e.jsonArray.map { r -> r.jsonObject.let { InstantPills.Review(it["id"]!!.str!!, it["agree"]!!.jsonPrimitive.boolean, it["note"]?.str ?: "") } }
    private fun strs(e: JsonElement) = e.jsonArray.map { it.str!! }

    /** Nov 2026: the per-target-word flags + the pills Claude sees (shared/instant-feedback/pills.ts). */
    @Test
    fun targetWordsAndPills() {
        val f = fixture()
        for (c in f["targetRoutes"]!!.jsonArray) {
            val o = c.jsonObject
            val result = InstantFeedback.route(signals(o["signals"]!!.jsonObject))
            assertResult(o["result"]!!, result, o.toString())
            assertEquals(o["problem"]!!.str, InstantFeedback.fixProblem(result), o.toString())
            val chips = o["checking"]!!.jsonObject["chips"]!!.jsonArray.map { c2 -> c2.jsonObject.let { InstantFeedback.Chip(it["id"]!!.str!!, it["label"]!!.str!!, it["tone"]!!.str!!) } }
            assertEquals(chips, InstantFeedback.view(result, claudeChecking = true)!!.chips, o.toString())
        }
        for (c in f["pills"]!!.jsonArray) {
            val o = c.jsonObject
            val result = InstantFeedback.route(signals(o["signals"]!!.jsonObject))
            assertEquals(strs(o["ids"]!!), InstantPills.reviewPillIds(result), o.toString())
            assertEquals(o["checkingRow"]!!.jsonArray.map { pill(it.jsonObject) }, InstantPills.row(result, checking = true), o.toString())
            for (k in o["cases"]!!.jsonArray) {
                val ko = k.jsonObject
                val rv = review(ko["review"]!!)
                val again = strs(ko["checkedAgain"]!!)
                assertEquals(ko["row"]!!.jsonArray.map { pill(it.jsonObject) }, InstantPills.row(result, checking = false, review = rv, checkedAgain = again), ko.toString())
                for (r in ko["reconcile"]!!.jsonArray) {
                    val ro = r.jsonObject
                    val want = ro["out"]!!.jsonObject
                    val got = InstantPills.reconcile(ro["state"]!!.str!!, result, rv)
                    assertEquals(want["state"]!!.str, got.state, ro.toString())
                    assertEquals(strs(want["vetoed"]!!), got.vetoed, ro.toString())
                    assertEquals(strs(want["checked_again"]!!), got.checkedAgain, ro.toString())
                    assertEquals(strs(want["unreviewed"]!!), got.unreviewed, ro.toString())
                    assertEquals(want["headline"]!!.str, got.headline, ro.toString())
                }
            }
        }
        for (c in f["reviews"]!!.jsonArray) {
            val o = c.jsonObject
            val raw = o["raw"]!!.jsonArray.mapNotNull { r ->
                val ro = r.jsonObject
                val agree = ro["agree"]?.jsonPrimitive?.booleanOrNull ?: return@mapNotNull null
                InstantPills.Review(ro["id"]!!.str!!, agree, ro["note"]?.str ?: "")
            }
            assertEquals(review(o["out"]!!), InstantPills.normalizeReview(raw, strs(o["ids"]!!)), o.toString())
        }
        for (c in f["surfaces"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["surface"]!!.str, InstantPills.surfaceForExercise(o["type"]!!.str!!), o.toString())
        }
        val copy = f["pillCopy"]!!.jsonObject
        assertEquals(copy["cleared"]!!.str, InstantPills.CLEARED_NOTE)
        assertEquals(copy["checkedAgain"]!!.str, InstantPills.CHECKED_AGAIN_NOTE)
        assertEquals(copy["flagged"]!!.str, InstantPills.FLAGGED_NOTE)
        assertEquals(copy["loading"]!!.str, InstantPills.REASON_LOADING)
        assertEquals(copy["offline"]!!.str, InstantPills.REASON_OFFLINE)
        assertEquals(copy["failed"]!!.str, InstantPills.REASON_FAILED)
        assertEquals(copy["secondLook"]!!.str, InstantPills.SECOND_LOOK)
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
    fun tasksAndLabels() {
        val f = fixture()
        for (c in f["tasks"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["task"]!!.str, InstantFeedback.readSentenceTask(o["hanzi"]!!.str!!, o["english"]!!.str), o.toString())
        }
        val labels = f["labels"]!!.jsonObject
        assertEquals(labels["chips"]!!.jsonObject.mapValues { it.value.str }, InstantFeedback.CHIP_LABEL)
        assertEquals(labels["coach"]!!.str, InstantFeedback.COACH_LABEL)
        assertEquals(labels["better"]!!.str, InstantFeedback.BETTER_LABEL)
        assertEquals(labels["betterReady"]!!.str, InstantFeedback.BETTER_READY_GLYPH)
        // Dec 2026: the first chip carries the automatic better version (spinner → ✨); ≈ / ✓ / nothing otherwise.
        for (c in f["chipLeads"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["lead"]!!.str, InstantFeedback.chipLead(o["tone"]!!.str!!, o["better"]!!.str!!, o["first"]!!.jsonPrimitive.boolean), o.toString())
        }
        assertEquals(labels["usedInSentence"]!!.str, InstantFeedback.USED_IN_SENTENCE)
    }

    /** Nov 2026: the sentence's own tone (word ✓, sentence ✓ / ≈ / ✗) and saying one of the note's examples. */
    @Test
    fun sentenceTonesAndExampleMatches() {
        val f = fixture()
        for (c in f["sentenceTones"]!!.jsonArray) {
            val o = c.jsonObject
            val tone = o["tone"]!!.str!!
            assertEquals(o["chip"]!!.str, InstantFeedback.sentenceToneChip(tone, o["example"]!!.jsonPrimitive.boolean), o.toString())
            assertEquals(o["icon"]!!.str, InstantFeedback.SENTENCE_TONE_ICON[tone], o.toString())
        }
        for (c in f["noToneRead"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["tone"]!!.str, InstantFeedback.sentenceTone(o["exampleMatch"]!!.jsonPrimitive.boolean, null, o["reading"]!!.jsonPrimitive.boolean), o.toString())
        }
        for (c in f["wordPills"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["pill"]!!.str, InstantFeedback.sentenceWordPill(o["word"]!!.str!!), o.toString())
        }
        val matches = f["exampleMatches"]!!.jsonArray
        assertTrue(matches.size > 30)
        var hits = 0
        for (c in matches) {
            val o = c.jsonObject
            val want = o["match"]!!.str
            if (want != null) hits++
            assertEquals(want, InstantFeedback.matchedExample(o["take"]!!.str!!, o["examples"]!!.jsonArray.map { it.str }), o.toString())
        }
        assertTrue(hits >= 5)
    }
}
