package dev.jeromeswannack.chineselearning.lab.core.calendar

import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.DAY_MINUTES
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.DAY_MS
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.addDays
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.clockText
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.dateAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.daysBetween
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.edgeAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.wallAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.weekdayOf

/** The weekly hours on a trip: the same clock time there, or the same moment as at home. */
enum class HoursMode(val wire: String) { CLOCK("clock"), MOMENT("moment") }

data class CalendarTrip(val id: String, val timeZone: String, val startDate: String, val endDate: String?, val hours: HoursMode)

/** 1 = Monday; minutes since midnight, [endMin] past 1440 = the next morning. [follows]: my clock wherever I am that day. */
data class WeeklyHours(val id: String, val weekday: Int, val startMin: Int, val endMin: Int, val timeZone: String, val follows: Boolean, val relationshipId: String?)

/** One stretch of dates, free or not. Both minutes null = whole days. */
data class DateEntry(
    val id: String,
    val free: Boolean,
    val startDate: String,
    val endDate: String,
    val startMin: Int?,
    val endMin: Int?,
    val timeZone: String,
    val relationshipId: String?,
    val setAt: String,
    /** The exact moments, when it was given as moments: a clock time that happens twice doesn't say which. */
    val exact: CalendarSpan? = null,
)

data class CalendarPerson(
    val homeZone: String?,
    val trips: List<CalendarTrip> = emptyList(),
    val weekly: List<WeeklyHours> = emptyList(),
    val dates: List<DateEntry> = emptyList(),
)

data class ZoneSpan(val start: Long, val end: Long, val zone: String?)

/** Port of shared/calendar/person.ts: where someone is on a date, and when they are free. */
object CalendarPeople {
    fun tripOn(trips: List<CalendarTrip>, date: String): CalendarTrip? {
        var found: CalendarTrip? = null
        for (t in trips) if (t.startDate <= date && (t.endDate == null || t.endDate >= date) && (found == null || t.startDate > found.startDate)) found = t
        return found
    }

    fun zoneOn(p: CalendarPerson, date: String): String? = tripOn(p.trips, date)?.timeZone ?: p.homeZone

    fun weeklyZoneOn(p: CalendarPerson, follows: Boolean, timeZone: String, date: String): String {
        if (!follows) return timeZone
        val trip = tripOn(p.trips, date)
        if (trip != null && trip.hours == HoursMode.CLOCK) return trip.timeZone
        return p.homeZone ?: timeZone
    }

    fun tripAt(trips: List<CalendarTrip>, ms: Long): CalendarTrip? {
        var found: CalendarTrip? = null
        for (t in trips) {
            val here = dateAt(ms, t.timeZone)
            if (t.startDate <= here && (t.endDate == null || t.endDate >= here) && (found == null || t.startDate > found.startDate)) found = t
        }
        return found
    }

    fun zoneAt(p: CalendarPerson, ms: Long): String? = tripAt(p.trips, ms)?.timeZone ?: p.homeZone

    fun zoneSpans(p: CalendarPerson, from: Long, to: Long): List<ZoneSpan> {
        val cuts = mutableListOf(from)
        for (t in p.trips) {
            cuts += edgeAt(t.startDate, 0, t.timeZone)
            if (t.endDate != null) cuts += edgeAt(addDays(t.endDate, 1), 0, t.timeZone)
        }
        val at = cuts.filter { it in from until to }.distinct().sorted()
        val out = mutableListOf<ZoneSpan>()
        at.forEachIndexed { i, start ->
            val zone = zoneAt(p, start)
            val end = at.getOrNull(i + 1) ?: to
            val last = out.lastOrNull()
            if (last != null && last.zone == zone) out[out.size - 1] = last.copy(end = end) else out += ZoneSpan(start, end, zone)
        }
        return out
    }

    fun zoneInSpans(spans: List<ZoneSpan>, ms: Long): String? {
        if (spans.isEmpty()) return null
        return (spans.firstOrNull { ms >= it.start && ms < it.end } ?: if (ms < spans[0].start) spans[0] else spans.last()).zone
    }

    fun weeklyOn(p: CalendarPerson, rule: WeeklyHours, date: String): CalendarSpan? {
        val zone = weeklyZoneOn(p, rule.follows, rule.timeZone, date)
        val start = edgeAt(date, rule.startMin, zone)
        val end = edgeAt(date, rule.endMin, zone)
        return if (end > start) CalendarSpan(start, end) else null
    }

    fun weeklySpans(p: CalendarPerson, rule: WeeklyHours, from: Long, to: Long): List<CalendarSpan> {
        val out = mutableListOf<CalendarSpan>()
        val first = dateAt(from - 2 * DAY_MS, "UTC")
        for (i in 0..daysBetween(first, dateAt(to + 2 * DAY_MS, "UTC"))) {
            val d = addDays(first, i)
            if (weekdayOf(d) == rule.weekday) weeklyOn(p, rule, d)?.let { if (it.end > from && it.start < to) out += it }
        }
        return out
    }

