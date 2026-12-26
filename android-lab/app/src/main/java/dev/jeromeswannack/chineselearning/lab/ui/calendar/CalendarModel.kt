package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPeople
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpans
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.PairCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.isoMs
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

data class LessonOn(val span: CalendarSpan, val lesson: ScheduledLessonDto)
data class RequestOn(val span: CalendarSpan, val request: LessonTimeRequestDto)
data class OtherOn(val span: CalendarSpan, val name: String)

fun firstName(name: String): String = name.trim().split(Regex("\\s+"))[0]

/** One pair's calendar as instants (web: components/calendar/model.ts). */
class PairModel(val data: PairCalendarDto) {
    val relId = data.relationship_id
    val tutor = data.my_role == "tutor"
    val name = firstName(data.them.name)
    val iSaid = data.me.said
    val theySaid = data.them.said
    val window = CalendarSpan(isoMs(data.from), isoMs(data.to))
    val mine = data.me.free.map { it.toSpan() }
    val theirs = data.them.free.map { it.toSpan() }
    val both = data.both.map { it.toSpan() }
    val lessons = data.lessons.map { LessonOn(CalendarSpan(isoMs(it.starts_at), isoMs(it.ends_at)), it) }
    val others = data.my_other_lessons.map { OtherOn(CalendarSpan(isoMs(it.starts_at), isoMs(it.ends_at)), firstName(it.name)) }
    /** A cancel is about a lesson that is on the calendar already. */
    val requests = data.requests.filter { it.kind != "cancel" }.map { RequestOn(it.span, it) }
    val theirZones = data.them.zones.map { it.toSpan() }

    fun theirZone(ms: Long): String? = CalendarPeople.zoneInSpans(theirZones, ms)
    fun say(s: CalendarSpan, zone: String, now: Long) = CalendarLabels.twoTimes(s.start, s.end, zone, theirZone(s.start), name, now)

    data class Check(val taken: Boolean, val outside: List<CalendarLabels.Whose>, val past: Boolean)

    fun check(s: CalendarSpan, now: Long, exceptLessonId: String?): Check {
        val own = lessons.firstOrNull { it.lesson.id == exceptLessonId }
        val extra = listOfNotNull(own?.span)
        val known = s.start >= window.start && s.end <= window.end
        return Check(
            taken = CalendarSpans.overlaps(lessons.filter { it !== own }.map { it.span } + others.map { it.span }, s.start, s.end),
            outside = if (known) CalendarLabels.outsideOf(s.start, s.end, iSaid, mine + extra, theySaid, theirs + extra) else emptyList(),
            past = s.start <= now,
        )
    }

    fun iAmFree(s: CalendarSpan) = CalendarSpans.covers(mine, s.start, s.end)

    /** "You are both free", in words, for whoever can't see the colours. */
    fun describe(s: CalendarSpan): String {
        if (CalendarSpans.overlaps(lessons.map { it.span }, s.start, s.end)) return "There is a lesson then"
        val me = iAmFree(s)
        val them = CalendarSpans.covers(theirs, s.start, s.end)
        if (me && them) return "You are both free"
        if (!me && !them && iSaid && theySaid) return "Neither of you is free for all of it"
        val t = if (theySaid) (if (them) "$name is free" else "$name isn’t free") else "$name hasn’t shared free times yet"
        return "${if (me) "You are free" else if (iSaid) "You aren’t free" else "You haven’t shared free times yet"}; $t"
    }
}

/** Blue is me, amber the other person, teal both; a booked lesson is solid navy (web calendar.css). */
class CalendarColors(val me: Color, val meSoft: Color, val them: Color, val themSoft: Color, val both: Color, val bothSoft: Color, val bothInk: Color, val lesson: Color, val night: Color, val past: Color, val warn: Color, val warnInk: Color)

private val LightCal = CalendarColors(
    me = Color(0xFF2563EB), meSoft = Color(0xFFDBEAFE), them = Color(0xFF9A5B0B), themSoft = Color(0xFFFDE9C8), both = Color(0xFF0F766E), bothSoft = Color(0xFFA7E8DD), bothInk = Color(0xFF134E4A),
    lesson = Color(0xFF1E3A8A), night = Color(0x0D44403C), past = Color(0x94FFFFFF), warn = Color(0xFFFEF3C7), warnInk = Color(0xFF713F12),
)
private val DarkCal = CalendarColors(
    me = Color(0xFF93B4F5), meSoft = Color(0xFF1E2F52), them = Color(0xFFE7B45C), themSoft = Color(0xFF43331A), both = Color(0xFF5FD0C0), bothSoft = Color(0xFF17524B), bothInk = Color(0xFFD5F7F1),
    lesson = Color(0xFF3B5BB5), night = Color(0x40000000), past = Color(0x801C1C20), warn = Color(0xFF3B3012), warnInk = Color(0xFFF6D98A),
)
val calendarColors: CalendarColors
    @Composable get() = if (Lab.colors.background.luminance() < 0.5f) DarkCal else LightCal
