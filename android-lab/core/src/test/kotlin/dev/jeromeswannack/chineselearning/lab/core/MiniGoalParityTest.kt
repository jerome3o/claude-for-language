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
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🎯 Mini goals (shared/study/miniGoal.ts): the setting, progress, which rating reaches a milestone, the labels. */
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
    fun lines() {
        for (r in fixture()["lines"]!!.jsonArray.map { it.jsonObject }) {
            val chunk = r["chunk"]!!.jsonPrimitive.int
            assertEquals(r["title"]!!.str, MiniGoal.title(chunk))
            assertEquals(r["line"]!!.str, MiniGoal.line(r["reached"]!!.jsonPrimitive.int, chunk, r["left"]!!.jsonPrimitive.int))
        }
    }
}
