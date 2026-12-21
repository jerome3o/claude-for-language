package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.math.roundToLong
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🀄 The drawn table — wall, dice, events, phrases, announcements, geometry — matches shared/mahjong (parity/fixtures/mahjong-table.ts). */
class MahjongTableParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "mahjong-table.json").readText()).jsonObject
    }
    private val lax = Json { ignoreUnknownKeys = true }
    private fun r6(x: Double) = (x * 1e6).roundToLong() / 1e6

    @Test fun diceRiversAndSpokenTexts() {
        for (e in root["dice"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["out"]!!.jsonArray.map { it.jsonPrimitive.int }, MahjongTableKit.dice(o["id"]!!.jsonPrimitive.content, o["hand"]!!.jsonPrimitive.int))
        }
        for (e in root["rivers"]!!.jsonArray) {
            val o = e.jsonObject
            val got = MahjongTableKit.riverSlots(o["discards"]!!.jsonArray.map { it.jsonPrimitive.content }, o["taken"]!!.jsonArray.map { it.jsonPrimitive.int })
            assertEquals(lax.decodeFromJsonElement(ListSerializer(RiverSlot.serializer()), o["out"]!!), got)
        }
        for (e in root["spoken"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["out"]!!.jsonArray.map { it.jsonPrimitive.content }, MahjongPhrases.spokenTexts(o["tiles"]!!.jsonArray.map { it.jsonPrimitive.content }))
        }
    }

    @Test fun wholeGames() {
        val games = root["games"]!!.jsonArray
        assertTrue(games.size >= 12)
        var steps = 0
        var geometries = 0
        var events = 0
        for (g in games) {
            val prev = mutableMapOf<Int, MahjongView?>()
            for (e in g.jsonObject["steps"]!!.jsonArray) {
                val o = e.jsonObject
                val vi = o["vi"]!!.jsonPrimitive.int
                val viewer = o["viewer"]!!.jsonPrimitive.int
                val v = lax.decodeFromJsonElement(MahjongView.serializer(), o["view"]!!)
                val at = "${g.jsonObject["preset"]} ${g.jsonObject["seats"]} v=${v.v} vi=$vi"
                assertEquals(lax.decodeFromJsonElement(MahjongWall.serializer(), o["wall"]!!), MahjongTableKit.wall(v), "wall $at")
                val ev = MahjongTableKit.events(prev[vi], v)
                assertEquals(lax.decodeFromJsonElement(ListSerializer(MahjongTableEvent.serializer()), o["events"]!!), ev, "events $at")
                events += ev.size
                assertEquals(lax.decodeFromJsonElement(ListSerializer(MahjongAnnouncement.serializer().nullable), o["announcements"]!!), ev.map { MahjongPhrases.announcement(it) }, "announcements $at")
                for (p in o["phrases"]!!.jsonArray) {
                    val po = p.jsonObject
                    val sel = (po["selected"] as? JsonPrimitive)?.takeIf { po["selected"] !is JsonNull }?.content
                    assertEquals(lax.decodeFromJsonElement(ListSerializer(MahjongPhrase.serializer()), po["out"]!!), MahjongPhrases.suggested(v, po["seat"]!!.jsonPrimitive.int, sel), "phrases $at")
                }
                val geo = o["geometry"] as? JsonObject
                if (geo != null) {
                    geometries++
                    val got = MahjongGeometry.geometry(v, viewer, geo["show"]!!.jsonPrimitive.boolean)
                    val want = geo["tiles"]!!.jsonArray
                    assertEquals(want.size, got.tiles.size, "tiles $at")
                    want.forEachIndexed { i, t ->
                        val a = t.jsonArray
                        val k = got.tiles[i]
                        assertEquals(a[0].jsonPrimitive.content, k.key, "key $at")
                        assertEquals(a[1].jsonPrimitive.content, k.kind, "kind $at ${k.key}")
                        assertEquals((a[2] as? JsonPrimitive)?.takeIf { a[2] !is JsonNull }?.content, k.tile, "tile $at ${k.key}")
                        assertEquals(a[3].jsonPrimitive.double, r6(k.x), "x $at ${k.key}")
                        assertEquals(a[4].jsonPrimitive.double, r6(k.y), "y $at ${k.key}")
                        assertEquals(a[5].jsonPrimitive.double, r6(k.w), "w $at ${k.key}")
                        assertEquals(a[6].jsonPrimitive.double, r6(k.h), "h $at ${k.key}")
                        assertEquals(a[7].jsonPrimitive.int, k.rot, "rot $at ${k.key}")
                        assertEquals(a[8].jsonPrimitive.int, k.seat, "seat $at ${k.key}")
                        assertEquals(a[9].jsonPrimitive.int, k.layer, "layer $at ${k.key}")
                        assertEquals(a[10].jsonPrimitive.boolean, k.standing, "standing $at ${k.key}")
                        assertEquals(a[11].jsonPrimitive.boolean, k.highlight, "highlight $at ${k.key}")
                    }
                    val labels = geo["labels"]!!.jsonArray
                    assertEquals(labels.size, got.labels.size)
                    labels.forEachIndexed { i, l ->
                        val a = l.jsonArray
                        assertEquals(listOf(a[0].jsonPrimitive.int, a[1].jsonPrimitive.int), listOf(got.labels[i].seat, got.labels[i].side))
                        assertEquals(a[2].jsonPrimitive.double, r6(got.labels[i].disc.x))
                        assertEquals(a[3].jsonPrimitive.double, r6(got.labels[i].disc.y))
                    }
                    fun pt(e: kotlinx.serialization.json.JsonElement?): List<Double>? = (e as? JsonArray)?.map { it.jsonPrimitive.double }
                    assertEquals(pt(geo["front"]), got.front?.let { listOf(r6(it.x), r6(it.y)) }, "front $at")
                    assertEquals(pt(geo["back"]), got.back?.let { listOf(r6(it.x), r6(it.y)) }, "back $at")
                    assertEquals(geo["hand"]!!.jsonArray.map { pt(it) }, got.hand.map { listOf(r6(it.x), r6(it.y)) }, "hand $at")
                    assertEquals(geo["dice"]!!.jsonArray.map { it.jsonPrimitive.double }, listOf(got.diceSize) + got.dice.map { it.toDouble() }, "dice $at")
                }
                prev[vi] = v
                steps++
            }
        }
        assertTrue(steps > 1000, "steps $steps")
        assertTrue(geometries > 100, "geometries $geometries")
        assertTrue(events > 500, "events $events")
    }
}
