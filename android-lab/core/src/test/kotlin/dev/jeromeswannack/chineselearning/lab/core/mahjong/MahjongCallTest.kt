package dev.jeromeswannack.chineselearning.lab.core.mahjong

import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.CallProtocol
import dev.jeromeswannack.chineselearning.lab.core.calls.ServerMessage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** 🀄 The Lab's side of mahjong in a call: the room's `mahjong` message parses, ops are well formed, views hide hands. */
class MahjongCallTest {
    private val json = Json { encodeDefaults = true; explicitNulls = false }

    private fun game(seats: Int = 4) = MahjongEngine.newGame("g", "seed-call", MahjongRulesKit.fix(MahjongRulesKit.preset("northeast"), seats), seats)!!

    @Test fun serverViewParses() {
        val g = game()
        val view = MahjongViews.viewFor(g, listOf(0, 2))
        val msg = """{"type":"mahjong","session_id":"s1","view":${json.encodeToString(MahjongView.serializer(), view)}}"""
        val parsed = CallProtocol.parseServer(msg) as ServerMessage.Mahjong
        assertEquals("s1", parsed.sessionId)
        assertEquals(view, parsed.view)
        assertNull((CallProtocol.parseServer("""{"type":"mahjong","session_id":"s1","view":null}""") as ServerMessage.Mahjong).view)
        assertNull(CallProtocol.parseServer("""{"type":"mahjong","view":null}"""))
    }

    @Test fun viewsHideOtherHands() {
        val g = game()
        val v = MahjongViews.viewFor(g, listOf(1, 3))
        assertEquals(listOf(1, 3), v.me)
        assertEquals(g.seat[1].hand, v.seat[1].hand)
        assertNull(v.seat[0].hand)
        assertNull(v.seat[2].hand)
        assertNull(v.seat[0].drawn)
        assertTrue(json.encodeToString(MahjongView.serializer(), v).let { !it.contains("seed-call") && !it.contains("\"wall\"") })
    }

    @Test fun opsAndSeats() {
        assertEquals(listOf(0, 2), MahjongCall.seatsForRoles(listOf("a"), 4))
        assertEquals(listOf(1), MahjongCall.seatsForRoles(listOf("b"), 2))
        assertEquals(listOf(0, 1, 2, 3), MahjongCall.seatsForRoles(listOf("a", "b"), 4))
        val out = CallProtocol.mahjong("s1", MahjongCall.actOp(2, MahjongAction("discard", tile = "m3"), "g1", 2, 17))
        val o = Json.parseToJsonElement(out).jsonObject
        assertEquals("mahjong", o["type"]!!.jsonPrimitive.content)
        val op = o["op"]!!.jsonObject
        assertEquals("act", op["op"]!!.jsonPrimitive.content)
        assertEquals(2, op["seat"]!!.jsonPrimitive.int)
        assertEquals(MahjongAction("discard", tile = "m3"), MahjongEngine.parseAction(op["action"]))
        // The view the move was made on: the room refuses it once the game has moved past it.
        assertEquals("g1", op["game_id"]!!.jsonPrimitive.content)
        assertEquals(2, op["hand"]!!.jsonPrimitive.int)
        assertEquals(17, op["v"]!!.jsonPrimitive.int)
        val nh = MahjongCall.nextHandOp("g1", 2)
        assertEquals("next_hand", nh["op"]!!.jsonPrimitive.content)
        assertEquals("g1", nh["game_id"]!!.jsonPrimitive.content)
        val cfg = MahjongCall.configOp(4, MahjongRulesKit.preset("sichuan"))
        assertEquals(MahjongRulesKit.preset("sichuan"), MahjongRulesKit.normalize(cfg["rules"], 4))
    }

    @Test fun sessionWithPublicSideParses() {
        val raw = """{"session_id":"s1","spec":{"id":"mahjong","kind":"mahjong","title":"Mahjong","title_zh":"麻将","level":"elementary","topic":"Games","summary":"x","role_names":{"a":"Player A","b":"Player B"},"tutor_role":"b"},
            "phase":"play","round":0,"roles":{"a":"u1","b":"u2"},"host":"u2","names":{},"results":[],"v":3,"updated_at":1,
            "data":{"mahjong":{"status":"playing","seats":4,"rules":{"preset":"harbin"},"game_id":"g1","hands":2,"scores":[4,-2,0,-2],"log":["Hand 1","Hand 2"]}}}"""
        val s = assertNotNull(CallActivities.parseSession(Json.parseToJsonElement(raw)))
        assertEquals(ActivityKinds.MAHJONG, s.spec.kind)
        val pub = assertNotNull(s.data.mahjong)
        assertEquals("playing", pub.status)
        assertEquals(4, pub.seats)
        assertEquals("harbin", pub.rules.preset)
        assertEquals(listOf(4, -2, 0, -2), pub.scores)
        assertEquals("🀄", CallActivities.KIND_INFO[ActivityKinds.MAHJONG]?.icon)
    }
}
