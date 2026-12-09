package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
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

/** Today's revision (shared/study/revisionPool.ts): the setting, the box, another round, the mixed run and its split. */
class RevisionPoolParityTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "revision-pool.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private fun strings(e: JsonElement?) = e!!.jsonArray.map { it.str!! }

    @Test
    fun settingAndWordsMatchTypeScript() {
        val f = fixture()
        for (s in f["settings"]!!.jsonArray) {
            val o = s.jsonObject
            val v = o["value"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.int }
            assertEquals(o["choice"]!!.jsonPrimitive.boolean, RevisionPool.isChoice(v), "choice $v")
            assertEquals(o["minutes"]!!.jsonPrimitive.int, RevisionPool.minutes(v), "minutes $v")
        }
        for (l in f["labels"]!!.jsonArray) {
            val o = l.jsonObject
            val m = o["minutes"]!!.jsonPrimitive.int
            assertEquals(o["label"]!!.str, RevisionPool.label(m))
            assertEquals(o["summary"]!!.str, RevisionPool.summary(m))
        }
        for ((i, s) in f["sizes"]!!.jsonArray.withIndex()) {
            val o = s.jsonObject
            val secs = RevisionPool.stepSeconds(strings(o["types"]))
            assertEquals(o["seconds"]!!.jsonPrimitive.int, secs, "sizes[$i]")
            assertEquals(o["label"]!!.str, RevisionPool.minutesLabel(secs), "sizes[$i] label")
        }
        for (w in f["words"]!!.jsonArray) {
            val o = w.jsonObject
            val out = o["outcome"]!!.jsonObject
            assertEquals(o["line"]!!.str, RevisionPool.lessonEndLine(LessonRevision.Outcome(strings(out["keys"]), strings(out["missed"]))))
        }
        for (x in f["finish"]!!.jsonArray) {
            val o = x.jsonObject
            val (title, line) = RevisionPool.finishLines(o["round"]!!.str!!, o["waiting"]!!.jsonPrimitive.int)
            assertEquals(o["title"]!!.str, title)
            assertEquals(o["line"]!!.str, line)
        }
    }

    @Test
    fun boxesMatchTypeScript() {
        val boxes = fixture()["boxes"]!!.jsonArray
        for ((i, b) in boxes.withIndex()) {
            val o = b.jsonObject
            val lessons = o["lessons"]!!.jsonArray.map {
                val l = it.jsonObject
                RevisionPool.Lesson(
                    l["id"]!!.str!!, l["due_ms"]!!.let { d -> if (d is JsonNull) null else d.jsonPrimitive.long },
                    l["due_now"]!!.jsonPrimitive.boolean, l["ran_today"]!!.jsonPrimitive.boolean, l["seconds"]!!.jsonPrimitive.int, l["questions"]!!.jsonPrimitive.int,
                )
            }
            val minutes = o["minutes"]!!.jsonPrimitive.int
            val pool = RevisionPool.today(lessons, minutes, o["day"]!!.str!!)
            val e = o["pool"]!!.jsonObject
            assertEquals(strings(e["box"]), pool.box, "box[$i]")
            assertEquals(strings(e["todo"]), pool.todo, "box[$i] todo")
            assertEquals(strings(e["waiting"]), pool.waiting, "box[$i] waiting")
            assertEquals(e["seconds"]!!.jsonPrimitive.int, pool.seconds, "box[$i] seconds")
            assertEquals(e["questions"]!!.jsonPrimitive.int, pool.questions, "box[$i] questions")
            assertEquals(strings(o["next"]), RevisionPool.nextRound(lessons, pool, minutes), "box[$i] next")
            assertEquals(strings(o["fill"]), RevisionPool.fillBox(lessons, minutes), "box[$i] fill")
        }
        assertTrue(boxes.size >= 400)
    }

    private fun source(o: JsonObject) = RevisionPool.Source(o["lesson_id"]!!.str!!, o["section"]!!.jsonPrimitive.int, o["index"]!!.jsonPrimitive.int)

    @Test
    fun runsMatchTypeScript() {
        val runs = fixture()["runs"]!!.jsonArray
        for ((i, r) in runs.withIndex()) {
            val o = r.jsonObject
            val parts = o["parts"]!!.jsonArray.map {
                val p = it.jsonObject
                RevisionPool.PartTypes(
                    p["lesson_id"]!!.str!!, p["title"]!!.str!!, p["icon"]!!.str, p["sections"]!!.jsonArray.map { s -> strings(s) },
                    p["keys"]!!.let { k -> if (k is JsonNull) null else strings(k) },
                )
            }
            val lay = RevisionPool.layout(parts, o["skipHandwriting"]!!.jsonPrimitive.boolean)
            assertEquals(strings(o["titles"]), lay.titles, "run[$i] titles")
            assertEquals(o["types"]!!.jsonArray.map { strings(it) }, lay.types, "run[$i] types")
            val sources = o["sources"]!!.jsonArray.map { s -> s.jsonArray.map { source(it.jsonObject) } }
            assertEquals(sources, lay.sources, "run[$i] sources")
            for (x in o["sourceOf"]!!.jsonArray) {
                val xo = x.jsonObject
                val got = RevisionPool.sourceOf(lay.sources, xo["key"]!!.str!!)
                val want = xo["src"]!!
                if (want is JsonNull) assertEquals(null, got, "run[$i] sourceOf ${xo["key"]}") else {
                    assertEquals(source(want.jsonObject), got?.first, "run[$i] sourceOf ${xo["key"]}")
                    assertEquals(want.jsonObject["key"]!!.str, got?.second)
                }
            }
            for (x in o["media"]!!.jsonArray) {
                val xo = x.jsonObject
                val got = RevisionPool.mediaKey(lay.sources, xo["key"]!!.str!!)
                val want = xo["mapped"]!!
                if (want is JsonNull) assertEquals(null, got, "run[$i] media ${xo["key"]}")
                else assertEquals<Pair<String?, String?>?>(want.jsonObject["lesson_id"]!!.str to want.jsonObject["media_key"]!!.str, got, "run[$i] media ${xo["key"]}")
            }
            val attempt = json.decodeFromJsonElement(LessonAttemptData.serializer(), o["attempt"]!!)
            val split = RevisionPool.split(attempt, lay.sources, parts.map { it.lessonId } + "nobody")
            val want = o["split"]!!.jsonArray
            assertEquals(want.size, split.size, "run[$i] split size")
            for ((k, w) in want.withIndex()) {
                val wo = w.jsonObject
                val got = split[k]
                assertEquals(wo["lesson_id"]!!.str, got.lessonId, "run[$i] split $k lesson")
                assertEquals(wo["correct"]!!.jsonPrimitive.int, got.correct, "run[$i] split $k correct")
                assertEquals(wo["total"]!!.jsonPrimitive.int, got.total, "run[$i] split $k total")
                val wa = wo["attempt"]!!.jsonObject
                assertEquals(wa["duration_ms"]!!.jsonPrimitive.long, got.attempt.durationMs, "run[$i] split $k duration")
                assertEquals(json.decodeFromJsonElement(ListSerializer(ExerciseAttempt.serializer()), wa["exercises"]!!), got.attempt.exercises, "run[$i] split $k rows")
                val wout = wo["outcome"]!!.jsonObject
                assertEquals(LessonRevision.Outcome(strings(wout["keys"]), strings(wout["missed"])), got.outcome, "run[$i] split $k outcome")
            }
        }
    }
}
