package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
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

/**
 * "Make a sentence: instant ✓ first" (shared/instant-feedback/sentenceMaking.ts + the late verdict in
 * shared/study/lessonRun.ts): the instant ✓ rule, the screen, and late verdicts on random runs match the TypeScript.
 */
class SentenceInstantParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "sentence-instant.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private val JsonElement.boolOrNull: Boolean? get() = if (this is JsonNull) null else jsonPrimitive.booleanOrNull
    private fun strings(e: JsonElement) = e.jsonArray.map { it.str!! }
    private fun state(o: JsonObject) = LessonRun.State(o["pos"]!!.jsonPrimitive.int, strings(o["owed"]!!), o["fixed"]!!.jsonPrimitive.int, o["retried"]?.jsonPrimitive?.int ?: 0)

    private fun signals(o: JsonObject) = InstantFeedback.Signals(
        meaning = o["meaning"]!!.str!!,
        p_meaning_yes = o["p_meaning_yes"]!!.jsonPrimitive.double,
        understandable = o["understandable"]!!.jsonPrimitive.int,
        natural = o["natural"]!!.jsonPrimitive.int,
        errors = o["errors"]!!.str!!,
        p_better = o["p_better"]!!.jsonPrimitive.double,
        target = o["target"]?.str,
    )

    @Test
    fun labelsMatch() {
        val l = fixture()["labels"]!!.jsonObject
        assertEquals(l["ok"]!!.str, SentenceInstant.OK_LABEL)
        assertEquals(l["details"]!!.str, SentenceInstant.DETAILS)
        assertEquals(l["end_waiting"]!!.str, SentenceInstant.END_WAITING)
        assertEquals(l["skip_wait"]!!.str, SentenceInstant.SKIP_WAIT)
        assertEquals(l["max_words"]!!.jsonPrimitive.int, SentenceInstant.MAX_WORDS)
        assertEquals(l["wait_ms"]!!.jsonPrimitive.long, LessonRun.LATE_VERDICT_WAIT_MS)
    }

    @Test
    fun instantOkMatchesTypeScript() {
        val f = fixture()
        val words = f["words"]!!.jsonArray.map { it.jsonPrimitive.int }
        var shown = 0
        var softs = 0
        for ((i, c) in f["ok"]!!.jsonArray.withIndex()) {
            val o = c.jsonObject
            val result = InstantFeedback.route(signals(o["signals"]!!.jsonObject))
            val expected = o["words"]!!.jsonArray.map { it.jsonPrimitive.boolean }
            val soft = o["soft"]!!.jsonArray.map { it.str }
            for ((k, w) in words.withIndex()) {
                val got = SentenceInstant.ok(result, w)
                assertEquals(expected[k], got, "ok[$i] words=$w")
                assertEquals(soft[k], SentenceInstant.softLine(result, w), "soft[$i] words=$w")
                if (got) shown++
                if (soft[k] != null) softs++
            }
        }
        assertTrue(shown > 0, "some reads allow the instant ✓")
        assertTrue(softs > 0, "some reads say the soft line")
        assertEquals(f["ok_null"]!!.jsonPrimitive.boolean, SentenceInstant.ok(null, 1))
    }

    @Test
    fun screensAndWordsMatch() {
        val f = fixture()
        for (c in f["screens"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["screen"]!!.str, SentenceInstant.screen(o["claude"]!!.str!!, o["instantOk"]!!.jsonPrimitive.boolean))
        }
        for (c in f["bands"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["band"]!!.str, SentenceInstant.betterBand(o["p"]!!.jsonPrimitive.double), "band ${o["p"]}")
        }
        for (c in f["verdicts"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["verdict"]!!.str, SentenceInstant.verdict(o["right"]!!.boolOrNull))
        }
        for (c in f["whens"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["when"]!!.str, SentenceInstant.whenLanded(o["continued"]!!.jsonPrimitive.boolean, o["finished"]!!.jsonPrimitive.boolean))
        }
    }

    /** The word chips of a spoken sentence: as written, or by sound without tones (住的里 → 住得 ✓, 离 ✓). */
    @Test
    fun spokenWordUseMatchesTypeScript() {
        var bySound = 0
        for (c in fixture()["word_uses"]!!.jsonArray) {
            val o = c.jsonObject
            val use = o["use"]!!.jsonObject
            val got = AnswerKey.spokenWordUse(o["sentence"]!!.str!!, o["word"]!!.str!!)
            assertEquals(use["used"]!!.jsonPrimitive.boolean, got.used, "${o["sentence"]} / ${o["word"]} used")
            assertEquals(use["heard"]!!.str, got.heard, "${o["sentence"]} / ${o["word"]} heard")
            if (got.heard != null) bySound++
        }
        assertTrue(bySound > 0, "some words are found by sound")
        assertEquals(AnswerKey.SpokenWordUse(true, "住的"), AnswerKey.spokenWordUse("我想住的里我爸爸妈妈很近因为我很爱他们", "住得"))
        assertEquals(AnswerKey.SpokenWordUse(true, "里"), AnswerKey.spokenWordUse("我想住的里我爸爸妈妈很近因为我很爱他们", "离"))
    }

    /** The same answers (some on the instant ✓) and late verdicts give the same run, score and ↺ frames. */
    @Test
    fun lateVerdictsMatchTypeScript() {
        var overturned = 0
        var afterEnd = 0
        for ((i, c) in fixture()["runs"]!!.jsonArray.withIndex()) {
            val o = c.jsonObject
            val sections = o["sections"]!!.jsonArray.map { strings(it) }
            val steps = LessonRun.stepsOfTypes(sections, null)
            var st = LessonRun.NEW_RUN
            var correct = 0
            var total = 0
            var rows = 0
            var frames = listOf<LessonRun.UndoFrame>()
            for ((k, a) in o["actions"]!!.jsonArray.withIndex()) {
                val e = a.jsonObject
                val where = "run[$i] action $k"
                if (e["kind"]!!.str == "late") {
                    val late = LessonRun.Late(e["key"]!!.str!!, e["phase"]!!.str!!, e["points"]!!.jsonPrimitive.int, e["right"]!!.jsonPrimitive.boolean)
                    if (LessonRun.finished(st, steps)) afterEnd++
                    val t = LessonRun.applyLateVerdict(LessonRun.Tally(st, correct, total), steps, late)
                    frames = LessonRun.lateVerdictFrames(frames, e["row"]!!.jsonPrimitive.int, steps, late)
                    st = t.state
                    correct = t.correct
                    total = t.total
                    if (!late.right) overturned++
                    val ef = e["frames"]!!.jsonArray
                    assertEquals(ef.size, frames.size, "$where frames")
                    for ((n, fr) in ef.withIndex()) {
                        val x = fr.jsonObject
                        assertEquals(state(x["state"]!!.jsonObject), frames[n].state, "$where frame $n state")
                        assertEquals(x["correct"]!!.jsonPrimitive.int, frames[n].correct, "$where frame $n correct")
                        assertEquals(x["total"]!!.jsonPrimitive.int, frames[n].total, "$where frame $n total")
                    }
                } else {
                    val cur = LessonRun.current(st, steps) ?: fail("$where: nothing on screen")
                    val verdict = e["verdict"]!!.boolOrNull
                    LessonRun.undoFrame(st, steps, correct, total, rows, 0)?.let { frames = frames + it }
                    val max = if (verdict == null) 0 else 1
                    val points = if (verdict == true) max else 0
                    if (cur.phase == "main" && max > 0) { correct += points; total += max }
                    rows++
                    st = LessonRun.advance(st, steps, verdict)
                }
                assertEquals(state(e["state"]!!.jsonObject), st, "$where state")
                assertEquals(e["correct"]!!.jsonPrimitive.int, correct, "$where correct")
                assertEquals(e["total"]!!.jsonPrimitive.int, total, "$where total")
            }
        }
        assertTrue(overturned > 0, "some instant ✓s are overturned")
        assertTrue(afterEnd > 0, "some verdicts land after the end")
    }
}
