package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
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

/** Jev in the Coach reproduces shared/coach/quick.ts + shared/instant-feedback/issues.ts (parity/fixtures/coach-quick.ts). */
class CoachQuickParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "coach-quick.json").readText()).jsonObject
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

    private fun probs(e: JsonElement?): Map<String, Double> =
        (e as? JsonObject)?.mapValues { it.value.jsonPrimitive.double } ?: emptyMap()

    private fun pills(e: JsonElement) = e.jsonArray.map { val o = it.jsonObject; InstantIssues.Pill(o["id"]!!.str!!, o["label"]!!.str!!) }

    private fun main(e: JsonElement): CoachQuick.MainPill? = if (e is JsonNull) null else e.jsonObject.let { CoachQuick.MainPill(it["label"]!!.str!!, it["tone"]!!.str!!) }

    private fun line(e: JsonElement): CoachQuick.CheckingLine? = if (e is JsonNull) null else e.jsonObject.let { o ->
        CoachQuick.CheckingLine(
            kind = o["kind"]!!.str!!,
            label = o["label"]?.str,
            chips = o["chips"]?.jsonArray?.map { c -> c.jsonObject.let { InstantFeedback.Chip(it["id"]!!.str!!, it["label"]!!.str!!, it["tone"]!!.str!!) } } ?: emptyList(),
            note = o["note"]?.str,
        )
    }

    @Test
    fun readsMainPillsIssuesAndTheCheckingLine() {
        val reads = fixture()["reads"]!!.jsonArray
        assertTrue(reads.size > 500)
        for (r in reads) {
            val o = r.jsonObject
            val result = InstantFeedback.route(signals(o["signals"]!!.jsonObject))
            val ctx = o["signals"].toString()
            assertEquals(o["passed"]!!.jsonPrimitive.boolean, CoachQuick.passed(result), ctx)
            assertEquals(main(o["main"]!!), CoachQuick.mainPill(result), ctx)
            assertEquals(line(o["checking"]!!), CoachQuick.checkingLine(result), ctx)
            assertEquals(line(o["checkingDone"]!!), CoachQuick.checkingLine(result, claudeDone = true), ctx)
            for (p in o["pills"]!!.jsonArray) {
                val po = p.jsonObject
                val issues = probs(po["issues"])
                assertEquals(pills(po["given"]!!), CoachQuick.issuePills(result, issues, true), "$ctx $issues")
                assertEquals(pills(po["plain"]!!), InstantIssues.pills(result, issues, false), "$ctx $issues")
            }
        }
    }

    @Test
    fun firedParsedAndTheTaxonomy() {
        val f = fixture()
        for (x in f["fired"]!!.jsonArray) {
            val o = x.jsonObject
            assertEquals(o["fired"]!!.jsonArray.map { it.str }, InstantIssues.fired(probs(o["issues"])), o.toString())
        }
        for (x in f["parsed"]!!.jsonArray) {
            val o = x.jsonObject
            val raw = (o["raw"] as? JsonObject)?.mapValues { it.value.jsonPrimitive.doubleOrNull }
            assertEquals(probs(o["out"]), InstantIssues.parse(raw), o.toString())
        }
        val issues = f["issues"]!!.jsonObject
        assertEquals(issues["ids"]!!.jsonArray.map { it.str }, InstantIssues.IDS)
        assertEquals(issues["labels"]!!.jsonObject.mapValues { it.value.str }, InstantIssues.LABEL)
        assertEquals(issues["thresholds"]!!.jsonObject.mapValues { it.value.jsonPrimitive.double }, InstantIssues.THRESHOLD)
        assertEquals(issues["max"]!!.jsonPrimitive.int, InstantIssues.MAX_PILLS)
        assertEquals(issues["meaningOff"]!!.str, InstantIssues.MEANING_OFF_LABEL)
        assertEquals(issues["meaningUnclear"]!!.str, InstantIssues.MEANING_UNCLEAR_LABEL)
    }

    @Test
    fun requestsModesAndCopy() {
        val f = fixture()
        for (x in f["requests"]!!.jsonArray) {
            val o = x.jsonObject
            val opts = o["opts"]!!.jsonObject
            val got = CoachQuick.request(o["text"]!!.str!!, opts["spoken"]?.jsonPrimitive?.booleanOrNull, opts["meaning"]?.str)
            val out = o["out"]!!
            if (out is JsonNull) assertEquals(null, got, o.toString())
            else {
                val e = out.jsonObject
                assertEquals(CoachQuick.Request(e["surface"]!!.str!!, e["answer"]!!.str!!, e["input"]?.str, e["prompt_en"]?.str), got, o.toString())
            }
        }
        for (x in f["finish"]!!.jsonArray) assertEquals(x.jsonObject["label"]!!.str, CoachQuick.finishLabel(x.jsonObject["n"]!!.jsonPrimitive.int))
        for (x in f["modes"]!!.jsonArray) assertEquals(x.jsonObject["mode"]!!.str, CoachQuick.parseMode(x.jsonObject["v"]!!.str))
        val c = f["copy"]!!.jsonObject
        assertEquals(c["checking"]!!.str, CoachQuick.CLAUDE_CHECKING)
        assertEquals(c["looksNatural"]!!.str, CoachQuick.LOOKS_NATURAL)
        assertEquals(c["modeLabels"]!!.jsonObject.mapValues { it.value.str }, CoachQuick.MODE_LABEL)
        assertEquals(c["quickCheck"]!!.str, CoachQuick.QUICK_CHECK_LABEL)
        assertEquals(c["title"]!!.str, CoachQuick.TITLE)
        assertEquals(c["toggleA11y"]!!.str, CoachQuick.TOGGLE_A11Y)
        assertEquals(c["modeNotes"]!!.jsonObject.mapValues { it.value.str }, CoachQuick.MODE_NOTE)
        assertEquals(c["modeNoteMs"]!!.jsonPrimitive.long, CoachQuick.MODE_NOTE_MS)
        assertEquals(c["natural"]!!.str, CoachQuick.NATURAL)
        assertEquals(c["notYet"]!!.str, CoachQuick.NOT_YET)
        assertEquals(c["explain"]!!.str, CoachQuick.EXPLAIN_LABEL)
        assertEquals(c["explainAnyway"]!!.str, CoachQuick.EXPLAIN_ANYWAY_LABEL)
        assertEquals(c["goFurther"]!!.str, CoachQuick.GO_FURTHER_LABEL)
        assertEquals(c["next"]!!.str, CoachQuick.NEXT_SENTENCE_LABEL)
        assertEquals(c["tryAgain"]!!.str, CoachQuick.TRY_AGAIN_LABEL)
        assertEquals(c["offline"]!!.str, CoachQuick.OFFLINE)
        assertEquals(c["failed"]!!.str, CoachQuick.FAILED)
        assertEquals(c["helpFailed"]!!.str, CoachQuick.HELP_FAILED)
        assertEquals(c["helpOffline"]!!.str, CoachQuick.HELP_OFFLINE)
        assertEquals(c["placeholder"]!!.str, CoachQuick.PLACEHOLDER)
        assertEquals(c["meaningPlaceholder"]!!.str, CoachQuick.MEANING_PLACEHOLDER)
        assertEquals(c["levelNames"]!!.jsonObject.mapKeys { it.key.toInt() }.mapValues { it.value.str }, CoachQuick.HINT_LEVEL_NAME)
    }

    private fun literal(e: JsonElement?): CoachQuick.Literal? =
        if (e == null || e is JsonNull) null else e.jsonObject.let { CoachQuick.Literal(it["reading"]!!.str!!, it["why"]!!.str!!) }

    @Test
    fun whatHeSaidInEnglish() {
        val f = fixture()
        assertEquals(f["literalLead"]!!.str, CoachQuick.LITERAL_LEAD)
        assertEquals(f["literalSkip"]!!.jsonArray.map { it.str }, CoachQuick.LITERAL_SKIP_PILLS)
        assertEquals(null, CoachQuick.translationLine(null))
        val english = f["english"]!!.jsonArray
        assertTrue(english.size > 10)
        for (x in english) {
            val o = x.jsonObject
            val h = o["help"]!!.jsonObject
            val help = CoachQuick.Help(
                explanation = h["explanation"]!!.str!!,
                hints = h["hints"]!!.jsonArray.map { it.str!! },
                corrected = h["corrected"]!!.str!!,
                corrected_pinyin = h["corrected_pinyin"]!!.str!!,
                ok = h["ok"]!!.jsonPrimitive.boolean,
                translation = h["translation"]?.str,
                literal_reading = h["literal_reading"]?.str,
                literal_why = h["literal_why"]?.str,
            )
            assertEquals(o["translation"]!!.str, CoachQuick.translationLine(help), h.toString())
            for (l in o["literal"]!!.jsonArray) {
                val lo = l.jsonObject
                val pills = lo["pills"]!!.jsonArray.map { it.str!! }
                val got = CoachQuick.literalReading(help, pills)
                assertEquals(literal(lo["out"]), got, "$h $pills")
                assertEquals(lo["line"]!!.str, got?.let { CoachQuick.literalLine(it) }, "$h $pills")
            }
        }
    }

    @Test
    fun chains() {
        val clean = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 4, 4, "none", 0.05))
        val off = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 4, 2, "none", 0.85))
        val minor = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 3, 4, "minor", 0.4))
        val reads = mapOf("clean" to clean, "off" to off, "minor" to minor)
        for (s in fixture()["scenarios"]!!.jsonArray) {
            var chain = CoachQuick.Chain()
            for (step in s.jsonObject["steps"]!!.jsonArray) {
                val o = step.jsonObject
                chain = when (o["op"]!!.str) {
                    "attempt" -> CoachQuick.addAttempt(chain, CoachQuick.Attempt(o["text"]!!.str!!, reads.getValue(o["read"]!!.str!!)))
                    "hint" -> CoachQuick.addHint(chain, o["level"]!!.jsonPrimitive.int, o["text"]!!.str!!, literal(o["literal"]))
                    else -> CoachQuick.showAnswer(chain, o["text"]!!.str!!, o["pinyin"]!!.str!!)
                }
                val ctx = o.toString()
                assertEquals(o["attempts"]!!.jsonArray.map { it.str }, chain.attempts.map { it.text }, ctx)
                assertEquals(
                    o["hints"]!!.jsonArray.map { h -> h.jsonObject.let { CoachQuick.Hint(it["level"]!!.jsonPrimitive.int, it["text"]!!.str!!, it["attempt"]!!.jsonPrimitive.int, literal(it["literal"])) } },
                    chain.hints, ctx,
                )
                val a = o["answer"]!!
                assertEquals(if (a is JsonNull) null else a.jsonObject.let { CoachQuick.Answer(it["text"]!!.str!!, it["pinyin"]!!.str!!, it["attempt"]!!.jsonPrimitive.int) }, chain.answer, ctx)
                assertEquals(o["finished"]!!.jsonPrimitive.boolean, CoachQuick.finished(chain), ctx)
                val n = o["next"]!!
                assertEquals(if (n is JsonNull) null else n.jsonObject.let { CoachQuick.NextHelp(it["kind"]!!.str!!, it["level"]?.jsonPrimitive?.int) }, CoachQuick.nextHelp(chain), ctx)
                assertEquals(o["helpLabel"]!!.str, CoachQuick.helpLabel(chain), ctx)
            }
        }
    }

    @Test
    fun aNewSentenceANewPage() {
        val f = fixture()
        assertEquals(f["staleMs"]!!.jsonPrimitive.long, CoachQuick.STALE_MS)
        assertEquals(f["sameMin"]!!.jsonPrimitive.double, CoachQuick.SAME_SENTENCE_MIN)
        assertEquals(f["newSentence"]!!.str, CoachQuick.NEW_SENTENCE_LABEL)
        for (x in f["overlaps"]!!.jsonArray) {
            val o = x.jsonObject
            assertEquals(o["out"]!!.jsonPrimitive.double, CoachQuick.sentenceOverlap(o["a"]!!.str!!, o["b"]!!.str!!), o.toString())
        }
        val now = f["freshNow"]!!.jsonPrimitive.long
        val clean = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 4, 4, "none", 0.05))
        val off = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 4, 2, "none", 0.85))
        for (x in f["fresh"]!!.jsonArray) {
            val o = x.jsonObject
            val texts = o["texts"]!!.jsonArray.map { it.str!! }
            val last = if (o["last"]!!.str == "clean") clean else off
            var chain = CoachQuick.Chain()
            texts.forEachIndexed { i, t -> chain = CoachQuick.addAttempt(chain, CoachQuick.Attempt(t, if (i == texts.size - 1) last else off)) }
            val at = o["at"]!!
            if (at !is JsonNull) chain = CoachQuick.touch(chain, at.jsonPrimitive.long)
            assertEquals(o["stale"]!!.jsonPrimitive.boolean, CoachQuick.stale(chain, now), o.toString())
            for (y in o["out"]!!.jsonArray) {
                val p = y.jsonObject
                val text = p["text"]!!.str!!
                assertEquals(p["box"]!!.str, CoachQuick.freshReason(chain, text, now = now), "$o $text")
                assertEquals(p["handedIn"]!!.str, CoachQuick.freshReason(chain, text, handedIn = true, now = now), "$o $text")
            }
        }
    }
}
