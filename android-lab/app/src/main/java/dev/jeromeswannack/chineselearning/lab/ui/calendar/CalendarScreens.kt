package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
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
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTravel
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTrip
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.core.calendar.DateEntry
import dev.jeromeswannack.chineselearning.lab.core.calendar.HoursMode
import dev.jeromeswannack.chineselearning.lab.core.calendar.WeeklyHours
import dev.jeromeswannack.chineselearning.lab.data.api.CalendarPairDto
import dev.jeromeswannack.chineselearning.lab.data.api.MyCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.PairCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.isoMs
import dev.jeromeswannack.chineselearning.lab.ui.connections.Avatar
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabToast
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

data class CalendarUi(
    val mine: MyCalendarDto?,
    val pair: PairCalendarDto? = null,
    /** This phone's zone: everything is shown on its clock. */
    val zone: String,
    val now: Long,
    val online: Boolean = true,
    val question: CalendarTravel.Question? = null,
    /** The pair has ended (or was never mine). */
    val gone: Boolean = false,
    val error: String? = null,
    val toast: String? = null,
    /** The day on screen; its week is what is loaded. */
    val day: String,
)

data class CalendarActions(
    val onBack: () -> Unit = {},
    val onOpenPair: (String) -> Unit = {},
    val onConnections: () -> Unit = {},
    val onDay: (String) -> Unit = {},
    val onTravelAnswer: (choice: String, dated: Boolean) -> Unit = { _, _ -> },
    val onDone: (String) -> Unit = {},
    val onRetry: () -> Unit = {},
)

/** `/calendar`: whose calendar, and my own times, which count for everyone (web: CalendarPage `Everyone`). */
@Composable
fun CalendarPeopleScreen(ui: CalendarUi, actions: CalendarActions, saves: CalendarSaves) {
    val mine = ui.mine
    Box {
        LabScreen("Lesson calendar", onBack = actions.onBack) {
            if (mine == null) {
                item { if (ui.error != null) InlineNotice(ui.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = actions.onRetry) else if (ui.online) LoadingState() else EmptyState("📴", "You’re offline", body = "Your calendar opens here once it has loaded with a connection.") }
                return@LabScreen
            }
            if (ui.question != null) item { TravelCard(ui.question, mine.me.toPerson(), ui.now, ui.online, saves, actions.onTravelAnswer, actions.onDone) }
            if (mine.pairs.isEmpty()) item { EmptyState("🗓️", "Nobody to plan with yet", body = "A calendar opens for you and each tutor or student you’re connected with.", actionLabel = "Tutors & connections", onAction = actions.onConnections) }
            items(mine.pairs.size) { i -> PersonRow(mine.pairs[i], ui) { actions.onOpenPair(mine.pairs[i].relationship_id) } }
            item { MyTimes(mine, ui.zone, ui.now, ui.online, saves, actions.onDone) }
        }
        LabToast(ui.toast, Modifier.align(Alignment.BottomCenter).padding(bottom = 24.dp))
    }
}