    fun dateEntrySpan(p: CalendarPerson, e: DateEntry): CalendarSpan? {
        if (e.exact != null) return e.exact.takeIf { it.end > it.start }
        val whole = e.startMin == null || e.endMin == null
        val start = edgeAt(e.startDate, if (whole) 0 else e.startMin!!, if (whole) zoneOn(p, e.startDate) ?: e.timeZone else e.timeZone)
        val end = edgeAt(e.endDate, if (whole) DAY_MINUTES else e.endMin!!, if (whole) zoneOn(p, e.endDate) ?: e.timeZone else e.timeZone)
        return if (end > start) CalendarSpan(start, end) else null
    }

    private fun concerns(relationshipId: String?, narrowed: String?) = narrowed == null || narrowed == relationshipId

    fun freeSpans(p: CalendarPerson, relationshipId: String?, from: Long, to: Long, booked: List<CalendarSpan> = emptyList()): List<CalendarSpan> {
        var free = CalendarSpans.merge(p.weekly.filter { concerns(relationshipId, it.relationshipId) }.flatMap { weeklySpans(p, it, from, to) })
        for (d in p.dates.filter { concerns(relationshipId, it.relationshipId) }.sortedWith(compareBy({ it.setAt }, { it.id }))) {
            val span = dateEntrySpan(p, d) ?: continue
            free = if (d.free) CalendarSpans.merge(free + span) else CalendarSpans.subtract(free, listOf(span))
        }
        return CalendarSpans.clip(CalendarSpans.subtract(free, booked), from, to)
    }

    /** Has the person said anything about when they are free, from [today] on? About them, not about the weeks being looked at. */
    fun hasSaidWhen(p: CalendarPerson, relationshipId: String?, today: String): Boolean =
        p.weekly.any { concerns(relationshipId, it.relationshipId) } || p.dates.any { it.free && it.endDate >= today && concerns(relationshipId, it.relationshipId) }

    fun weeklyText(startMin: Int, endMin: Int): String = "${clockText(startMin)}–${if (endMin == DAY_MINUTES) "24:00" else clockText(endMin)}"

    /** Entries that differ only in their day, as one line, in order of their first day. */
    fun groupWeekly(weekly: List<WeeklyHours>): List<List<WeeklyHours>> =
        weekly.sortedWith(compareBy({ it.weekday }, { it.startMin }))
            .groupBy { listOf(it.startMin, it.endMin, it.follows, if (it.follows) "" else it.timeZone, it.relationshipId ?: "") }
            .values.toList()

    data class PickedTime(val start: Long, val end: Long, val skipped: Boolean, val twice: Boolean)

    fun pickTime(date: String, startMin: Int, minutes: Int, zone: String): PickedTime {
        val r = CalendarZones.resolveWall(date, startMin, zone)
        return PickedTime(r.at, r.at + minutes * 60_000L, r.kind == CalendarZones.WallKind.SKIPPED, r.kind == CalendarZones.WallKind.TWICE)
    }

    fun pickSpan(date: String, startMin: Int, endMin: Int, zone: String): CalendarSpan? {
        val start = edgeAt(date, startMin, zone)
        val end = edgeAt(date, endMin, zone)
        return if (end > start) CalendarSpan(start, end) else null
    }

    data class WeeklyPick(val weekday: Int, val startMin: Int, val endMin: Int)

    fun spanAsWeekly(p: CalendarPerson, span: CalendarSpan, deviceZone: String): WeeklyPick {
        val zone = weeklyZoneOn(p, true, deviceZone, dateAt(span.start, weeklyZoneOn(p, true, deviceZone, dateAt(span.start, deviceZone))))
        val s = wallAt(span.start, zone)
        val e = wallAt(span.end, zone)
        val end = e.minutes + if (e.date > s.date) DAY_MINUTES else 0
        return WeeklyPick(weekdayOf(s.date), s.minutes, if (end > s.minutes) end else s.minutes + ((span.end - span.start) / 60_000L).toInt())
    }

    data class EntryPick(val startDate: String, val startMin: Int, val endDate: String, val endMin: Int)

    fun spanAsEntry(span: CalendarSpan, zone: String): EntryPick {
        val s = wallAt(span.start, zone)
        val e = wallAt(span.end, zone)
        return if (e.minutes == 0) EntryPick(s.date, s.minutes, addDays(e.date, -1), DAY_MINUTES) else EntryPick(s.date, s.minutes, e.date, e.minutes)
    }
}
