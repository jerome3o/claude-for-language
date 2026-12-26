package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPerson
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpans
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTravel
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.core.calendar.HoursMode
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.isoMs
import dev.jeromeswannack.chineselearning.lab.ui.kit.ChipRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

private val CARD = RoundedCornerShape(18.dp)

/** "You're in Tokyo now" (web: TravelCard.tsx; when it is asked: core CalendarTravel). [onAnswer] = clock | moment | yes | not_now. */
@Composable
fun TravelCard(q: CalendarTravel.Question, own: CalendarPerson, now: Long, online: Boolean, saves: CalendarSaves, onAnswer: (choice: String, dated: Boolean) -> Unit, onDone: (String) -> Unit, modifier: Modifier = Modifier) {
    val c = calendarColors
    val here = CalendarZones.zoneCity(q.zone)
    val there = q.expected?.let(CalendarZones::zoneCity) ?: ""
    var until by remember(q.key) { mutableStateOf<String?>(null) }
    val save = rememberSave(onDone)
    val on = online && !save.busy
    fun go(hours: HoursMode?) {
        save.run(if (q.kind == CalendarTravel.Kind.BACK) "Welcome back" else "Your calendar is in $here now") {
            saves.arrived(q.zone, hours, until)
            onAnswer(hours?.wire ?: "yes", until != null)
        }
    }
    Column(modifier.fillMaxWidth().clip(CARD).background(c.warn).padding(16.dp).testTag("travel-question"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        @Composable fun title(t: String) = Text(t, color = c.warnInk, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        @Composable fun line(t: String) = Text(t, color = c.warnInk, style = MaterialTheme.typography.bodyMedium)
        when (q.kind) {
            CalendarTravel.Kind.HOME -> {
                title("Is $here home?")
                line("Then the people you have lessons with see your local time beside every lesson.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryPill("Yes, $here", Modifier.weight(1f).testTag("travel-yes"), enabled = on) { save.run("Home is $here") { saves.home(q.zone, HoursMode.CLOCK); onAnswer("yes", false) } }
                    SecondaryPill("Not now", Modifier.weight(0.7f), enabled = !save.busy) { onAnswer("not_now", false) }
                }
            }
            CalendarTravel.Kind.BACK, CalendarTravel.Kind.EARLY -> {
                val back = q.kind == CalendarTravel.Kind.BACK
                title(if (back) "Back in $here?" else "In $here already?")
                line(if (back) "Your calendar still has you in $there. Your weekly hours go back to $here time." else "Your trip there starts later in your calendar. It can start today.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryPill(if (back) "Yes, I’m back" else "Start it today", Modifier.weight(1f).testTag("travel-yes"), enabled = on) { go(null) }
                    SecondaryPill("No", Modifier.weight(0.5f), enabled = !save.busy) { onAnswer("not_now", false) }
                }
            }
            CalendarTravel.Kind.MOVED -> {
                title("You’re in $here now")
                val ex = q.example
                if (ex != null) {
                    line("Your calendar has you in $there. What should your weekly hours do, like ${ex.before}?")
                    Choice("Same clock time here", "${ex.clock}, $here time", on, "travel-clock") { go(HoursMode.CLOCK) }
                    Choice("Same moment as before", "${ex.moment}, $here time", on, "travel-moment") { go(HoursMode.MOMENT) }
                } else {
                    line("Your calendar has you in $there. The people you have lessons with see your local time from there.")
                    PrimaryPill("Show $here time", Modifier.fillMaxWidth().testTag("travel-yes"), enabled = on) { go(HoursMode.CLOCK) }
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DateField("Last day here", until, q.zone, Modifier.weight(1f)) { until = it }
                    Text("No, just this phone", color = c.warnInk, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f).bouncyClickable(enabled = !save.busy) { onAnswer("not_now", false) }.padding(vertical = 14.dp, horizontal = 8.dp).testTag("travel-not-now"))
                }
                line("Booked lessons don’t move. Home stays ${own.homeZone?.let(CalendarZones::zoneCity) ?: "as it is"}.")
            }
        }
        save.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
        if (!online) line("Saving this needs a connection.")
    }
}

@Composable
private fun Choice(title: String, detail: String, enabled: Boolean, tag: String, onClick: () -> Unit) = Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.outline, RoundedCornerShape(14.dp)).bouncyClickable(enabled = enabled, onClick = onClick).heightIn(min = 60.dp).padding(horizontal = 14.dp, vertical = 10.dp).testTag(tag),
) {
    Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
    Text(detail, color = Lab.colors.muted, fontSize = 15.sp)
}