@Composable
private fun PersonRow(p: CalendarPairDto, ui: CalendarUi, onClick: () -> Unit) {
    val next = p.next_lesson_at?.let(::isoMs)
    val there = p.zone?.takeIf(CalendarZones::known)
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).bouncyClickable(onClick = onClick).padding(14.dp).testTag("calendar-person"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Avatar(p.name, null, size = 48.dp)
        Column(Modifier.weight(1f)) {
            Text(p.name, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
            Text(there?.let { "${CalendarLabels.clockAt(ui.now, it)} there now" } ?: if (p.my_role == "tutor") "Your student" else "Your tutor", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
            if (next != null) Text("Next lesson ${CalendarLabels.dateTextFrom(CalendarZones.dateAt(next, ui.zone), CalendarZones.dateAt(ui.now, ui.zone))} ${CalendarLabels.clockAt(next, ui.zone)}", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
        }
        if (p.awaiting_me > 0) Text("${p.awaiting_me} to answer", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.clip(RoundedCornerShape(50)).background(Color(0xFF2563EB)).padding(horizontal = 10.dp, vertical = 4.dp))
    }
}

private sealed interface OpenSheet {
    data class Time(val span: CalendarSpan, val intent: TimeIntent) : OpenSheet
    data class Lesson(val lesson: ScheduledLessonDto) : OpenSheet
}

/** `/calendar/:relId`: the two of us (web: CalendarPage `PairCalendarPage`). */
@Composable
fun PairCalendarScreen(ui: CalendarUi, actions: CalendarActions, saves: CalendarSaves) {
    val model = remember(ui.pair) { ui.pair?.let(::PairModel) }
    val own = remember(ui.mine) { ui.mine?.me?.toPerson() ?: CalendarPerson(null) }
    var sheet by remember { mutableStateOf<OpenSheet?>(null) }
    var picking by remember { mutableStateOf<TimeIntent?>(null) }
    /** Looking at a trip's weeks on the clock there. */
    var thereZone by rememberSaveable { mutableStateOf<String?>(null) }
    val week = CalendarZones.weekDates(ui.day)
    val middle = CalendarZones.instantAt(week[3], 12 * 60, ui.zone)
    val elsewhere = CalendarPeople.tripAt(own.trips, middle)?.timeZone?.takeIf { !CalendarZones.sameClock(it, ui.zone, middle) }
    val zone = thereZone?.takeIf { it == elsewhere } ?: ui.zone
    val done: (String) -> Unit = { said ->
        sheet = null
        picking = null
        actions.onDone(said)
    }
    Box {
        LabScreen(model?.let { "You and ${it.name}" } ?: "Lesson calendar", onBack = actions.onBack) {
            if (model == null) {
                item {
                    when {
                        ui.gone -> EmptyState("🗓️", "This calendar isn’t there", body = "It belongs to two people who are connected. When that ends, so does the calendar.")
                        ui.error != null -> InlineNotice(ui.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = actions.onRetry)
                        ui.online -> LoadingState()
                        else -> EmptyState("📴", "You’re offline", body = "This week isn’t kept on this phone.")
                    }
                }
                return@LabScreen
            }
            item { ZoneLine(model, zone, ui.now) }
            if (!ui.online) item { InlineNotice("No connection. This is the last copy; changing anything needs one.") }
            else if (ui.error != null) item { InlineNotice(ui.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = actions.onRetry) }
            if (ui.question != null && ui.mine != null) item { TravelCard(ui.question, own, ui.now, ui.online, saves, actions.onTravelAnswer, done) }
            val requests = model.data.requests.sortedByDescending { it.awaiting_me }
            items(requests.size, key = { "${requests[it].id}:${requests[it].rev}" }) { i ->
                val r = requests[i]
                RequestCard(r, model, zone, ui.now, ui.online, saves, onSuggest = { sheet = OpenSheet.Time(r.span, TimeIntent.Suggest(r)) }, onDone = done)
            }
            val span = CalendarSpan(CalendarZones.edgeAt(week[0], 0, zone), CalendarZones.edgeAt(week[6], 1440, zone))
            item { SuitsBothCard(model, span, zone, ui.now, ui.online, onPick = { sheet = OpenSheet.Time(it, picking ?: TimeIntent.Any) }) }
            if (picking != null) item {
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(calendarColors.lesson).padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Tap the new time below.", Modifier.weight(1f), color = Color.White)
                    Text("Stop", color = Color.White, fontWeight = FontWeight.SemiBold, modifier = Modifier.bouncyClickable { picking = null }.padding(16.dp))
                }
            }
            item { WeekBar(week, ui, zone, actions.onDay) }
            weekNotes(model, span, zone, ui.now, elsewhere, zone != ui.zone, ui.zone) { thereZone = if (zone != ui.zone) null else elsewhere }?.let { notes -> item { notes() } }
            item {
                BoxWithConstraints {
                    val wide = maxWidth >= 600.dp
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (!wide) DayStrip(week, ui.day, CalendarZones.dateAt(ui.now, zone), model, zone, actions.onDay)
                        CalendarGrid(
                            model, if (wide) week else listOf(ui.day), zone, ui.now, (sheet as? OpenSheet.Time)?.span, readOnly = !ui.online,
                            onChoose = { s ->
                                // Answering or moving keeps the lesson's length wherever it is dropped.
                                val length = when (val p = picking) { is TimeIntent.Suggest -> p.request.duration_minutes; is TimeIntent.Move -> p.lesson.duration_minutes.toInt(); else -> null }
                                sheet = OpenSheet.Time(if (length != null) s.copy(end = s.start + length * 60_000L) else s, picking ?: TimeIntent.Any)
                            },
                            onLesson = { sheet = OpenSheet.Lesson(it) },
                            onRequest = { },
                        )
                        if (ui.online) Row(verticalAlignment = Alignment.CenterVertically) {
                            Hint("Tap a time, or hold and drag for a longer one.", Modifier.weight(1f))
                            // The same without the grid, for TalkBack and a keyboard.
                            LabChip("＋ Time", Modifier.testTag("calendar-choose-time")) { CalendarPeople.pickSpan(ui.day, 18 * 60, 19 * 60, zone)?.let { sheet = OpenSheet.Time(it, picking ?: TimeIntent.Any) } }
                        }
                    }
                }
            }
            if (ui.mine != null) item { MyTimes(ui.mine, ui.zone, ui.now, ui.online, saves, done) }
        }
        LabToast(ui.toast, Modifier.align(Alignment.BottomCenter).padding(bottom = 24.dp))
    }
    if (model != null) when (val s = sheet) {
        is OpenSheet.Time -> TimeSheet(
            model, own, ui.mine?.pairs?.size ?: 1, s.span, s.intent, zone, ui.now, saves,
            onPickOnGrid = if (s.intent == TimeIntent.Any) null else ({ picking = s.intent; sheet = null }), onDismiss = { sheet = null }, onDone = done,
        )
        is OpenSheet.Lesson -> if (model.lessons.any { it.lesson.id == s.lesson.id }) LessonDetailSheet(
            s.lesson, model, zone, ui.now, ui.online, saves,
            onMove = { sheet = OpenSheet.Time(CalendarSpan(isoMs(s.lesson.starts_at), isoMs(s.lesson.ends_at)), TimeIntent.Move(s.lesson)) }, onDismiss = { sheet = null }, onDone = done,
        )
        null -> Unit
    }
}

