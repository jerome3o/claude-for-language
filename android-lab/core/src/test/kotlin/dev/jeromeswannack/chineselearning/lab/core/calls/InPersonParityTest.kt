package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.fail

/** 🤝 InPerson reproduces shared/in-person/index.ts (parity/fixtures/in-person.ts). */
class InPersonParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "in-person.json").readText()).jsonObject
    }

    @Test fun constants() {
        assertEquals(root["host"]!!.jsonPrimitive.content, InPerson.HOST)
        assertEquals(root["guest"]!!.jsonPrimitive.content, InPerson.GUEST)
        assertEquals(root["path"]!!.jsonPrimitive.content, InPerson.GUEST_PATH)
        assertEquals(root["someone"]!!.jsonPrimitive.content, InPerson.SOMEONE)
        assertEquals(root["caveat"]!!.jsonPrimitive.content, InPerson.ENGLISH_CAVEAT)
    }

    @Test fun roundToSend() {
        val j = CallActivities.json
        val sends = root["sends"]!!.jsonArray
        var some = 0
        for (c in sends) {
            val o = c.jsonObject
            val s = ActivitySession(
                spec = CallActivities.find(o["spec_id"]!!.jsonPrimitive.content)!!,
                results = o["results"]!!.jsonArray.map { j.decodeFromJsonElement(ActivityRoundResult.serializer(), it) },
                english = o["english"]!!.jsonArray.map { j.decodeFromJsonElement(GameEnglishFlag.serializer(), it) },
            )
            val want = o["out"]?.takeIf { it !is kotlinx.serialization.json.JsonNull }?.jsonObject?.let { w ->
                GameFeedback.ToSend(w["heard"]!!.jsonPrimitive.content, w["english"]!!.jsonArray.map { it.jsonPrimitive.content })
            }
            val got = InPerson.roundToSend(s, o["round"]!!.jsonPrimitive.content.toInt(), o["speech"]!!.jsonArray.map { it.jsonPrimitive.content })
            assertEquals(want, got, "roundToSend $o")
            if (got != null) some++
        }
        kotlin.test.assertTrue(some > 20, "some $some")
    }

    @Test fun guestLinks() {
        for (c in root["links"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["link"]!!.jsonPrimitive.content, InPerson.guestLink(o["origin"]!!.jsonPrimitive.content, o["token"]!!.jsonPrimitive.content))
        }
    }

    @Test fun lobbyLines() {
        val cases = root["lobbies"]!!.jsonArray
        assertEquals(48, cases.size)
        for (c in cases) {
            val o = c.jsonObject
            val lobby = InPerson.parseLobby(o["lobby"])
            assertEquals(o["line"]!!.jsonPrimitive.content, InPerson.lobbyLine(lobby, o["record"]!!.jsonPrimitive.boolean), "$lobby")
        }
    }

    @Test fun parsesTheRoom() {
        val w = InPerson.parseServer("""{"type":"welcome","side":"host","server_time":5,"game":{"activity_id":"describe-food-1","title":"T","title_zh":null,"emoji":"🎯","summary":"S","guest_role":"Guesser","host_name":"J","record":true,"chinese_only":true,"transcribed":true},"lobby":{"status":"waiting","guest_here":true,"guest_ready":false,"guest_name":"Li","knocks":1,"host_here":true},"session":null}""")
        assertIs<InPerson.ServerMessage.Welcome>(w)
        assertEquals("Guesser", w.game?.guestRole)
        assertEquals(true, w.game?.chineseOnly)
        assertEquals(true, w.game?.transcribed)
        assertEquals(1, w.lobby.knocks)
        assertNull(w.session)
        assertEquals(InPerson.ServerMessage.Refused("taken"), InPerson.parseServer("""{"type":"refused","reason":"taken"}"""))
        assertNull(InPerson.parseServer("not json"))
        assertNull(InPerson.parseServer("""{"type":"pose","p":[1,2,3,4,5]}"""))
        assertEquals("""{"type":"action","session_id":"s1","action":{"type":"next"}}""", InPerson.action("s1", ActivityAction.Next))
    }
}
