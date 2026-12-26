package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPerson
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTrip
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.core.calendar.DateEntry
import dev.jeromeswannack.chineselearning.lab.core.calendar.HoursMode
import dev.jeromeswannack.chineselearning.lab.core.calendar.WeeklyHours
import dev.jeromeswannack.chineselearning.lab.core.calendar.ZoneSpan
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.calls.CalendarStore
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant

/* The shared calendar (web: api/calendar.ts; worker routes/calendar.ts; docs/CALENDAR.md). */

@Serializable
data class TripDto(val id: String, val time_zone: String, val start_date: String, val end_date: String? = null, val hours: String = "clock")

@Serializable
data class WeeklyDto(val id: String, val weekday: Int, val start_min: Int, val end_min: Int, val time_zone: String, val follows: Boolean = true, val relationship_id: String? = null)

@Serializable
data class DateEntryDto(
    val id: String, val kind: String, val start_date: String, val end_date: String, val start_min: Int? = null, val end_min: Int? = null,
    val time_zone: String, val relationship_id: String? = null, val set_at: String = "", val starts_at: String? = null, val ends_at: String? = null,
) {
    val exact get() = if (starts_at != null && ends_at != null) CalendarSpan(isoMs(starts_at), isoMs(ends_at)) else null
}

@Serializable
data class OwnCalendarDto(val home_zone: String? = null, val trips: List<TripDto> = emptyList(), val weekly: List<WeeklyDto> = emptyList(), val dates: List<DateEntryDto> = emptyList()) {
    /** As the rules see it. A zone this phone's clock data doesn't know is left out: never a guessed time. */
    fun toPerson() = CalendarPerson(
        homeZone = home_zone?.takeIf(CalendarZones::known),
        trips = trips.filter { CalendarZones.known(it.time_zone) }.map { CalendarTrip(it.id, it.time_zone, it.start_date, it.end_date, if (it.hours == "moment") HoursMode.MOMENT else HoursMode.CLOCK) },
        weekly = weekly.filter { CalendarZones.known(it.time_zone) }.map { WeeklyHours(it.id, it.weekday, it.start_min, it.end_min, it.time_zone, it.follows, it.relationship_id) },
        dates = dates.filter { CalendarZones.known(it.time_zone) }.map { DateEntry(it.id, it.kind == "free", it.start_date, it.end_date, it.start_min, it.end_min, it.time_zone, it.relationship_id, it.set_at, it.exact) },
    )
}

@Serializable
data class CalendarPairDto(
    val relationship_id: String, val my_role: String, val other_user_id: String = "", val name: String, val picture_url: String? = null, val zone: String? = null,
    val awaiting_me: Int = 0, val next_lesson_at: String? = null,
)

@Serializable
data class MyCalendarDto(val me: OwnCalendarDto = OwnCalendarDto(), val pairs: List<CalendarPairDto> = emptyList())

@Serializable
data class IsoSpanDto(val start: String, val end: String) {
    fun toSpan() = CalendarSpan(isoMs(start), isoMs(end))
}

@Serializable
data class ZoneSpanDto(val start: String, val end: String, val zone: String? = null) {
    fun toSpan() = ZoneSpan(isoMs(start), isoMs(end), zone?.takeIf(CalendarZones::known))
}

@Serializable
data class CalendarSideDto(val id: String, val name: String, val picture_url: String? = null, val said: Boolean = false, val zones: List<ZoneSpanDto> = emptyList(), val free: List<IsoSpanDto> = emptyList())

@Serializable
data class LessonTimeRequestDto(
    val id: String, val relationship_id: String, val kind: String, val lesson_id: String? = null, val lesson_starts_at: String? = null, val lesson_ends_at: String? = null,
    val starts_at: String, val ends_at: String, val duration_minutes: Int = 60, val note: String? = null, val rev: Int = 1, val status: String = "pending",
    val asked_by_me: Boolean = false, val proposed_by_me: Boolean = false, val awaiting_me: Boolean = false,
) {
    val span get() = CalendarSpan(isoMs(starts_at), isoMs(ends_at))
}

@Serializable
data class OtherLessonDto(val starts_at: String, val ends_at: String, val name: String = "")

@Serializable
data class PairCalendarDto(
    val relationship_id: String, val my_role: String, val from: String, val to: String, val me: CalendarSideDto, val them: CalendarSideDto,
    val both: List<IsoSpanDto> = emptyList(), val lessons: List<ScheduledLessonDto> = emptyList(), val my_other_lessons: List<OtherLessonDto> = emptyList(), val requests: List<LessonTimeRequestDto> = emptyList(),
)

@Serializable
private data class MineDto(val me: OwnCalendarDto)

fun isoMs(iso: String): Long = Instant.parse(iso).toEpochMilli()
fun msIso(ms: Long): String = Instant.ofEpochMilli(ms).toString()

/** The server's `code` on a refusal: `outside_free_times` can be sent again with outside_ok. */
fun Throwable.calendarCode(): String? =
    (this as? HttpException)?.body?.let { b -> runCatching { Json.parseToJsonElement(b).jsonObject["code"]?.jsonPrimitive?.contentOrNull }.getOrNull() }

/** A JSON body of what is given; a Pair with null sends null (absent fields are simply not listed). */
private fun body(vararg fields: Pair<String, Any?>): JsonObject = JsonObject(fields.associate { (k, v) -> k to json(v) })
private fun json(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is Boolean -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is List<*> -> kotlinx.serialization.json.JsonArray(v.map(::json))
    else -> JsonPrimitive(v.toString())
}

