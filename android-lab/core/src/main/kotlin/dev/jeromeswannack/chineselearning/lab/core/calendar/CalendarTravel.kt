package dev.jeromeswannack.chineselearning.lab.core.calendar

import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels.rangeClock
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels.weekdayName
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels.zoneTime
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.addDays
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.dateAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.sameClock
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.weekdayOf

/** Port of shared/calendar/travel.ts: "You're in Tokyo now", asked once per change, answered by the person. */
object CalendarTravel {
    enum class Kind(val wire: String) { HOME("home"), MOVED("moved"), BACK("back"), EARLY("early") }
    data class Example(val clock: String, val moment: String, val before: String)
    data class Question(val kind: Kind, val key: String, val zone: String, val expected: String?, val tripId: String?, val example: Example?)

    fun question(p: CalendarPerson, deviceZone: String, now: Long, answered: List<String>): Question? {
        val expected = CalendarPeople.zoneAt(p, now)
        val key = "${expected ?: ""}>$deviceZone"
        if (key in answered) return null
        if (expected == null) return Question(Kind.HOME, key, deviceZone, null, null, null)
        if (sameClock(expected, deviceZone, now)) return null
        val trip = CalendarPeople.tripAt(p.trips, now)
        if (trip != null && p.homeZone != null && sameClock(p.homeZone, deviceZone, now)) return Question(Kind.BACK, key, deviceZone, expected, trip.id, null)
        val today = dateAt(now, deviceZone)
        val planned = p.trips.filter { it.startDate > today && it.startDate <= addDays(today, 7) && sameClock(it.timeZone, deviceZone, now) }.minByOrNull { it.startDate }
        if (planned != null) return Question(Kind.EARLY, key, deviceZone, expected, planned.id, null)
        return Question(Kind.MOVED, key, deviceZone, expected, trip?.id, example(p, expected, deviceZone, now))
    }

    /** The answered questions worth remembering: none once the phone is where the calendar says. */
    fun answeredStill(p: CalendarPerson, deviceZone: String, now: Long, answered: List<String>): List<String> {
        val expected = CalendarPeople.zoneAt(p, now)
        return if (answered.isNotEmpty() && expected != null && sameClock(expected, deviceZone, now)) emptyList() else answered
    }

    private fun example(p: CalendarPerson, expected: String, deviceZone: String, now: Long): Example? {
        val today = dateAt(now, expected)
        var best: Triple<CalendarSpan, String, String>? = null
        for (w in p.weekly.filter { it.follows }) for (i in 1..7) {
            val date = addDays(today, i)
            if (weekdayOf(date) != w.weekday) continue
            val s = CalendarPeople.weeklyOn(p, w, date) ?: continue
            if (best == null || s.start < best.first.start) best = Triple(s, date, CalendarPeople.weeklyZoneOn(p, w.follows, w.timeZone, date))
        }
        val (span, date, zone) = best ?: return null
        val clock = rangeClock(span.start, span.end, zone)
        val day = weekdayName(weekdayOf(date))
        return Example(
            clock = "$day $clock",
            moment = "${weekdayName(weekdayOf(dateAt(span.start, deviceZone)))} ${rangeClock(span.start, span.end, deviceZone)}",
            before = "$day $clock ${zoneTime(zone)}",
        )
    }
}
