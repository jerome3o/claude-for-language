package dev.jeromeswannack.chineselearning.lab.data

import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The freeze watchdog's rules (FreezeRules.kt): what counts as frozen, the stack samples, the exit summary, user closes. */
class FreezeRulesTest {
    @Test
    fun aMainThreadThatRunsNothingIsBlockedAHeldFrameOnlyCountsOnALitScreenInFront() {
        assertEquals(FreezeRules.Stall.NONE, FreezeRules.classify(0, 0, foreground = true, interactive = true))
        assertEquals(FreezeRules.Stall.NONE, FreezeRules.classify(1_999, 1_999, foreground = true, interactive = true))
        assertEquals(FreezeRules.Stall.MAIN_BLOCKED, FreezeRules.classify(2_000, 2_000, foreground = true, interactive = true))
        // Blocked is blocked wherever the app is (an ANR in the background is still ours).
        assertEquals(FreezeRules.Stall.MAIN_BLOCKED, FreezeRules.classify(5_000, 5_000, foreground = false, interactive = false))
        // The Dec 2026 false freeze: the async ping answers, an ordinary one waits behind a frame the screen-off display never draws.
        assertEquals(FreezeRules.Stall.NONE, FreezeRules.classify(0, 60_000, foreground = true, interactive = false))
        assertEquals(FreezeRules.Stall.NONE, FreezeRules.classify(0, 60_000, foreground = false, interactive = true))
        assertEquals(FreezeRules.Stall.NONE, FreezeRules.classify(0, 4_999, foreground = true, interactive = true))
        assertEquals(FreezeRules.Stall.UI_HELD, FreezeRules.classify(0, 5_000, foreground = true, interactive = true))
    }

    @Test
    fun aWatchdogThatOversleptWasPausedNotFrozen() {
        assertFalse(FreezeRules.watchdogWasPaused(FreezeRules.TICK_MS))
        assertFalse(FreezeRules.watchdogWasPaused(FreezeRules.TICK_MS + 900))
        assertTrue(FreezeRules.watchdogWasPaused(FreezeRules.TICK_MS + 1_001))
        assertTrue(FreezeRules.watchdogWasPaused(4 * 60 * 60_000L))
        // Behind, it looks once a second: judged against that tick.
        assertFalse(FreezeRules.watchdogWasPaused(1_900, FreezeRules.BACKGROUND_TICK_MS))
        assertTrue(FreezeRules.watchdogWasPaused(2_100, FreezeRules.BACKGROUND_TICK_MS))
    }

    @Test
    fun samplesListTheStackItWasStuckInMostOftenFirst() {
        val s = FreezeRules.Samples(maxDistinct = 2)
        val sqlite = listOf("android.database.sqlite.SQLiteConnection.nativeExecute(Native Method)", "a.Dao.load(Dao.kt:3)")
        val json = listOf("kotlinx.serialization.json.Json.decodeFromString(Json.kt:1)", "a.Vm.init(Vm.kt:9)")
        s.add(json)
        repeat(3) { s.add(sqlite) }
        s.add(listOf("x.Third(T.kt:1)")) // a third distinct stack: counted, not listed
        s.add(emptyList()) // no stack: ignored
        assertEquals(5, s.total)
        val text = s.render()
        assertTrue(text.startsWith("[3× of 5]\n    at android.database.sqlite.SQLiteConnection.nativeExecute"), text)
        assertTrue(text.indexOf("[1× of 5]") > text.indexOf("a.Dao.load"), text)
        assertTrue(text.contains("(+1 samples of other stacks)"), text)
    }

    @Test
    fun theSummaryRoundTripsWithinAndroids128Bytes() {
        val s = FreezeRules.Summary(route = "/homework-stack", foreground = true, leftAt = 1_797_210_000, stall = "m", stallSince = 1_797_210_100, stallEndedAt = 1_797_200_000)
        val bytes = FreezeRules.encode(s)
        assertTrue(bytes.size <= FreezeRules.SUMMARY_MAX_BYTES)
        assertEquals(s, FreezeRules.decode(bytes))
        // A long route is cut, never the numbers; odd characters are dropped.
        val long = FreezeRules.Summary(route = "/" + "x".repeat(300) + "|中")
        val back = FreezeRules.decode(FreezeRules.encode(long))!!
        assertEquals(FreezeRules.SUMMARY_MAX_BYTES, FreezeRules.encode(long).size)
        assertTrue(back.route.startsWith("/xxx") && !back.route.contains('|'))
        assertNull(FreezeRules.decode(null))
        assertNull(FreezeRules.decode(ByteArray(0)))
        assertNull(FreezeRules.decode("something else".toByteArray()))
    }

    @Test
    fun aSwipeAwayIsReportedOnlyWhenTheAppWasFrozenOrClosedStraightAfterLeaving() {
        val exitMs = 1_800_000_000_000L
        val exit = exitMs / 1000
        val swipe = 13 // REASON_OTHER, "remove task"
        // Not a user close: never through this rule.
        assertNull(FreezeRules.userCloseReason(3, "low memory", exitMs, FreezeRules.Summary(stall = "m")))
        assertNull(FreezeRules.userCloseReason(13, "isolated not needed", exitMs, FreezeRules.Summary(stall = "m")))
        // Nothing known about the process: nothing to say.
        assertNull(FreezeRules.userCloseReason(swipe, "remove task", exitMs, null))
        // Frozen when killed.
        assertEquals("user_closed_frozen", FreezeRules.userCloseReason(swipe, "remove task", exitMs, FreezeRules.Summary(stall = "m", stallSince = exit - 12)))
        assertEquals("user_closed_frozen", FreezeRules.userCloseReason(swipe, "remove task", exitMs, FreezeRules.Summary(stall = "u")))
        assertEquals("user_closed_frozen", FreezeRules.userCloseReason(10, "stop app", exitMs, FreezeRules.Summary(foreground = true)))
        assertEquals("user_closed_frozen", FreezeRules.userCloseReason(swipe, "remove task", exitMs, FreezeRules.Summary(stallEndedAt = exit - 90, leftAt = exit - 600)))
        // Closed straight after leaving the screen.
        assertEquals("user_closed", FreezeRules.userCloseReason(swipe, "remove task", exitMs, FreezeRules.Summary(leftAt = exit - 20)))
        assertEquals("user_closed", FreezeRules.userCloseReason(11, null, exitMs, FreezeRules.Summary(leftAt = exit - 60)))
        // An ordinary close: left long ago, no freeze lately.
        assertNull(FreezeRules.userCloseReason(swipe, "remove task", exitMs, FreezeRules.Summary(leftAt = exit - 61, stallEndedAt = exit - 3_600)))
        assertNull(FreezeRules.userCloseReason(swipe, "remove task", exitMs, FreezeRules.Summary()))
    }

    @Test
    fun theCloseIsDescribedWithTheScreenStateAndTiming() {
        val exitMs = 1_800_000_000_000L
        val exit = exitMs / 1000
        assertEquals(
            "remove task · main thread blocked for 14 s when closed",
            FreezeRules.describeClose("remove task", exitMs, FreezeRules.Summary(route = "/study", foreground = true, stall = "m", stallSince = exit - 14)),
        )
        assertEquals(
            "remove task · last freeze ended 30 s before · left the screen 5 s before",
            FreezeRules.describeClose("remove task", exitMs, FreezeRules.Summary(leftAt = exit - 5, stallEndedAt = exit - 30)),
        )
        assertEquals("still on screen when closed (its pause never ran)", FreezeRules.describeClose(null, exitMs, FreezeRules.Summary(foreground = true)))
    }
}
