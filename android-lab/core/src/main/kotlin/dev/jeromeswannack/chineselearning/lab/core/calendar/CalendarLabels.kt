package dev.jeromeswannack.chineselearning.lab.core.calendar

import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.addDays
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.clockText
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.dateAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.daysBetween
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.edgeAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.offsetMs
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.wallAt
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.weekdayOf

/** Port of shared/calendar/labels.ts: my time, the other person's beside it, and the grid's blocks. 24-hour clock everywhere. */
object CalendarLabels {
    private val WEEKDAYS = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    private val WEEKDAYS_LONG = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    fun weekdayName(weekday: Int, long: Boolean = false): String = (if (long) WEEKDAYS_LONG else WEEKDAYS).getOrElse(weekday - 1) { "" }

    fun weekdaysText(days: List<Int>): String {
        val d = days.distinct().sorted()
        if (d.isEmpty()) return ""
        if (d.size == 7) return "Every day"
        if (d.size == 1) return "${weekdayName(d[0], true)}s"
        return if (d.size > 2 && d.last() - d[0] == d.size - 1) "${weekdayName(d[0])}–${weekdayName(d.last())}" else d.joinToString(", ") { weekdayName(it) }
    }

    fun dayMonth(date: String): String = "${date.substring(8).toInt()} ${MONTHS[date.substring(5, 7).toInt() - 1]}"
    fun dateText(date: String): String = "${weekdayName(weekdayOf(date))} ${dayMonth(date)}"

    fun dateTextFrom(date: String, today: String): String {
        val n = daysBetween(today, date)
        if (n == 0) return "Today"
        if (n == 1) return "Tomorrow"
        return if (date.take(4) == today.take(4) || (n in 1..89)) dateText(date) else "${dateText(date)} ${date.take(4)}"
    }

    fun weekText(dates: List<String>): String {
        val a = dates.first()
        val b = dates.last()
        return if (a.take(7) == b.take(7)) "${a.substring(8).toInt()}–${dayMonth(b)}" else "${dayMonth(a)} – ${dayMonth(b)}"
    }

    fun clockAt(ms: Long, zone: String): String = clockText(wallAt(ms, zone).minutes)

    const val NIGHT_START_MIN = 23 * 60
    const val NIGHT_END_MIN = 7 * 60

    fun inNight(start: Long, end: Long, zone: String): Boolean {
        val w = wallAt(start, zone)
        if (w.minutes >= NIGHT_START_MIN || w.minutes < NIGHT_END_MIN) return true
        return end > edgeAt(w.date, NIGHT_START_MIN, zone)
    }

    data class TwoTimes(val mine: String, val theirs: String?, val dayShift: Int, val theirNight: Boolean, val myNight: Boolean)

    fun twoTimes(start: Long, end: Long, myZone: String, theirZone: String?, theirName: String, now: Long): TwoTimes {
        val my = wallAt(start, myZone)
        val mine = "${dateTextFrom(my.date, dateAt(now, myZone))}, ${rangeClock(start, end, myZone)}"
        val myNight = inNight(start, end, myZone)
        if (theirZone == null) return TwoTimes(mine, null, 0, false, myNight)
        val their = wallAt(start, theirZone)
        val shift = daysBetween(my.date, their.date)
        val theirs = if (offsetMs(start, myZone) == offsetMs(start, theirZone)) "same time for $theirName"
        else "${rangeClock(start, end, theirZone)}${if (shift != 0) " ${weekdayName(weekdayOf(their.date))}" else ""} for $theirName"
        return TwoTimes(mine, theirs, shift, inNight(start, end, theirZone), myNight)
    }

    fun rangeClock(start: Long, end: Long, zone: String): String = "${clockAt(start, zone)}–${clockAt(end, zone)}"
    fun zoneTime(zone: String): String = if (zone == "UTC") "UTC" else "${CalendarZones.zoneCity(zone)} time"

    fun tripText(start: String, end: String?, today: String): String {
        if (end == null) return if (start <= today) "since ${dayMonth(start)}" else "from ${dayMonth(start)}"
        return if (start <= today) "until ${dateText(end)}" else if (start == end) dateText(start) else "${dayMonth(start)} – ${dayMonth(end)}"
    }

    data class DayBlock<T>(val start: Long, val end: Long, val fromMin: Int, val toMin: Int, val source: T)

    /** Port of dayBlocks: the parts of [spans] on one day of [zone], where that day's clock puts them. */
    fun <T> dayBlocks(spans: List<T>, date: String, zone: String, span: (T) -> CalendarSpan): List<DayBlock<T>> {
        val dayStart = edgeAt(date, 0, zone)
        val dayEnd = edgeAt(addDays(date, 1), 0, zone)
        return spans.mapNotNull { source ->
            val s = span(source)
            val start = maxOf(s.start, dayStart)
            val end = minOf(s.end, dayEnd)
            if (end <= start) return@mapNotNull null
            val from = wallAt(start, zone).minutes
            var to = if (end == dayEnd) CalendarZones.DAY_MINUTES else wallAt(end, zone).minutes
            if (to <= from) to = minOf(CalendarZones.DAY_MINUTES, from + ((end - start) / 60_000L).toInt())
            DayBlock(start, end, from, to, source)
        }
    }

    // ---- shared/calendar/slots.ts

    const val SLOT_STEP_MIN = 30

    data class Slot(val start: Long, val end: Long, val night: Boolean)

    /** Port of lessonSlots: lesson starts on the half hours of [zone]'s clock inside [both]. */
    fun lessonSlots(both: List<CalendarSpan>, minutes: Int, zone: String, theirZoneAt: (Long) -> String?, now: Long, limit: Int = 500): List<Slot> {
        val out = mutableListOf<Slot>()
        val length = minutes * 60_000L
        for (s in both) {
            var start = maxOf(s.start, now)
            if (start > s.start || start == now) start = nextStep(start, zone)
            while (start + length <= s.end) {
                val theirs = theirZoneAt(start)
                out += Slot(start, start + length, inNight(start, start + length, zone) || (theirs != null && inNight(start, start + length, theirs)))
                if (out.size >= limit) return out
                start = nextStep(start + 60_000L, zone)
            }
        }
        return out
    }

    private fun nextStep(ms: Long, zone: String): Long {
        val exact = -Math.floorDiv(-ms, 60_000L) * 60_000L
        val over = wallAt(exact, zone).minutes % SLOT_STEP_MIN
        return if (over != 0) exact + (SLOT_STEP_MIN - over) * 60_000L else exact
    }

    enum class Whose(val wire: String) { ME("me"), THEM("them") }

    /** Port of outsideOf: whose shared free times a lesson falls outside of; someone who has said nothing isn't counted. */
    fun outsideOf(start: Long, end: Long, iSaid: Boolean, mine: List<CalendarSpan>, theySaid: Boolean, theirs: List<CalendarSpan>): List<Whose> = buildList {
        if (iSaid && !CalendarSpans.covers(mine, start, end)) add(Whose.ME)
        if (theySaid && !CalendarSpans.covers(theirs, start, end)) add(Whose.THEM)
    }
}
