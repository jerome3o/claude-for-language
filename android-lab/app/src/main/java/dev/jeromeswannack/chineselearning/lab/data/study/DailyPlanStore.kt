package dev.jeromeswannack.chineselearning.lab.data.study

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.data.Prefs
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.platform.Outbox
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * 🗒️ Today's plan on this phone (core DailyPlan; web services/dailyPlan.ts; docs/DAILY_PLAN.md).
 *
 * - The plan is the account's (`users.daily_plan`): `/api/auth/me` and `/api/sync/changes` carry it, kept in Prefs so it
 *   shows offline. A change is used at once and goes through the Outbox (`PUT /api/profile/daily-plan`); until it has been
 *   sent the server's older plan is ignored.
 * - What was done today is this phone's: every analytics event name is listened to ([event], also with usage sharing off
 *   and offline), the ones a step counts tick it, and a pop-up says so (ui/plan/PlanPopup.kt).
 */
object DailyPlanStore {
    const val OUTBOX_KIND = "daily-plan"
    private const val PATH = "/api/profile/daily-plan"

    /** [setBy] = the tutor who last changed it (null = the learner, or never changed). */
    data class Plan(val steps: List<DailyPlan.Step> = DailyPlan.DEFAULT_STEPS, val setBy: String? = null)

    /** The pop-up showing now; [seq] keys its confetti and its clock. */
    data class Popup(val moment: DailyPlan.Moment, val seq: Int)

    data class State(val plan: Plan = Plan(), val day: DailyPlan.Day = DailyPlan.Day(""), val popup: Popup? = null)

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    private val json = Json { ignoreUnknownKeys = true }
    private val sending = Mutex()
    private var prefs: Prefs? = null
    private var seq = 0
    /** Counts the changes made here: an answer the server worked out before one of them is never used. */
    @Volatile private var changes = 0
    /** Changes not in the Outbox yet. */
    @Volatile private var saving = 0

    /** From Prefs: at start-up, and after the account's data was cleared (nothing of the old account stays). */
    @Synchronized
    fun load(prefs: Prefs) {
        this.prefs = prefs
        val plan = runCatching { prefs.dailyPlan?.let { readPlan(json.parseToJsonElement(it) as JsonObject) } }.getOrNull() ?: Plan()
        val day = runCatching { prefs.dailyPlanDay?.let { json.decodeFromString(DailyPlan.Day.serializer(), it) } }.getOrNull()
        changes++
        _state.value = State(plan, DailyPlan.dayOf(day, StudyDayClock.todayKey()))
    }

    private fun readPlan(o: JsonObject) = Plan(DailyPlan.readSteps(o["steps"]), (o["set_by"] as? JsonPrimitive)?.takeIf { it.isString }?.content)

    private fun body(steps: List<DailyPlan.Step>?): JsonObject = buildJsonObject {
        put("steps", if (steps == null) JsonNull else JsonArray(steps.map { s -> buildJsonObject { put("id", s.id); s.goal?.let { put("goal", it) } } }))
    }

    private fun setPlan(plan: Plan) {
        prefs?.dailyPlan = JsonObject(body(plan.steps) + ("set_by" to JsonPrimitive(plan.setBy))).toString()
        _state.value = _state.value.copy(plan = plan)
    }

    // ---- the plan

    private suspend fun waiting(outbox: Outbox): Boolean = saving > 0 || outbox.all().any { it.kind == OUTBOX_KIND && it.state == Outbox.PENDING }

    /** Before asking the server for the account: whether its plan may be used ([fromServer]); null = a change here still waits. */
    suspend fun ask(outbox: Outbox): Int? = if (waiting(outbox)) null else changes

    /** The server's plan, asked for at [asked] — ignored when this phone had or has a newer one. */
    suspend fun fromServer(outbox: Outbox, asked: Int?, raw: JsonObject?) {
        if (asked == null || raw == null || raw["steps"] !is JsonArray || waiting(outbox)) return
        synchronized(this) {
            if (asked != changes) return
            val plan = readPlan(raw)
            if (plan != _state.value.plan) setPlan(plan)
        }
    }

    /** Settings: [steps] (null = the usual plan) here at once, then the account; offline it goes with the next sync. */
    fun save(app: LabApp, steps: List<DailyPlan.Step>?): Job {
        synchronized(this) {
            changes++
            saving++
            setPlan(Plan(steps ?: DailyPlan.DEFAULT_STEPS))
            unsent = body(steps).toString()
        }
        return app.scope.launch {
            try {
                // One at a time, each with the newest steps: quick taps can't arrive in the wrong order.
                sending.withLock {
                    val body = synchronized(this@DailyPlanStore) { unsent.also { unsent = null } }
                    if (body != null) app.outbox.enqueue(OUTBOX_KIND, "PUT", PATH, body)
                }
            } finally {
                synchronized(this@DailyPlanStore) { saving-- }
            }
            runCatching { if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload() }
        }
    }

    private var unsent: String? = null

    // ---- the day

    /** Today's day: a fresh one when the study day turned over while the app was open. */
    private fun today(): State {
        val s = _state.value
        val key = StudyDayClock.todayKey()
        return if (s.day.day == key) s else s.copy(day = DailyPlan.Day(key), popup = null)
    }

    /** A screen came back: a new study day starts with nothing ticked. */
    @Synchronized
    fun refreshDay() {
        _state.value = today()
    }

    private fun setDay(s: State, day: DailyPlan.Day, popup: Popup?) {
        prefs?.dailyPlanDay = json.encodeToString(DailyPlan.Day.serializer(), day)
        _state.value = s.copy(day = day, popup = popup)
    }

    /** An activity reported something (Analytics.onTracked). */
    fun event(name: String) {
        val moment = synchronized(this) {
            val s = today()
            val (day, moment) = DailyPlan.signal(s.day, s.plan.steps, name)
            if (day === s.day) return
            // No moment = another exercise answered: "Nice, you did 20!" has been read.
            setDay(s, day, moment?.let { Popup(it, ++seq) })
            moment
        } ?: return
        Analytics.track("plan.step_done", mapOf("step" to moment.id, "how" to "auto", "count" to moment.count))
    }

    /** Ticked or unticked by hand. */
    fun tick(id: String, done: Boolean) {
        val count = synchronized(this) {
            val s = today()
            setDay(s, DailyPlan.mark(s.day, id, done), s.popup)
            s.day.counts[id] ?: 0
        }
        Analytics.track("plan.step_done", mapOf("step" to id, "how" to if (done) "tick" else "untick", "count" to count))
    }

    /** The pop-up goes: [action] = next | keep | faded. */
    fun closePopup(action: String) {
        val popup = synchronized(this) {
            val p = _state.value.popup ?: return
            _state.value = _state.value.copy(popup = null)
            p
        }
        Analytics.track("plan.popup", mapOf("step" to popup.moment.id, "action" to action))
    }
}
