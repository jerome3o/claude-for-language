package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimeInput
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPeople
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPerson
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTrip
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.core.calendar.DateEntry
import dev.jeromeswannack.chineselearning.lab.core.calendar.HoursMode
import dev.jeromeswannack.chineselearning.lab.core.calendar.WeeklyHours
import dev.jeromeswannack.chineselearning.lab.core.calls.ScheduledLessons
import dev.jeromeswannack.chineselearning.lab.data.api.CalendarPairDto
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.calendarCode
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.ui.calls.lessonLength
import dev.jeromeswannack.chineselearning.lab.ui.kit.ChipRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.teaching.DatePickerSheet
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch
import java.time.ZoneId

/** What a chosen time is for (web: TimeSheet `TimeIntent`). */
sealed interface TimeIntent {
    data object Any : TimeIntent
    data class Suggest(val request: LessonTimeRequestDto) : TimeIntent
    data class Move(val lesson: ScheduledLessonDto) : TimeIntent
}

/** Everything a sheet can save; each throws the server's refusal. Suspends until the calendar is fresh again. */
interface CalendarSaves {
    suspend fun date(free: Boolean, span: CalendarSpan, zone: String, onlyRelId: String?) {}
    suspend fun weekly(days: List<Int>, start: String, end: String, zone: String, follows: Boolean?, onlyRelId: String?, replaceIds: List<String>) {}
    suspend fun dateEntry(id: String?, free: Boolean, date: String, endDate: String?, start: String?, end: String?, zone: String, onlyRelId: String?) {}
    suspend fun trip(id: String?, zone: String, first: String, last: String?, hours: HoursMode) {}
    suspend fun home(zone: String, hours: HoursMode) {}
    suspend fun arrived(zone: String, hours: HoursMode?, lastDay: String?) {}
    suspend fun remove(kind: String, ids: List<String>) {}
    suspend fun lesson(intent: TimeIntent, span: CalendarSpan, note: String?, zone: String, repeat: Int, outsideOk: Boolean) {}
    suspend fun cancel(lesson: ScheduledLessonDto) {}
    suspend fun answer(r: LessonTimeRequestDto, answer: String) {}
}

/** Runs one save at a time and keeps the server's reason when it said no. */
class SaveState(private val scope: kotlinx.coroutines.CoroutineScope, private val onDone: (String) -> Unit) {
    var busy by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var outside by mutableStateOf(false)
    fun run(said: String, block: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            runCatching { block() }.onSuccess { onDone(said) }.onFailure { if (it.calendarCode() == "outside_free_times") outside = true else error = it.userMessage() }
            busy = false
        }
    }
}

@Composable
fun rememberSave(onDone: (String) -> Unit): SaveState {
    val scope = rememberCoroutineScope()
    val done = androidx.compose.runtime.rememberUpdatedState(onDone)
    return remember { SaveState(scope) { done.value(it) } }
}

@Composable
fun TwoTimesText(model: PairModel, span: CalendarSpan, zone: String, now: Long, large: Boolean = false) {
    val t = model.say(span, zone, now)
    Column(Modifier.testTag("calendar-two-times"), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(t.mine, color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = if (large) 22.sp else 17.sp)
        Text(t.theirs ?: "${model.name}’s time zone isn’t known yet", color = Lab.colors.muted, fontSize = if (large) 17.sp else 16.sp)
        if (t.theirNight || t.dayShift != 0) Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (t.theirNight) Flag("🌙 Night for ${model.name}", Color(0xFF312E81), Color.White)
            if (t.dayShift != 0) Flag(if (t.dayShift > 0) "The next day there" else "The day before there", Lab.colors.faint, Lab.colors.ink)
        }
    }
}

@Composable
private fun Flag(text: String, bg: Color, fg: Color) = Text(text, color = fg, fontSize = 14.sp, modifier = Modifier.clip(RoundedCornerShape(50)).background(bg).padding(horizontal = 10.dp, vertical = 3.dp))

@Composable
fun Hint(text: String, modifier: Modifier = Modifier) = Text(text, modifier, color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)

// ---------------------------------------------------------------- what to do with a time

