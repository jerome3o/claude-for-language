package dev.jeromeswannack.chineselearning.lab.core.calendar

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * Port of shared/calendar/zones.ts: time-zone arithmetic for the shared calendar (docs/CALENDAR.md
 * "Time zones"). Everything stands on [offsetMs]; a clock time that doesn't exist moves forward by
 * the jump ([instantAt]) or stops at it as the edge of a range ([edgeAt]); one that happens twice is
 * the first. Parity-tested (parity/fixtures/calendar.ts → CalendarParityTest).
 */
object CalendarZones {
    const val MINUTE_MS = 60_000L
    const val HOUR_MS = 3_600_000L
    const val DAY_MS = 86_400_000L
    const val DAY_MINUTES = 1440

    /** A zone this phone's clock data knows. Anything else is treated as "not known", never guessed. */
    fun known(zone: String?): Boolean = zone != null && runCatching { ZoneId.of(zone).rules }.isSuccess

    /** Clock time − UTC in ms, in [zone] at the instant [ms]. */
    fun offsetMs(ms: Long, zone: String): Long = ZoneId.of(zone).rules.getOffset(Instant.ofEpochMilli(ms)).totalSeconds * 1000L

    private val UTC_NAMES = Regex("^(Etc/)?(UTC|UCT|GMT|Universal|Zulu|Greenwich)$")

    /** Port of canonicalZone: region names only, "UTC" for a phone set to it; null for an offset or an abbreviation. */
    fun canonicalZone(zone: String?): String? {
        val z = zone?.trim().orEmpty()
        if (z.isEmpty() || z.length > 64) return null
        if (UTC_NAMES.matches(z)) return "UTC"
        if (!Regex("^[A-Za-z][A-Za-z0-9_+\\-/]*$").matches(z) || Regex("^(Etc/|GMT|UTC|UT[+-]|(EST|MST|HST)$)").containsMatchIn(z)) return null
        return z.takeIf { it in ZoneId.getAvailableZoneIds() }
    }

    // ---- dates (YYYY-MM-DD)

    private fun parse(date: String): LocalDate? = if (Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(date)) runCatching { LocalDate.parse(date) }.getOrNull() else null
    fun isDateKey(date: String?): Boolean = date != null && parse(date) != null
    private fun dateMs(date: String): Long = LocalDate.parse(date).toEpochDay() * DAY_MS
    private val FIRST_DAY = LocalDate.of(1000, 1, 1).toEpochDay()
    private val LAST_DAY = LocalDate.of(9999, 12, 31).toEpochDay()
    /** Dates stop at the last one four digits can say, so they always compare as text. */
    private fun dateKey(epochDay: Long): String = LocalDate.ofEpochDay(epochDay.coerceIn(FIRST_DAY, LAST_DAY)).toString()
    fun addDays(date: String, days: Int): String = dateKey(LocalDate.parse(date).toEpochDay() + days)
    fun daysBetween(a: String, b: String): Int = ((dateMs(b) - dateMs(a)) / DAY_MS).toInt()

    /** 1 = Monday … 7 = Sunday. */
    fun weekdayOf(date: String): Int = LocalDate.parse(date).dayOfWeek.value
    fun weekDates(date: String): List<String> = addDays(date, 1 - weekdayOf(date)).let { monday -> List(7) { addDays(monday, it) } }

    /** "18:30" → 1110; "24:00" → 1440; null when it isn't a time. */
    fun parseClock(time: String?): Int? {
        val m = Regex("^([0-9]{1,2}):([0-9]{2})$").matchEntire(time?.trim().orEmpty()) ?: return null
        val (h, mi) = m.groupValues[1].toInt() to m.groupValues[2].toInt()
        return (h * 60 + mi).takeIf { mi < 60 && it <= DAY_MINUTES }
    }

    fun clockText(minutes: Int): String {
        val m = Math.floorMod(minutes, DAY_MINUTES)
        return "${(m / 60).toString().padStart(2, '0')}:${(m % 60).toString().padStart(2, '0')}"
    }

    // ---- clock ↔ instant

    data class WallTime(val date: String, val minutes: Int)

    fun wallAt(ms: Long, zone: String): WallTime {
        val local = ms + offsetMs(ms, zone)
        val day = Math.floorDiv(local, DAY_MS)
        return WallTime(dateKey(day), Math.floorDiv(local - day * DAY_MS, MINUTE_MS).toInt())
    }

