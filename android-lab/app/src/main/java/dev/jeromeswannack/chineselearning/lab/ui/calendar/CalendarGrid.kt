package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarPeople
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

private val HOUR = 48.dp
private const val STEP = 30
private fun y(min: Int): Dp = HOUR * (min / 60f)

/**
 * A day (folded) or the week (unfolded): mine on the left of each day, theirs on the right, one band
 * across both where they meet, and a ruler for each clock. A tap chooses an hour; press and hold,
 * then drag, for longer (web: components/calendar/WeekGrid.tsx).
 */
@Composable
fun CalendarGrid(
    model: PairModel,
    days: List<String>,
    zone: String,
    now: Long,
    chosen: CalendarSpan?,
    readOnly: Boolean,
    onChoose: (CalendarSpan) -> Unit,
    onLesson: (ScheduledLessonDto) -> Unit,
    onRequest: (LessonTimeRequestDto) -> Unit,
    modifier: Modifier = Modifier,
    height: Dp = 470.dp,
) {
    val c = calendarColors
    val today = CalendarZones.wallAt(now, zone)
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    // Open on what there is to see: the first shared time or lesson, else anyone's free time, else the morning.
    LaunchedEffect(days.first(), days.size, zone) {
        fun starts(spans: List<CalendarSpan>) = days.flatMap { d -> CalendarLabels.dayBlocks(spans, d, zone) { it }.map { it.fromMin } }
        val first = starts(model.both + model.lessons.map { it.span } + model.requests.map { it.span }).ifEmpty { starts(model.mine + model.theirs) }.minOrNull() ?: (8 * 60)
        scroll.scrollTo(with(density) { y((first - 60).coerceAtLeast(0)).roundToPx() })
    }
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card)) {
        Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.width(RULER)) {
                Text("You", Modifier.weight(1f), color = c.me, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                Text(model.name, Modifier.weight(1f), color = c.them, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (days.size > 1) days.forEach { d ->
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(CalendarLabels.weekdayName(CalendarZones.weekdayOf(d)), color = Lab.colors.muted, fontSize = 13.sp)
                    Text("${d.takeLast(2).toInt()}", color = if (d == today.date) Lab.colors.accent else Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        HorizontalDivider(color = Lab.colors.faint)
        Row(Modifier.fillMaxWidth().height(height).verticalScroll(scroll).testTag("calendar-grid")) {
            Rulers(model, days[days.size / 2], zone, c)
            days.forEach { d ->
                DayColumn(model, d, zone, now, today, chosen, readOnly, c, onChoose, onLesson, onRequest, Modifier.weight(1f))
            }
        }
    }
}

private val RULER = 92.dp

@Composable
private fun Rulers(model: PairModel, date: String, zone: String, c: CalendarColors) {
    Box(Modifier.width(RULER).height(y(CalendarZones.DAY_MINUTES))) {
        for (h in 1..23) {
            val at = CalendarZones.instantAt(date, h * 60, zone)
            val theirs = model.theirZone(at)?.let { CalendarZones.wallAt(at, it) }
            Row(Modifier.fillMaxWidth().offset(y = y(h * 60) - 9.dp)) {
                Text(CalendarZones.clockText(h * 60), Modifier.weight(1f), color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                    val night = theirs != null && (theirs.minutes >= CalendarLabels.NIGHT_START_MIN || theirs.minutes < CalendarLabels.NIGHT_END_MIN)
                    Text(theirs?.let { CalendarZones.clockText(it.minutes) } ?: "", color = c.them.copy(alpha = if (night) 0.65f else 1f), fontSize = 13.sp)
                    if (theirs != null && theirs.date != date && theirs.minutes < 60) Text(CalendarLabels.weekdayName(CalendarZones.weekdayOf(theirs.date)), color = c.them, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun DayColumn(
    model: PairModel, date: String, zone: String, now: Long, today: CalendarZones.WallTime, chosen: CalendarSpan?, readOnly: Boolean, c: CalendarColors,
    onChoose: (CalendarSpan) -> Unit, onLesson: (ScheduledLessonDto) -> Unit, onRequest: (LessonTimeRequestDto) -> Unit, modifier: Modifier,
) {
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    val choose by rememberUpdatedState(onChoose)
    var drag by remember(date) { mutableStateOf<Pair<Int, Int>?>(null) }
    fun minuteAt(px: Float): Int = with(density) { ((px.toDp() / HOUR) * 60).toInt() / STEP * STEP }.coerceIn(0, CalendarZones.DAY_MINUTES - STEP)
    fun pick(from: Int, to: Int) { CalendarPeople.pickSpan(date, from, to, zone)?.let(choose) }
    val line = Lab.colors.faint
    Box(
        modifier.height(y(CalendarZones.DAY_MINUTES)).testTag("calendar-day-$date")
            .then(
                if (readOnly) Modifier else Modifier
                    .pointerInput(date, zone) {
                        detectTapGestures { p ->
                            val from = minuteAt(p.y).coerceAtMost(CalendarZones.DAY_MINUTES - 60)
                            pick(from, from + 60)
                        }
                    }
                    .pointerInput(date, zone) {
                        var anchor = 0
                        detectDragGesturesAfterLongPress(
                            onDragStart = { p -> anchor = minuteAt(p.y); drag = anchor to anchor + STEP; haptics.performHapticFeedback(HapticFeedbackType.LongPress) },
                            onDrag = { change, _ -> change.consume(); val m = minuteAt(change.position.y); drag = minOf(anchor, m) to maxOf(anchor, m) + STEP },
                            onDragEnd = { drag?.let { pick(it.first, it.second) }; drag = null },
                            onDragCancel = { drag = null },
                        )
                    },
            ),
    ) {
        for (h in 0..23) Box(Modifier.offset(y = y(h * 60)).fillMaxWidth().height(1.dp).background(line))
        Box(Modifier.width(1.dp).fillMaxHeight().background(line))
        Box(Modifier.fillMaxWidth().height(y(CalendarLabels.NIGHT_END_MIN)).background(c.night))
        Box(Modifier.offset(y = y(CalendarLabels.NIGHT_START_MIN)).fillMaxWidth().height(y(60)).background(c.night))
        blocks(model.mine, date, zone) { it }.forEach { b -> Lane(b.fromMin, b.toMin, "You", c.meSoft, c.me, end = false, tag = "calendar-free-me") }
        blocks(model.theirs, date, zone) { it }.forEach { b -> Lane(b.fromMin, b.toMin, model.name, c.themSoft, c.them, end = true, tag = "calendar-free-them") }
        blocks(model.both, date, zone) { it }.forEach { b ->
            Block(b.fromMin, b.toMin, Modifier.background(c.bothSoft).border(2.dp, c.both, BLOCK).testTag("calendar-both"), "Both free", CalendarLabels.rangeClock(b.start, b.end, zone), c.bothInk)
        }
        val past = if (date < today.date) CalendarZones.DAY_MINUTES else if (date == today.date) today.minutes else 0
        if (past > 0) Box(Modifier.fillMaxWidth().height(y(past)).background(c.past))
        val day = CalendarZones.dayRange(date, zone)
        CalendarZones.clockChanges(zone, day.start, day.end).firstOrNull { it.minutes > 0 }?.let { change ->
            val at = CalendarZones.wallAt(change.at, zone).minutes
            Box(Modifier.offset(y = y(at - change.minutes)).fillMaxWidth().height(y(change.minutes)).background(Lab.colors.faint), contentAlignment = Alignment.Center) { Text("clocks go forward", color = Lab.colors.muted, fontSize = 12.sp, textAlign = TextAlign.Center) }
        }
        blocks(model.others, date, zone) { it.span }.forEach { b ->
            Box(Modifier.offset(y = y(b.fromMin)).fillMaxWidth(0.5f).height(y(b.toMin - b.fromMin)).padding(2.dp).clip(BLOCK).background(Lab.colors.faint).padding(horizontal = 6.dp, vertical = 2.dp)) {
                Text(b.source.name, color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        blocks(model.requests, date, zone) { it.span }.forEach { b ->
            val r = b.source.request
            Block(
                b.fromMin, b.toMin, Modifier.background(Lab.colors.card).border(2.dp, c.lesson, BLOCK).clickable { onRequest(r) }.testTag("calendar-request"),
                if (r.awaiting_me) "${model.name} asks" else "You asked", CalendarLabels.rangeClock(b.source.span.start, b.source.span.end, zone), if (c.lesson == Color(0xFF1E3A8A)) c.lesson else Lab.colors.ink,
            )
        }
        blocks(model.lessons, date, zone) { it.span }.forEach { b ->
            val said = model.say(b.source.span, zone, now).mine
            Block(
                b.fromMin, b.toMin, Modifier.background(c.lesson).clickable { onLesson(b.source.lesson) }.semantics { contentDescription = "Lesson with ${model.name}, $said" }.testTag("calendar-lesson"),
                "Lesson", CalendarLabels.rangeClock(b.source.span.start, b.source.span.end, zone), Color.White,
            )
        }
        chosen?.let { s -> blocks(listOf(s), date, zone) { it }.forEach { b -> Block(b.fromMin, b.toMin, Modifier.border(2.5.dp, Lab.colors.ink, BLOCK), "", "", Lab.colors.ink) } }
        drag?.let { (from, to) -> Block(from, to, Modifier.background(Lab.colors.card.copy(alpha = 0.88f)).border(2.5.dp, Lab.colors.ink, BLOCK), "${CalendarZones.clockText(from)}–${if (to == 1440) "24:00" else CalendarZones.clockText(to)}", "", Lab.colors.ink) }
        if (date == today.date) Box(Modifier.offset(y = y(today.minutes)).fillMaxWidth().height(2.dp).background(Lab.colors.accent))
    }
}

private fun <T> blocks(spans: List<T>, date: String, zone: String, span: (T) -> CalendarSpan) = CalendarLabels.dayBlocks(spans, date, zone, span)
private val BLOCK = RoundedCornerShape(9.dp)

@Composable
private fun BoxScope.Lane(from: Int, to: Int, label: String, bg: Color, fg: Color, end: Boolean, tag: String) {
    Box(
        Modifier.align(if (end) Alignment.TopEnd else Alignment.TopStart).offset(y = y(from)).fillMaxWidth(0.5f).height(y(to - from)).padding(horizontal = 2.dp).clip(BLOCK).background(bg).testTag(tag),
    ) {
        Box(Modifier.align(if (end) Alignment.CenterEnd else Alignment.CenterStart).width(3.dp).fillMaxHeight().background(fg))
        if (to - from >= STEP) Text(label, Modifier.align(if (end) Alignment.TopEnd else Alignment.TopStart).padding(horizontal = 8.dp, vertical = 2.dp), color = fg, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Block(from: Int, to: Int, modifier: Modifier, title: String, detail: String, ink: Color) {
    // A week's columns are narrow: the whole time has to fit.
    BoxWithConstraints(Modifier.offset(y = y(from)).fillMaxWidth().height(y(to - from)).padding(horizontal = 2.dp)) {
        val narrow = maxWidth < 130.dp
        Column(Modifier.fillMaxSize().clip(BLOCK).then(modifier).padding(horizontal = if (narrow) 5.dp else 8.dp, vertical = 2.dp)) {
            if (title.isNotEmpty()) Text(title, color = ink, fontSize = if (narrow) 13.sp else 14.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (detail.isNotEmpty() && to - from >= 45) Text(detail, color = ink, letterSpacing = 0.sp, fontSize = if (narrow) 12.5.sp else 14.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
