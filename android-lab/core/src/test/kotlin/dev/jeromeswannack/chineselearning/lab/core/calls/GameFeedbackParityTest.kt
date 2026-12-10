package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🎲 GameFeedback reproduces shared/call-activities/gameFeedback.ts (parity/fixtures/game-feedback.ts). */
class GameFeedbackParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "game-feedback.json").readText()).jsonObject
    }
    private val j = CallActivities.json
    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun strs(e: JsonElement?) = e!!.jsonArray.map { it.jsonPrimitive.content }

    @Test fun labelsAndVerdicts() {
        assertEquals(root["labels"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }, GameFeedback.VERDICT_LABEL)
        for (v in root["verdicts"]!!.jsonArray) {
            val o = v.jsonObject
            assertEquals(str(o["out"]), GameFeedback.verdict(str(o["route"]), o["has"]!!.jsonPrimitive.boolean, o["n"]!!.jsonPrimitive.int), "verdict $o")
        }
    }

    @Test fun roundToSend() {
        val sends = root["sends"]!!.jsonArray
        assertTrue(sends.size >= 200)
        var some = 0
        for (c in sends) {
            val o = c.jsonObject
            val spec = CallActivities.find(str(o["spec_id"])!!)!!
            val s = ActivitySession(
                spec = spec,
                results = o["results"]!!.jsonArray.map { j.decodeFromJsonElement(ActivityRoundResult.serializer(), it) },
                english = o["english"]!!.jsonArray.map { j.decodeFromJsonElement(GameEnglishFlag.serializer(), it) },
            )
            val want = o["out"]?.takeIf { it !is JsonNull }?.jsonObject?.let { GameFeedback.ToSend(str(it["heard"])!!, strs(it["english"])) }
            val got = GameFeedback.roundToSend(s, o["round"]!!.jsonPrimitive.int, str(o["me"])!!, strs(o["speech"]))
            assertEquals(want, got, "roundToSend $o")
            if (got != null) some++
        }
        assertTrue(some > 30, "some $some")
    }

    @Test fun summaryAndHeadline() {
        for (c in root["lists"]!!.jsonArray) {
            val o = c.jsonObject
            val items = o["items"]!!.jsonArray.map { j.decodeFromJsonElement(GameFeedback.Item.serializer(), it) }
            val sm = o["summary"]!!.jsonObject
            assertEquals(
                GameFeedback.Summary(sm["total"]!!.jsonPrimitive.int, sm["ready"]!!.jsonPrimitive.int, sm["waiting"]!!.jsonPrimitive.int, sm["good"]!!.jsonPrimitive.int, sm["to_review"]!!.jsonPrimitive.int),
                GameFeedback.summary(items), "summary $o",
            )
            assertEquals(str(o["headline"]), GameFeedback.headline(items), "headline $o")
        }
    }
}