suspend fun Api.myCalendar(): MyCalendarDto = get("/api/calendar")
suspend fun Api.pairCalendar(relId: String, from: Long, to: Long): PairCalendarDto = get("/api/relationships/${enc(relId)}/calendar?from=${enc(msIso(from))}&to=${enc(msIso(to))}")

/** [replaceIds]: my entries these take the place of (editing a line of several days). */
suspend fun Api.addWeekly(weekdays: List<Int>, start: String, end: String, zone: String, follows: Boolean?, onlyRelId: String?, replaceIds: List<String> = emptyList()) {
    val fields = listOf("weekdays" to weekdays, "start" to start, "end" to end, "time_zone" to zone, "relationship_id" to onlyRelId, "replace_ids" to replaceIds) + listOfNotNull(follows?.let { "follows" to it })
    post<JsonObject, MineDto>("/api/calendar/weekly", body(*fields.toTypedArray()))
}

suspend fun Api.addDateSpan(free: Boolean, span: CalendarSpan, zone: String, onlyRelId: String?) {
    post<JsonObject, MineDto>("/api/calendar/dates", body("kind" to if (free) "free" else "busy", "starts_at" to msIso(span.start), "ends_at" to msIso(span.end), "time_zone" to zone, "relationship_id" to onlyRelId))
}

/** Whole days when [start] and [end] are null. [id] = change that entry. */
suspend fun Api.saveDate(id: String?, free: Boolean, date: String, endDate: String?, start: String?, end: String?, zone: String, onlyRelId: String?) {
    val b = body("kind" to if (free) "free" else "busy", "date" to date, "end_date" to endDate, "start" to start, "end" to end, "time_zone" to zone, "relationship_id" to onlyRelId)
    if (id == null) post<JsonObject, MineDto>("/api/calendar/dates", b) else patch<JsonObject, MineDto>("/api/calendar/dates/${enc(id)}", b)
}

suspend fun Api.removeCalendarEntry(kind: String, id: String) = delete<Unit>("/api/calendar/$kind/${enc(id)}")

suspend fun Api.setHomeZone(zone: String, hours: HoursMode) {
    put<JsonObject, MineDto>("/api/calendar/home", body("time_zone" to zone, "hours" to hours.wire))
}

suspend fun Api.saveTrip(id: String?, zone: String, first: String, last: String?, hours: HoursMode) {
    val b = body("time_zone" to zone, "start_date" to first, "end_date" to last, "hours" to hours.wire)
    if (id == null) post<JsonObject, MineDto>("/api/calendar/trips", b) else patch<JsonObject, MineDto>("/api/calendar/trips/${enc(id)}", b)
}

suspend fun Api.arrived(zone: String, hours: HoursMode?, lastDay: String?) {
    post<JsonObject, MineDto>("/api/calendar/arrived", body("time_zone" to zone, "hours" to hours?.wire, "end_date" to lastDay))
}

@Serializable
private data class RequestDto(val request: LessonTimeRequestDto)

private fun time(span: CalendarSpan, note: String?, zone: String?, outsideOk: Boolean) = arrayOf<Pair<String, Any?>>(
    "starts_at" to msIso(span.start), "duration_minutes" to ((span.end - span.start) / 60_000L).toInt(), "note" to note, "time_zone" to (zone ?: ""), "outside_ok" to outsideOk,
    // Where this phone is: saved as my home zone when there is none yet.
    "device_zone" to CalendarStore.deviceZone(),
)

suspend fun Api.bookLesson(relId: String, span: CalendarSpan, note: String?, zone: String, repeat: Int, outsideOk: Boolean) {
    post<JsonObject, ScheduledLessonsDto>("/api/relationships/${enc(relId)}/scheduled-lessons", body(*time(span, note, zone, outsideOk), "repeat_weekly_count" to repeat))
}

suspend fun Api.moveLesson(id: String, span: CalendarSpan, outsideOk: Boolean) {
    patch<JsonObject, JsonObject>("/api/scheduled-lessons/${enc(id)}", body("starts_at" to msIso(span.start), "duration_minutes" to ((span.end - span.start) / 60_000L).toInt(), "outside_ok" to outsideOk))
}

/** [kind] book | move | cancel; a cancel has no [span]. */
suspend fun Api.askForLesson(relId: String, kind: String, lessonId: String?, span: CalendarSpan?, note: String?, zone: String, outsideOk: Boolean) {
    val fields = listOf<Pair<String, Any?>>("kind" to kind, "lesson_id" to lessonId) + if (span != null) time(span, note, zone, outsideOk).toList() else listOf("note" to note)
    post<JsonObject, RequestDto>("/api/relationships/${enc(relId)}/lesson-requests", body(*fields.toTypedArray()))
}

/** [answer] accept | decline | withdraw. `rev` = the proposal I am looking at. */
suspend fun Api.answerLessonRequest(r: LessonTimeRequestDto, answer: String) {
    post<JsonObject, RequestDto>("/api/lesson-requests/${enc(r.id)}/$answer", body("rev" to r.rev))
}

suspend fun Api.suggestLessonTime(r: LessonTimeRequestDto, span: CalendarSpan, note: String?, zone: String, outsideOk: Boolean) {
    post<JsonObject, RequestDto>("/api/lesson-requests/${enc(r.id)}/suggest", body("rev" to r.rev, *time(span, note, zone, outsideOk)))
}
