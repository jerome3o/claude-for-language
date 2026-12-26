package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPeople
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpans
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTravel
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.core.calendar.HoursMode
import dev.jeromeswannack.chineselearning.lab.data.api.CalendarPairDto
import dev.jeromeswannack.chineselearning.lab.data.api.CalendarSideDto
import dev.jeromeswannack.chineselearning.lab.data.api.DateEntryDto
import dev.jeromeswannack.chineselearning.lab.data.api.IsoSpanDto
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.MyCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.OwnCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.PairCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.TripDto
import dev.jeromeswannack.chineselearning.lab.data.api.WeeklyDto
import dev.jeromeswannack.chineselearning.lab.data.api.ZoneSpanDto
import dev.jeromeswannack.chineselearning.lab.data.api.isoMs
import dev.jeromeswannack.chineselearning.lab.data.api.msIso
import java.time.Instant

/** The worker's side of one pair, small: enough of routes/calendar.ts for the screens' flows. Wang teaches Ana. */
class FakeCalendar(val now: Long = Instant.parse("2027-01-04T09:00:00Z").toEpochMilli()) {
    var tutor by mutableStateOf(OwnCalendarDto(home_zone = "Asia/Shanghai"))
    var student by mutableStateOf(OwnCalendarDto(home_zone = "Europe/London"))
    var lessons by mutableStateOf(listOf<CalendarSpan>())
    /** Ana's question, if one is open. */
    var asked by mutableStateOf<LessonTimeRequestDto?>(null)
    var answered by mutableStateOf(listOf<String>())
    val calls = mutableListOf<String>()
    private var ids = 0

    private val range = CalendarSpan(now - 8 * CalendarZones.DAY_MS, now + 42 * CalendarZones.DAY_MS)
    private fun free(own: OwnCalendarDto) = CalendarPeople.freeSpans(own.toPerson(), "rel", range.start, range.end, lessons)
    private fun side(own: OwnCalendarDto, name: String) = CalendarSideDto(
        id = name, name = name, said = CalendarPeople.hasSaidWhen(own.toPerson(), "rel", CalendarZones.addDays(CalendarZones.dateAt(now, "UTC"), -1)), free = free(own).map(::iso),
        zones = CalendarPeople.zoneSpans(own.toPerson(), range.start, range.end).map { ZoneSpanDto(msIso(it.start), msIso(it.end), it.zone) },
    )
    private fun iso(s: CalendarSpan) = IsoSpanDto(msIso(s.start), msIso(s.end))

    fun pair(asTutor: Boolean) = PairCalendarDto(
        relationship_id = "rel", my_role = if (asTutor) "tutor" else "student", from = msIso(range.start), to = msIso(range.end),
        me = if (asTutor) side(tutor, "Wang Li") else side(student, "Ana Lima"), them = if (asTutor) side(student, "Ana Lima") else side(tutor, "Wang Li"),
        both = CalendarSpans.intersect(free(tutor), free(student)).map(::iso),
        lessons = lessons.mapIndexed { i, l -> ScheduledLessonDto("l$i", "rel", starts_at = msIso(l.start), ends_at = msIso(l.end), my_role = if (asTutor) "tutor" else "student") },
        requests = listOfNotNull(asked?.let { it.copy(asked_by_me = !asTutor, proposed_by_me = it.proposed_by_me == !asTutor, awaiting_me = it.awaiting_me == asTutor) }),
    )

    fun mine(asTutor: Boolean) = MyCalendarDto(
        if (asTutor) tutor else student,
        listOf(CalendarPairDto("rel", if (asTutor) "tutor" else "student", name = if (asTutor) "Ana Lima" else "Wang Li", zone = CalendarPeople.zoneAt((if (asTutor) student else tutor).toPerson(), now), awaiting_me = if (asked?.awaiting_me == asTutor) 1 else 0)),
    )

    fun ui(asTutor: Boolean, zone: String, day: String, online: Boolean = true) = CalendarUi(
        mine(asTutor), pair(asTutor), zone, now, online, CalendarTravel.question((if (asTutor) tutor else student).toPerson(), zone, now, answered), day = day,
    )

    fun saves(asTutor: Boolean) = object : CalendarSaves {
        private fun own(change: (OwnCalendarDto) -> OwnCalendarDto) = if (asTutor) tutor = change(tutor) else student = change(student)
        override suspend fun date(free: Boolean, span: CalendarSpan, zone: String, onlyRelId: String?) {
            calls += "date $free"
            val e = CalendarPeople.spanAsEntry(span, zone)
            own { it.copy(dates = it.dates + DateEntryDto("d${ids++}", if (free) "free" else "busy", e.startDate, e.endDate, e.startMin, e.endMin, zone, onlyRelId, "2027-01-04T0${ids % 10}")) }
        }

        override suspend fun weekly(days: List<Int>, start: String, end: String, zone: String, follows: Boolean?, onlyRelId: String?, replaceIds: List<String>) {
            calls += "weekly $days $start-$end $zone"
            val (s, e) = CalendarZones.parseClock(start)!! to CalendarZones.parseClock(end)!!
            own { o -> o.copy(weekly = o.weekly.filter { it.id !in replaceIds } + days.map { WeeklyDto("w${ids++}", it, s, if (e > s) e else e + 1440, zone, follows ?: true, onlyRelId) }) }
        }

        override suspend fun arrived(zone: String, hours: HoursMode?, lastDay: String?) {
            calls += "arrived $zone ${hours?.wire}"
            own { it.copy(trips = listOf(TripDto("t", zone, CalendarZones.dateAt(now, zone), lastDay, (hours ?: HoursMode.CLOCK).wire))) }
        }

        override suspend fun lesson(intent: TimeIntent, span: CalendarSpan, note: String?, zone: String, repeat: Int, outsideOk: Boolean) {
            calls += "lesson ${intent::class.simpleName} outsideOk=$outsideOk"
            // awaiting_me / proposed_by_me are kept as the tutor's: true = the tutor's turn; proposed by the student.
            when (intent) {
                is TimeIntent.Any -> if (asTutor) lessons = lessons + span else asked = LessonTimeRequestDto("q", "rel", "book", starts_at = msIso(span.start), ends_at = msIso(span.end), note = note, awaiting_me = true, proposed_by_me = true)
                is TimeIntent.Suggest -> asked = intent.request.copy(starts_at = msIso(span.start), ends_at = msIso(span.end), rev = intent.request.rev + 1, awaiting_me = !asTutor, proposed_by_me = !asTutor)
                is TimeIntent.Move -> lessons = lessons.map { if (msIso(it.start) == intent.lesson.starts_at) span else it }
            }
        }

        override suspend fun cancel(lesson: ScheduledLessonDto) {
            calls += "cancel"
            lessons = lessons.filter { it.start != isoMs(lesson.starts_at) }
        }

        override suspend fun answer(r: LessonTimeRequestDto, answer: String) {
            calls += "answer $answer rev=${r.rev}"
            if (answer == "accept") lessons = lessons + r.span
            asked = null
        }
    }
}
