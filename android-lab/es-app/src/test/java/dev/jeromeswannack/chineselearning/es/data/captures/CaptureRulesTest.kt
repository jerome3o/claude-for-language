package dev.jeromeswannack.chineselearning.es.data.captures

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** 「我没说出口的话」's day rules, by study day (rollover 4 am, Madrid). */
class CaptureRulesTest {
    private val zone = ZoneId.of("Europe/Madrid")
    private val rollover = 4

    private fun at(day: Int, hour: Int, minute: Int = 0) = ZonedDateTime.of(2026, 12, day, hour, minute, 0, 0, zone).toInstant().toEpochMilli()

    private fun c(id: String, captured: Long, status: String = Capture.STATUS_READY, spanish: String? = "Vale.", used: Long? = null, local: Boolean = false) =
        Capture(id, "我想说$id", "typed", captured, status, spanish = spanish, usedAtMs = used, local = local)

    @Test fun todayIsTheStudyDay_aOneAmCaptureBelongsToTheEveningBefore() {
        val now = at(9, 20)
        val all = listOf(c("a", at(9, 10)), c("b", at(9, 2)), c("c", at(8, 23)), c("d", at(9, 18)))
        assertEquals(listOf("d", "a"), CaptureRules.today(all, now, rollover, zone).map { it.id })
        assertEquals(listOf("b", "c"), CaptureRules.earlier(all, now, rollover, zone).map { it.id })
        // At 3 am on the 10th it is still the study day of the 9th.
        assertEquals(listOf("d", "a"), CaptureRules.today(all, at(10, 3), rollover, zone).map { it.id })
    }

    @Test fun daysSinceCountsStudyDays() {
        val now = at(9, 9)
        assertEquals(0, CaptureRules.daysSince(c("a", at(9, 5)), now, rollover, zone))
        assertEquals(1, CaptureRules.daysSince(c("b", at(9, 3)), now, rollover, zone))
        assertEquals(3, CaptureRules.daysSince(c("c", at(6, 12)), now, rollover, zone))
    }

    @Test fun theNextDayPromptAsksAboutReadyUnusedOnesFromTheLastFewDays() {
        val now = at(9, 9)
        val all = listOf(
            c("today", at(9, 8)),
            c("yesterday", at(8, 19)),
            c("pending", at(8, 18), status = Capture.STATUS_PENDING, spanish = null),
            c("used", at(8, 17), used = at(8, 21)),
            c("threeDays", at(6, 12)),
            c("old", at(5, 12)),
            c("local", at(8, 12), status = Capture.STATUS_LOCAL, spanish = null, local = true),
        )
        assertEquals(listOf("yesterday", "threeDays"), CaptureRules.toAsk(all, now, rollover, zone).map { it.id })
        // 还没 today: not asked again today, asked again tomorrow.
        val putOff = mapOf("yesterday" to "2026-12-09")
        assertEquals(listOf("threeDays"), CaptureRules.toAsk(all, now, rollover, zone, putOff).map { it.id })
        assertEquals(listOf("today", "yesterday"), CaptureRules.toAsk(all, at(10, 9), rollover, zone, putOff).map { it.id })
    }

    @Test fun thePromptShowsAtMostThree() {
        val now = at(9, 9)
        val all = (1..6).map { c("y$it", at(8, 10 + it)) }
        assertEquals(CaptureRules.ASK_MAX, CaptureRules.toAsk(all, now, rollover, zone).size)
        assertEquals("y6", CaptureRules.toAsk(all, now, rollover, zone).first().id)
    }

    @Test fun countAndStreak() {
        val all = listOf(
            c("a", at(5, 10), used = at(6, 12)),
            c("b", at(6, 10), used = at(7, 12)),
            c("c", at(7, 10), used = at(8, 2)), // 2 am on the 8th = the study day of the 7th
            c("d", at(7, 11), used = at(8, 12)),
            c("e", at(8, 10)),
        )
        val times = all.mapNotNull { it.usedAtMs }
        assertEquals(4, CaptureRules.usedCount(times))
        // ✓ on the 6th, 7th, 8th; today (the 9th) none yet: the streak still counts up to yesterday.
        assertEquals(3, CaptureRules.streak(times, at(9, 9), rollover, zone))
        // A day without one breaks it.
        assertEquals(0, CaptureRules.streak(times, at(10, 9), rollover, zone))
        assertEquals(0, CaptureRules.streak(emptyList(), at(9, 9), rollover, zone))
        // A ✓ today continues it.
        assertEquals(4, CaptureRules.streak(times + at(9, 8), at(9, 9), rollover, zone))
    }

    @Test fun waitingCountsThePhoneAndTheServer() {
        val all = listOf(
            c("a", at(9, 8), status = Capture.STATUS_LOCAL, spanish = null, local = true),
            c("b", at(9, 8), status = Capture.STATUS_PENDING, spanish = null),
            c("c", at(9, 8)),
            c("d", at(9, 8), status = Capture.STATUS_FAILED, spanish = null),
            // Refused on the phone, or stuck on the server: waiting for HER (delete / 重试), not polled for.
            c("e", at(9, 8), status = Capture.STATUS_LOCAL, spanish = null, local = true).copy(problem = "太长了"),
            c("f", at(9, 8), status = Capture.STATUS_PENDING, spanish = null).copy(stuck = true),
        )
        assertEquals(2, CaptureRules.waiting(all))
        val now = at(9, 9)
        assertTrue(CaptureRules.isStuck(Capture.STATUS_PENDING, now - 11 * 60_000L, now))
        assertFalse(CaptureRules.isStuck(Capture.STATUS_PENDING, now - 9 * 60_000L, now))
        assertFalse(CaptureRules.isStuck(Capture.STATUS_READY, now - 60 * 60_000L, now))
    }
}
