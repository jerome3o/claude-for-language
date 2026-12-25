package dev.jeromeswannack.chineselearning.lab.core.party

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🎉 Party reproduces his phone's half of shared/party (parity/fixtures/party.ts) and reads every view the engine makes. */
class PartyParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "party.json").readText()).jsonObject
    }
    private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content
    private fun JsonObject.i(k: String) = this[k]!!.jsonPrimitive.int

    @Test fun constants() {
        assertEquals(root["avatars"]!!.jsonArray.map { it.jsonObject.run { Party.Avatar(s("id"), s("emoji"), s("en"), s("zh"), s("py"), 0xFF000000 or s("color").removePrefix("#").toLong(16)) } }, Party.AVATARS)
        assertEquals(root["reactions"]!!.jsonArray.map { it.jsonPrimitive.content }, Party.REACTIONS)
        assertEquals(root.s("path"), Party.GUEST_PATH)
        assertEquals(root["hints"]!!.jsonArray.map { it.jsonObject.run { PartyScore.Hint(s("kind"), s("emoji"), s("label"), i("cost")) } }, PartyScore.HINTS)
        assertEquals(listOf(root.i("act_ms"), root.i("cue_ms"), root.i("talk_ms")).map(Int::toLong), listOf(PartyScore.ACT_MS, PartyScore.CUE_MS, PartyScore.TALK_MS))
        assertEquals(root["limits"]!!.jsonArray.map { it.jsonPrimitive.int }, listOf(PartyListen.LINE_SOFT_MAX, PartyListen.LINE_HARD_MAX, PartyListen.MAX_LINE_CHARS))
        for (l in root["links"]!!.jsonArray) l.jsonObject.run { assertEquals(s("link"), Party.link(s("origin"), s("token"))) }
    }

    @Test fun pointsAndSeconds() {
        for (p in root["points"]!!.jsonArray) p.jsonObject.run {
            assertEquals(i("points"), PartyScore.remotePoints(this["elapsed"]!!.jsonPrimitive.long, this["hints"]!!.jsonArray.map { it.jsonPrimitive.content }), "$this")
        }
        for (p in root["seconds"]!!.jsonArray) p.jsonObject.run {
            assertEquals(i("left"), PartyScore.secondsLeft(this["deadline"]!!.jsonPrimitive.longOrNull, this["now"]!!.jsonPrimitive.long), "$this")
        }
    }

    @Test fun linesFromTheTranscript() {
        for (c in root["chinese"]!!.jsonArray) c.jsonObject.run { assertEquals(s("out"), PartyListen.chineseOnly(s("text"))) }
        var sent = 0
        for (c in root["listens"]!!.jsonArray) {
            var state = PartyListen.State()
            for (step in c.jsonObject["steps"]!!.jsonArray) {
                val o = step.jsonObject
                if (o["restarted"]!!.jsonPrimitive.boolean) state = PartyListen.State()
                val (next, send) = PartyListen.fold(state, o.s("raw"), o["flush"]!!.jsonPrimitive.boolean, o.i("after"))
                state = next
                assertEquals(o["send"]!!.jsonArray.map { it.jsonObject.run { PartyListen.Line(i("id"), s("text"), this["final"]!!.jsonPrimitive.boolean) } }, send, "$o")
                sent += send.size
            }
        }
        assertTrue(sent > 300, "sent $sent")
        val lines = listOf(PartySubtitle(1, "a"), PartySubtitle(4, "b"))
        assertEquals(listOf(0, 4, 5, 2), listOf(PartyListen.lastLineId(emptyList(), null), PartyListen.lastLineId(lines, null), PartyListen.lastLineId(lines, PartySubtitle(5, "c")), PartyListen.lastLineId(emptyList(), PartySubtitle(2, "d"))))
    }

    /** Nothing the room sends him is lost or misread: decoded and encoded again, every field this phone knows is the same. */
    @Test fun everyViewOfWholeGames() {
        val views = root["views"]!!.jsonArray
        assertTrue(views.size > 150, "views ${views.size}")
        val out = Json { encodeDefaults = true }
        val phases = HashSet<String>()
        for (v in views) {
            val want = v.jsonObject["view"]!!.jsonObject
            val raw = buildJsonObject { put("type", "view"); put("server_time", 5L); put("view", want) }.toString()
            val got = assertIs<Party.ServerMessage.View>(Party.parseServer(raw), v.jsonObject.s("what"))
            assertEquals(5L, got.serverTime)
            phases += got.view.phase
            same(want, out.encodeToJsonElement(PartyView.serializer(), got.view), v.jsonObject.s("what"))
            assertTrue(Party.winnerLine(got.view).isNotEmpty())
        }
        assertEquals(setOf("lobby", "build", "cue", "act", "ready", "talk", "reveal", "end"), phases)
    }

    /** Fields only the family's phones use. */
    private val notHis = setOf("my_vote", "choices", "tried", "locked_until")

    private fun same(want: JsonElement, got: JsonElement?, at: String) {
        when (want) {
            is JsonObject -> {
                val g = assertIs<JsonObject>(got, at)
                for ((k, x) in want) if (k !in notHis) same(x, g[k] ?: fail("$at.$k is not read"), "$at.$k")
            }
            is JsonNull -> assertEquals<JsonElement?>(JsonNull, got, at)
            is JsonPrimitive -> assertEquals(want.content, (got as? JsonPrimitive)?.content, at)
            else -> {
                val g = got!!.jsonArray
                assertEquals(want.jsonArray.size, g.size, at)
                want.jsonArray.forEachIndexed { i, x -> same(x, g[i], "$at[$i]") }
            }
        }
    }

    @Test fun messages() {
        assertEquals("""{"type":"act","a":{"t":"start","game":"subs","level":"easy"}}""", Party.start("subs", "easy"))
        assertEquals("""{"type":"act","a":{"t":"line","id":2,"text":"你好","final":true}}""", Party.line(PartyListen.Line(2, "你好", true)))
        assertEquals("""{"type":"act","a":{"t":"done"}}""", Party.act("done"))
        assertEquals(Party.ServerMessage.React(2, "p1"), Party.parseServer("""{"type":"react","i":2,"from":"p1"}"""))
        assertEquals(Party.ServerMessage.Sub(PartySubtitle(1, "this very", false, false)), Party.parseServer("""{"type":"sub","line":{"id":1,"en":"this very","cheat":false,"final":false}}"""))
        for (x in listOf("nope", "[]", """{"type":"pong","t":1}""", """{"type":"view"}""")) assertNull(Party.parseServer(x))
    }
}
