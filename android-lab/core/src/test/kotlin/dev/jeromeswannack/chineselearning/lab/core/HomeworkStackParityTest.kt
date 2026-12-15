package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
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

/** The 📚 homework stack (shared/homework/stack.ts): pooled exercises, order, the state machine, reconcile, explanations, words. */
class HomeworkStackParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "homework-stack.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private fun strings(e: JsonElement?) = e!!.jsonArray.map { it.str!! }
    private fun sections(e: JsonElement?) = e!!.jsonArray.map { s -> strings(s) }
    private fun exercises(e: JsonElement?) = e!!.jsonArray.map { x ->
        val o = x.jsonObject
        HomeworkStack.Exercise(o["section"]!!.jsonPrimitive.int, o["index"]!!.jsonPrimitive.int, o["type"]!!.str!!)
    }
    private fun sources(e: JsonElement?) = e!!.jsonArray.map { x ->
        val o = x.jsonObject
        HomeworkStack.Source(o["id"]!!.str!!, o["assignment_id"]?.str, o["due_date"]?.str, o["created_at"]!!.str!!, exercises(o["exercises"]))
    }
    private fun items(e: JsonElement?) = e!!.jsonArray.map { x ->
        val o = x.jsonObject
        HomeworkStack.Item(o["key"]!!.str!!, o["source_id"]!!.str!!, o["assignment_id"]?.str, o["section"]!!.jsonPrimitive.int, o["index"]!!.jsonPrimitive.int, o["type"]!!.str!!)
    }
    private fun state(e: JsonElement?): HomeworkStack.State? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return HomeworkStack.State(
            queue = strings(o["queue"]),
            done = strings(o["done"]),
            missed = strings(o["missed"]),
            misses = o["misses"]!!.jsonObject.mapValues { it.value.jsonPrimitive.int },
            offered = strings(o["offered"]),
            answered = o["answered"]!!.jsonPrimitive.int,
        )
    }

    @Test
    fun pooledExercisesMatchTypeScript() {
        for ((i, p) in fixture()["pooled"]!!.jsonArray.withIndex()) {
            val o = p.jsonObject
            assertEquals(exercises(o["exercises"]), HomeworkStack.exercisesOfTypes(sections(o["sections"]), o["skip"]!!.jsonPrimitive.boolean), "pooled[$i]")
        }
    }

    @Test
    fun orderMatchesTypeScript() {
        for ((i, x) in fixture()["orders"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            assertEquals(items(o["items"]), HomeworkStack.order(sources(o["sources"]), o["window"]!!.jsonPrimitive.int), "orders[$i]")
        }
    }

    @Test
    fun stateMachineMatchesTypeScript() {
        var checked = 0
        for ((i, x) in fixture()["runs"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val items = items(o["items"])
            assertEquals(items, HomeworkStack.order(sources(o["sources"])), "runs[$i] order")
            var st = HomeworkStack.reconcile(items, null)
            for ((n, s) in o["steps"]!!.jsonArray.withIndex()) {
                val so = s.jsonObject
                val key = so["key"]!!.str!!
                if (so["op"]!!.str == "later") {
                    st = HomeworkStack.later(st, key)
                } else {
                    val res = HomeworkStack.answer(st, items, key, so["right"]!!.jsonPrimitive.boolean)
                    assertEquals(so["explain"]?.str, res.explain, "runs[$i][$n] explain")
                    assertEquals(so["completed"]?.str, res.completed, "runs[$i][$n] completed")
                    assertEquals(so["back_in"]?.let { if (it is JsonNull) null else it.jsonPrimitive.int }, res.backIn, "runs[$i][$n] back_in")
                    assertEquals(so["at_end"]!!.jsonPrimitive.boolean, res.atEnd, "runs[$i][$n] at_end")
                    st = res.state
                }
                assertEquals(state(so["state"]), st, "runs[$i][$n] state")
                checked++
            }
        }
        assertTrue(checked > 200, "only $checked steps")
    }

    @Test
    fun reconcileMatchesTypeScript() {
        for ((i, x) in fixture()["reconciles"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            assertEquals(state(o["result"]), HomeworkStack.reconcile(items(o["items"]), state(o["saved"])), "reconciles[$i]")
        }
    }

    @Test
    fun explanationsMatchTypeScript() {
        for ((i, x) in fixture()["explanations"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            assertEquals(strings(o["keys"]), HomeworkStack.explanationOfTypes(sections(o["sections"]), o["section"]!!.jsonPrimitive.int, o["index"]!!.jsonPrimitive.int), "explanations[$i]")
        }
    }

    @Test
    fun lessonResultMatchesTypeScript() {
        for ((i, x) in fixture()["results"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val rows = (o["rows"] as JsonArray).map { r ->
                val ro = r.jsonObject
                ExerciseAttempt(
                    section = ro["section"]!!.jsonPrimitive.int,
                    index = ro["index"]!!.jsonPrimitive.int,
                    type = ro["type"]!!.str!!,
                    correct = ro["correct"]?.let { if (it is JsonNull) null else it.jsonPrimitive.boolean },
                    points = ro["points"]!!.jsonPrimitive.int,
                    maxPoints = ro["max_points"]!!.jsonPrimitive.int,
                    durationMs = ro["duration_ms"]!!.jsonPrimitive.long,
                    retry = ro["retry"]?.jsonPrimitive?.int,
                )
            }
            val got = HomeworkStack.lessonResult(rows, o["started_at"]!!.str!!)
            val want = o["result"]!!.jsonObject
            assertEquals(want["correct"]!!.jsonPrimitive.int, got.correct, "results[$i] correct")
            assertEquals(want["total"]!!.jsonPrimitive.int, got.total, "results[$i] total")
            assertEquals(want["attempt"]!!.jsonObject["duration_ms"]!!.jsonPrimitive.long, got.attempt.durationMs, "results[$i] duration")
            val out = want["outcome"]!!.jsonObject
            assertEquals(LessonRevision.Outcome(strings(out["keys"]), strings(out["missed"])), got.outcome, "results[$i] outcome")
        }
    }

    @Test
    fun wordsMatchTypeScript() {
        val w = fixture()["words"]!!.jsonObject
        for (c in w["counts"]!!.jsonArray) {
            val o = c.jsonObject
            val n = o["n"]!!.jsonPrimitive.int
            assertEquals(o["count"]!!.str, HomeworkStack.countLabel(n))
            assertEquals(o["entry"]!!.str, HomeworkStack.entryLabel(n))
            assertEquals(o["left"]!!.str, HomeworkStack.leftLabel(n))
        }
        for (b in w["back"]!!.jsonArray) {
            val o = b.jsonObject
            assertEquals(o["line"]!!.str, HomeworkStack.backLine(o["back_in"]!!.jsonPrimitive.int, o["at_end"]!!.jsonPrimitive.boolean))
        }
        for (t in w["titles"]!!.jsonArray) {
            val o = t.jsonObject
            assertEquals(o["offer"]!!.str, HomeworkStack.explainOffer(o["title"]!!.str!!))
            assertEquals(o["done"]!!.str, HomeworkStack.lessonDoneLine(o["title"]!!.str!!))
        }
        for (k in w["keys"]!!.jsonArray) {
            val o = k.jsonObject
            assertEquals(o["exercise"]!!.str, HomeworkStack.exerciseKey(o["key"]!!.str!!))
        }
    }

    @Test
    fun cardMomentsMatchTypeScript() {
        for ((i, x) in fixture()["cards"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val reduce = o["reduce"]!!.jsonPrimitive.boolean
            var face = HomeworkStack.CARD_FRONT
            val want = o["moments"]!!.jsonArray
            for ((j, s) in strings(o["signals"]).withIndex()) {
                val m = HomeworkStack.cardMoment(face, s, reduce)
                val w = want[j].jsonObject
                val wf = w["face"]!!.jsonObject
                assertEquals(wf["flipped"]!!.jsonPrimitive.boolean, m.face.flipped, "cards[$i][$j] flipped")
                assertEquals(wf["verdict"]?.let { if (it is JsonNull) null else it.str }, m.face.verdict, "cards[$i][$j] verdict")
                assertEquals(w["flip"]!!.jsonPrimitive.boolean, m.flip, "cards[$i][$j] flip")
                assertEquals(w["feel"]?.let { if (it is JsonNull) null else it.str }, m.feel, "cards[$i][$j] feel")
                assertEquals(w["confetti"]!!.jsonPrimitive.int, m.confetti, "cards[$i][$j] confetti")
                assertEquals(w["shake"]!!.jsonPrimitive.boolean, m.shake, "cards[$i][$j] shake")
                face = m.face
            }
            val correct = o["correct"]?.let { if (it is JsonNull) null else it.jsonPrimitive.boolean }
            assertEquals(o["advance"]?.let { if (it is JsonNull) null else it.str }, HomeworkStack.advanceFeel(face, correct), "cards[$i] advance")
        }
        val w = fixture()["card_words"]!!.jsonObject
        for (v in w["verdicts"]!!.jsonArray) {
            val o = v.jsonObject
            val verdict = o["verdict"]?.let { if (it is JsonNull) null else it.str }
            assertEquals(o["signal"]?.let { if (it is JsonNull) null else it.str }, HomeworkStack.signalOf(verdict), "verdict $verdict")
        }
        for (v in w["moments"]!!.jsonArray) {
            val o = v.jsonObject
            assertEquals(o["signal"]?.let { if (it is JsonNull) null else it.str }, HomeworkStack.signalOfMoment(o["moment"]!!.str!!), "moment ${o["moment"]}")
        }
        for (v in w["banners"]!!.jsonArray) {
            val o = v.jsonObject
            assertEquals(o["signal"]!!.str, HomeworkStack.bannerSignal(o["ok"]!!.jsonPrimitive.boolean, o["partial"]!!.jsonPrimitive.boolean))
        }
    }
}
