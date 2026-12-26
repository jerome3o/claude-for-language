package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTravel
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.core.calendar.HoursMode
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.MyCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.PairCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.addDateSpan
import dev.jeromeswannack.chineselearning.lab.data.api.addWeekly
import dev.jeromeswannack.chineselearning.lab.data.api.answerLessonRequest
import dev.jeromeswannack.chineselearning.lab.data.api.arrived
import dev.jeromeswannack.chineselearning.lab.data.api.askForLesson
import dev.jeromeswannack.chineselearning.lab.data.api.bookLesson
import dev.jeromeswannack.chineselearning.lab.data.api.deleteScheduledLesson
import dev.jeromeswannack.chineselearning.lab.data.api.isoMs
import dev.jeromeswannack.chineselearning.lab.data.api.moveLesson
import dev.jeromeswannack.chineselearning.lab.data.api.removeCalendarEntry
import dev.jeromeswannack.chineselearning.lab.data.api.saveDate
import dev.jeromeswannack.chineselearning.lab.data.api.saveTrip
import dev.jeromeswannack.chineselearning.lab.data.api.setHomeZone
import dev.jeromeswannack.chineselearning.lab.data.api.suggestLessonTime
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.calls.CalendarStore
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** 🗓️ The shared calendar (docs/CALENDAR.md): `/calendar`, `/calendar/:relId`. */
fun NavGraphBuilder.calendarGraph(nav: LabNav) {
    composable(Routes.route("/calendar")) {
        // With one tutor or student there is nobody to choose: their calendar opens at once.
        val mine by nav.app.calendar.mine.collectAsStateWithLifecycle(null)
        CalendarRoute(nav, mine?.pairs?.singleOrNull()?.relationship_id)
    }
    composable(Routes.route("/calendar/{relId}")) { entry -> CalendarRoute(nav, entry.arguments?.getString("relId").orEmpty()) }
}

/** The clock, and where this phone is: looked at again whenever the app is in front (it may have flown). */
@Composable
private fun rememberHere(everyMs: Long = 30_000): Pair<Long, String> {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var zone by remember { mutableStateOf(CalendarStore.deviceZone()) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                now = System.currentTimeMillis()
                zone = CalendarStore.deviceZone()
                delay(everyMs)
            }
        }
    }
    return now to zone
}

/** The saves of the sheets: the API, then the calendar again, so a sheet closes on fresh data. */
class ApiCalendarSaves(private val app: LabApp, private val relId: String?) : CalendarSaves {
    private val api get() = app.repo.api
    private suspend fun then(block: suspend () -> Unit) {
        block()
        app.calendar.refreshAll()
    }

    override suspend fun date(free: Boolean, span: CalendarSpan, zone: String, onlyRelId: String?) = then { api.addDateSpan(free, span, zone, onlyRelId) }
    override suspend fun weekly(days: List<Int>, start: String, end: String, zone: String, follows: Boolean?, onlyRelId: String?, replaceIds: List<String>) = then { api.addWeekly(days, start, end, zone, follows, onlyRelId, replaceIds) }
    override suspend fun dateEntry(id: String?, free: Boolean, date: String, endDate: String?, start: String?, end: String?, zone: String, onlyRelId: String?) = then { api.saveDate(id, free, date, endDate, start, end, zone, onlyRelId) }
    override suspend fun trip(id: String?, zone: String, first: String, last: String?, hours: HoursMode) = then { api.saveTrip(id, zone, first, last, hours) }
    override suspend fun home(zone: String, hours: HoursMode) = then { api.setHomeZone(zone, hours) }
    override suspend fun arrived(zone: String, hours: HoursMode?, lastDay: String?) = then { api.arrived(zone, hours, lastDay) }
    override suspend fun remove(kind: String, ids: List<String>) = then { ids.forEach { api.removeCalendarEntry(kind, it) } }
    override suspend fun lesson(intent: TimeIntent, span: CalendarSpan, note: String?, zone: String, repeat: Int, outsideOk: Boolean) = then {
        val rel = relId ?: error("no pair")
        val tutor = app.cache.get<PairCalendarDto>("calendar/pair/$rel")?.my_role == "tutor"
        when (intent) {
            is TimeIntent.Suggest -> api.suggestLessonTime(intent.request, span, note ?: intent.request.note, zone, outsideOk)
            is TimeIntent.Move -> if (tutor) api.moveLesson(intent.lesson.id, span, outsideOk) else api.askForLesson(rel, "move", intent.lesson.id, span, note, zone, outsideOk)
            TimeIntent.Any -> if (tutor) api.bookLesson(rel, span, note, zone, repeat, outsideOk) else api.askForLesson(rel, "book", null, span, note, zone, outsideOk)
        }
    }

