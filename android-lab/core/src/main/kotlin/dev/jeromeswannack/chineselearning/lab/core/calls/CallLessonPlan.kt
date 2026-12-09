package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/**
 * Port of shared/calls/lessonPlan.ts — 📋 This lesson: a small checklist of things to do in every lesson
 * (🔢 Numbers, 🧭 a directions game, 📞 Book a table by phone).
 *
 * The CallRoom keeps the call's plan (`welcome.lesson_plan`, `lesson_plan` messages) and ticks an item
 * itself when that activity is finished in this call ([afterActivity]: a round played to its end); either
 * person may tick / untick by hand ([reduce], sent with [actionMessage]). The list is DATA
 * ([DEFAULT]). On this app Directions can't be played ([tap] → WEB_ONLY): its row says to start it on the
 * web / the tutor's screen; it still ticks itself when the web plays it.
 *
 * Parity-tested against the TypeScript (parity/fixtures/calls-lesson-plan.ts → CallsLessonPlanParityTest).
 */
object CallLessonPlan {
    sealed interface Start {
        data class Activity(val activityId: String) : Start
        data object Directions : Start
    }

    data class Done(val at: Long, val how: String, val byName: String? = null, val activityId: String? = null)

    data class Item(
        val id: String,
        val emoji: String,
        val title: String,
        val titleZh: String,
        val note: String,
        val activityIds: List<String>,
        val activityPrefix: String?,
        val start: Start,
        val done: Done? = null,
        /** An extra ("If there’s time"): listed below the rest, ticks itself the same, never counted in done / total. */
        val optional: Boolean = false,
    )

    data class Plan(val items: List<Item>, val v: Long)

    sealed interface Action {
        val kind: String
        val id: String

        data class Tick(override val id: String) : Action { override val kind = "tick" }
        data class Untick(override val id: String) : Action { override val kind = "untick" }
    }

    /** What a tap on an item can do on this device. */
    sealed interface Tap {
        data class StartActivity(val activityId: String) : Tap
        data object Directions : Tap
        data object Soon : Tap
        data object WebOnly : Tap
    }

    const val NUMBERS_ID = "numbers"

    val DEFAULT: List<Item> = listOf(
        Item("numbers", "🔢", "Numbers", "数字", "2 minutes", listOf(NUMBERS_ID), "$NUMBERS_ID:", Start.Activity(NUMBERS_ID)),
        Item("directions", "🧭", "A directions game", "问路", "any city", emptyList(), "directions:", Start.Directions),
        Item("booking", "📞", "Book a table by phone", "打电话订位", "the restaurant", listOf("booking-restaurant"), null, Start.Activity("booking-restaurant")),
        Item("errand", "🚕", "A real-life errand", "打滴滴 · 住酒店", "a Didi or the hotel", listOf("errand-didi", "errand-hotel"), null, Start.Activity("errand-didi"), optional = true),
        Item("haggle", "💰", "Haggle at a market", "讨价还价", "the night market", emptyList(), "haggle-", Start.Activity("haggle-night-market"), optional = true),
        Item("bill", "🧾", "Fight to pay the bill", "抢着买单", "strategies in English", listOf("bill-dinner"), null, Start.Activity("bill-dinner"), optional = true),
    )

    const val TITLE = "📋 This lesson"
    const val MENU_LABEL = "📋 This lesson"
    const val INTRO = "Things to do in every lesson. Tap one to start it for both of you — it ticks itself when it’s done."
    const val SOON_LABEL = "coming soon"
    const val WEB_ONLY_LABEL = "on the web — start it from the tutor’s screen"
    const val TICK_LABEL = "✓ Tick"
    const val UNTICK_LABEL = "Untick"
    /** `LESSON_PLAN_EXTRAS_LABEL`: the heading over the optional items. */
    const val EXTRAS_LABEL = "If there’s time"
    const val MAX = 8

    fun make(defs: List<Item> = DEFAULT): Plan = Plan(defs.take(MAX).map { it.copy(done = null) }, 0)

    fun itemMatches(item: Item, activityId: String): Boolean {
        if (activityId.isEmpty()) return false
        if (activityId in item.activityIds) return true
        return !item.activityPrefix.isNullOrEmpty() && activityId.startsWith(item.activityPrefix)
    }

    fun itemFor(plan: Plan?, activityId: String): Item? = plan?.items?.firstOrNull { itemMatches(it, activityId) }

    /** The bit of an activity session the plan reads: the spec id and which results were skipped. */
    data class Session(val specId: String, val skipped: List<Boolean>)

    fun activityFinished(s: Session?): Boolean = s != null && s.skipped.any { !it }

    fun afterActivity(plan: Plan?, session: Session?, now: Long, byName: String? = null): Plan? {
        if (plan == null || session == null || !activityFinished(session)) return null
        val id = session.specId
        val idx = plan.items.indexOfFirst { it.done == null && itemMatches(it, id) }
        if (idx < 0) return null
        val done = Done(now, "auto", byName?.takeIf { it.isNotEmpty() }?.take(80), id.take(64))
        return Plan(plan.items.mapIndexed { i, it -> if (i == idx) it.copy(done = done) else it }, plan.v + 1)
    }