@Composable
private fun ZoneLine(model: PairModel, zone: String, now: Long) {
    val theirs = model.theirZone(now)
    Text(
        "Shown in ${CalendarLabels.zoneTime(zone)}. " + when {
            theirs == null -> "${model.name}’s time zone isn’t known yet."
            CalendarZones.sameClock(theirs, zone, now) -> "${model.name} has the same time."
            else -> "${model.name}: ${CalendarLabels.clockAt(now, theirs)} now in ${CalendarZones.zoneCity(theirs)}, ${CalendarZones.aheadText(zone, theirs, now)}."
        },
        color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("calendar-zone-line"),
    )
}

@Composable
private fun WeekBar(week: List<String>, ui: CalendarUi, zone: String, onDay: (String) -> Unit) {
    val today = CalendarZones.dateAt(ui.now, zone)
    @Composable fun arrow(sign: String, days: Int, says: String, tag: String) = Text(
        sign, fontSize = 26.sp, color = Lab.colors.ink, textAlign = TextAlign.Center,
        modifier = Modifier.size(48.dp).bouncyClickable { onDay(CalendarZones.addDays(ui.day, days)) }.semantics { contentDescription = says }.testTag(tag).padding(top = 4.dp),
    )
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        arrow("‹", -7, "The week before", "week-back")
        Text(CalendarLabels.weekText(week), color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 17.sp)
        arrow("›", 7, "The week after", "week-next")
        Box(Modifier.weight(1f))
        if (today !in week) LabChip("Today") { onDay(today) }
    }
}