    override suspend fun cancel(lesson: ScheduledLessonDto) = then {
        if (lesson.my_role == "tutor") api.deleteScheduledLesson(lesson.id) else api.askForLesson(lesson.relationship_id, "cancel", lesson.id, null, null, "", false)
    }

    override suspend fun answer(r: LessonTimeRequestDto, answer: String) = then { api.answerLessonRequest(r, answer) }
}

/**
 * The copies of one pair's calendar on this phone: the one kept for offline, and the last week further
 * off. That one answers for the range it was asked for, not the one it has: the server never goes back
 * more than five weeks (services/calendar.ts VIEW_BACK_MS), so an older week comes back empty.
 */
internal class PairCopies {
    var kept: PairCalendarDto? = null
    private var far: Pair<LongRange, PairCalendarDto>? = null

    /** The copy to show for the week [from, to), null while it isn't here yet. */
    fun week(from: Long, to: Long): PairCalendarDto? =
        kept?.takeIf { isoMs(it.from) <= from && isoMs(it.to) >= to } ?: far?.takeIf { (asked, _) -> asked.first <= from && asked.last >= to }?.second

    fun fetched(from: Long, to: Long, data: PairCalendarDto) { far = from..to to data }

    fun clear() {
        kept = null
        far = null
    }
}

/** One pair's data around the week on screen; the weeks right ahead come with the copy kept for offline. */
class PairCalendarViewModel(private val app: LabApp, private val relId: String) : ViewModel() {
    data class State(val pair: PairCalendarDto? = null, val gone: Boolean = false, val error: String? = null)

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()
    private val copies = PairCopies()
    private var wanted: Pair<Long, Long>? = null

    init {
        viewModelScope.launch {
            app.calendar.pair(relId).collect { copy ->
                copies.kept = copy
                show()
            }
        }
    }

    private fun show() {
        val w = wanted
        _state.value = _state.value.let { s -> s.copy(pair = if (s.gone) null else if (w == null) copies.kept else copies.week(w.first, w.second)) }
    }

    /** Shows [from, to) (the week on screen) and fetches it. */
    fun load(from: Long, to: Long) {
        wanted = from to to
        show()
        if (!app.online.value) return
        val now = System.currentTimeMillis()
        val near = from >= now - 8 * CalendarZones.DAY_MS && to <= now + 40 * CalendarZones.DAY_MS
        viewModelScope.launch {
            runCatching {
                if (near) app.calendar.fetchPair(relId, now - 9 * CalendarZones.DAY_MS, now + 42 * CalendarZones.DAY_MS, keep = true)
                else {
                    val (first, last) = from - 2 * CalendarZones.DAY_MS to to + 9 * CalendarZones.DAY_MS
                    val data = app.calendar.fetchPair(relId, first, last, keep = false)
                    // Not over the week on screen now, when they tapped on before this one came.
                    if (wanted == from to to) copies.fetched(first, last, data)
                }
            }.onSuccess { _state.value = _state.value.copy(error = null, gone = false); show() }
                .onFailure { e ->
                    val gone = e is HttpException && e.code == 404
                    if (gone) copies.clear()
                    _state.value = State(if (gone) null else _state.value.pair, gone, if (gone) null else e.userMessage())
                }
        }
    }

    class Factory(private val app: LabApp, private val relId: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = PairCalendarViewModel(app, relId) as T
    }
}