    fun dateAt(ms: Long, zone: String): String = wallAt(ms, zone).date

    enum class WallKind(val wire: String) { ONCE("once"), SKIPPED("skipped"), TWICE("twice") }
    data class WallResolution(val kind: WallKind, val at: Long, val edge: Long, val last: Long)

    /** Port of resolveWall. [minutes] may run past 1440 (the small hours of the next day). */
    fun resolveWall(date: String, minutes: Int, zone: String): WallResolution {
        val wall = dateMs(date) + minutes * MINUTE_MS
        val before = offsetMs(wall - DAY_MS, zone)
        val after = offsetMs(wall + DAY_MS, zone)
        val valid = listOf(wall - before, wall - after).distinct().filter { offsetMs(it, zone) == wall - it }.sorted()
        if (valid.size == 1) return WallResolution(WallKind.ONCE, valid[0], valid[0], valid[0])
        if (valid.size == 2) return WallResolution(WallKind.TWICE, valid[0], valid[0], valid[1])
        var lo = wall - maxOf(before, after)
        var hi = wall - minOf(before, after)
        val target = offsetMs(hi, zone)
        while (hi - lo > 1) {
            val mid = Math.floorDiv(lo + hi, 2L)
            if (offsetMs(mid, zone) == target) hi = mid else lo = mid
        }
        return WallResolution(WallKind.SKIPPED, wall - before, hi, wall - before)
    }

    fun instantAt(date: String, minutes: Int, zone: String): Long = resolveWall(date, minutes, zone).at
    fun edgeAt(date: String, minutes: Int, zone: String): Long = resolveWall(date, minutes, zone).edge
    fun dayRange(date: String, zone: String): CalendarSpan = CalendarSpan(edgeAt(date, 0, zone), edgeAt(date, DAY_MINUTES, zone))

    data class ClockChange(val at: Long, val minutes: Int)

    fun clockChanges(zone: String, from: Long, to: Long): List<ClockChange> {
        val out = mutableListOf<ClockChange>()
        var t = from
        var off = offsetMs(t, zone)
        while (t < to) {
            val next = minOf(to, t + DAY_MS)
            val o = offsetMs(next, zone)
            if (o != off) {
                var lo = t
                var hi = next
                while (hi - lo > 1) {
                    val mid = Math.floorDiv(lo + hi, 2L)
                    if (offsetMs(mid, zone) == off) lo = mid else hi = mid
                }
                if (hi < to) out += ClockChange(hi, ((o - off) / MINUTE_MS).toInt())
            }
            t = next
            off = o
        }
        return out
    }

    /** Do two zones show the same clock for a year from [from]'s day on? Every day at noon UTC: some change their clocks only days apart. */
    fun sameClock(a: String, b: String, from: Long): Boolean {
        if (a == b) return true
        val day = Math.floorDiv(from, DAY_MS)
        return (0..371).all { d -> ((day + d) * DAY_MS + 12 * HOUR_MS).let { offsetMs(it, a) == offsetMs(it, b) } }
    }

    // ---- names

    private val MODERN = mapOf(
        "Calcutta" to "Kolkata", "Katmandu" to "Kathmandu", "Saigon" to "Ho Chi Minh City", "Ho_Chi_Minh" to "Ho Chi Minh City",
        "Rangoon" to "Yangon", "Kiev" to "Kyiv", "Lord_Howe" to "Lord Howe Island",
    )

    fun zoneCity(zone: String): String = zone.substringAfterLast('/').let { MODERN[it] ?: it.replace('_', ' ') }

    fun spanText(minutes: Int): String {
        val m = Math.abs(minutes)
        val h = m / 60
        return if (h == 0) "$m min" else if (m % 60 != 0) "$h h ${m % 60}" else "$h h"
    }

    fun minutesAhead(mine: String, theirs: String, at: Long): Int = ((offsetMs(at, theirs) - offsetMs(at, mine)) / MINUTE_MS).toInt()
    fun aheadText(mine: String, theirs: String, at: Long): String {
        val m = minutesAhead(mine, theirs, at)
        return if (m == 0) "same time as you" else "${spanText(m)} ${if (m > 0) "ahead of" else "behind"} you"
    }
}
