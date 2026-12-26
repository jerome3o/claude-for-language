package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimeInput
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.jeromeswannack.chineselearning.lab.core.calls.CallAlerts
import dev.jeromeswannack.chineselearning.lab.core.calls.ScheduledLessons
import dev.jeromeswannack.chineselearning.lab.data.api.NewScheduledLessonBody
import dev.jeromeswannack.chineselearning.lab.data.api.calendarCode
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.deleteScheduledLesson
import dev.jeromeswannack.chineselearning.lab.data.api.relationshipScheduledLessons
import dev.jeromeswannack.chineselearning.lab.data.api.scheduleLessons
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRules
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.teaching.DatePickerSheet
import dev.jeromeswannack.chineselearning.lab.ui.teaching.TeachButton
import dev.jeromeswannack.chineselearning.lab.ui.teaching.TeachSectionTitle
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

/*
 * Scheduled lessons in the Lab app (web: components/lessons/; docs/VIDEO_CALLS.md "Scheduled lessons"):
 * the "📞 Lesson with Minghui now · Join" bar above every normal screen, the "Next lesson: Thu 9:00"
 * line, and the tutor's "Lessons" section with its ＋ Add sheet. When the bar shows is
 * core ScheduledLessons.pickLessonBanner (parity-tested against shared/calls/scheduledLessons.ts).
 */

private val Soon = Brush.linearGradient(listOf(Color(0xFF1E3A8A), Color(0xFF1E3A8A)))
private val Now = Brush.linearGradient(listOf(Color(0xFF1D4ED8), Color(0xFF0F766E)))

/** The bar itself — stateless, for screenshots. */
@Composable
fun LessonBannerView(banner: ScheduledLessons.Banner, onJoin: () -> Unit, onDismiss: (() -> Unit)?, busy: Boolean = false, error: String? = null, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxWidth().widthIn(max = 560.dp).shadow(6.dp, RoundedCornerShape(14.dp)).clip(RoundedCornerShape(14.dp))
            .background(if (banner.phase == ScheduledLessons.Phase.NOW) Now else Soon).testTag("lesson-banner"),
    ) {
        Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("📞", fontSize = 18.sp)
            Text(banner.title, Modifier.weight(1f), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                if (busy) "Joining…" else "Join", color = Color(0xFF1E3A8A), fontWeight = FontWeight.Bold, fontSize = 16.sp, textAlign = TextAlign.Center,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).bouncyClickable(enabled = !busy, onClick = onJoin)
                    .heightIn(min = 44.dp).widthIn(min = 72.dp).padding(horizontal = 16.dp, vertical = 11.dp).testTag("lesson-banner-join"),
            )
            if (onDismiss != null) Text("✕", color = Color.White.copy(alpha = 0.8f), fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.size(44.dp).bouncyClickable(onClick = onDismiss).padding(top = 11.dp))
        }
        if (error != null) Text(error, color = Color(0xFFFDE68A), fontSize = 14.sp, modifier = Modifier.padding(start = 40.dp, end = 12.dp, bottom = 8.dp))
    }
}

/**
 * The banner to show above the screen at [path], or null (full-screen routes, nothing on, dismissed,
 * a call there I'm already in or that the call bar already announces). Also keeps the list fresh.
 */
