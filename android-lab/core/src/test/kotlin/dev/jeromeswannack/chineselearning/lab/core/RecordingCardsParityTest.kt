package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.recordingcards.RecordingCards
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
import kotlin.test.fail

/** ✨ Cards from a recording reproduces shared/recording-cards exactly (parity/fixtures/recording-cards.ts). */
class RecordingCardsParityTest {
    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "recording-cards.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content

    @Test
    fun refs() {
        for (c in data["refs"]!!.jsonArray.map { it.jsonObject }) {
            val out = c["out"]!!
            val expected = if (out is JsonNull) null else RecordingCards.Ref(out.jsonObject["kind"].str!!, out.jsonObject["id"].str!!)
            assertEquals(expected, RecordingCards.parseRef(c["ref"].str), "ref ${c["ref"]}")
        }
    }

    @Test
    fun deckNames() {
        for (c in data["names"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"].str, RecordingCards.deckName(c["title"].str, c["label"].str), "name $c")
        }
    }

    @Test
    fun sourceLines() {
        for (c in data["lines"]!!.jsonArray.map { it.jsonObject }) {
            val at = c["at"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.long }
            assertEquals(c["line"].str, RecordingCards.sourceLine(c["ref"].str, c["title"].str, at), "line $c")
            assertEquals(c["lab"].str, RecordingCards.sourceHref(c["ref"].str, at, "lab"), "lab $c")
            assertEquals(c["web"].str, RecordingCards.sourceHref(c["ref"].str, at, "web"), "web $c")
        }
    }

    @Test
    fun sheet() {
        for (c in data["groups"]!!.jsonArray.map { it.jsonObject }) {
            val kinds = c["kinds"]!!.jsonArray.map { it.str!! }
            val got = RecordingCards.groups(kinds.indices.toList()) { kinds[it] }.map { Triple(it.first, it.second, it.third) }
            val expected = c["out"]!!.jsonArray.map { g -> g.jsonObject.let { Triple(it["kind"].str!!, it["label"].str!!, it["items"]!!.jsonArray.map { x -> x.jsonPrimitive.int }) } }
            assertEquals(expected, got, "groups $kinds")
        }
        for (c in data["ticked"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.jsonPrimitive.boolean, RecordingCards.ticked(c["already_have"]!!.jsonPrimitive.boolean))
        }
        for (c in data["labels"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"].str, RecordingCards.addLabel(c["n"]!!.jsonPrimitive.int))
        }
    }
}
