package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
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
 * "Hold ⚡ to choose the card" must say and do exactly what the web does (parity/fixtures/bump-picker.ts →
 * bump-picker.json, from shared/decks/bump-picker.ts): the rows, what saving changes, every label.
 */
class BumpPickerParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "bump-picker.json").readText()).jsonObject
    }

    private fun strings(e: JsonElement?): List<String> = e!!.jsonArray.map { it.jsonPrimitive.content }
    private fun stringsOrNull(e: JsonElement?): List<String>? = if (e == null || e is JsonNull) null else strings(e)
    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun lng(e: JsonElement?): Long? = if (e == null || e is JsonNull) null else e.jsonPrimitive.long
    private fun dbl(e: JsonElement?): Double? = if (e == null || e is JsonNull) null else e.jsonPrimitive.double

    @Test
    fun pickersMatchTypeScript() {
        val cutoff = fixture["cutoff"]!!.jsonPrimitive.long
        val today = fixture["today"]!!.jsonPrimitive.content
        val cases = fixture["pickers"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.size >= 400)
        var disabled = 0
        var cleared = 0
        for ((n, c) in cases.withIndex()) {
            val cards = c["cards"]!!.jsonArray.map { it.jsonObject }.map {
                SiblingStatus.Card(
                    it["id"]!!.jsonPrimitive.content, it["card_type"]!!.jsonPrimitive.content, it["queue"]!!.jsonPrimitive.int,
                    lng(it["due_ms"]), dbl(it["stability"]), it["lapses"]!!.jsonPrimitive.int,
                )
            }
            val holds = c["holds"]!!.jsonArray.map { it.jsonObject }.associate {
                val id = it["card_id"]!!.jsonPrimitive.content
                id to CardHold("h-$id", id, it["kind"]!!.jsonPrimitive.content, str(it["until"]), "")
            }
            val inToday = stringsOrNull(c["inToday"])
            val rows = BumpPicker.rows(cards, inToday, stringsOrNull(c["tapTypes"]), cutoff, today, holds)
            val expected = c["rows"]!!.jsonArray.map { it.jsonObject }
            assertEquals(expected.size, rows.size, "$n rows")
            for ((k, e) in expected.withIndex()) {
                val r = rows[k]
                val at = "$n.$k"
                assertEquals(e["card_type"]!!.jsonPrimitive.content, r.cardType, "$at type")
                assertEquals(str(e["card_id"]), r.cardId, "$at id")
                assertEquals(e["title"]!!.jsonPrimitive.content, r.title, "$at title")
                assertEquals(e["trains"]!!.jsonPrimitive.content, r.trains, "$at trains")
                assertEquals(e["state"]!!.jsonPrimitive.content, r.state, "$at state")
                assertEquals(e["in_today"]!!.jsonPrimitive.boolean, r.inToday, "$at in today")
                assertEquals(e["checked"]!!.jsonPrimitive.boolean, r.checked, "$at checked")
                assertEquals(e["disabled"]!!.jsonPrimitive.boolean, r.disabled, "$at disabled")
                if (r.disabled) disabled++
            }
            val picked = strings(c["picked"])
            val ch = c["change"]!!.jsonObject
            val got = BumpPicker.change(inToday, picked)
            assertEquals(ch["action"]!!.jsonPrimitive.content, got.action, "$n change")
            assertEquals(stringsOrNull(ch["card_types"]), got.cardTypes, "$n change types")
            if (got.action == BumpPicker.CLEAR) cleared++
            assertEquals(c["button"]!!.jsonPrimitive.content, BumpPicker.buttonLabel(inToday, picked), "$n button")
        }
        assertTrue(disabled > 0 && cleared > 0, "the vectors cover disabled rows and take-it-out")
    }

    @Test
    fun labelsAndMessagesMatchTypeScript() {
        for ((n, c) in fixture["labels"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
            val types = stringsOrNull(c["types"])
            assertEquals(c["label"]!!.jsonPrimitive.content, BumpPicker.bumpedLabel(types), "$n label")
            assertEquals(c["hint"]!!.jsonPrimitive.content, BumpPicker.bumpedHint(types, strings(c["noteTypes"]), c["started"]!!.jsonPrimitive.boolean), "$n hint")
            assertEquals(c["prop"]!!.jsonPrimitive.content, BumpPicker.typesProp(types), "$n prop")
        }
        for ((n, c) in fixture["messages"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
            assertEquals(
                c["message"]!!.jsonPrimitive.content,
                BumpPicker.savedMessage(strings(c["picked"]), strings(c["hanzi"]), c["set"]!!.jsonPrimitive.int, c["cleared"]!!.jsonPrimitive.int),
                "$n message",
            )
        }
        for (c in fixture["headings"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["heading"]!!.jsonPrimitive.content, BumpPicker.heading(c["hanzi"]!!.jsonPrimitive.content, c["words"]!!.jsonPrimitive.int))
        }
        for (c in fixture["hints"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["show"]!!.jsonPrimitive.boolean, BumpPicker.showHoldHint(c["sessions"]!!.jsonPrimitive.int, c["opened"]!!.jsonPrimitive.boolean))
        }
    }
}