/** What is different this week: a clock change on either side, someone's trip. Null = nothing. */
private fun weekNotes(model: PairModel, span: CalendarSpan, zone: String, now: Long, elsewhere: String?, showingThere: Boolean, deviceZone: String, onSwitch: () -> Unit): (@Composable () -> Unit)? {
    fun day(ms: Long, z: String) = CalendarLabels.dateText(CalendarZones.dateAt(ms, z))
    val notes = buildList {
        for (ch in CalendarZones.clockChanges(zone, span.start, span.end)) add("Your clocks go ${if (ch.minutes > 0) "forward" else "back"} ${CalendarZones.spanText(ch.minutes)} on ${day(ch.at, zone)}.")
        val theirs = model.theirZone(span.start)
        if (theirs != null && theirs != zone) for (ch in CalendarZones.clockChanges(theirs, span.start, span.end)) {
            val gap = CalendarZones.minutesAhead(zone, theirs, ch.at + 60_000)
            add("${model.name}’s clocks go ${if (ch.minutes > 0) "forward" else "back"} ${CalendarZones.spanText(ch.minutes)} on ${day(ch.at, theirs)}${if (gap != 0) ": ${CalendarZones.spanText(gap)} ${if (gap > 0) "ahead of" else "behind"} you from then" else ""}.")
        }
        val lastDay = CalendarZones.dateAt(span.end - 1, zone)
        // A flight home in the week's last hours is next week's news.
        val moves = model.theirZones.zipWithNext().mapNotNull { (before, z) ->
            val there = z.zone?.takeIf { z.start > span.start && z.start < span.end } ?: return@mapNotNull null
            (there to maxOf(CalendarZones.dateAt(z.start, before.zone ?: there), CalendarZones.dateAt(z.start, there))).takeIf { it.second <= lastDay }
        }
        val thereNow = model.theirZone(now)
        if (theirs != null && thereNow != null && theirs != thereNow) add("${model.name} is in ${CalendarZones.zoneCity(theirs)} ${if (moves.isNotEmpty()) "at first" else "this week"}.")
        for ((there, date) in moves) add("${model.name} is in ${CalendarZones.zoneCity(there)} from ${CalendarLabels.dateText(date)}.")
    }
    if (notes.isEmpty() && elsewhere == null) return null
    return {
        val c = calendarColors
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(c.warn).padding(horizontal = 14.dp, vertical = 10.dp).testTag("calendar-notes"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            notes.forEach { Text("🕑 $it", color = c.warnInk, style = MaterialTheme.typography.bodyMedium) }
            if (elsewhere != null) {
                Text("✈ You’ll be in ${CalendarZones.zoneCity(elsewhere)}. Times below are in ${CalendarLabels.zoneTime(zone)}.", color = c.warnInk, style = MaterialTheme.typography.bodyMedium)
                Text("Show ${CalendarLabels.zoneTime(if (showingThere) deviceZone else elsewhere)}", color = c.warnInk, fontWeight = FontWeight.Bold, modifier = Modifier.bouncyClickable(onClick = onSwitch).padding(vertical = 10.dp).testTag("calendar-switch-zone"))
            }
        }
    }
}