@Composable
fun rememberLessonBanner(nav: LabNav, path: String): ScheduledLessons.Banner? {
    val store = nav.app.scheduledLessons
    val lessons by store.lessons.collectAsStateWithLifecycle()
    val dismissed by store.dismissed.collectAsStateWithLifecycle()
    val calls by nav.app.callAlerts.live.collectAsStateWithLifecycle()
    val callDismissed by nav.app.callAlerts.dismissed.collectAsStateWithLifecycle()
    val me by nav.app.callAlerts.myId.collectAsStateWithLifecycle()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(store) {
        var last = 0L
        while (true) {
            now = System.currentTimeMillis()
            if (now - last >= dev.jeromeswannack.chineselearning.lab.data.calls.ScheduledLessonsStore.POLL_MS) {
                last = now
                store.refresh()
            }
            delay(30_000)
        }
    }
    if (lessons.isEmpty() || NavRules.isImmersiveRoute(path)) return null
    val hidden = calls.filter { it.relationshipId != null && it.status == "live" && me.isNotEmpty() && it.presentUserIds?.contains(me) == true }.mapNotNull { it.relationshipId }.toMutableList()
    if (me.isNotEmpty()) CallAlerts.pickCallBanner(calls, me, path, now, callDismissed)?.relationshipId?.let { hidden += it }
    return ScheduledLessons.pickLessonBanner(lessons.map { it.toLesson() }, now, dismissed, hidden)
}

/** The bar above every normal screen, with Join (live call or a new one) and ✕. */
@Composable
fun LessonTopBar(nav: LabNav, banner: ScheduledLessons.Banner) {
    val app = nav.app
    val scope = rememberCoroutineScope()
    var busy by remember(banner.lessonId) { mutableStateOf(false) }
    var error by remember(banner.lessonId) { mutableStateOf<String?>(null) }
    val lessons by app.scheduledLessons.lessons.collectAsStateWithLifecycle()
    val role = lessons.firstOrNull { it.id == banner.lessonId }?.my_role ?: "student"
    Box(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), contentAlignment = Alignment.TopCenter) {
        LessonBannerView(
            banner, busy = busy, error = error,
            onJoin = {
                app.haptics.tick()
                if (!app.online.value) {
                    app.analytics.track("lesson_banner.join", mapOf("phase" to banner.phase.wire, "role" to role, "live" to false, "offline" to true))
                    error = "You're offline — joining the lesson needs the network."
                    return@LessonBannerView
                }
                busy = true
                error = null
                scope.launch {
                    runCatching { app.scheduledLessons.joinCall(banner.relationshipId) }
                        .onSuccess { (callId, live) ->
                            app.analytics.track("lesson_banner.join", mapOf("phase" to banner.phase.wire, "role" to role, "live" to live, "offline" to false))
                            if (!live) app.analytics.track("call.start", mapOf("solo" to false))
                            nav.open(Routes.call(callId))
                        }
                        .onFailure { error = "Couldn't join: ${it.userMessage()}" }
                    busy = false
                }
            },
            onDismiss = { app.scheduledLessons.dismiss(banner.lessonId) },
        )
    }
}

// ============ "Next lesson: Thu 9:00" ============