    fun reduce(plan: Plan, action: Action, byName: String, now: Long): Plan? {
        val idx = plan.items.indexOfFirst { it.id == action.id }
        if (idx < 0) return null
        val item = plan.items[idx]
        val next = when (action) {
            is Action.Tick -> {
                if (item.done != null) return null
                val n = byName.trim()
                item.copy(done = Done(now, "manual", n.takeIf { it.isNotEmpty() }?.take(80)))
            }
            is Action.Untick -> {
                if (item.done == null) return null
                item.copy(done = null)
            }
        }
        return Plan(plan.items.mapIndexed { i, it -> if (i == idx) next else it }, plan.v + 1)
    }

    private fun JsonObject.s(k: String, max: Int): String = ((this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: "").trim().take(max)

    fun parseAction(el: JsonElement?): Action? {
        val o = el as? JsonObject ?: return null
        val id = o.s("id", 32)
        if (id.isEmpty()) return null
        return when ((o["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content) {
            "tick" -> Action.Tick(id)
            "untick" -> Action.Untick(id)
            else -> null
        }
    }

    /** A received plan, cleaned (null = none / not a plan) — `sanitizeLessonPlan`. */
    fun parse(el: JsonElement?): Plan? {
        val r = el as? JsonObject ?: return null
        val arr = r["items"] as? JsonArray ?: return null
        val items = ArrayList<Item>()
        for (x in arr.take(MAX)) {
            val o = x as? JsonObject ?: continue
            val id = o.s("id", 32)
            val title = o.s("title", 80)
            if (id.isEmpty() || title.isEmpty() || items.any { it.id == id }) continue
            val ids = (o["activity_ids"] as? JsonArray)?.map { e -> ((e as? JsonPrimitive)?.takeIf { it.isString }?.content ?: "").trim().take(64) }?.filter { it.isNotEmpty() }?.take(8) ?: emptyList()
            val prefix = o.s("activity_prefix", 32)
            val st = o["start"] as? JsonObject
            val stKind = (st?.get("kind") as? JsonPrimitive)?.takeIf { it.isString }?.content
            val start: Start = when {
                st != null && stKind == "directions" -> Start.Directions
                st != null && stKind == "activity" && st.s("activity_id", 64).isNotEmpty() -> Start.Activity(st.s("activity_id", 64))
                else -> null
            } ?: continue
            val d = o["done"] as? JsonObject
            val at = (d?.get("at") as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() }
            val done = if (d != null && at != null) {
                val how = if ((d["how"] as? JsonPrimitive)?.takeIf { it.isString }?.content == "manual") "manual" else "auto"
                Done(at.toLong(), how, d.s("by_name", 80).takeIf { it.isNotEmpty() }, d.s("activity_id", 64).takeIf { it.isNotEmpty() })
            } else null
            val optional = (o["optional"] as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
            items += Item(id, o.s("emoji", 8), title, o.s("title_zh", 40), o.s("note", 60), ids, prefix.takeIf { it.isNotEmpty() }, start, done, optional)
        }
        val vRaw = (r["v"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
        val v = if (vRaw != null && vRaw.isFinite() && vRaw >= 0) Math.floor(vRaw).toLong() else 0L
        return Plan(items, v)
    }

    data class Progress(val done: Int, val total: Int)

    /** `lessonPlanProgress`: the items that aren't optional (an extra never makes a lesson look unfinished). */
    fun progress(plan: Plan?): Progress {
        if (plan == null) return Progress(0, 0)
        val core = plan.items.filter { !it.optional }
        return Progress(core.count { it.done != null }, core.size)
    }

    /** `lessonPlanSections`: the core items, then the extras ("If there’s time"). */
    data class Sections(val core: List<Item>, val extras: List<Item>)

    fun sections(plan: Plan?): Sections {
        val items = plan?.items.orEmpty()
        return Sections(items.filter { !it.optional }, items.filter { it.optional })
    }

    fun chipLabel(plan: Plan?): String? {
        val p = progress(plan)
        return if (p.total == 0) null else "$TITLE ${p.done}/${p.total}"
    }

    fun chipAria(plan: Plan?): String {
        val p = progress(plan)
        return "This lesson: ${p.done} of ${p.total} done"
    }

    fun freshlyDone(before: Plan?, after: Plan?): List<String> {
        if (before == null || after == null) return emptyList()
        val was = before.items.filter { it.done != null }.map { it.id }.toSet()
        return after.items.filter { it.done != null && it.id !in was }.map { it.id }
    }

    fun tap(item: Item, has: (String) -> Boolean, directions: Boolean): Tap = when (val s = item.start) {
        is Start.Directions -> if (directions) Tap.Directions else Tap.WebOnly
        is Start.Activity -> if (has(s.activityId)) Tap.StartActivity(s.activityId) else Tap.Soon
    }

    fun itemCaption(item: Item): String {
        val d = item.done ?: return item.note
        if (d.how == "manual") return d.byName?.let { "✓ Ticked by ${it.split(Regex("\\s+"))[0]}" } ?: "✓ Ticked"
        return "✓ Done in the call"
    }

    fun headline(plan: Plan?): String? {
        val p = progress(plan)
        return if (p.total == 0) null else "This lesson: ${p.done}/${p.total} done"
    }

    /** The client → room message for [action]. */
    fun actionMessage(action: Action): String = buildJsonObject {
        put("type", "lesson_plan")
        put("action", buildJsonObject {
            put("kind", action.kind)
            put("id", action.id)
        })
    }.toString()
}