@Composable
fun TimeSheet(model: PairModel, own: CalendarPerson, pairCount: Int, initial: CalendarSpan, intent: TimeIntent, zone: String, now: Long, saves: CalendarSaves, onPickOnGrid: (() -> Unit)?, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val s0 = remember { CalendarZones.wallAt(initial.start, zone) }
    var date by remember { mutableStateOf(s0.date) }
    var from by remember { mutableStateOf(s0.minutes) }
    var minutes by remember { mutableStateOf(((initial.end - initial.start) / 60_000L).toInt()) }
    var note by remember { mutableStateOf("") }
    var repeat by remember { mutableStateOf(1) }
    var onlyPair by remember { mutableStateOf(false) }
    val save = rememberSave(onDone)
    val picked = CalendarPeople.pickTime(date, from, minutes, zone)
    val span = CalendarSpan(picked.start, picked.end)
    val check = model.check(span, now, when (intent) { is TimeIntent.Move -> intent.lesson.id; is TimeIntent.Suggest -> intent.request.lesson_id; else -> null })
    val outside = check.outside.isNotEmpty() || save.outside
    val lessonOk = minutes in ScheduledLessons.MIN_LESSON_MINUTES..ScheduledLessons.MAX_LESSON_MINUTES
    val c = calendarColors
    val verb = when {
        intent is TimeIntent.Suggest -> "Suggest this time"
        intent is TimeIntent.Move -> if (model.tutor) "Move the lesson here" else "Ask to move it here"
        model.tutor -> if (repeat > 1) "Book $repeat lessons" else "Book a lesson"
        else -> "Ask for this time"
    }
    LabFormSheet(
        onDismiss = onDismiss,
        title = when { intent is TimeIntent.Suggest -> "Suggest another time"; intent is TimeIntent.Move -> if (model.tutor) "Move the lesson" else "Ask to move the lesson"; else -> "This time" },
        footerAbove = save.error?.let { e -> { InlineNotice(e, kind = NoticeKind.Error) } },
        footer = {
            if (onPickOnGrid != null) SecondaryPill("On the calendar", Modifier.weight(0.8f).height(52.dp), enabled = !save.busy, onClick = onPickOnGrid)
            PrimaryPill(
                if (save.busy) "Saving…" else if (outside) "$verb anyway" else verb, Modifier.weight(1f).height(52.dp).testTag("calendar-lesson-go"),
                enabled = !save.busy && lessonOk && !check.taken && !check.past, color = if (outside) Color(0xFF92400E) else Lab.colors.accent,
            ) {
                val told = "${model.name} has been told"
                val said = when { intent is TimeIntent.Suggest -> "Suggested to ${model.name}"; !model.tutor -> "Asked ${model.name}"; intent is TimeIntent.Move -> "Moved. $told"; else -> "Booked. $told" }
                save.run(said) { saves.lesson(intent, span, note.trim().ifEmpty { null }, zone, repeat, outside) }
            }
        },
    ) {
        TwoTimesText(model, span, zone, now, large = true)
        DateField("Date", date, zone, Modifier.fillMaxWidth()) { date = it }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TimeField("From", from, Modifier.weight(1f).testTag("calendar-from")) { from = it }
            TimeField("To", (from + minutes) % CalendarZones.DAY_MINUTES, Modifier.weight(1f).testTag("calendar-to")) { to -> minutes = Math.floorMod(to - from, CalendarZones.DAY_MINUTES).let { if (it == 0) CalendarZones.DAY_MINUTES else it } }
        }
        Hint(
            "${CalendarLabels.zoneTime(zone)} · ${lessonLength(minutes)}" +
                (if (picked.skipped) ". The clocks skip ${CalendarZones.clockText(from)} that day, so it starts at ${CalendarLabels.clockAt(span.start, zone)}." else "") +
                (if (picked.twice) ". ${CalendarZones.clockText(from)} comes twice that day; this is the first." else ""),
        )
        val (bg, ink) = when { check.taken || check.past -> Lab.colors.faint to Lab.colors.ink; outside -> c.warn to c.warnInk; else -> c.bothSoft to c.bothInk }
        Text(
            when {
                check.past -> "This time has passed."
                check.taken -> "You already have a lesson then."
                outside -> "${if (check.outside.isEmpty()) "Outside your shared free times" else model.describe(span)}. You can still ${if (model.tutor && intent == TimeIntent.Any) "book it" else "ask"} if you two agreed on it."
                else -> "${model.describe(span)}."
            },
            color = ink, style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(bg).padding(horizontal = 14.dp, vertical = 10.dp).testTag("calendar-status"),
        )
        if (intent == TimeIntent.Any) {
            Text("My free time", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 6.dp))
            val free = model.iAmFree(span)
            val only = if (onlyPair) model.relId else null
            val w = CalendarPeople.spanAsWeekly(own, span, zone)
            ChipRow {
                if (!free) LabChip("✓ I’m free then", Modifier.testTag("calendar-free-once"), enabled = !save.busy && !check.past) { save.run("You’re free then") { saves.date(true, span, zone, only) } }
                if (!free) LabChip("↻ Free every ${CalendarLabels.weekdayName(w.weekday, true)}", Modifier.testTag("calendar-free-weekly"), enabled = !save.busy) {
                    save.run("Free every ${CalendarLabels.weekdayName(w.weekday, true)}") { saves.weekly(listOf(w.weekday), CalendarZones.clockText(w.startMin), endText(w.endMin), own.homeZone ?: zone, null, only, emptyList()) }
                }
                if (free || !model.iSaid) LabChip("✕ I’m not free then", Modifier.testTag("calendar-not-free"), enabled = !save.busy && !check.past) { save.run("You’re not free then") { saves.date(false, span, zone, only) } }
            }
            if (pairCount > 1) CheckRow("Only for ${model.name}. Otherwise everyone you have lessons with sees it", onlyPair) { onlyPair = it }
            if (model.tutor) {
                Text("Repeat weekly", color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
                ChipRow { listOf(1, 4, 8, 12).forEach { n -> LabChip(if (n == 1) "Just once" else "× $n weeks", selected = repeat == n) { repeat = n } } }
            }
        }
        if (!(intent is TimeIntent.Move && model.tutor)) OutlinedTextField(note, { note = it.take(500) }, Modifier.fillMaxWidth(), label = { Text("Note for ${model.name} (optional)") }, singleLine = true)
        if (!lessonOk) Hint("A lesson is between ${ScheduledLessons.MIN_LESSON_MINUTES} minutes and ${ScheduledLessons.MAX_LESSON_MINUTES / 60} hours long.")
    }
}