/** "Today 9:00" / "Tomorrow 9:00" / "Thu 9:00" (this week) / "Thu 24 Dec 9:00", in [zone]. */
fun formatLessonWhen(startMs: Long, nowMs: Long, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String {
    val at = Instant.ofEpochMilli(startMs).atZone(zone)
    val today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
    val clock = at.format(DateTimeFormatter.ofPattern("H:mm", locale))
    val day = at.toLocalDate()
    if (day == today) return "Today $clock"
    if (day == today.plusDays(1)) return "Tomorrow $clock"
    val weekday = at.dayOfWeek.getDisplayName(TextStyle.SHORT, locale)
    if (startMs > nowMs && startMs - nowMs < 6 * 86_400_000L) return "$weekday $clock"
    return "$weekday ${day.dayOfMonth} ${at.month.getDisplayName(TextStyle.SHORT, locale)} $clock"
}

/** "45 min" / "1 h" / "1 h 30". */
fun lessonLength(minutes: Int): String = if (minutes < 60) "$minutes min" else if (minutes % 60 == 0) "${minutes / 60} h" else "${minutes / 60} h ${minutes % 60}"

/** The line's text ("Next lesson with Minghui: Thu 9:00"), or null when nothing is planned. */
fun nextLessonText(lessons: List<ScheduledLessonDto>, nowMs: Long, relationshipId: String? = null, role: String? = null, showName: Boolean = false, zone: ZoneId = ZoneId.systemDefault()): String? {
    val mine = if (role != null) lessons.filter { it.my_role == role } else lessons
    val next = ScheduledLessons.nextLesson(mine.map { it.toLesson() }, nowMs, relationshipId) ?: return null
    val start = ScheduledLessons.lessonStartMs(next.startsAt) ?: return null
    val name = if (showName) ScheduledLessons.lessonFirstName(next.otherUserName) else null
    return "Next lesson${name?.let { " with $it" } ?: ""}: ${formatLessonWhen(start, nowMs, zone)}"
}

@Composable
fun NextLessonLine(text: String, modifier: Modifier = Modifier, card: Boolean = false) {
    val inner = @Composable {
        Row(Modifier.padding(horizontal = if (card) 16.dp else 0.dp, vertical = if (card) 12.dp else 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("📅", fontSize = 16.sp)
            val parts = text.split(": ", limit = 2)
            Text(parts[0] + if (parts.size > 1) ":" else "", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
            if (parts.size > 1) Text(parts[1], color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
        }
    }
    Box(modifier.testTag("next-lesson-line")) { if (card) LabCard { inner() } else inner() }
}

/** The line from the app-wide list (works offline from the last synced list). */
@Composable
fun NextLessonFromStore(nav: LabNav, relationshipId: String? = null, role: String? = null, showName: Boolean = false, card: Boolean = false, modifier: Modifier = Modifier) {
    val lessons by nav.app.scheduledLessons.lessons.collectAsStateWithLifecycle()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { now = System.currentTimeMillis(); delay(60_000) } }
    val text = nextLessonText(lessons, now, relationshipId, role, showName) ?: return
    NextLessonLine(text, modifier, card)
}

// ============ The tutor's "Lessons" section ============

data class LessonsSectionUi(
    val studentName: String,
    val lessons: List<ScheduledLessonDto>,
    val nowMs: Long,
    val online: Boolean = true,
    val error: String? = null,
    val busyId: String? = null,
)

/** Upcoming lessons with 🗑, ＋ Add. Stateless (screenshots). */
@Composable
fun LessonsSection(ui: LessonsSectionUi, onAdd: () -> Unit, onDelete: (ScheduledLessonDto) -> Unit, zone: ZoneId = ZoneId.systemDefault()) {
    var showAll by remember { mutableStateOf(false) }
    val upcoming = ScheduledLessons.upcomingLessons(ui.lessons.map { it.toLesson() }, ui.nowMs).map { l -> ui.lessons.first { it.id == l.id } }
    val shown = if (showAll) upcoming else upcoming.take(4)
    Column(Modifier.testTag("scheduled-lessons"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        TeachSectionTitle("Lessons")
        if (upcoming.isEmpty()) {
            Text("No lessons planned. Add one and you both get a “Join” banner when it’s time.", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
        } else {
            LabCard {
                shown.forEachIndexed { i, l ->
                    if (i > 0) dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider()
                    val start = ScheduledLessons.lessonStartMs(l.starts_at) ?: 0L
                    val on = ScheduledLessons.lessonBannerOpen(l.toLesson(), ui.nowMs)
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(formatLessonWhen(start, ui.nowMs, zone), color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
                            val meta = listOfNotNull(if (on) "On now" else null, lessonLength(ScheduledLessons.clampLessonMinutes(l.duration_minutes)), l.note?.takeIf { it.isNotBlank() }).joinToString(" · ")
                            Text(meta, color = if (on) Color(0xFF1D4ED8) else Lab.colors.muted, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Text(
                            "🗑", fontSize = 18.sp, textAlign = TextAlign.Center,
                            modifier = Modifier.size(44.dp).bouncyClickable(enabled = ui.online && ui.busyId == null) { onDelete(l) }.padding(top = 10.dp),
                        )
                    }
                }
            }
        }
        if (upcoming.size > 4) Text(if (showAll) "Show fewer" else "Show all ${upcoming.size}", color = Lab.colors.accent, modifier = Modifier.heightIn(min = 44.dp).bouncyClickable { showAll = !showAll }.padding(vertical = 12.dp))
        if (ui.error != null) Text(ui.error, color = dev.jeromeswannack.chineselearning.lab.ui.theme.Palette.Again, style = MaterialTheme.typography.bodySmall)
        TeachButton("＋ Add", Modifier.fillMaxWidth(), enabled = ui.online, onClick = onAdd)
        if (!ui.online) Text("Planning a lesson needs the network.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
    }
}

/** The section on the tutor's student page, with its data, the ＋ Add sheet and delete. */
@Composable
fun TutorLessonsSection(nav: LabNav, relId: String, studentName: String) {
    val app = nav.app
    val scope = rememberCoroutineScope()
    val cached by app.scheduledLessons.lessons.collectAsStateWithLifecycle()
    val online by app.online.collectAsStateWithLifecycle()
    var fresh by remember(relId) { mutableStateOf<List<ScheduledLessonDto>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busyId by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<ScheduledLessonDto?>(null) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    suspend fun reload() {
        runCatching { app.repo.api.relationshipScheduledLessons(relId) }.onSuccess { fresh = it }
        app.calendar.refreshAll()
    }
    LaunchedEffect(relId, online) { if (online) reload() }
    LaunchedEffect(Unit) { while (true) { now = System.currentTimeMillis(); delay(60_000) } }
    LessonsSection(
        LessonsSectionUi(studentName, fresh ?: cached.filter { it.relationship_id == relId }, now, online, error, busyId),
        onAdd = { adding = true },
        onDelete = { confirm = it },
    )
    confirm?.let { l ->
        ConfirmDialog(
            "Cancel the lesson on ${formatLessonWhen(ScheduledLessons.lessonStartMs(l.starts_at) ?: 0L, now)}?", null, "Cancel lesson",
            onConfirm = {
                busyId = l.id
                error = null
                scope.launch {
                    runCatching { app.repo.api.deleteScheduledLesson(l.id) }.onSuccess { reload() }.onFailure { error = it.userMessage() }
                    busyId = null
                }
            },
            onDismiss = { confirm = null }, dismissLabel = "Keep", danger = true,
        )
    }
    val calendar by app.calendar.mine.collectAsStateWithLifecycle(null)
    if (adding) {
        AddLessonSheet(
            studentName,
            theirZone = calendar?.pairs?.firstOrNull { it.relationship_id == relId }?.zone?.takeIf(dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones::known),
            onDismiss = { adding = false },
            onSave = { body ->
                app.repo.api.scheduleLessons(relId, body)
                reload()
            },
        )
    }
}

/** Tomorrow at the next whole hour — a starting point the tutor changes. */
private fun defaultStart(zone: ZoneId): Pair<LocalDate, LocalTime> {
    val t = java.time.ZonedDateTime.now(zone).plusDays(1).withMinute(0).withSecond(0).withNano(0)
    return t.toLocalDate() to t.toLocalTime()
}

/** ＋ Add: date, time, length, repeat weekly × N, note. The Save row is pinned (LabFormSheet). */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun AddLessonSheet(studentName: String, onDismiss: () -> Unit, onSave: suspend (NewScheduledLessonBody) -> Unit, zone: ZoneId = ZoneId.systemDefault(), initial: Pair<LocalDate, LocalTime>? = null, theirZone: String? = null) {
    val start = remember { initial ?: defaultStart(zone) }
    var date by remember { mutableStateOf(start.first) }
    var time by remember { mutableStateOf(start.second) }
    var minutes by remember { mutableStateOf(ScheduledLessons.DEFAULT_LESSON_MINUTES) }
    var repeat by remember { mutableStateOf(1) }
    var note by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var outside by remember(date, time, minutes, repeat) { mutableStateOf<String?>(null) }
    var pickDate by remember { mutableStateOf(false) }
    var pickTime by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LabFormSheet(
        onDismiss = onDismiss,
        title = "Plan a lesson with $studentName",
        footerAbove = outside?.let { o -> { dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice("$o Book it only if you two agreed on it.") } } ?: error?.let { e -> { Text(e, color = dev.jeromeswannack.chineselearning.lab.ui.theme.Palette.Again, style = MaterialTheme.typography.bodySmall) } },
        footer = {
            TeachButton("Cancel", Modifier.weight(1f).height(52.dp), enabled = !saving, onClick = onDismiss)
            TeachButton(if (saving) "Saving…" else if (outside != null) "Book it anyway" else if (repeat > 1) "Add $repeat lessons" else "Add lesson", Modifier.weight(1f).height(52.dp), primary = true, enabled = !saving) {
                saving = true
                error = null
                val startsAt = java.time.ZonedDateTime.of(date, time, zone).toInstant().toString()
                scope.launch {
                    runCatching { onSave(NewScheduledLessonBody(startsAt, minutes, repeat, zone.id, note.trim().ifEmpty { null }, outside_ok = outside != null)) }
                        .onSuccess { onDismiss() }
                        .onFailure { if (it.calendarCode() == "outside_free_times") outside = it.userMessage().replace(Regex(" Send outside_ok.*$"), "") else error = it.userMessage() }
                    saving = false
                }
            }
        },
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            FieldButton("Date", "${date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault())} ${date.dayOfMonth} ${date.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())}", Modifier.weight(1f)) { pickDate = true }
            FieldButton("Time", time.format(DateTimeFormatter.ofPattern("H:mm")), Modifier.weight(1f)) { pickTime = true }
        }
        Text("Length", color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(30, 45, 60, 90).forEach { m -> LabChip(lessonLength(m), selected = minutes == m) { minutes = m } }
        }
        Text("Repeat weekly", color = Lab.colors.muted, style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(1, 4, 8, 12).forEach { n -> LabChip(if (n == 1) "Just once" else "× $n weeks", selected = repeat == n) { repeat = n } }
        }
        OutlinedTextField(note, { note = it.take(500) }, Modifier.fillMaxWidth(), label = { Text("Note (optional)") }, placeholder = { Text("e.g. Chapter 8 + homework check") }, singleLine = true)
        val at = java.time.ZonedDateTime.of(date, time, zone).toInstant().toEpochMilli()
        if (theirZone != null) dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels.twoTimes(at, at + minutes * 60_000L, zone.id, theirZone, studentName.substringBefore(' '), System.currentTimeMillis()).let { t ->
            Text("${t.theirs}${if (t.theirNight) " · 🌙 night there" else ""}", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("lesson-their-time"))
        }
        Text("In your time (${zone.id}). $studentName sees it in theirs. You both get a “Join” banner from 10 minutes before.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.height(4.dp))
    }
    if (pickDate) DatePickerSheet(date.toString(), LocalDate.now(zone).toString(), onPick = { date = LocalDate.parse(it); pickDate = false }, onDismiss = { pickDate = false })
    if (pickTime) {
        val state = rememberTimePickerState(initialHour = time.hour, initialMinute = time.minute, is24Hour = true)
        AlertDialog(
            onDismissRequest = { pickTime = false },
            containerColor = Lab.colors.card,
            confirmButton = { TextButton(onClick = { time = LocalTime.of(state.hour, state.minute); pickTime = false }) { Text("OK", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold) } },
            dismissButton = { TextButton(onClick = { pickTime = false }) { Text("Cancel", color = Lab.colors.muted) } },
            text = { TimeInput(state) },
        )
    }
}

@Composable
private fun FieldButton(label: String, value: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Column(
        modifier.clip(RoundedCornerShape(12.dp)).background(Lab.colors.background).bouncyClickable(onClick = onClick)
            .heightIn(min = 56.dp).padding(horizontal = 14.dp, vertical = 8.dp),
    ) {
        Text(label, color = Lab.colors.muted, style = MaterialTheme.typography.labelMedium)
        Text(value, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
    }
}