/** A lesson time someone asked for: whose turn it is, and the answers (web: Requests.tsx RequestCard). */
@Composable
fun RequestCard(r: LessonTimeRequestDto, model: PairModel, zone: String, now: Long, online: Boolean, saves: CalendarSaves, onSuggest: () -> Unit, onDone: (String) -> Unit, modifier: Modifier = Modifier) {
    val c = calendarColors
    val save = rememberSave(onDone)
    val check = if (r.kind == "cancel") null else model.check(r.span, now, r.lesson_id)
    val on = online && !save.busy
    val told = "${model.name} has been told"
    Column(
        modifier.fillMaxWidth().clip(CARD).background(if (r.awaiting_me) c.meSoft else Lab.colors.card).border(1.dp, if (r.awaiting_me) c.me.copy(alpha = 0.5f) else Lab.colors.outline, CARD).padding(16.dp).testTag("lesson-request"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(askText(r, model.name), color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleMedium)
        TwoTimesText(model, r.span, zone, now)
        if (r.kind == "move" && r.lesson_starts_at != null && r.lesson_ends_at != null) Hint("It is ${model.say(CalendarSpan(isoMs(r.lesson_starts_at), isoMs(r.lesson_ends_at)), zone, now).mine} now.")
        if (!r.note.isNullOrBlank()) Text("“${r.note}”", color = Lab.colors.ink, style = MaterialTheme.typography.bodyLarge)
        if (r.awaiting_me && check != null && (check.taken || CalendarLabels.Whose.ME in check.outside)) Text(if (check.taken) "You already have a lesson then." else "Outside the free times you shared.", color = c.them, fontWeight = FontWeight.Medium)
        save.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
        if (r.awaiting_me) {
            PrimaryPill(when (r.kind) { "cancel" -> "Yes, cancel it"; "move" -> "Yes, move it"; else -> "Yes, book it" }, Modifier.fillMaxWidth().testTag("request-accept"), enabled = on && check?.taken != true) {
                save.run("${when (r.kind) { "cancel" -> "Cancelled"; "move" -> "Moved"; else -> "Booked" }}. $told") { saves.answer(r, "accept") }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (r.kind != "cancel") SecondaryPill("Another time", Modifier.weight(1f).testTag("request-suggest"), enabled = on, onClick = onSuggest)
                SecondaryPill("No", Modifier.weight(if (r.kind == "cancel") 1f else 0.5f).testTag("request-decline"), enabled = on) { save.run(told) { saves.answer(r, "decline") } }
            }
        } else Row(verticalAlignment = Alignment.CenterVertically) {
            Hint("Waiting for ${model.name}", Modifier.weight(1f))
            SecondaryPill("Take it back", Modifier.testTag("request-withdraw"), enabled = on) { save.run("Taken back") { saves.answer(r, "withdraw") } }
        }
    }
}

/** The quickest way to a lesson: times free for both, out of anyone's night where there are some. */
@Composable
fun SuitsBothCard(model: PairModel, week: CalendarSpan, zone: String, now: Long, online: Boolean, onPick: (CalendarSpan) -> Unit, modifier: Modifier = Modifier) {
    val thisWeek = now >= week.start && now < week.end
    val until = if (thisWeek) now + 7 * CalendarZones.DAY_MS else week.end
    val slots = remember(model, week, zone, now / 60_000) {
        // A time already asked about is answered above, not offered again.
        CalendarLabels.lessonSlots(CalendarSpans.subtract(model.both, model.requests.map { it.span }).map { CalendarSpan(maxOf(it.start, week.start), minOf(it.end, until)) }.filter { it.end > it.start }, 60, zone, model::theirZone, now)
    }
    var all by remember { mutableStateOf(false) }
    val c = calendarColors
    Column(modifier.fillMaxWidth().clip(CARD).background(Lab.colors.card).padding(16.dp).testTag("suits-both"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Times that suit you both", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleMedium)
        if (slots.isEmpty()) {
            Hint(
                when {
                    !model.iSaid -> "Say when you’re free: tap a time below, or add your weekly hours."
                    !model.theySaid -> "${model.name} hasn’t shared free times yet. You can still ${if (model.tutor) "book" else "ask for"} any time."
                    else -> "No hour ${if (thisWeek) "in the next seven days" else "this week"} when you’re both free."
                },
            )
            return@Column
        }
        val today = CalendarZones.dateAt(now, zone)
        val days = slots.groupBy { CalendarZones.dateAt(it.start, zone) }.toList()
        days.take(if (all) 7 else 2).forEach { (d, list) ->
            Text(CalendarLabels.dateTextFrom(d, today), color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
            ChipRow {
                (if (all) list else list.filterIndexed { i, _ -> i % 2 == 0 }.take(4)).forEach { s ->
                    val theirs = model.theirZone(s.start)
                    Column(
                        Modifier.clip(RoundedCornerShape(12.dp)).background(c.bothSoft.copy(alpha = 0.45f)).border(1.dp, c.both.copy(alpha = 0.6f), RoundedCornerShape(12.dp)).bouncyClickable(enabled = online) { onPick(CalendarSpan(s.start, s.end)) }
                            .heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 5.dp).testTag("suits-slot"),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(CalendarLabels.clockAt(s.start, zone), color = c.bothInk, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        if (theirs != null && !CalendarZones.sameClock(theirs, zone, s.start)) Text("${CalendarLabels.clockAt(s.start, theirs)}${if (s.night) " 🌙" else ""}", color = c.bothInk, fontSize = 13.sp)
                    }
                }
            }
        }
        if (all || days.size > 2 || days.any { it.second.size > 1 }) Text(if (all) "Fewer" else "All of them", color = Lab.colors.accent, fontWeight = FontWeight.Medium, modifier = Modifier.bouncyClickable { all = !all }.padding(vertical = 10.dp))
    }
}

/** The way in from a person's page and from Home: hot when something waits for an answer. */
@Composable
fun CalendarLinkRow(title: String, detail: String, hot: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val c = calendarColors
    Row(
        modifier.fillMaxWidth().clip(CARD).background(if (hot) c.meSoft else Lab.colors.card).bouncyClickable(onClick = onClick).heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 10.dp).testTag("calendar-link"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("🗓️", fontSize = 22.sp)
        Column(Modifier.weight(1f)) {
            Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
            Text(detail, color = if (hot) c.me else Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
        }
        Text("›", color = Lab.colors.muted, fontSize = 22.sp)
    }
}
