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
    private fun source(o: JsonObject) = HomeworkStack.Source(
        o["id"]!!.str!!, o["assignment_id"]?.str, o["due_date"]?.str, o["created_at"]!!.str!!, exercises(o["exercises"]),
        lessonId = o["lesson_id"]?.str, revision = o["revision"]?.jsonPrimitive?.boolean ?: false,
        priorities = o["priorities"]?.jsonObject?.mapValues { it.value.str!! },
    )
    private fun sources(e: JsonElement?) = e!!.jsonArray.map { source(it.jsonObject) }
    private fun items(e: JsonElement?) = e!!.jsonArray.map { x ->
        val o = x.jsonObject
        HomeworkStack.Item(
            o["key"]!!.str!!, o["source_id"]!!.str!!, o["assignment_id"]?.str, o["section"]!!.jsonPrimitive.int, o["index"]!!.jsonPrimitive.int, o["type"]!!.str!!,
            o["lesson_id"]!!.str!!, o["revision"]!!.jsonPrimitive.boolean, o["level"]?.str,
        )
    }
    private fun state(e: JsonElement?): HomeworkStack.State? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return HomeworkStack.State(
            queue = strings(o["queue"]),
            done = strings(o["done"]),
            missed = strings(o["missed"]),
            answered = o["answered"]!!.jsonPrimitive.int,
            rev_day = o["rev_day"]!!.str!!,
            rev_taken = o["rev_taken"]!!.jsonPrimitive.int,
        )
    }
    private fun counts(e: JsonElement?): HomeworkStack.Counts {
        val o = e!!.jsonObject
        return HomeworkStack.Counts(o["new"]!!.jsonPrimitive.int, o["missed"]!!.jsonPrimitive.int, o["revision"]!!.jsonPrimitive.int)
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
    fun retryGapMatchesTypeScript() {
        val seen = HashSet<Int>()
        for ((i, x) in fixture()["gaps"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val gap = HomeworkStack.retryGap(o["key"]!!.str!!, o["answered"]!!.jsonPrimitive.int)
            assertEquals(o["gap"]!!.jsonPrimitive.int, gap, "gaps[$i]")
            seen += gap
        }
        assertEquals((3..10).toSet(), seen)
    }

    @Test
    fun spreadMatchesTypeScript() {
        for ((i, x) in fixture()["spreads"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            assertEquals(strings(o["result"]), HomeworkStack.spreadIn(strings(o["queue"]), strings(o["fresh"])), "spreads[$i]")
        }
    }

    @Test
    fun revisionSourcesMatchTypeScript() {
        var n = 0
        for ((i, x) in fixture()["revisionSources"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val built = o["list"]!!.jsonArray.mapIndexed { j, y ->
                val yo = y.jsonObject
                val l = yo["lesson"]!!.jsonObject
                val lesson = HomeworkStack.RevisionLesson(l["lesson_id"]!!.str!!, l["run_id"]!!.str!!, l["due_ms"]!!.jsonPrimitive.long, strings(l["keys"]))
                val got = HomeworkStack.revisionSourceOfTypes(lesson, sections(yo["sections"]), yo["skip"]!!.jsonPrimitive.boolean)
                assertEquals(source(yo["source"]!!.jsonObject), got, "revisionSources[$i][$j]")
                n++
                got
            }
            assertEquals(items(o["items"]), HomeworkStack.revisionItems(built), "revisionSources[$i] items")
        }
        assertTrue(n > 40, "only $n sources")
    }

    @Test
    fun revisionRunsMatchTypeScript() {
        var checked = 0
        var green = 0
        for ((i, x) in fixture()["revisionRuns"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val items = items(o["items"])
            var st: HomeworkStack.State? = state(o["start"])
            for ((n, s) in o["steps"]!!.jsonArray.withIndex()) {
                val so = s.jsonObject
                if (so["op"]!!.str == "open") {
                    st = HomeworkStack.reconcile(items, st, so["revisions"]!!.jsonPrimitive.int, so["day"]!!.str!!)
                    assertEquals(state(so["state"]), st, "revisionRuns[$i][$n] open")
                } else {
                    val res = HomeworkStack.answer(st!!, items, so["key"]!!.str!!, so["right"]!!.jsonPrimitive.boolean)
                    assertEquals(so["completed"]?.str, res.completed, "revisionRuns[$i][$n] completed")
                    assertEquals(so["back_in"]?.let { if (it is JsonNull) null else it.jsonPrimitive.int }, res.backIn, "revisionRuns[$i][$n] back_in")
                    assertEquals(so["at_end"]!!.jsonPrimitive.boolean, res.atEnd, "revisionRuns[$i][$n] at_end")
                    assertEquals(state(so["state"]), res.state, "revisionRuns[$i][$n] state")
                    st = res.state
                }
                val c = counts(so["counts"])
                assertEquals(c, HomeworkStack.counts(st!!, items), "revisionRuns[$i][$n] counts")
                if (c.revision > 0) green++
                checked++
            }
        }
        assertTrue(checked > 300, "only $checked steps")
        assertTrue(green > 50, "only $green steps with revision cards")
    }

    @Test
    fun reconcileMatchesTypeScript() {
        for ((i, x) in fixture()["reconciles"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            assertEquals(state(o["result"]), HomeworkStack.reconcile(items(o["items"]), state(o["saved"])), "reconciles[$i]")
        }
    }

    @Test
    fun whatMattersFirstMatchesTypeScript() {
        for ((i, x) in fixture()["prioritised"]!!.jsonArray.withIndex()) {
            val o = x.jsonObject
            val items = items(o["items"])
            assertEquals(items.filter { !it.revision }, HomeworkStack.order(sources(o["sources"])), "prioritised[$i] items")
            val result = HomeworkStack.reconcile(items, state(o["saved"]), 3, "2027-01-01")
            assertEquals(state(o["result"]), result, "prioritised[$i]")
            val s = HomeworkStack.summary(result, items)
            val e = o["summary"]!!.jsonObject
            assertEquals(HomeworkStack.Summary(e["count"]!!.jsonPrimitive.int, e["high"]!!.jsonPrimitive.int, e["set_aside"]!!.jsonPrimitive.int), s, "prioritised[$i] summary")
            assertEquals(o["line"]?.str, HomeworkStack.priorityLine(s), "prioritised[$i] line")
            assertEquals(o["bring_back"]!!.str, HomeworkStack.bringBackLabel(s.setAside), "prioritised[$i] button")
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
            val title = o["title"]!!.str!!
            assertEquals(o["done"]!!.str, HomeworkStack.lessonDoneLine(title))
            assertEquals(o["revised_clean"]!!.str, HomeworkStack.revisionDoneLine(title, LessonRevision.Outcome(listOf("s0e1"), emptyList())))
            assertEquals(o["revised_missed"]!!.str, HomeworkStack.revisionDoneLine(title, LessonRevision.Outcome(listOf("s0e1", "s0e2", "s1e0"), listOf("s0e2", "s1e0"))))
        }
        for (c in w["counts_labels"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["label"]!!.str, HomeworkStack.countsLabel(counts(o)))
        }
        for (v in w["revisions_setting"]!!.jsonArray) {
            val o = v.jsonObject
            val stored = o["stored"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.int }
            assertEquals(o["valid"]!!.jsonPrimitive.boolean, HomeworkStack.isRevisionsChoice(stored), "valid $stored")
            assertEquals(o["value"]!!.jsonPrimitive.int, HomeworkStack.revisionsADay(stored), "value $stored")
        }
        for (v in w["revisions_words"]!!.jsonArray) {
            val o = v.jsonObject
            val n = o["n"]!!.jsonPrimitive.int
            assertEquals(o["label"]!!.str, HomeworkStack.revisionsLabel(n))
            assertEquals(o["summary"]!!.str, HomeworkStack.revisionsSummary(n))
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