@Composable
private fun CalendarRoute(nav: LabNav, relId: String?) {
    val app = nav.app
    val (now, zone) = rememberHere()
    val online by app.online.collectAsStateWithLifecycle()
    val mine by app.calendar.mine.collectAsStateWithLifecycle(null)
    val answered by app.calendar.answered.collectAsStateWithLifecycle()
    val changed by app.calendar.changed.collectAsStateWithLifecycle()
    var error by remember { mutableStateOf<String?>(null) }
    var toast by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableStateOf(0) }
    LaunchedEffect(toast) { if (toast != null) { delay(4_000); toast = null } }
    LaunchedEffect(online, retry) { if (online) runCatching { app.calendar.refreshMine() }.onSuccess { error = null }.onFailure { error = it.userMessage() } }
    LaunchedEffect(mine, zone) { mine?.let { app.calendar.settle(it, zone, now) } }
    val question = mine?.let { CalendarTravel.question(it.me.toPerson(), zone, now, answered) }

    var day by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(CalendarZones.dateAt(now, zone)) }
    val vm: PairCalendarViewModel? = relId?.let { viewModel(key = "calendar-$it", factory = PairCalendarViewModel.Factory(app, it)) }
    val monday = CalendarZones.weekDates(day)[0]
    LaunchedEffect(vm, monday, zone, online, changed, retry) { vm?.load(CalendarZones.edgeAt(monday, 0, zone), CalendarZones.edgeAt(CalendarZones.addDays(monday, 7), 0, zone)) }
    val pair = vm?.state?.collectAsStateWithLifecycle()?.value
    LaunchedEffect(pair?.pair != null) { pair?.pair?.let { app.analytics.track("calendar.open", mapOf("role" to it.my_role, "layout" to "day", "offline" to !online)) } }

    val ui = CalendarUi(mine, pair?.pair, zone, now, online, question, pair?.gone == true, if (relId == null) error else pair?.error, toast, day)
    val actions = CalendarActions(
        onBack = nav::back,
        onOpenPair = { nav.open(Routes.calendar(it)) },
        onConnections = { nav.open("/connections") },
        onDay = { day = it },
        onTravelAnswer = { choice, dated ->
            app.analytics.track("calendar.travel_answer", mapOf("kind" to question?.kind?.wire, "choice" to choice, "dated" to dated))
            question?.let { app.calendar.close(it.key) }
        },
        onDone = { toast = it; app.haptics.tick() },
        onRetry = { retry++ },
    )
    val saves = remember(relId) { ApiCalendarSaves(app, relId) }
    if (relId == null) CalendarPeopleScreen(ui, actions, saves) else PairCalendarScreen(ui, actions, saves)
}

/** On a student's / tutor's page: the way into the calendar with them. */
@Composable
fun CalendarLinkFromStore(nav: LabNav, relId: String, name: String) {
    val (now, _) = rememberHere(60_000)
    val mine by nav.app.calendar.mine.collectAsStateWithLifecycle(null)
    LaunchedEffect(relId) { if (nav.app.online.value) runCatching { nav.app.calendar.refreshMine() } }
    val pair = mine?.pairs?.firstOrNull { it.relationship_id == relId }
    CalendarLinkRow("Calendar with ${firstName(name)}", calendarLinkDetail(mine, relId, now), hot = (pair?.awaiting_me ?: 0) > 0) { nav.open(Routes.calendar(relId)) }
}

fun calendarLinkDetail(mine: MyCalendarDto?, relId: String, now: Long): String {
    val pair = mine?.pairs?.firstOrNull { it.relationship_id == relId }
    val waiting = pair?.awaiting_me ?: 0
    val zone = pair?.zone?.takeIf(CalendarZones::known)
    return when {
        waiting == 1 -> "A lesson time to answer"
        waiting > 1 -> "$waiting lesson times to answer"
        mine != null && mine.me.weekly.isEmpty() && mine.me.dates.isEmpty() -> "Say when you’re free for lessons"
        zone != null -> "When you’re both free. ${dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarLabels.clockAt(now, zone)} there now"
        else -> "When you’re both free"
    }
}

/** Home and the teacher's Students page: a lesson time to answer, or the travel question, else nothing (web: CalendarHomeCards). */
@Composable
fun CalendarHomeCards(nav: LabNav, modifier: Modifier = Modifier) {
    val app = nav.app
    val (now, zone) = rememberHere(60_000)
    val online by app.online.collectAsStateWithLifecycle()
    val mine by app.calendar.mine.collectAsStateWithLifecycle(null)
    val answered by app.calendar.answered.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    LaunchedEffect(online) { if (online) app.safely("calendar home") { app.calendar.refreshMine() } }
    val m = mine ?: return
    LaunchedEffect(m, zone) { app.calendar.settle(m, zone, now) }
    val uses = m.me.weekly.isNotEmpty() || m.me.dates.isNotEmpty() || m.me.trips.isNotEmpty() || m.pairs.any { it.next_lesson_at != null }
    // Where home is can wait until they open the calendar.
    val question = if (uses && m.me.home_zone != null) CalendarTravel.question(m.me.toPerson(), zone, now, answered) else null
    val waiting = m.pairs.filter { it.awaiting_me > 0 }
    if (question == null && waiting.isEmpty()) return
    Column(modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (question != null) TravelCard(
            question, m.me.toPerson(), now, online, remember { ApiCalendarSaves(app, null) },
            onAnswer = { choice, dated ->
                app.analytics.track("calendar.travel_answer", mapOf("kind" to question.kind.wire, "choice" to choice, "dated" to dated))
                app.calendar.close(question.key)
            },
            onDone = { scope.launch { app.haptics.tick() } },
        )
        waiting.forEach { p -> CalendarLinkRow("${firstName(p.name)} asks about a lesson time", "Tap to answer", hot = true) { nav.open(Routes.calendar(p.relationship_id)) } }
    }
}
