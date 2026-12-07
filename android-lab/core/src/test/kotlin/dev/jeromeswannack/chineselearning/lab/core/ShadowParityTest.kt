package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.shadow.Shadow
import kotlinx.serialization.json.Json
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
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🗣 Shadow reproduces shared/shadow exactly (parity/fixtures/shadow.ts). */
class ShadowParityTest {
    private val f: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "shadow.json").readText()).jsonObject
    }

    private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content
    private fun JsonObject.i(k: String) = this[k]!!.jsonPrimitive.int
    private fun JsonObject.b(k: String) = this[k]!!.jsonPrimitive.boolean
    private fun JsonObject.l(k: String) = this[k]!!.jsonPrimitive.long
    private fun arr(k: String) = f[k]!!.jsonArray.map { it.jsonObject }

    @Test
    fun takesAndScores() {
        val takes = arr("takes")
        assertTrue(takes.size >= 10)
        for (c in takes) {
            val out = c["out"]!!.jsonObject
            val t = Shadow.take(c.s("said"), c.s("target"))
            assertEquals(out.s("said"), t.said, "said $c")
            assertEquals(out.s("state"), t.state, "state $c")
            assertEquals(out.b("accepted"), t.accepted, "accepted $c")
            assertEquals(out.i("score"), t.score, "score $c")
        }
        for (c in arr("scores")) assertEquals(c.i("score"), Shadow.score(c.s("target"), c.s("said"), c.b("accepted")), "score $c")
        for (c in arr("goods")) assertEquals(c.b("good"), Shadow.good(c.b("accepted"), c.i("score")), "good $c")
        for (c in arr("scoreLines")) assertEquals(c.s("line"), Shadow.scoreLine(c.i("score"), c.b("accepted")), "line $c")
        assertEquals(f["goodScore"]!!.jsonPrimitive.int, Shadow.GOOD_SCORE)
        for (c in arr("buckets")) assertEquals(c.i("out"), Shadow.scoreBucket(c.i("score")), "bucket $c")
        for (c in arr("han")) assertEquals(c.i("out"), Shadow.hanCount(c.s("text")), "han $c")
    }

    @Test
    fun recordsAndSummaries() {
        var r: Shadow.LineResult? = null
        for (c in arr("records")) {
            r = Shadow.record(r, c.b("accepted"), c.i("score"))
            val o = c["out"]!!.jsonObject
            assertEquals(Shadow.LineResult(o.i("latest"), o.i("best"), o.i("tries"), o.b("good")), r, "record $c")
        }
        for (c in arr("summaries")) {
            val set = c["set"]!!.jsonArray.map { it.jsonObject }.map { Shadow.LineResult(it.i("latest"), it.i("best"), it.i("tries"), it.b("good")) }
            val o = c["out"]!!.jsonObject
            val s = Shadow.summary(set)
            assertEquals(Shadow.Summary(o.i("tried"), o.i("average"), o.i("good"), o.i("takes")), s, "summary $c")
            assertEquals(c.s("line"), Shadow.summaryLine(s), "line $c")
        }
    }

    @Test
    fun handsFreeStop() {
        for (c in arr("limits")) assertEquals(c.l("out"), Shadow.takeLimitMs(c.l("lineMs")), "limit $c")
        val stops = arr("stops")
        assertTrue(stops.size > 100)
        for (c in stops) {
            assertEquals(c.b("out"), Shadow.shouldStop(c.l("elapsedMs"), c.l("quietMs"), c.s("heard"), c.s("target"), c.l("lineMs")), "stop $c")
        }
    }

    @Test
    fun loopRulesAndWords() {
        for (c in arr("afters")) assertEquals(c.s("out"), Shadow.afterTake(c.i("i"), c.i("count"), c.b("good"), c.b("auto")), "after $c")
        for (c in arr("texts")) assertEquals(c.b("out"), Shadow.textShown(c.b("listenFirst"), c.b("attempted")), "text $c")
        for (c in arr("platforms")) assertEquals(c.b("out"), Shadow.handsFreeDefault(c.s("platform")), "platform $c")
        for (c in arr("prompts")) assertEquals(c.s("out"), Shadow.prompt(c.s("phase"), c.b("handsFree")), "prompt $c")
        val copy = f["copy"]!!.jsonObject
        assertEquals(copy.s("label"), Shadow.Copy.LABEL)
        assertEquals(copy.s("chip"), Shadow.Copy.CHIP)
        assertEquals(copy.s("hint"), Shadow.Copy.HINT)
        assertEquals(copy.s("hearAgain"), Shadow.Copy.HEAR_AGAIN)
        assertEquals(copy.s("tryAgain"), Shadow.Copy.TRY_AGAIN)
        assertEquals(copy.s("next"), Shadow.Copy.NEXT)
        assertEquals(copy.s("say"), Shadow.Copy.SAY)
        assertEquals(copy.s("stop"), Shadow.Copy.STOP)
        assertEquals(copy.s("done"), Shadow.Copy.DONE)
        assertEquals(copy.s("handsFree"), Shadow.Copy.HANDS_FREE)
        assertEquals(copy.s("autoAdvance"), Shadow.Copy.AUTO_ADVANCE)
        assertEquals(copy.s("listenFirst"), Shadow.Copy.LISTEN_FIRST)
        assertEquals(copy.s("end"), Shadow.Copy.END)
    }
}