private fun endText(min: Int) = if (min == CalendarZones.DAY_MINUTES) "24:00" else CalendarZones.clockText(min)

/** One booked lesson: the tutor changes it, the student asks to. */
@Composable
fun LessonDetailSheet(lesson: ScheduledLessonDto, model: PairModel, zone: String, now: Long, online: Boolean, saves: CalendarSaves, onMove: () -> Unit, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val save = rememberSave(onDone)
    var sure by remember { mutableStateOf(false) }
    val on = model.lessons.first { it.lesson.id == lesson.id }
    val asked = model.data.requests.firstOrNull { it.lesson_id == lesson.id }
    val canChange = on.span.end > now && (model.tutor || asked == null)
    LabFormSheet(
        onDismiss = onDismiss,
        title = "Lesson with ${model.name}",
        footerAbove = save.error?.let { e -> { InlineNotice(e, kind = NoticeKind.Error) } },
        footer = if (!canChange) null else {
            {
                if (sure) {
                    SecondaryPill("Keep it", Modifier.weight(1f).height(52.dp), enabled = !save.busy) { sure = false }
                    PrimaryPill(if (model.tutor) "Yes, cancel it" else "Yes, ask ${model.name}", Modifier.weight(1f).height(52.dp).testTag("lesson-cancel-yes"), enabled = online && !save.busy) {
                        save.run(if (model.tutor) "Cancelled. ${model.name} has been told" else "Asked ${model.name}") { saves.cancel(lesson) }
                    }
                } else {
                    SecondaryPill(if (model.tutor) "Cancel" else "Ask to cancel", Modifier.weight(1f).height(52.dp).testTag("lesson-cancel"), enabled = online, danger = true) { sure = true }
                    PrimaryPill(if (model.tutor) "Move it" else "Ask to move", Modifier.weight(1f).height(52.dp).testTag("lesson-move"), enabled = online, onClick = onMove)
                }
            }
        },
    ) {
        TwoTimesText(model, on.span, zone, now, large = true)
        Hint(lessonLength(ScheduledLessons.clampLessonMinutes(lesson.duration_minutes)) + if (lesson.series_id != null) " · one of a weekly series" else "")
        if (!lesson.note.isNullOrBlank()) Text(lesson.note, color = Lab.colors.ink, style = MaterialTheme.typography.bodyLarge)
        if (asked != null) Text(askText(asked, model.name), color = calendarColors.them, fontWeight = FontWeight.Medium)
        if (!online) Hint("Changing a lesson needs a connection.")
    }
}

