package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.calls.CallLessonPlan.Action
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** Calls: CallLessonPlan reproduces shared/calls/lessonPlan.ts exactly (parity/fixtures/calls-lesson-plan.ts). */
class CallsLessonPlanParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "calls-lesson-plan.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content

    /** The plan as the TypeScript writes it (optional keys left out when absent), to compare structurally. */
    private fun json(p: CallLessonPlan.Plan?): JsonElement = if (p == null) JsonNull else buildJsonObject {
        put("items", buildJsonArray {
            for (i in p.items) add(buildJsonObject {
                put("id", i.id)
                put("emoji", i.emoji)
                put("title", i.title)
                put("title_zh", i.titleZh)
                put("note", i.note)
                put("activity_ids", buildJsonArray { i.activityIds.forEach { add(JsonPrimitive(it)) } })
                i.activityPrefix?.let { put("activity_prefix", it) }
                if (i.optional) put("optional", true)
                put("start", when (val s = i.start) {
                    is CallLessonPlan.Start.Directions -> buildJsonObject { put("kind", "directions") }
                    is CallLessonPlan.Start.Activity -> buildJsonObject { put("kind", "activity"); put("activity_id", s.activityId) }
                })
                put("done", i.done?.let { d ->
                    buildJsonObject {
                        put("at", d.at)
                        put("how", d.how)
                        d.byName?.let { put("by_name", it) }
                        d.activityId?.let { put("activity_id", it) }
                    }
                } ?: JsonNull)
            })
        })
        put("v", p.v)
    }

    private fun tapJson(t: CallLessonPlan.Tap): JsonElement = when (t) {
        is CallLessonPlan.Tap.StartActivity -> buildJsonObject { put("kind", "start"); put("activity_id", t.activityId) }
        CallLessonPlan.Tap.Directions -> buildJsonObject { put("kind", "directions") }
        CallLessonPlan.Tap.Soon -> buildJsonObject { put("kind", "soon") }
        CallLessonPlan.Tap.WebOnly -> buildJsonObject { put("kind", "web_only") }
    }

    @Test fun constantsAndDefault() {
        val c = root["constants"]!!.jsonObject
        assertEquals(str(c["LESSON_PLAN_TITLE"]), CallLessonPlan.TITLE)
        assertEquals(str(c["LESSON_PLAN_MENU_LABEL"]), CallLessonPlan.MENU_LABEL)
        assertEquals(str(c["LESSON_PLAN_INTRO"]), CallLessonPlan.INTRO)
        assertEquals(str(c["LESSON_PLAN_SOON_LABEL"]), CallLessonPlan.SOON_LABEL)
        assertEquals(str(c["LESSON_PLAN_WEB_ONLY_LABEL"]), CallLessonPlan.WEB_ONLY_LABEL)
        assertEquals(str(c["LESSON_PLAN_TICK_LABEL"]), CallLessonPlan.TICK_LABEL)
        assertEquals(str(c["LESSON_PLAN_UNTICK_LABEL"]), CallLessonPlan.UNTICK_LABEL)
        assertEquals(c["LESSON_PLAN_MAX"]!!.jsonPrimitive.int, CallLessonPlan.MAX)
        assertEquals(str(c["LESSON_PLAN_EXTRAS_LABEL"]), CallLessonPlan.EXTRAS_LABEL)
        val sec = root["sections"]!!.jsonObject
        assertEquals(sec["core"]!!.jsonArray.map { it.jsonPrimitive.content }, CallLessonPlan.sections(CallLessonPlan.make()).core.map { it.id })
        assertEquals(sec["extras"]!!.jsonArray.map { it.jsonPrimitive.content }, CallLessonPlan.sections(CallLessonPlan.make()).extras.map { it.id })
        assertEquals(root["default"], json(CallLessonPlan.make()))
        assertEquals(root["default_ids"]!!.jsonArray.map { it.jsonPrimitive.content }, CallLessonPlan.DEFAULT.map { it.id })
        val plain = CallLessonPlan.make()
        for (e in root["item_for"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(str(o["item"]), CallLessonPlan.itemFor(plain, str(o["id"])!!)?.id, "$o")
        }
    }

    @Test fun runs() {
        var checked = 0
        for (run in root["runs"]!!.jsonArray) {
            var plan = CallLessonPlan.make()
            for (s in run.jsonObject["steps"]!!.jsonArray) {
                val o = s.jsonObject
                val before = plan
                val now = o["now"]!!.jsonPrimitive.long
                val next = when (str(o["op"])) {
                    "reduce" -> {
                        val a = o["action"]!!.jsonObject
                        val id = str(a["id"])!!
                        val action = if (str(a["kind"]) == "tick") Action.Tick(id) else Action.Untick(id)
                        CallLessonPlan.reduce(plan, action, str(o["by"])!!, now)
                    }
                    "after" -> {
                        val session = CallLessonPlan.Session(str(o["spec_id"])!!, o["skipped"]!!.jsonArray.map { it.jsonPrimitive.boolean })
                        assertEquals(o["finished"]!!.jsonPrimitive.boolean, CallLessonPlan.activityFinished(session))
                        CallLessonPlan.afterActivity(plan, session, now, str(o["by"]))
                    }
                    else -> fail("unknown op $o")
                }
                assertEquals(o["next"], json(next), "step $o")
                if (next != null) plan = next
                assertEquals(o["plan"], json(plan))
                val p = o["progress"]!!.jsonObject
                assertEquals(CallLessonPlan.Progress(p["done"]!!.jsonPrimitive.int, p["total"]!!.jsonPrimitive.int), CallLessonPlan.progress(plan))
                assertEquals(str(o["chip"]), CallLessonPlan.chipLabel(plan))
                assertEquals(str(o["aria"]), CallLessonPlan.chipAria(plan))
                assertEquals(str(o["headline"]), CallLessonPlan.headline(plan))
                assertEquals(o["fresh"]!!.jsonArray.map { it.jsonPrimitive.content }, CallLessonPlan.freshlyDone(before, plan))
                assertEquals(o["captions"]!!.jsonArray.map { it.jsonPrimitive.content }, plan.items.map { CallLessonPlan.itemCaption(it) })
                checked++
            }
        }
        assertTrue(checked > 400)
    }

    @Test fun storedAndActions() {
        for (e in root["stored"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["plan"], json(CallLessonPlan.parse(o["raw"])), "$o")
        }
        for (e in root["actions"]!!.jsonArray) {
            val o = e.jsonObject
            val want = o["action"] as? JsonObject
            val got = CallLessonPlan.parseAction(o["raw"])
            if (want == null) assertEquals(null, got, "$o") else {
                assertEquals(str(want["kind"]), got?.kind, "$o")
                assertEquals(str(want["id"]), got?.id, "$o")
            }
        }
        // The message this app sends.
        assertEquals("""{"type":"lesson_plan","action":{"kind":"tick","id":"numbers"}}""", CallLessonPlan.actionMessage(Action.Tick("numbers")))
    }

    @Test fun taps() {
        val items = CallLessonPlan.make().items.associateBy { it.id }
        for (e in root["taps"]!!.jsonArray) {
            val o = e.jsonObject
            val has = (o["has"] as JsonArray).map { it.jsonPrimitive.content }
            val t = CallLessonPlan.tap(items[str(o["item"])]!!, { it in has }, o["directions"]!!.jsonPrimitive.boolean)
            assertEquals(o["tap"], tapJson(t), "$o")
        }
    }
}
