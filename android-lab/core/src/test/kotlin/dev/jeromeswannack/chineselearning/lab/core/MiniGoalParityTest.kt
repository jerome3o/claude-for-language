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
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🎯 Mini goals (shared/study/miniGoal.ts): the setting, progress, which rating reaches a milestone, the banner, cards finished for the day. */
class MiniGoalParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "mini-goal.json").readText()).jsonObject
    }

    private val JsonElement.intOrNull: Int? get() = if (this is JsonNull) null else jsonPrimitive.int
    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun settings() {
        val rows = fixture()["settings"]!!.jsonArray
        assertTrue(rows.size > 5)
        for (r in rows.map { it.jsonObject }) {
            val stored = r["stored"]!!.intOrNull
            assertEquals(r["choice"]!!.jsonPrimitive.boolean, MiniGoal.isChoice(stored), "isChoice($stored)")
            val chunk = MiniGoal.chunk(stored)
            assertEquals(r["chunk"]!!.jsonPrimitive.int, chunk, "chunk($stored)")
            assertEquals(r["chip"]!!.str, MiniGoal.chipLabel(chunk))
            assertEquals(r["label"]!!.str, MiniGoal.settingLabel(chunk))
            assertEquals(r["summary"]!!.str, MiniGoal.summary(chunk))
        }
    }

    @Test
    fun progress() {
        for (r in fixture()["progress"]!!.jsonArray.map { it.jsonObject }) {
            val n = r["n"]!!.jsonPrimitive.int
            val chunk = r["chunk"]!!.jsonPrimitive.int
            val p = MiniGoal.progress(n, chunk)
            val want = r["progress"]!!
            if (want is JsonNull) {
                assertEquals(null, p, "progress($n, $chunk)")
                continue
            }
            val o = want.jsonObject
            assertEquals(MiniGoal.Progress(o["done"]!!.jsonPrimitive.int, o["of"]!!.jsonPrimitive.int, o["chunks"]!!.jsonPrimitive.int, o["next"]!!.jsonPrimitive.int), p, "progress($n, $chunk)")
            assertEquals(r["label"]!!.str, MiniGoal.label(p!!))
            assertEquals(r["a11y"]!!.str, MiniGoal.a11y(p))
        }
    }

    @Test
    fun reached() {
        val rows = fixture()["reached"]!!.jsonArray.map { it.jsonObject }
        assertTrue(rows.any { it["reached"] !is JsonNull })
        for (r in rows) {
            val mark = r["mark"]!!.let { m -> if (m is JsonNull) null else MiniGoal.Mark(m.jsonObject["day"]!!.str!!, m.jsonObject["reached"]!!.jsonPrimitive.int) }
            val before = r["before"]!!.jsonPrimitive.int
            val after = r["after"]!!.jsonPrimitive.int
            val chunk = r["chunk"]!!.jsonPrimitive.int
            assertEquals(r["reached"]!!.intOrNull, MiniGoal.reached(before, after, chunk, mark, r["day"]!!.str!!), "reached($before → $after, $chunk, $mark)")
        }
    }

    @Test
    fun banners() {
        for (r in fixture()["banners"]!!.jsonArray.map { it.jsonObject }) {
            val reached = r["reached"]!!.jsonPrimitive.int
            val left = r["left"]!!.jsonPrimitive.int
            assertEquals(r["banner"]!!.str, MiniGoal.banner(reached, left))
            assertEquals(r["a11y"]!!.str, MiniGoal.bannerA11y(reached, left))
        }
    }

    private fun day(o: JsonObject) = StudyDayInfo(o["key"]!!.str!!, o["startMs"]!!.jsonPrimitive.long, o["endMs"]!!.jsonPrimitive.long)
    private val JsonElement.longOrNull: Long? get() = if (this is JsonNull) null else jsonPrimitive.long
    private fun rated(o: JsonObject) = MiniGoal.Rated(o["id"]!!.str!!, o["card_id"]!!.str!!, o["reviewed_at_ms"]!!.jsonPrimitive.long, o["due_ms"]!!.longOrNull)

    @Test
    fun finishedForTheDay() {
        val rows = fixture()["finished"]!!.jsonArray.map { it.jsonObject }
        assertTrue(rows.any { it["count"]!!.jsonPrimitive.int > 0 } && rows.any { it["count"]!!.jsonPrimitive.int == 0 })
        for (r in rows) {
            val name = r["name"]!!.str
            val day = day(r["day"]!!.jsonObject)
            val events = r["events"]!!.jsonArray.map { it.jsonObject }.map {
                ReviewEventInput(it["id"]!!.str!!, it["card_id"]!!.str!!, it["rating"]!!.jsonPrimitive.int, it["reviewed_at"]!!.str!!, it["forget"]!!.jsonPrimitive.boolean)
            }
            val ratings = MiniGoal.ratingsFromHistory(events, day)
            val want = r["ratings"]!!.jsonArray.map { it.jsonObject }
            assertEquals(want.map { rated(it) }, ratings, "$name ratings (${day.startMs})")
            assertEquals(want.map { it["finishes"]!!.jsonPrimitive.boolean }, ratings.map { MiniGoal.finishes(it.reviewedAtMs, it.dueMs, day) }, "$name finishes")
            assertEquals(r["count"]!!.jsonPrimitive.int, MiniGoal.finishedCount(ratings, day), "$name count")
        }
    }

    @Test
    fun session() {
        val f = fixture()
        val day = day(f["day"]!!.jsonObject)
        var list = emptyList<MiniGoal.Rated>()
        for (s in f["session"]!!.jsonArray.map { it.jsonObject }) {
            list = if (s["op"]!!.str == "add") MiniGoal.withRating(list, rated(s["rating"]!!.jsonObject), day) else MiniGoal.withoutRating(list, s["id"]!!.str!!)
            assertEquals(s["ids"]!!.jsonArray.map { it.str }, list.map { it.id }, "after $s")
            assertEquals(s["count"]!!.jsonPrimitive.int, MiniGoal.finishedCount(list, day), "count after $s")
        }
    }
}
