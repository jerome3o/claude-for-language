package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A session of a kind this app doesn't play — 🧭 Directions (web only by design) or anything a newer
 * room sends — must parse and be harmless: no crash, nothing playable, the tile can say so.
 */
class CallActivitiesUnknownKindTest {
    private val directions = """
        {"session_id":"s1","spec":{"id":"directions:clocktower","kind":"directions","title":"Directions: Clock Tower Street",
         "title_zh":"问路：钟楼街","level":"beginner","topic":"Directions","summary":"…","role_names":{"a":"Walker","b":"Guide"},
         "tutor_role":"b","city":"clocktower","places":[{"target":"supermarket","start":"west-south","zh":"在超市门口等我","pinyin":"zài chāoshì ménkǒu děng wǒ","en":"Wait"}]},
         "roles":{"a":"student-1","b":"tutor-1"},"host":"tutor-1","names":{"student-1":"Jerome","tutor-1":"Minghui"},
         "round":0,"phase":"play","data":{"spot":0,"lost":2,"round_at":1000,"found_ms":null},"results":[{"round":0,"correct":true,"answer":"1:23","detail":["🆘 ×1"],"by":"student-1"}],
         "started_at":1000,"updated_at":2000,"v":3}
    """.trimIndent()

    @Test fun directionsSessionParsesAndIsWebOnly() {
        val s = assertNotNull(CallActivities.parseSession(Json.parseToJsonElement(directions)))
        assertEquals(ActivityKinds.DIRECTIONS, s.spec.kind)
        assertTrue(s.spec.kind in ActivityKinds.WEB_ONLY)
        assertEquals("🧭", CallActivities.KIND_INFO[s.spec.kind]?.icon)
        assertFalse(s.spec.kind in ActivityKinds.ALL) // never in this app's picker
        // Nothing to play here: no turn, no round actions, no crash.
        assertEquals(emptyList(), CallActivities.turnRoles(s))
        assertFalse(CallActivities.mayAct(s, "student-1", "pick"))
        assertEquals(0, CallActivities.totalRounds(s.spec))
        CallActivities.summary(s)
        CallActivities.roleBadge(s.spec, "a")
    }

    @Test fun aKindFromTheFutureIsHarmlessToo() {
        val s = assertNotNull(CallActivities.parseSession(Json.parseToJsonElement(directions.replace("\"kind\":\"directions\"", "\"kind\":\"hologram\""))))
        assertNull(CallActivities.KIND_INFO[s.spec.kind])
        assertFalse(CallActivities.mayAct(s, "student-1", "arrive"))
        assertNull(CallActivities.reduce(s, ActivityAction.parse(Json.parseToJsonElement("""{"type":"arrive"}""")), "student-1", 5000))
    }
}
