package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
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

    private fun charScore(o: JsonObject) = ToneCheck.CharScore(
        char = o["char"]!!.jsonPrimitive.content,
        score = num(o["score"]),
        error = o["error"]!!.jsonPrimitive.content,
        toneSuspect = o["tone_suspect"]?.jsonPrimitive?.booleanOrNull ?: false,
    )

    private fun result(e: JsonElement?): ToneCheck.Result? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return ToneCheck.Result(
            o["pass"]!!.jsonPrimitive.boolean,
            o["chars"]!!.jsonArray.map { c -> c.jsonObject.let { ToneCheck.Char(it["char"]!!.jsonPrimitive.content, num(it["score"]), str(it["issue"])) } },
        )
    }

    private fun verdict(name: String) = AnswerKey.Verdict.valueOf(name.uppercase(Locale.ROOT))

    @Test fun constants() {
        assertEquals(fixture["modes"]!!.jsonArray.map { it.jsonPrimitive.content }, ToneCheck.MODES)
        assertEquals(fixture["default"]!!.jsonPrimitive.content, ToneCheck.DEFAULT)
        assertEquals(fixture["fussy_tone_score"]!!.jsonPrimitive.double, ToneCheck.FUSSY_TONE_SCORE)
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
            assertEquals(str(r["issue"]), ToneCheck.charIssue(c, mode), "$c $mode")
        }
    }

    @Test fun aTake() {
        for (r in fixture["takes"]!!.jsonArray.map { it.jsonObject }) {
            val t = r["t"]!!.jsonObject
            val mode = r["mode"]!!.jsonPrimitive.content
            val got = ToneCheck.judge(t["status"]!!.jsonPrimitive.content, t["char_scores"]!!.jsonArray.map { charScore(it.jsonObject) }, mode)
            assertEquals(result(r["result"]), got, "$t $mode")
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