@Composable
private fun DayStrip(days: List<String>, day: String, today: String, model: PairModel, zone: String, onDay: (String) -> Unit) {
    val c = calendarColors
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        days.forEach { d ->
            val r = CalendarZones.dayRange(d, zone)
            fun has(s: List<CalendarSpan>) = s.any { it.start < r.end && it.end > r.start }
            val lesson = has(model.lessons.map { it.span })
            val both = has(model.both)
            val mine = has(model.mine)
            val on = d == day
            Column(
                Modifier.weight(1f).height(66.dp).clip(RoundedCornerShape(14.dp)).background(if (on) c.lesson else Color.Transparent).bouncyClickable { onDay(d) }
                    .semantics { contentDescription = CalendarLabels.dateText(d) + (if (lesson) ", lesson" else "") + if (both) ", both free" else if (mine) ", you are free" else "" }.testTag("day-$d"),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
            ) {
                Text(CalendarLabels.weekdayName(CalendarZones.weekdayOf(d)), color = if (on) Color.White else Lab.colors.muted, fontSize = 13.sp)
                Text("${d.takeLast(2).toInt()}", color = if (on) Color.White else if (d == today) Lab.colors.accent else Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Box(Modifier.padding(top = 3.dp).width(18.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(if (lesson) (if (on) Color.White else c.lesson) else if (both) (if (on) c.bothSoft else c.both) else if (mine) c.me.copy(alpha = 0.55f) else Color.Transparent))
            }
        }
    }
}

// ---------------------------------------------------------------- my own side

private sealed interface OpenMine {
    data class Weekly(val entries: List<WeeklyHours>) : OpenMine
    data class Date(val entry: DateEntry?) : OpenMine
    data class Trip(val entry: CalendarTrip?) : OpenMine
    data object Home : OpenMine
}

fun dateEntryText(d: DateEntry): String {
    val days = if (d.startDate == d.endDate) CalendarLabels.dateText(d.startDate) else "${CalendarLabels.dateText(d.startDate)} – ${CalendarLabels.dateText(d.endDate)}"
    val from = d.startMin ?: return days
    val to = d.endMin ?: return days
    val end = if (to == 1440) "24:00" else CalendarZones.clockText(to)
    val start = CalendarZones.clockText(from)
    return if (d.startDate == d.endDate || (CalendarZones.addDays(d.startDate, 1) == d.endDate && to <= from)) "${CalendarLabels.dateText(d.startDate)}, $start–$end"
    else "${CalendarLabels.dateText(d.startDate)} $start – ${CalendarLabels.dateText(d.endDate)} $end"
}

/** My weekly hours, single dates and where I'll be (web: MyTimes.tsx). */
@Composable
fun MyTimes(mine: MyCalendarDto, deviceZone: String, now: Long, online: Boolean, saves: CalendarSaves, onDone: (String) -> Unit) {
    val own = remember(mine) { mine.me.toPerson() }
    var open by remember { mutableStateOf<OpenMine?>(null) }
    val since = CalendarZones.addDays(CalendarZones.dateAt(now, deviceZone), -1)
    val today = CalendarZones.dateAt(now, deviceZone)
    fun only(id: String?) = id?.let { rel -> mine.pairs.firstOrNull { it.relationship_id == rel } }?.let { "only for ${firstName(it.name)}" }
    val done: (String) -> Unit = { open = null; onDone(it) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Group("My weekly hours", "＋ Weekly hours", online, "add-weekly", { open = OpenMine.Weekly(emptyList()) }) {
            if (own.weekly.isEmpty()) Hint("When could you have lessons, most weeks?", Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            CalendarPeople.groupWeekly(own.weekly).forEach { g ->
                val w = g[0]
                EntryRow(CalendarLabels.weekdaysText(g.map { it.weekday }), CalendarPeople.weeklyText(w.startMin, w.endMin), listOfNotNull(if (!w.follows) "always ${CalendarLabels.zoneTime(w.timeZone)}" else null, only(w.relationshipId)), online, "weekly-row") { open = OpenMine.Weekly(g) }
            }
        }
        Group("Single dates", "＋ Free or not free", online, "add-date", { open = OpenMine.Date(null) }) {
            own.dates.filter { it.endDate >= since }.forEach { d -> EntryRow(if (d.free) "✓ Free" else "✕ Not free", dateEntryText(d), listOfNotNull(only(d.relationshipId)), online, "date-row") { open = OpenMine.Date(d) } }
        }
        Group("Where I am", "✈ Plan a trip", online && own.homeZone != null, "add-trip", { open = OpenMine.Trip(null) }) {
            EntryRow("Home", own.homeZone?.let(CalendarLabels::zoneTime) ?: "not set yet", emptyList(), online, "home-zone-row") { open = OpenMine.Home }
            own.trips.filter { it.endDate == null || it.endDate!! >= since }.forEach { t ->
                val hours = if (own.weekly.none { it.follows }) null else if (t.hours == HoursMode.CLOCK) "weekly hours on the clock there" else "weekly hours stay on home time"
                EntryRow("✈ ${CalendarZones.zoneCity(t.timeZone)}", CalendarLabels.tripText(t.startDate, t.endDate, today), listOfNotNull(hours), online, "trip-row") { open = OpenMine.Trip(t) }
            }
        }
    }
    when (val o = open) {
        is OpenMine.Weekly -> WeeklySheet(o.entries, own, mine.pairs, deviceZone, now, saves, { open = null }, done)
        is OpenMine.Date -> DateSheet(o.entry, own, mine.pairs, deviceZone, now, saves, { open = null }, done)
        is OpenMine.Trip -> TripSheet(o.entry, own, deviceZone, now, saves, { open = null }, done)
        OpenMine.Home -> HomeZoneSheet(own, deviceZone, now, saves, { open = null }, done)
        null -> Unit
    }
}

@Composable
private fun Group(title: String, add: String, enabled: Boolean, tag: String, onAdd: () -> Unit, rows: @Composable () -> Unit) = LabCard {
    Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 16.dp, top = 14.dp, bottom = 4.dp))
    rows()
    SecondaryPill(add, Modifier.fillMaxWidth().padding(12.dp).testTag(tag), enabled = enabled, onClick = onAdd)
}

@Composable
private fun EntryRow(title: String, value: String, notes: List<String>, enabled: Boolean, tag: String, onClick: () -> Unit) = Row(
    Modifier.fillMaxWidth().bouncyClickable(enabled = enabled, onClick = onClick).heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 8.dp).testTag(tag), verticalAlignment = Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
            Text(value, color = Lab.colors.ink, style = MaterialTheme.typography.bodyLarge)
        }
        if (notes.isNotEmpty()) Text(notes.joinToString(" · "), color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
    }
    Text("›", color = Lab.colors.muted, fontSize = 20.sp)
}