fun askText(r: LessonTimeRequestDto, name: String): String = when {
    r.awaiting_me && r.rev > 1 -> "$name suggests another time"
    r.awaiting_me -> when (r.kind) { "cancel" -> "$name asks to cancel this lesson"; "move" -> "$name asks to move a lesson to"; else -> "$name asks for a lesson" }
    r.rev > 1 -> "You suggested another time"
    else -> when (r.kind) { "cancel" -> "You asked to cancel this lesson"; "move" -> "You asked to move a lesson to"; else -> "You asked for a lesson" }
}

// ---------------------------------------------------------------- my own side

@Composable
fun WeeklySheet(entries: List<WeeklyHours>, own: CalendarPerson, pairs: List<CalendarPairDto>, deviceZone: String, now: Long, saves: CalendarSaves, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val entry = entries.firstOrNull()
    val home = own.homeZone ?: deviceZone
    var days by remember { mutableStateOf(entries.map { it.weekday }) }
    var from by remember { mutableStateOf(entry?.startMin ?: (18 * 60)) }
    var to by remember { mutableStateOf((entry?.endMin ?: (21 * 60)) % CalendarZones.DAY_MINUTES) }
    var follows by remember { mutableStateOf(entry?.follows ?: true) }
    var who by remember { mutableStateOf(entry?.relationshipId) }
    val save = rememberSave(onDone)
    val pinnedZone = if (entry != null && !entry.follows) entry.timeZone else home
    val zone = if (follows) home else pinnedZone
    val end = if (to > from) to else to + CalendarZones.DAY_MINUTES
    val ok = days.isNotEmpty() && from != to
    SaveSheet(if (entry != null) "Weekly hours" else "When are you free, most weeks?", save, ok, onDismiss, onRemove = if (entry != null) ({ save.run("Removed") { saves.remove("weekly", entries.map { it.id }) } }) else null, onSave = {
        save.run("Your weekly hours are saved") { saves.weekly(days, CalendarZones.clockText(from), endText(end), zone, follows, who, entries.map { it.id }) }
    }) {
        Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            for (d in 1..7) {
                val on = d in days
                Box(
                    Modifier.weight(1f).height(48.dp).clip(RoundedCornerShape(12.dp)).background(if (on) Lab.colors.accent else Lab.colors.background).bouncyClickable { days = if (on) days - d else days + d }
                        .semantics { contentDescription = CalendarLabels.weekdayName(d, true) + if (on) ", chosen" else "" }.testTag("weekday-$d"),
                    contentAlignment = Alignment.Center,
                ) { Text(CalendarLabels.weekdayName(d), color = if (on) Lab.colors.onAccent else Lab.colors.ink, fontSize = 14.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TimeField("From", from, Modifier.weight(1f)) { from = it }
            TimeField("To", to, Modifier.weight(1f)) { to = it }
        }
        // What it comes to for the other person, the next time it happens.
        val pair = pairs.firstOrNull { it.relationship_id == who } ?: pairs.singleOrNull()
        val theirZone = pair?.zone?.takeIf(CalendarZones::known)
        val preview = days.minOrNull()?.takeIf { ok && theirZone != null }?.let { first ->
            val today = CalendarZones.dateAt(now, deviceZone)
            val date = (1..7).map { CalendarZones.addDays(today, it) }.first { CalendarZones.weekdayOf(it) == first }
            CalendarPeople.weeklyOn(own, WeeklyHours("", first, from, end, zone, follows, null), date)?.let { s ->
                val there = CalendarZones.dateAt(s.start, theirZone!!)
                " Next ${CalendarLabels.weekdayName(first)} that is ${CalendarLabels.rangeClock(s.start, s.end, theirZone)}${if (there != date) " ${CalendarLabels.weekdayName(CalendarZones.weekdayOf(there))}" else ""} for ${firstName(pair!!.name)}."
            }
        }
        Hint("${CalendarLabels.zoneTime(zone)}${if (ok && to in 1..from) ", until the next morning" else ""}.${preview ?: ""}${if (own.homeZone == null) " ${CalendarZones.zoneCity(home)} is saved as your home time zone." else ""}")
        Text("When you travel", color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
        RadioRow("They come along: ${CalendarZones.clockText(from)} on the clock wherever I am", follows) { follows = true }
        RadioRow("They stay on ${CalendarLabels.zoneTime(pinnedZone)}", !follows) { follows = false }
        WhoSees(pairs, who) { who = it }
    }
}

@Composable
fun DateSheet(entry: DateEntry?, own: CalendarPerson, pairs: List<CalendarPairDto>, deviceZone: String, now: Long, saves: CalendarSaves, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    var free by remember { mutableStateOf(entry?.free ?: false) }
    var first by remember { mutableStateOf(entry?.startDate ?: CalendarZones.addDays(CalendarZones.dateAt(now, deviceZone), 1)) }
    var last by remember { mutableStateOf(if (entry != null && entry.startMin == null) entry.endDate else first) }
    var allDay by remember { mutableStateOf(entry == null || entry.startMin == null) }
    var from by remember { mutableStateOf(entry?.startMin ?: (10 * 60)) }
    var to by remember { mutableStateOf((entry?.endMin ?: (12 * 60)) % CalendarZones.DAY_MINUTES) }
    var who by remember { mutableStateOf(entry?.relationshipId) }
    val save = rememberSave(onDone)
    val there = CalendarPeople.zoneOn(own, first)
    val zone = if (entry != null && !allDay) entry.timeZone else there ?: deviceZone
    SaveSheet(if (entry != null) "This date" else "One date, or a few", save, if (allDay) last >= first else from != to, onDismiss, onRemove = if (entry != null) ({ save.run("Removed") { saves.remove("dates", listOf(entry.id)) } }) else null, onSave = {
        save.run(if (free) "Free time added" else "You’re not free then") {
            saves.dateEntry(entry?.id, free, first, if (allDay) last else null, if (allDay) null else CalendarZones.clockText(from), if (allDay) null else if (to == 0) "24:00" else CalendarZones.clockText(to), zone, who)
        }
    }) {
        ChipRow {
            LabChip("✕ Not free", selected = !free) { free = false }
            LabChip("✓ Free", selected = free) { free = true }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DateField(if (allDay) "First day" else "Date", first, deviceZone, Modifier.weight(1f)) { first = it; if (last < it) last = it }
            if (allDay) DateField("Last day", last, deviceZone, Modifier.weight(1f)) { last = it }
        }
        CheckRow("All day", allDay) { allDay = it }
        if (!allDay) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TimeField("From", from, Modifier.weight(1f)) { from = it }
            TimeField("To", to, Modifier.weight(1f)) { to = it }
        }
        Hint("${CalendarLabels.zoneTime(zone)}${if (zone != deviceZone && there == zone) ", where you’ll be then" else ""}. This counts over your weekly hours.")
        WhoSees(pairs, who) { who = it }
    }
}

@Composable
fun TripSheet(entry: CalendarTrip?, own: CalendarPerson, deviceZone: String, now: Long, saves: CalendarSaves, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val today = CalendarZones.dateAt(now, deviceZone)
    var zone by remember { mutableStateOf(entry?.timeZone) }
    var first by remember { mutableStateOf(entry?.startDate ?: CalendarZones.addDays(today, 7)) }
    var last by remember { mutableStateOf(if (entry != null) entry.endDate else CalendarZones.addDays(today, 13)) }
    var hours by remember { mutableStateOf(entry?.hours ?: HoursMode.CLOCK) }
    val save = rememberSave(onDone)
    SaveSheet(entry?.let { "Trip to ${CalendarZones.zoneCity(it.timeZone)}" } ?: "Plan a trip", save, zone != null && (last == null || last!! >= first), onDismiss, onRemove = if (entry != null) ({ save.run("Trip removed") { saves.remove("trips", listOf(entry.id)) } }) else null, onSave = {
        save.run("${CalendarZones.zoneCity(zone!!)} is in your calendar") { saves.trip(entry?.id, zone!!, first, last, hours) }
    }) {
        ZonePicker("Where", zone, own.trips.map { it.timeZone }, now) { zone = it }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DateField("First day there", first, deviceZone, Modifier.weight(1f)) { first = it; if (last != null && last!! < it) last = it }
            DateField("Last day there", last, deviceZone, Modifier.weight(1f)) { last = it }
        }
        CheckRow("I don’t know the last day yet", last == null) { last = if (it) null else first }
        val home = own.homeZone
        if (zone != null && home != null) HoursChoice(own, zone!!, home, hours) { hours = it }
        Hint("Booked lessons never move. The people you have lessons with see your local time for those days.")
    }
}

@Composable
fun HomeZoneSheet(own: CalendarPerson, deviceZone: String, now: Long, saves: CalendarSaves, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    var zone by remember { mutableStateOf(own.homeZone ?: deviceZone) }
    var hours by remember { mutableStateOf(HoursMode.CLOCK) }
    val save = rememberSave(onDone)
    SaveSheet("Home time zone", save, zone != own.homeZone, onDismiss, onRemove = null, onSave = { save.run("Home is ${CalendarZones.zoneCity(zone)}") { saves.home(zone, hours) } }) {
        ZonePicker("Where you live", zone, listOfNotNull(own.homeZone, deviceZone), now) { zone = it }
        own.homeZone?.let { old -> if (zone != old) HoursChoice(own, zone, old, hours) { hours = it } }
        Hint("For a visit, plan a trip instead. This is also the time zone on your profile.")
    }
}

@Composable
private fun HoursChoice(own: CalendarPerson, zone: String, home: String, value: HoursMode, onChange: (HoursMode) -> Unit) {
    val w = own.weekly.firstOrNull { it.follows } ?: return
    val text = CalendarPeople.weeklyText(w.startMin, w.endMin)
    Text("My weekly hours there", color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
    RadioRow("Same clock time: $text in ${CalendarZones.zoneCity(zone)}", value == HoursMode.CLOCK) { onChange(HoursMode.CLOCK) }
    RadioRow("Same moment as before: $text ${CalendarLabels.zoneTime(home)}", value == HoursMode.MOMENT) { onChange(HoursMode.MOMENT) }
}

@Composable
private fun SaveSheet(title: String, save: SaveState, canSave: Boolean, onDismiss: () -> Unit, onRemove: (() -> Unit)?, onSave: () -> Unit, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    LabFormSheet(
        onDismiss = onDismiss, title = title,
        footerAbove = save.error?.let { e -> { InlineNotice(e, kind = NoticeKind.Error) } },
        footer = {
            if (onRemove != null) SecondaryPill("Remove", Modifier.weight(0.7f).height(52.dp), enabled = !save.busy, danger = true, onClick = onRemove)
            PrimaryPill(if (save.busy) "Saving…" else "Save", Modifier.weight(1f).height(52.dp).testTag("entry-save"), enabled = canSave && !save.busy, onClick = onSave)
        },
        content = content,
    )
}

// ---------------------------------------------------------------- fields

@Composable
private fun WhoSees(pairs: List<CalendarPairDto>, value: String?, onChange: (String?) -> Unit) {
    if (pairs.size < 2 && value == null) return
    Text("Who sees it", color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
    ChipRow {
        LabChip("Everyone", selected = value == null) { onChange(null) }
        pairs.forEach { p -> LabChip("Only ${firstName(p.name)}", selected = value == p.relationship_id) { onChange(p.relationship_id) } }
    }
}

@Composable
private fun RadioRow(text: String, selected: Boolean, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).bouncyClickable(onClick = onClick), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    RadioButton(selected, onClick = null)
    Text(text, color = Lab.colors.ink, style = MaterialTheme.typography.bodyLarge)
}

@Composable
private fun CheckRow(text: String, checked: Boolean, onChange: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).bouncyClickable { onChange(!checked) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    Checkbox(checked, onCheckedChange = null)
    Text(text, color = Lab.colors.ink, style = MaterialTheme.typography.bodyMedium)
}

@Composable
private fun Field(label: String, value: String, modifier: Modifier, onClick: () -> Unit) = Column(
    modifier.clip(RoundedCornerShape(12.dp)).background(Lab.colors.background).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).bouncyClickable(onClick = onClick).heightIn(min = 56.dp).padding(horizontal = 14.dp, vertical = 8.dp),
) {
    Text(label, color = Lab.colors.muted, style = MaterialTheme.typography.labelMedium)
    Text(value, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
}

@Composable
fun DateField(label: String, value: String?, zone: String, modifier: Modifier = Modifier, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Field(label, value?.let(CalendarLabels::dateText) ?: "Not known", modifier) { open = true }
    if (open) {
        val today = CalendarZones.dateAt(System.currentTimeMillis(), zone)
        DatePickerSheet(value ?: today, CalendarZones.addDays(today, -1), onPick = { onPick(it); open = false }, onDismiss = { open = false })
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimeField(label: String, minutes: Int, modifier: Modifier = Modifier, onPick: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Field(label, CalendarZones.clockText(minutes), modifier) { open = true }
    if (open) {
        val state = rememberTimePickerState(initialHour = minutes / 60 % 24, initialMinute = minutes % 60, is24Hour = true)
        AlertDialog(
            onDismissRequest = { open = false },
            containerColor = Lab.colors.card,
            confirmButton = { TextButton(onClick = { onPick(state.hour * 60 + state.minute); open = false }) { Text("OK", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold) } },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel", color = Lab.colors.muted) } },
            text = { TimeInput(state) },
        )
    }
}

private val ALSO = mapOf(
    "Asia/Shanghai" to "beijing shenzhen guangzhou chengdu china", "Asia/Kolkata" to "delhi mumbai bangalore india", "America/New_York" to "boston washington miami", "America/Los_Angeles" to "san francisco seattle california",
    "America/Chicago" to "houston dallas texas", "Europe/London" to "uk england scotland", "Asia/Tokyo" to "osaka kyoto japan", "Europe/Berlin" to "munich hamburg germany", "Europe/Paris" to "france", "Europe/Madrid" to "barcelona spain",
)
private val allZones by lazy { ZoneId.getAvailableZoneIds().filter { '/' in it && !it.startsWith("Etc/") && !it.startsWith("SystemV/") && !it.startsWith("US/") && CalendarZones.canonicalZone(it) != null }.sorted() }

/** Type a city; the chosen place, then what matches (web: ZonePicker.tsx). */
@Composable
fun ZonePicker(label: String, value: String?, suggestions: List<String>, now: Long, onChange: (String) -> Unit) {
    var q by remember { mutableStateOf("") }
    val words = q.trim().lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
    val found = if (words.isEmpty()) (listOfNotNull(value) + suggestions).distinct().take(4) else allZones
        .filter { z -> "$z ${CalendarZones.zoneCity(z)} ${ALSO[z] ?: ""}".lowercase().replace('_', ' ').let { hay -> words.all { it in hay } } }
        .sortedWith(compareBy({ !CalendarZones.zoneCity(it).lowercase().startsWith(words[0]) }, { CalendarZones.zoneCity(it) })).distinctBy { CalendarZones.zoneCity(it) }.take(5)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().testTag("zone-search"), label = { Text(label) }, placeholder = { Text("Type a city") }, singleLine = true)
        found.forEach { z ->
            val on = z == value
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (on) Lab.colors.accentSoft else Lab.colors.background).border(if (on) 2.dp else 1.dp, if (on) Lab.colors.accent else Lab.colors.cardBorder, RoundedCornerShape(12.dp))
                    .bouncyClickable { onChange(z); q = "" }.heightIn(min = 48.dp).padding(horizontal = 14.dp).testTag("zone-option"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(CalendarZones.zoneCity(z), Modifier.weight(1f), color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
                Text("${CalendarLabels.clockAt(now, z)} now", color = Lab.colors.muted, textAlign = TextAlign.End)
            }
        }
        if (found.isEmpty()) Hint(if (q.isEmpty()) "Type a city to find it." else "No city by that name. Try the biggest one nearby.")
    }
}
