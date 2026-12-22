package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoHint
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * 🗺️ China map in a call — the security review's fixes, mirrored (shared/call-activities/geography.test.ts "secrecy"):
 * a fact clue is keyed by its place in the picker (`fact:0`…), never its topic + number (`food2` is only 四川's); the
 * namer's view hides the highlight in every phase until the round has ended.
 */
class GeographyCallSecrecyTest {
    private val t = "tutor-1"
    private val s = "student-1"

    private fun start(): ActivitySession = CallActivities.start(
        GeographyCall.SPEC, CallActivities.StartOptions("sess-geo", s, t, listOf(t, s), mapOf(t to "Minghui", s to "Jerome"), 1),
    )
    private fun ActivitySession.by(actor: String, a: ActivityAction) = CallActivities.reduce(this, a, actor, updatedAt + 1) ?: error("refused $a by $actor")

    @Test fun factCluesAreKeyedByPosition() {
        val topics = GeographyFacts.TOPIC_LABEL.keys
        var n = 0
        fun check(id: String, kind: String, scope: String) {
            val round = Geography.start(kind, scope, 1).let { it.copy(hint = GeoHint(id, 0), hinted = listOf(id)) }
            val opts = GeographyCall.clueOptions(GeoCallData(mode = kind, scope = scope, round = round, startedAt = 1))
            val facts = opts.filter { it.kind == "fact" }
            assertEquals(facts.indices.map { "fact:$it" }, facts.map { it.key }, id)
            for (o in opts) {
                assertFalse(o.key.contains(id.substringAfterLast('.')), "${o.key} names $id")
                assertFalse(topics.any { tp -> o.key != tp && o.key.contains(tp) }, "${o.key} names a topic")
            }
            n += facts.size
        }
        for (r in ChinaMapData.map.regions) check(r.id, "provinces", "china")
        for (scope in listOf("sichuan", "guangdong", "shaanxi", "xinjiang")) for (c in ChinaMapData.map.regions.first { it.id == scope }.cities) check(c.id, "cities", scope)
        assertTrue(n > 50)
    }

    @Test fun theNamersViewHidesTheHighlightInEveryPhaseUntilTheRoundEnds() {
        val played = start().by(s, ActivityAction.GeoPick("provinces", "china")).by(s, ActivityAction.GeoAnswer("北京上海"))
            .by(t, ActivityAction.GeoHintAct(id = "zhejiang")).by(t, ActivityAction.GeoClueAct("neighbours"))
        val zhejiang = ChinaMapData.map.regions.first { it.id == "zhejiang" }
        for (phase in listOf(ActivityPhases.READY, ActivityPhases.PLAY, ActivityPhases.REVEAL, ActivityPhases.DONE)) {
            val odd = played.copy(phase = phase)
            val v = GeographyCall.viewFor(odd, s).data.geo!!
            assertNull(v.round!!.hint, phase)
            assertEquals(zhejiang.path, v.spot?.path, phase)
            assertEquals(listOf("shanghai"), v.clues[0].ids, phase)
            assertEquals(zhejiang.neighbours.size - 1, v.clues[0].spots?.size, phase)
            assertSame(odd, GeographyCall.viewFor(odd, t))
            val over = odd.copy(data = odd.data.copy(geo = odd.data.geo!!.copy(round = odd.data.geo!!.round!!.copy(endedAt = 9))))
            assertSame(over, GeographyCall.viewFor(over, s))
        }
    }

    @Test fun aNationalDotsRoundGivesTheNamerAPointNeverAnOutlineOrAName() {
        val played = start().by(s, ActivityAction.GeoPick("national", "major")).by(s, ActivityAction.GeoAnswer("上海 深圳"))
            .by(t, ActivityAction.GeoHintAct(id = "chongqing")).by(t, ActivityAction.GeoClueAct("char"))
        assertFalse(GeographyCall.clueOptions(played.data.geo).any { it.key == "neighbours" })
        val v = GeographyCall.viewFor(played, s).data.geo!!
        assertNull(v.round!!.hint)
        assertEquals(emptyList(), v.round!!.hinted)
        val yuzhong = ChinaMapData.map.regions.first { it.id == "chongqing" }.cities.first { it.id == "chongqing.yuzhong" }
        assertNull(v.spot?.path)
        assertEquals(yuzhong.x, v.spot?.x)
        assertEquals(yuzhong.y, v.spot?.y)
        val chengdu = played.by(t, ActivityAction.GeoHintAct(id = "sichuan.chengdu"))
        val c = GeographyCall.viewFor(chengdu, s).data.geo!!
        assertNull(c.round!!.hint)
        assertNull(c.spot?.path)
        assertEquals(listOf("shanghai", "guangdong.shenzhen"), c.round!!.named)
    }
}
