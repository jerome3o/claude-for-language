package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.analytics.AnalyticsEvents
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🗒️ Today's plan (shared/study/dailyPlan.ts): the catalogue, reading / editing steps, a day of signals and ticks, the view. */
class DailyPlanParityTest {
    private val f: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "daily-plan.json").readText()).jsonObject
    }
    private val JsonElement?.int: Int? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content.toInt()
    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content
    private fun rows(key: String) = f[key]!!.jsonArray.map { it.jsonObject }
    private fun steps(e: JsonElement) = e.jsonArray.map { it.jsonObject }.map { DailyPlan.Step(it["id"].str!!, it["goal"].int) }
    private fun day(e: JsonElement) = e.jsonObject.let { o ->
        DailyPlan.Day(o["day"].str!!, o["counts"]!!.jsonObject.mapValues { it.value.int!! }, o["marks"]!!.jsonObject.mapValues { it.value.jsonPrimitive.boolean })
    }
    private val lists by lazy { f["lists"]!!.jsonArray.map(::steps) }

    @Test
    fun catalogue() {
        assertEquals(
            rows("activities").map { a ->
                DailyPlan.Activity(
                    a["id"].str!!, a["icon"].str!!, a["label"].str!!, a["todo"].str!!, a["to"].str!!, a["signals"]!!.jsonArray.map { it.str!! },
                    a["goal"].int!!, a["adjustable"]?.jsonPrimitive?.boolean ?: false, a["app"].str,
                )
            },
            DailyPlan.ACTIVITIES,
        )
        assertEquals(steps(f["defaults"]!!), DailyPlan.DEFAULT_STEPS)
        assertEquals(f["maxSteps"].int, DailyPlan.MAX_STEPS)
        assertEquals(f["goalChoices"]!!.jsonArray.map { it.int }, DailyPlan.GOAL_CHOICES)
        assertEquals(f["goalMax"].int, DailyPlan.GOAL_MAX)
        assertEquals(f["route"].str, DailyPlan.ROUTE)
        val c = f["copy"]!!.jsonObject.mapValues { it.value.str }
        val mine = mapOf(
            "title" to DailyPlan.Copy.TITLE, "flashcards" to DailyPlan.Copy.FLASHCARDS, "next" to DailyPlan.Copy.NEXT, "keepGoing" to DailyPlan.Copy.KEEP_GOING,
            "allDone" to DailyPlan.Copy.ALL_DONE, "nothing" to DailyPlan.Copy.NOTHING, "ticked" to DailyPlan.Copy.TICKED, "add" to DailyPlan.Copy.ADD,
            "reset" to DailyPlan.Copy.RESET, "settingsHint" to DailyPlan.Copy.SETTINGS_HINT,
        )
        assertEquals(c, mine)
        // Every signal is an event the app knows.
        for (s in DailyPlan.ACTIVITIES.flatMap { it.signals }) assertTrue(AnalyticsEvents.ALL.any { it.name == s }, s)
    }

    @Test
    fun reading() {
        for (r in rows("read")) {
            val got = DailyPlan.readSteps(r["raw"])
            assertEquals(steps(r["steps"]!!), got, "readSteps(${r["raw"]})")
            assertEquals(r["goals"]!!.jsonArray.map { it.int }, got.map(DailyPlan::goal))
            for (app in listOf("lab", "web")) assertEquals(r[app]!!.jsonArray.map { it.str }, DailyPlan.addable(got, app).map { it.id }, "addable $app ${r["raw"]}")
        }
        assertEquals(DailyPlan.DEFAULT_STEPS, DailyPlan.readSteps(null))
    }

    @Test
    fun editing() {
        for (r in rows("same")) assertEquals(r["same"]!!.jsonPrimitive.boolean, DailyPlan.same(lists[r["a"].int!!], lists[r["b"].int!!]), "$r")
        for (r in rows("moves")) assertEquals(steps(r["steps"]!!), DailyPlan.move(lists[r["list"].int!!], r["id"].str!!, r["by"].int!!), "$r")
    }

    @Test
    fun days() {
        var moments = 0
        for (r in rows("days")) {
            val steps = lists[r["list"].int!!]
            var d = DailyPlan.dayOf(null, "2027-01-03")
            for (l in r["log"]!!.jsonArray.map { it.jsonObject }) {
                val s = l["s"].str!!
                val moment = if (s[0] == '+' || s[0] == '-') {
                    d = DailyPlan.mark(d, s.drop(1), s[0] == '+')
                    null
                } else {
                    DailyPlan.signal(d, steps, s).let { (next, m) -> d = next; m }
                }
                assertEquals(day(l["day"]!!), d, "after $s")
                val want = l["moment"]!!.let { m -> if (m is JsonNull) null else m.jsonObject.let { DailyPlan.Moment(it["id"].str!!, it["count"].int!!, it["text"].str!!) } }
                assertEquals(want, moment, "moment at $s")
                if (moment != null) moments++
            }
            for (v in r["views"]!!.jsonArray.map { it.jsonObject }) {
                val fo = v["facts"]!!.jsonObject
                val facts = DailyPlan.Facts(
                    fo["cardsLeft"].int, fo["exercises"].int,
                    fo["reader"]!!.let { x -> if (x is JsonNull) null else DailyPlan.Story(x.jsonObject["title"].str!!, x.jsonObject["to"].str!!) }, fo["app"].str!!,
                )
                val got = DailyPlan.view(steps, d, facts)
                val want = v["view"]!!.jsonObject
                fun row(o: JsonObject) = DailyPlan.Row(o["id"].str!!, o["icon"].str!!, o["label"].str!!, o["detail"].str!!, o["to"].str!!, o["done"]!!.jsonPrimitive.boolean, o["empty"]!!.jsonPrimitive.boolean)
                assertEquals(
                    DailyPlan.View(want["rows"]!!.jsonArray.map { row(it.jsonObject) }, want["next"]!!.let { if (it is JsonNull) null else row(it.jsonObject) }, want["done"].int!!, want["total"].int!!),
                    got, "view $facts",
                )
                assertEquals(v["summary"].str, DailyPlan.summary(got))
            }
        }
        assertTrue(moments > 10)
    }

    @Test
    fun turnover() {
        for (r in rows("turnover")) assertEquals(day(r["day"]!!), DailyPlan.dayOf(day(r["saved"]!!), r["today"].str!!))
    }
}
