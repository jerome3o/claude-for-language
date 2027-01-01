package dev.jeromeswannack.chineselearning.lab.data.study

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** 🗒️ Today's plan on the phone (docs/DAILY_PLAN.md): the account's plan, a change made offline, the day's ticks. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class DailyPlanStoreTest {
    private lateinit var app: LabApp
    private val store = DailyPlanStore
    private val steps get() = store.state.value.plan.steps.map { it.id }

    @Before
    fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as MutableStateFlow<Boolean>).value = false
        app.prefs.dailyPlan = null
        app.prefs.dailyPlanDay = null
        store.load(app.prefs)
    }

    private fun plan(vararg ids: String, by: String? = null) =
        Json.parseToJsonElement("""{"steps":[${ids.joinToString { """{"id":"$it"}""" }}],"set_by":${by?.let { "\"$it\"" }}}""") as JsonObject

    @Test
    fun theAccountsPlanIsKeptForOffline() = runBlocking {
        store.fromServer(app.outbox, store.ask(app.outbox), plan("dates", "reader", by = "Ms Li"))
        assertEquals(listOf("dates", "reader"), steps)
        store.load(app.prefs) // the app started again, offline
        assertEquals(listOf("dates", "reader"), steps)
        assertEquals("Ms Li", store.state.value.plan.setBy)
        // An answer without a plan (an older server) changes nothing.
        store.fromServer(app.outbox, store.ask(app.outbox), null)
        assertEquals(listOf("dates", "reader"), steps)
    }

    @Test
    fun aChangeMadeOfflineWaitsAndTheServersOlderPlanDoesNotUndoIt() = runBlocking {
        val asked = store.ask(app.outbox) // a sync already on its way
        store.save(app, listOf(DailyPlan.Step("homework", 30), DailyPlan.Step("dates"))).join()
        store.fromServer(app.outbox, asked, plan("reader"))
        assertEquals(listOf("homework", "dates"), steps)

        val item = app.outbox.all().single { it.kind == DailyPlanStore.OUTBOX_KIND }
        assertEquals("PUT /api/profile/daily-plan", "${item.method} ${item.path}")
        assertEquals("""{"steps":[{"id":"homework","goal":30},{"id":"dates"}]}""", item.bodyJson)
        // Still waiting: the next sync's answer is the old plan too.
        assertNull(store.ask(app.outbox))
        store.fromServer(app.outbox, store.ask(app.outbox), plan("reader"))
        assertEquals(listOf("homework", "dates"), steps)

        // Sent: the server is believed again (a tutor's change).
        app.outbox.discard(item.id)
        store.fromServer(app.outbox, store.ask(app.outbox), plan("reader", by = "Ms Li"))
        assertEquals(listOf("reader"), steps)
    }

    @Test
    fun backToTheUsualPlanSendsNull() = runBlocking {
        store.save(app, null).join()
        assertEquals(DailyPlan.DEFAULT_STEPS, store.state.value.plan.steps)
        assertEquals("""{"steps":null}""", app.outbox.all().last { it.kind == DailyPlanStore.OUTBOX_KIND }.bodyJson)
    }

    @Test
    fun stepsTickWithUsageSharingOffAndOffline() {
        app.prefs.shareUsage = false
        repeat(19) { app.analytics.track("homework_stack.answer", mapOf("result" to "right")) }
        assertNull(store.state.value.popup)
        app.analytics.track("homework_stack.answer", mapOf("result" to "right"))
        assertEquals("Nice, you did 20!", store.state.value.popup?.moment?.text)
        // The next exercise takes the pop-up away.
        app.analytics.track("homework_stack.answer", mapOf("result" to "wrong"))
        assertNull(store.state.value.popup)
        app.analytics.track("geography.round_end")
        assertNotNull(store.state.value.popup)
        // Kept for the day over a restart; the pop-up is not.
        store.load(app.prefs)
        assertEquals(mapOf("homework" to 21, "china_map" to 1), store.state.value.day.counts)
        assertNull(store.state.value.popup)
    }

    @Test
    fun aTickByHandAndANewStudyDay() {
        store.tick("reader", true)
        assertEquals(true, store.state.value.day.marks["reader"])
        // Yesterday's ticks are not today's.
        app.prefs.dailyPlanDay = """{"day":"2020-01-01","counts":{"homework":20},"marks":{"reader":true}}"""
        store.load(app.prefs)
        assertEquals(DailyPlan.Day(dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey()), store.state.value.day)
    }

    @Test
    fun anotherAccountStartsWithNothingOfTheLastOne() = runBlocking {
        store.fromServer(app.outbox, store.ask(app.outbox), plan("dates"))
        store.tick("dates", true)
        app.prefs.clearAccount()
        assertEquals(DailyPlan.DEFAULT_STEPS, store.state.value.plan.steps)
        assertEquals(emptyMap(), store.state.value.day.marks)
        assertNull(app.prefs.dailyPlan)
    }
}
