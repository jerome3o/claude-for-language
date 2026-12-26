package dev.jeromeswannack.chineselearning.lab.ui.calendar

import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.DAY_MS
import dev.jeromeswannack.chineselearning.lab.data.api.msIso
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Which copy a week is shown from: the server cuts a range at five weeks back, and that week must still open. */
class PairCopiesTest {
    private val fake = FakeCalendar()
    private val now = fake.now
    private fun copy(from: Long, to: Long) = fake.pair(asTutor = true).copy(from = msIso(from), to = msIso(to))

    @Test fun aWeekTheServerCutsShortOrLeavesOutStillOpens() {
        val oldest = now - 35 * DAY_MS
        for (monday in listOf(now - 37 * DAY_MS, now - 70 * DAY_MS)) {
            val (from, to) = monday - 2 * DAY_MS to monday + 16 * DAY_MS
            val cut = copy(maxOf(from, oldest), maxOf(to, oldest + 1))
            val copies = PairCopies().apply { kept = copy(now - 9 * DAY_MS, now + 42 * DAY_MS) }
            assertNull(copies.week(monday, monday + 7 * DAY_MS))
            copies.fetched(from, to, cut)
            assertEquals(cut, copies.week(monday, monday + 7 * DAY_MS))
        }
    }

    @Test fun nearWeeksComeFromTheKeptCopyAndAnUnfetchedWeekFromNone() {
        val near = copy(now - 9 * DAY_MS, now + 42 * DAY_MS)
        val copies = PairCopies().apply { kept = near }
        copies.fetched(now + 60 * DAY_MS, now + 78 * DAY_MS, copy(now + 60 * DAY_MS, now + 78 * DAY_MS))
        assertEquals(near, copies.week(now, now + 7 * DAY_MS))
        assertNull(copies.week(now + 90 * DAY_MS, now + 97 * DAY_MS))
        copies.clear()
        assertNull(copies.week(now, now + 7 * DAY_MS))
    }
}
