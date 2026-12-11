package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.long
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/** "Tone check" — ToneCheck.kt must match shared/pronunciation/toneCheck.ts (parity/fixtures/tone-check.ts). */
class ToneCheckParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "tone-check.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun num(e: JsonElement?): Double? = if (e == null || e is JsonNull) null else e.jsonPrimitive.doubleOrNull

    private fun int(e: JsonElement?): Int? = if (e == null || e is JsonNull) null else e.jsonPrimitive.intOrNull

    private fun charScore(o: JsonObject) = ToneCheck.CharScore(
        char = o["char"]!!.jsonPrimitive.content,
        score = num(o["score"]),
        error = o["error"]!!.jsonPrimitive.content,
        toneSuspect = o["tone_suspect"]?.jsonPrimitive?.booleanOrNull ?: false,
        initialScore = num(o["initial_score"]),
        finalScore = num(o["final_score"]),
        finalTone = int(o["final_tone"]),
    )

    private fun char(o: JsonObject) = ToneCheck.Char(
        o["char"]!!.jsonPrimitive.content, num(o["score"]), str(o["issue"]),
        int(o["line"]), int(o["tone"]), num(o["initial_score"]), num(o["final_score"]),
    )

    private fun result(e: JsonElement?): ToneCheck.Result? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return ToneCheck.Result(o["pass"]!!.jsonPrimitive.boolean, o["chars"]!!.jsonArray.map { char(it.jsonObject) })
    }

    private fun verdict(name: String) = AnswerKey.Verdict.valueOf(name.uppercase(Locale.ROOT))

    @Test fun constants() {
        assertEquals(fixture["modes"]!!.jsonArray.map { it.jsonPrimitive.content }, ToneCheck.MODES)
        assertEquals(fixture["default"]!!.jsonPrimitive.content, ToneCheck.DEFAULT)
        assertEquals(fixture["fussy_tone_score"]!!.jsonPrimitive.double, ToneCheck.FUSSY_TONE_SCORE)
        assertEquals(fixture["fussy_final_score"]!!.jsonPrimitive.double, ToneCheck.FUSSY_FINAL_SCORE)
        val lines = fixture["fussy_tone_lines"]!!.jsonObject.mapValues { (_, v) -> v.jsonArray.map { it.jsonPrimitive.intOrNull!! } }
        assertEquals(lines, ToneCheck.FUSSY_TONE_LINES)
        for (r in fixture["lines"]!!.jsonArray.map { it.jsonObject }) {
            val tone = int(r["tone"])
            val next = int(r["next"])
            assertEquals(r["context"]!!.jsonPrimitive.content, ToneCheck.toneContextOf(next))
            assertEquals(r["line"]!!.jsonPrimitive.intOrNull, ToneCheck.fussyToneLine(tone, next), "$tone $next")
            assertEquals(r["marks"]!!.jsonArray.map { it.jsonPrimitive.intOrNull }, ToneCheck.MODES.map { ToneCheck.passMark(it, tone, next) }, "$tone $next")
        }
        assertEquals(fixture["normal_char_score"]!!.jsonPrimitive.double, ToneCheck.NORMAL_CHAR_SCORE)
        assertEquals(fixture["note"]!!.jsonPrimitive.content, ToneCheck.NOTE)
        assertEquals(fixture["checking"]!!.jsonPrimitive.content, ToneCheck.CHECKING)
        assertEquals(fixture["not_checked"]!!.jsonPrimitive.content, ToneCheck.NOT_CHECKED)
        assertEquals(fixture["tones_label"]!!.jsonPrimitive.content, ToneCheck.TONES_LABEL)
        for (c in fixture["copy"]!!.jsonArray.map { it.jsonObject }) {
            val mode = c["mode"]!!.jsonPrimitive.content
            assertEquals(c["label"]!!.jsonPrimitive.content, ToneCheck.label(mode), "label $mode")
            assertEquals(c["description"]!!.jsonPrimitive.content, ToneCheck.description(mode), "description $mode")
        }
        for (r in fixture["read"]!!.jsonArray.map { it.jsonObject }) {
            val v = str(r["v"])
            assertEquals(r["is"]!!.jsonPrimitive.boolean, ToneCheck.isMode(v), "is $v")
            assertEquals(r["mode"]!!.jsonPrimitive.content, ToneCheck.modeOf(v), "of $v")
        }
    }

    @Test fun oneCharacter() {
        for (r in fixture["chars"]!!.jsonArray.map { it.jsonObject }) {
            val c = charScore(r["c"]!!.jsonObject)
            val mode = r["mode"]!!.jsonPrimitive.content
            val ctx = r["ctx"]?.takeIf { it !is JsonNull }?.jsonObject
            assertEquals(str(r["issue"]), ToneCheck.charIssue(c, mode, int(ctx?.get("tone")), int(ctx?.get("nextTone"))), "$c $mode $ctx")
        }
    }

    @Test fun aTake() {
        for (r in fixture["takes"]!!.jsonArray.map { it.jsonObject }) {
            val t = r["t"]!!.jsonObject
            val mode = r["mode"]!!.jsonPrimitive.content
            val given = r["given"]?.takeIf { it !is JsonNull }?.jsonObject
            val syllables = given?.get("syllables")?.jsonArray?.map { str(it) }
            val tones = given?.get("tones")?.jsonArray?.map { it.jsonPrimitive.intOrNull!! }
            val got = ToneCheck.judge(t["status"]!!.jsonPrimitive.content, t["char_scores"]!!.jsonArray.map { charScore(it.jsonObject) }, mode, syllables, tones)
            assertEquals(result(r["result"]), got, "$t $mode $given")
        }
    }

    @Test fun theBarAndTheNumbers() {
        for (r in fixture["wires"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(r["out"]!!.jsonPrimitive.content, ToneCheck.tonesWire(r["syl"]!!.jsonArray.map { str(it) }))
        }
        val details = fixture["details"]!!.jsonArray.map { it.jsonObject }
        kotlin.test.assertTrue(details.size >= 30)
        for (r in details) {
            val c = char(r["c"]!!.jsonObject)
            val syl = str(r["syl"])
            assertEquals(r["fill"]!!.jsonPrimitive.intOrNull, ToneCheck.barFill(c), "$c")
            assertEquals(r["a11y"]!!.jsonPrimitive.content, ToneCheck.charA11y(c), "$c")
            val d = r["detail"]!!.jsonObject
            val want = ToneCheck.Detail(
                d["char"]!!.jsonPrimitive.content,
                d["score"]!!.jsonPrimitive.content,
                d["needs"]!!.jsonPrimitive.content,
                d["verdict"]!!.jsonPrimitive.content,
                d["parts"]!!.jsonArray.map { p -> p.jsonObject.let { ToneCheck.Part(it["part"]!!.jsonPrimitive.content, it["label"]!!.jsonPrimitive.content, it["score"]!!.jsonPrimitive.long, it["weakest"]!!.jsonPrimitive.boolean) } },
                str(d["expected"]),
            )
            assertEquals(want, ToneCheck.charDetail(c, syl), "$c $syl")
        }
    }

    @Test fun theVerdict() {
        for (r in fixture["verdicts"]!!.jsonArray.map { it.jsonObject }) {
            val res = result(r["r"])
            assertEquals(verdict(r["out"]!!.jsonPrimitive.content), ToneCheck.checkedVerdict(verdict(r["v"]!!.jsonPrimitive.content), res), "${r["v"]} $res")
            assertEquals(r["outcome"]!!.jsonPrimitive.content, ToneCheck.outcome(res))
        }
    }

    @Test fun whichReference() {
        for (r in fixture["references"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(r["out"]!!.jsonPrimitive.content, ToneCheck.reference(r["w"]!!.jsonPrimitive.content, str(r["e"])))
        }
        for (r in fixture["fits"]!!.jsonArray.map { it.jsonObject }) {
            val got = ToneCheck.fits(
                r["reference"]!!.jsonPrimitive.content,
                r["word"]!!.jsonPrimitive.content,
                str(r["exampleHanzi"]),
                verdict(r["v"]!!.jsonPrimitive.content),
                r["sentenceAttempt"]!!.jsonPrimitive.boolean,
            )
            assertEquals(r["out"]!!.jsonPrimitive.boolean, got, r.toString())
        }
    }

    @Test fun theWords() {
        val autoMap = fixture["auto"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
        val auto: (String) -> String = { autoMap[it] ?: "" }
        for (r in fixture["syllables"]!!.jsonArray.map { it.jsonObject }) {
            val got = ToneCheck.syllables(r["reference"]!!.jsonPrimitive.content, str(r["pinyin"]), if (r["auto"]!!.jsonPrimitive.boolean) auto else null)
            assertEquals(r["out"]!!.jsonArray.map { str(it) }, got, r.toString())
        }
        for (r in fixture["tone_names"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(r["name"]!!.jsonPrimitive.content, ToneCheck.toneName(r["s"]!!.jsonPrimitive.content))
        }
        for (r in fixture["issue_labels"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(r["label"]!!.jsonPrimitive.content, ToneCheck.issueLabel(r["i"]!!.jsonPrimitive.content))
        }
        for (r in fixture["labels"]!!.jsonArray.map { it.jsonObject }) {
            val got = ToneCheck.label(result(r["result"]), r["syllables"]!!.jsonArray.map { str(it) })
            assertEquals(r["out"]!!.jsonPrimitive.content, got, r.toString())
        }
    }
}
