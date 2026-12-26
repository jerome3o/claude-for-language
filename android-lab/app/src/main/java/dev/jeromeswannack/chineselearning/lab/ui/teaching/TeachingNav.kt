package dev.jeromeswannack.chineselearning.lab.ui.teaching

import dev.jeromeswannack.chineselearning.lab.core.StudentProfile
import dev.jeromeswannack.chineselearning.lab.core.StudentProfileFields
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.jeromeswannack.chineselearning.lab.data.api.studentGameHistory
import dev.jeromeswannack.chineselearning.lab.data.api.AssignmentPatchBody
import dev.jeromeswannack.chineselearning.lab.data.api.MyRelationshipsDto
import dev.jeromeswannack.chineselearning.lab.data.api.studentClaudeThread
import dev.jeromeswannack.chineselearning.lab.data.api.RelationshipDto
import dev.jeromeswannack.chineselearning.lab.data.api.StudentOverviewDto
import dev.jeromeswannack.chineselearning.lab.data.api.localToday
import dev.jeromeswannack.chineselearning.lab.data.api.sharedDeckProgress
import dev.jeromeswannack.chineselearning.lab.data.api.studentCardDay
import dev.jeromeswannack.chineselearning.lab.data.api.studentDailyProgress
import dev.jeromeswannack.chineselearning.lab.data.api.studentDay
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavKeys
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.placeholder.PlaceholderScreen

/**
 * Package F's routes — the tutor side of `/connections/…`. The `/connections` root itself is
 * E's (ui/connections/ConnectionsNav.kt), which renders [StudentsDashboardRoute] for an
 * account with students. `/connections/{relId}` is registered here: the student page when
 * the other person is my student, otherwise the student-side tutor page (E's, a placeholder
 * until it lands — replace the `else` with E's screen).
 */
fun NavGraphBuilder.teachingGraph(nav: LabNav) {
    // `?section=homework`: the dashboard's homework pill / recent line land on the Homework section (web #homework).
    composable(
        Routes.route("/connections/{relId}?section={section}"),
        arguments = listOf(navArgument("section") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val relId = entry.arguments?.getString("relId").orEmpty()
        val section = entry.arguments?.getString("section")
        val relationships by nav.app.cache.observe<MyRelationshipsDto>(NavKeys.RELATIONSHIPS).collectAsStateWithLifecycle(null)
        val asStudent = relationships?.students?.firstOrNull { it.id == relId }
        when {
            asStudent != null -> StudentPageRoute(nav, relId, asStudent, section)
            relationships == null -> Unit // cache still loading (a frame)
            // E: the student's tutor page; `?section=homework|flags` from the chat ⋯ menu (core ChatPersonLinks).
            else -> dev.jeromeswannack.chineselearning.lab.ui.connections.TutorPageRoute(nav, relId, section)
        }
    }
    tutorPage(nav, "/connections/{relId}/insights") { relId, name, _ -> InsightsRoute(nav, relId, name) }
    tutorPage(nav, "/connections/{relId}/history") { relId, name, _ -> HistoryRoute(nav, relId, name) }
    tutorPage(nav, "/connections/{relId}/recordings") { relId, name, _ -> RecordingsRoute(nav, relId, name) }
    tutorPage(nav, "/connections/{relId}/session-notes") { relId, name, _ -> SessionNotesRoute(nav, relId, name) }
    tutorPage(nav, "/connections/{relId}/progress") { relId, name, _ ->
        val r = cached(nav, "teaching/progress/$relId") { studentDailyProgress(relId) }
        val state by r.state.collectAsStateWithLifecycle()
        StudentProgressScreen(state.data?.student?.name ?: name, state, nav::back, { d -> nav.open("/connections/${Routes.seg(relId)}/progress/day/$d") }, { r.refresh() })
    }
    tutorPage(nav, "/connections/{relId}/progress/day/{date}") { relId, _, args ->
        val date = args?.getString("date").orEmpty()
        val r = cached(nav, "teaching/day/$relId/$date") { studentDay(relId, date) }
        val state by r.state.collectAsStateWithLifecycle()
        StudentDayScreen(date, state, nav::back, { card -> nav.open("/connections/${Routes.seg(relId)}/progress/day/$date/card/${Routes.seg(card)}") }, { r.refresh() })
    }
    tutorPage(nav, "/connections/{relId}/progress/day/{date}/card/{cardId}") { relId, _, args ->
        val date = args?.getString("date").orEmpty()
        val cardId = args?.getString("cardId").orEmpty()
        val r = cached(nav, "teaching/card-day/$relId/$date/$cardId") { studentCardDay(relId, date, cardId) }
        val state by r.state.collectAsStateWithLifecycle()
        val playing by nav.app.audio.playingKey.collectAsStateWithLifecycle()
        val online by nav.app.online.collectAsStateWithLifecycle()
        StudentCardDayScreen(date, state, playing, { url, text -> if (playing == url) nav.app.audio.stop() else nav.app.audio.play(url, text, online) }, nav::back, { r.refresh() })
    }
    tutorPage(nav, "/connections/{relId}/shared-decks/{sharedDeckId}/progress") { relId, _, args ->
        val id = args?.getString("sharedDeckId").orEmpty()
        val r = cached(nav, "teaching/shared-deck/$relId/$id") { sharedDeckProgress(relId, id, studentShared = false) }
        val state by r.state.collectAsStateWithLifecycle()
        SharedDeckProgressScreen(state, nav::back, { r.refresh() })
    }
    tutorPage(nav, "/connections/{relId}/student-shared-decks/{studentSharedDeckId}/progress") { relId, _, args ->
        val id = args?.getString("studentSharedDeckId").orEmpty()
        val r = cached(nav, "teaching/student-deck/$relId/$id") { sharedDeckProgress(relId, id, studentShared = true) }
        val state by r.state.collectAsStateWithLifecycle()
        SharedDeckProgressScreen(state, nav::back, { r.refresh() })
    }
    tutorPage(nav, "/connections/{relId}/claude-chats") { relId, name, _ -> StudentChatsRoute(nav, relId, name) }
    // One of the student's chats with Claude, read-only (only one he lets her read; core claude.TutorVisibility).
    composable(
        Routes.route("/connections/{relId}/claude/{threadId}?from={from}"),
        arguments = listOf(navArgument("from") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val relId = entry.arguments?.getString("relId").orEmpty()
        val threadId = entry.arguments?.getString("threadId").orEmpty()
        val from = entry.arguments?.getString("from") ?: "student_page"
        val relationships by nav.app.cache.observe<MyRelationshipsDto>(NavKeys.RELATIONSHIPS).collectAsStateWithLifecycle(null)
        val name = relationships?.students?.firstOrNull { it.id == relId }?.studentUser()?.let { it.name ?: it.email }
        val r = cached(nav, "teaching/claude-thread/$relId/$threadId") { studentClaudeThread(relId, threadId) }
        val state by r.state.collectAsStateWithLifecycle()
        val online by nav.app.online.collectAsStateWithLifecycle()
        val explore = dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerTap("claude_chat")
        androidx.compose.runtime.LaunchedEffect(state.data?.thread?.id) {
            state.data?.thread?.let { t -> nav.app.analytics.track("tutor.claude_thread_open", mapOf("context_kind" to t.context_kind, "source" to from)) }
        }
        StudentClaudeThreadContent(
            relId, name, state, open = nav::open, back = nav::back, play = rememberTutorPlayer(nav.app),
            onWord = { w, sentence -> dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack.itemForText(w.text, w.pinyin.ifEmpty { null }, w.gloss.ifEmpty { null }, sentence)?.let { explore?.invoke(it) } },
            online = online,
        )
    }
    composable(Routes.route("/connections/{relId}/cards/{noteId}")) { entry ->
        val relId = entry.arguments?.getString("relId").orEmpty()
        val noteId = entry.arguments?.getString("noteId").orEmpty()
        val relationships by nav.app.cache.observe<MyRelationshipsDto>(NavKeys.RELATIONSHIPS).collectAsStateWithLifecycle(null)
        val rel = relationships?.students?.firstOrNull { it.id == relId }
        StudentHubRoute(nav, relId, noteId, rel?.studentUser()?.let { it.name ?: it.email } ?: "Student")
    }
    composable(Routes.route("/connections/{relId}/homework/{jobId}")) { entry ->
        val relId = entry.arguments?.getString("relId").orEmpty()
        val jobId = entry.arguments?.getString("jobId").orEmpty()
        DraftRoute(nav, relId, jobId)
    }
}

@Composable
private fun playToggle(nav: LabNav): (String) -> Unit {
    val playing by nav.app.audio.playingKey.collectAsStateWithLifecycle()
    val online by nav.app.online.collectAsStateWithLifecycle()
    return { url -> if (playing == url) nav.app.audio.stop() else nav.app.audio.play(url, "", online) }
}

@Composable
private fun InsightsRoute(nav: LabNav, relId: String, name: String) {
    val vm: InsightsViewModel = viewModel(key = "insights-$relId", factory = InsightsViewModel.Factory(nav.app, relId))
    val report by vm.report.collectAsStateWithLifecycle()
    val log by vm.lessonLog.state.collectAsStateWithLifecycle()
    val summaries by vm.summaries.state.collectAsStateWithLifecycle()
    val t by vm.transient.collectAsStateWithLifecycle()
    val playing by nav.app.audio.playingKey.collectAsStateWithLifecycle()
    InsightsScreen(
        InsightsUi(relId, name, t.range, report, log, summaries.data.orEmpty(), t.latest, t.writing, t.summaryError, t.lessonError, t.savingLesson, playing),
        InsightsActions(
            back = nav::back, open = nav::open, setRange = vm::setRange, writeSummary = { vm.writeSummary() },
            logLesson = { d, n, done -> vm.logLesson(d, n, done) }, deleteLesson = { vm.deleteLesson(it) },
            play = playToggle(nav), refresh = vm::refresh,
        ),
    )
}

@Composable
private fun HistoryRoute(nav: LabNav, relId: String, name: String) {
    val vm: HistoryViewModel = viewModel(key = "history-$relId", factory = HistoryViewModel.Factory(nav.app, relId))
    val ui by vm.ui.collectAsStateWithLifecycle()
    val playing by nav.app.audio.playingKey.collectAsStateWithLifecycle()
    HistoryScreen(
        ui.copy(studentName = name, playingKey = playing),
        HistoryActions(back = nav::back, open = nav::open, setFilters = vm::setFilters, setByWord = { vm.setByWord(it) }, loadMore = vm::loadMore, play = playToggle(nav), retry = { vm.reload() }),
    )
}

@Composable
private fun RecordingsRoute(nav: LabNav, relId: String, name: String) {
    val vm: RecordingQueueViewModel = viewModel(key = "recordings-$relId", factory = RecordingQueueViewModel.Factory(nav.app, relId))
    val state by vm.state.collectAsStateWithLifecycle()
    val t by vm.transient.collectAsStateWithLifecycle()
    val playing by nav.app.audio.playingKey.collectAsStateWithLifecycle()
    val online by nav.app.online.collectAsStateWithLifecycle()
    val context = androidx.compose.ui.platform.LocalContext.current
    var pendingModel by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf<String?>(null) }
    val micPermission = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { ok ->
        pendingModel?.let { if (ok) vm.startModel(it) }
        pendingModel = null
    }
    RecordingQueueScreen(
        RecordingQueueUi(relId, name, t.view, t.range, state.data, state.loading, state.error, state.offline, playing, t.saving, t.markError, t.model),
        RecordingQueueActions(
            back = nav::back, open = nav::open, setView = vm::setView, setRange = vm::setRange, play = playToggle(nav),
            playReference = { key, hanzi ->
                if (playing == key) nav.app.audio.stop()
                else { vm.trackReferencePlay(); nav.app.audio.play(key, hanzi, online) }
            },
            mark = { r, s, c -> vm.mark(r, s, c) }, retry = vm::retry,
            saveNote = { r, s, c -> vm.saveNote(r, s, c) },
            startModel = { id ->
                val granted = androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
                if (granted) vm.startModel(id) else { pendingModel = id; micPermission.launch(android.Manifest.permission.RECORD_AUDIO) }
            },
            stopModel = vm::stopModel, cancelModel = vm::cancelModel,
            playModelDraft = { id -> if (playing == "model-draft:$id") nav.app.audio.stop() else vm.playModelDraft(id) },
            playModelSaved = vm::playModelSaved, discardModel = vm::discardModel,
            removeSavedModel = { id, remove -> vm.removeSavedModel(id, remove) },
        ),
    )
}

/** The tutor's pages about one student (only when the relationship is one where I am the tutor). */
private fun NavGraphBuilder.tutorPage(nav: LabNav, pattern: String, content: @Composable (relId: String, studentName: String, args: android.os.Bundle?) -> Unit) {
    composable(Routes.route(pattern)) { entry ->
        val relId = entry.arguments?.getString("relId").orEmpty()
        val relationships by nav.app.cache.observe<MyRelationshipsDto>(NavKeys.RELATIONSHIPS).collectAsStateWithLifecycle(null)
        val rel = relationships?.students?.firstOrNull { it.id == relId }
        val path = "/" + pattern.removePrefix("/").replace(Regex("\\{([^}]+)\\}")) { m -> Routes.seg(entry.arguments?.getString(m.groupValues[1]).orEmpty()) }
        when {
            rel != null -> content(relId, rel.studentUser()?.let { it.name ?: it.email } ?: "Student", entry.arguments)
            relationships == null -> Unit
            else -> PlaceholderScreen(path, onBack = nav::back) { nav.openInMainApp(path) }
        }
    }
}

/** The student in a relationship where I am the tutor. */
fun RelationshipDto.studentUser() = if (requester_role == "student") requester else recipient

fun Context.copyToClipboard(text: String) {
    getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Invite link", text))
}

fun Context.shareLink(url: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, "Learn Chinese with me")
        putExtra(Intent.EXTRA_TEXT, url)
    }
    startActivity(Intent.createChooser(send, "Share invite link").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** `/connections` for an account with students (web: ConnectionsPage → StudentsDashboard). */
@Composable
fun StudentsDashboardRoute(nav: LabNav) {
    val app = nav.app
    val context = LocalContext.current
    val vm: DashboardViewModel = viewModel(factory = DashboardViewModel.Factory(app))
    val state by vm.dashboard.state.collectAsStateWithLifecycle()
    val me by vm.me.state.collectAsStateWithLifecycle()
    val notice by vm.notice.collectAsStateWithLifecycle()
    var homeworkFor by remember { mutableStateOf<StudentOverviewDto?>(null) }
    var inviting by remember { mutableStateOf(false) }
    val online by app.online.collectAsStateWithLifecycle()
    val decks by vm.send.decks.collectAsStateWithLifecycle()
    val canInvite = me.data?.let { it.can_invite || it.is_admin } ?: app.prefs.isAdmin

    val library by vm.library.state.collectAsStateWithLifecycle()
    val recent = remember(library.data) {
        library.data.orEmpty().groupBy { it.relationship_id }
            .mapNotNull { (rel, items) -> dev.jeromeswannack.chineselearning.lab.core.HomeworkLibrary.mostRecentHomework(items, 1).firstOrNull()?.let { rel to it } }
            .toMap()
    }
    StudentsDashboardScreen(
        state = state,
        canInvite = canInvite,
        notice = notice,
        recentHomework = recent,
        calendar = { dev.jeromeswannack.chineselearning.lab.ui.calendar.CalendarHomeCards(nav) },
        actions = DashboardActions(
            open = nav::open,
            message = { o -> vm.message(o) { conv -> nav.open(Routes.chat(o.relationship_id, conv)) } },
            sendHomework = { homeworkFor = it; vm.send.loadDecks() },
            invite = { inviting = true; vm.send.loadDecks() },
            revokeInvite = vm::revoke,
            copy = { context.copyToClipboard(it); app.haptics.tick() },
            share = context::shareLink,
            createDeck = { name -> vm.createDeck(name) { id -> nav.open(Routes.deck(id)) } },
            refresh = { vm.dashboard.refresh(); vm.library.refresh() },
        ),
    )
    if (inviting) {
        InviteSheet(
            decks = decks, online = online,
            create = { req, step, done -> vm.createInvite(req, step, done) },
            onCopy = { context.copyToClipboard(it); app.haptics.tick() },
            onShare = context::shareLink,
            onDismiss = { inviting = false },
        )
    }
    homeworkFor?.let { o -> SendHomeworkFor(nav, vm.send, o.relationship_id, studentName(o), o) { homeworkFor = null } }
}

@Composable
internal fun SendHomeworkFor(nav: LabNav, send: SendHomeworkController, relId: String, name: String, overview: StudentOverviewDto?, onDismiss: () -> Unit) {
    val decks by send.decks.collectAsStateWithLifecycle()
    val online by nav.app.online.collectAsStateWithLifecycle()
    val library by send.library.collectAsStateWithLifecycle()
    val lessonDays by send.lessonDays.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { send.loadDecks() }
    LaunchedEffect(relId) { send.loadLessonLog(relId) }
    SendHomeworkSheet(
        studentName = name,
        decks = decks,
        library = library,
        sharedDecks = overview?.homework?.decks.orEmpty(),
        assignedLessons = overview?.homework?.lessons.orEmpty(),
        online = online,
        today = localToday(),
        lessonDays = lessonDays,
        actions = SendHomeworkActions(
            sendDeck = { d, o, done -> send.sendDeck(relId, name, d, o, done) },
            updateCopy = { d, share, done -> send.updateCopy(relId, name, d, share, done) },
            assignLesson = { item, o, done -> send.assignLesson(relId, name, item, o, done) },
            loadLibrary = { send.loadLibrary() },
            open = { onDismiss(); nav.open(it) },
            sendLink = { draft, done -> send.sendLink(relId, name, draft, done) },
        ),
        onDismiss = onDismiss,
    )
}

@Composable
private fun StudentPageRoute(nav: LabNav, relId: String, rel: RelationshipDto, section: String? = null) {
    val app = nav.app
    val context = LocalContext.current
    val vm: StudentPageViewModel = viewModel(key = "student-$relId", factory = StudentPageViewModel.Factory(app, relId))
    val overview by vm.overview.state.collectAsStateWithLifecycle()
    val homework by vm.homework.state.collectAsStateWithLifecycle()
    val flags by vm.flags.state.collectAsStateWithLifecycle()
    val claude by vm.claude.state.collectAsStateWithLifecycle()
    val conversations by vm.conversations.state.collectAsStateWithLifecycle()
    val lessons by vm.lessons.state.collectAsStateWithLifecycle()
    val lessonLog by vm.lessonLog.state.collectAsStateWithLifecycle()
    val t by vm.transient.collectAsStateWithLifecycle()
    val playing by app.audio.playingKey.collectAsStateWithLifecycle()
    val online by app.online.collectAsStateWithLifecycle()
    var showSend by remember { mutableStateOf(false) }
    var showNotesSheet by remember { mutableStateOf(false) }
    val notesEntries by vm.lessonNotes.entries.state.collectAsStateWithLifecycle()
    val drafting by vm.lessonNotes.drafting.collectAsStateWithLifecycle()
    val profile by vm.profile.resource.state.collectAsStateWithLifecycle()
    val readers by vm.readers.state.collectAsStateWithLifecycle()
    val removal by vm.removal.sheet.collectAsStateWithLifecycle()
    val toast by vm.removal.toast.collectAsStateWithLifecycle()
    var profileEditor by remember { mutableStateOf<StudentProfileFields?>(null) }
    val budget by vm.budget.resource.state.collectAsStateWithLifecycle()
    val prepared by vm.prepared.resource.state.collectAsStateWithLifecycle()
    val preparedError by vm.prepared.error.collectAsStateWithLifecycle()
    val preparedUndo by vm.prepared.undo.collectAsStateWithLifecycle()
    val preparedStarting by vm.prepared.starting.collectAsStateWithLifecycle()
    val coverage by vm.prepared.coverage!!.state.collectAsStateWithLifecycle()
    val library by vm.library.state.collectAsStateWithLifecycle()
    var budgetEditor by remember { mutableStateOf(false) }
    var checkDeck by remember { mutableStateOf<dev.jeromeswannack.chineselearning.lab.data.api.HomeworkDeckDto?>(null) }
    var focus by remember(section) { mutableStateOf(section?.let { SectionFocus(it) }) }
    val student = rel.studentUser()
    val name = overview.data?.let { studentName(it) } ?: student?.name ?: student?.email ?: "Student"

    val call = dev.jeromeswannack.chineselearning.lab.ui.calls.relationshipCallBanner(nav, relId, Routes.connection(relId))
    StudentPageScreen(
        StudentPageUi(
            relId = relId,
            name = name,
            email = student?.email,
            about = student?.about,
            timeZone = student?.time_zone,
            overview = overview,
            homework = homework,
            flags = flags,
            claude = claude,
            conversations = conversations,
            lessons = lessons,
            readers = readers,
            removal = removal,
            toast = toast,
            lastLessonAt = lessonLog.data?.firstOrNull()?.lesson_at,
            studentDecks = t.studentDecks,
            liveCallId = call?.callId ?: t.liveCallId,
            boardPages = dev.jeromeswannack.chineselearning.lab.ui.calls.lessonBoardPageCount(app, relId),
            liveCallTitle = call?.title,
            liveCallIncoming = call == null || call.kind == dev.jeromeswannack.chineselearning.lab.core.calls.CallAlerts.Kind.INCOMING,
            notice = t.notice,
            noticeIsError = t.noticeIsError,
            updatingShare = t.updatingShare,
            howTo = t.howTo,
            messageBusy = t.messageBusy,
            callBusy = t.callBusy,
            removing = t.removing,
            playingKey = playing,
            studentProfile = {
                StudentProfileSection(
                    name, profile.data?.profile, profile.data != null, profile.error,
                    StudentProfileActions(edit = { profileEditor = it }, retry = { vm.profile.resource.refresh() }),
                )
            },
            nextLesson = {
                androidx.compose.foundation.layout.Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(10.dp)) {
                    dev.jeromeswannack.chineselearning.lab.ui.calls.NextLessonFromStore(nav, relationshipId = relId, role = "tutor")
                    dev.jeromeswannack.chineselearning.lab.ui.calendar.CalendarLinkFromStore(nav, relId, name)
                }
            },
            scheduledLessons = { dev.jeromeswannack.chineselearning.lab.ui.calls.TutorLessonsSection(nav, relId, name) },
            preparedActivities = {
                PreparedActivitiesSection(
                    name,
                    PreparedSectionUi(
                        activities = prepared.data?.activities,
                        loading = prepared.loading,
                        error = prepared.error,
                        preparing = dev.jeromeswannack.chineselearning.lab.core.calls.PreparedActivities.jobActive(prepared.data?.job),
                        canPrepare = prepared.data?.can_prepare != false && !preparedStarting && online,
                        jobError = prepared.data?.job?.takeIf { it.status == "failed" }?.let { it.error ?: "something went wrong" },
                        actionError = preparedError,
                        undo = preparedUndo,
                    ),
                    PreparedSectionActions(
                        prepare = { vm.prepared.prepare() },
                        dismiss = { vm.prepared.dismiss(it) },
                        restore = { vm.prepared.restore(it) },
                        previewed = { vm.prepared.previewed(it) },
                    ),
                )
            },
            gameHistory = { StudentGamesSection(app, relId, name) },
            coverage = { CoverageSection(name, coverage.data?.coverage, coverage.loading) },
            dailyBudget = {
                val info = (budget.data?.budget ?: overview.data?.study_budget)?.toInfo()
                DailyBudgetRow(info, budget.error ?: overview.error, onEdit = { budgetEditor = true }, onRetry = { vm.budget.resource.refresh() }, reviewLoad = overview.data?.review_load?.toState())
            },
            recentHomework = library.data?.takeIf { it.isNotEmpty() }?.let { items ->
                {
                    MostRecentHomeworkCard(
                        items, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
                        // The page's own Homework section, not the homework library (hidden from menus, Oct 2026).
                        onSeeAll = { focus = SectionFocus(Routes.SECTION_HOMEWORK) },
                    )
                }
            },
            focus = focus,
            lessonNotes = {
                LessonNotesSection(
                    relId, name, notesEntries.data, notesEntries.error, drafting,
                    LessonNotesActions(
                        add = { showNotesSheet = true },
                        draft = { e -> vm.lessonNotes.draft(e, { job -> nav.open(Routes.homeworkDraft(relId, job)) }) { vm.say(it, true) } },
                        openDraft = { job -> nav.open(Routes.homeworkDraft(relId, job)) },
                        open = nav::open,
                    ),
                )
            },
        ),
        StudentPageActions(
            open = nav::open,
            back = nav::back,
            message = { vm.message { conv -> nav.open(Routes.chat(relId, conv)) } },
            sendHomework = { showSend = true },
            videoCall = { vm.videoCall { id -> nav.open(Routes.call(id)) } },
            moveShare = { d, to -> vm.moveShare(d, to) },
            updateShare = { vm.updateShare(it) },
            moveDate = { a, date -> vm.patchAssignment(a, AssignmentPatchBody(due_date = date)) },
            cancelAssignment = { a -> vm.patchAssignment(a, AssignmentPatchBody(status = "cancelled")) },
            flags = FlagActions(
                reply = { f, text, done -> vm.replyFlag(f, text, done) },
                toggleResolved = { f, done -> vm.toggleFlag(f, done) },
                openCard = { noteId -> nav.open(Routes.studentCardHub(relId, noteId)) },
            ),
            sendHowTo = { vm.sendHowTo() },
            copy = { context.copyToClipboard(it); app.haptics.tick() },
            share = context::shareLink,
            loadStudentDecks = { vm.loadStudentDecks() },
            removeConnection = { vm.remove { nav.open(Routes.CONNECTIONS) } },
            playRecording = { url -> if (playing == url) app.audio.stop() else app.audio.play(url, "", online) },
            refresh = vm::refresh,
            removeHomework = { target -> vm.removal.start(target, name) },
            removalSheet = vm.removal.actions,
            checkDeck = { checkDeck = it },
        ),
    )
    checkDeck?.let { d ->
        dev.jeromeswannack.chineselearning.lab.ui.checks.DeckCheckSheetRoute(
            app, dev.jeromeswannack.chineselearning.lab.data.api.DeckCheckScope.Student(relId, d.shared_deck_id),
        ) { checkDeck = null; vm.refresh() }
    }
    if (showSend) SendHomeworkFor(nav, vm.send, relId, name, overview.data) { showSend = false }
    profileEditor?.let { start ->
        StudentProfileSheet(
            studentName = name,
            saved = profile.data?.profile?.fields() ?: StudentProfile.EMPTY,
            initial = start,
            online = online,
            save = { fields, done -> vm.profile.save(fields, done) },
            onDismiss = { profileEditor = null },
        )
    }
    if (budgetEditor) {
        // The overview's copy is enough to edit with until GET …/student-study-budget (with the hint's top deck) arrives.
        val data = budget.data ?: overview.data?.study_budget?.let { dev.jeromeswannack.chineselearning.lab.data.api.StudentStudyBudgetDto(budget = it) }
        if (data != null) DailyBudgetSheet(data, online, save = { n, sec, pause, numbers, done -> vm.budget.save(n, sec, pause, numbers, done) }, onDismiss = { budgetEditor = false })
        else budgetEditor = false
    }
    if (showNotesSheet) {
        LessonNotesSheet(name, online, save = { notes, title, at, draft, done ->
            vm.lessonNotes.add(notes, title, at, draft, go = { job -> nav.open(Routes.homeworkDraft(relId, job)) }) { e -> done(e); if (e == null) showNotesSheet = false }
        }) { showNotesSheet = false }
    }
}

@Composable
private fun DraftRoute(nav: LabNav, relId: String, jobId: String) {
    val vm: DraftViewModel = viewModel(key = "draft-$relId-$jobId", factory = DraftViewModel.Factory(nav.app, relId, jobId))
    val ui by vm.ui.collectAsStateWithLifecycle()
    val online by nav.app.online.collectAsStateWithLifecycle()
    HomeworkDraftScreen(
        ui.copy(online = online),
        DraftActions(
            back = nav::back, open = nav::open, updatePlan = vm::updatePlan, removeWord = { vm.removeWord(it) }, assign = { vm.assign() },
            cancelJob = { vm.cancelJob() }, retryJob = { vm.retryJob() }, send = { m, done -> vm.send(m, done) }, retry = { vm.reload() },
        ),
    )
}

@Composable
private fun SessionNotesRoute(nav: LabNav, relId: String, name: String) {
    val vm: SessionNotesViewModel = viewModel(key = "session-notes-$relId", factory = SessionNotesViewModel.Factory(nav.app, relId))
    val jobs by vm.jobs.state.collectAsStateWithLifecycle()
    val online by nav.app.online.collectAsStateWithLifecycle()
    val removal by vm.removal.sheet.collectAsStateWithLifecycle()
    val toast by vm.removal.toast.collectAsStateWithLifecycle()
    val sentToast by vm.sender.toast.collectAsStateWithLifecycle()
    SessionNotesScreen(
        SessionNotesUi(relId, name, jobs.data, jobs.error, online, removal, sentToast ?: toast),
        JobActions(
            retry = { vm.retry(it) }, cancel = { vm.cancel(it) }, delete = { vm.delete(it) }, open = nav::open, remove = { vm.removal.start(it, name) },
            send = { job, keys, done -> vm.sender.send(job, keys, name, done) },
        ),
        back = nav::back,
        submit = { notes, title, at, priority, auto, log, done ->
            vm.submit(dev.jeromeswannack.chineselearning.lab.data.api.SubmitSessionNotesBody(notes, title, at, priority, auto, log), done)
        },
        removalSheet = vm.removal.actions,
    )
}

@Composable
private fun StudentHubRoute(nav: LabNav, relId: String, noteId: String, name: String) {
    val vm: StudentHubViewModel = viewModel(key = "hub-$relId-$noteId", factory = StudentHubViewModel.Factory(nav.app, relId, noteId))
    val hub by vm.hub.state.collectAsStateWithLifecycle()
    val threads by vm.threads.state.collectAsStateWithLifecycle()
    val playing by nav.app.audio.playingKey.collectAsStateWithLifecycle()
    val online by nav.app.online.collectAsStateWithLifecycle()
    StudentCardHubScreen(
        StudentHubUi(relId, name, hub, playing, threads),
        StudentHubActions(
            back = nav::back, open = nav::open,
            play = { url, text -> if (playing == url) nav.app.audio.stop() else nav.app.audio.play(url, text, online) },
            flags = FlagActions(reply = { f, t, done -> vm.reply(f, t, done) }, toggleResolved = { f, done -> vm.toggle(f, done) }),
            retry = { vm.hub.refresh(); vm.threads.refresh() },
        ),
    )
}

@Composable
private fun StudentChatsRoute(nav: LabNav, relId: String, name: String) {
    val vm: StudentChatsViewModel = viewModel(key = "chats-$relId", factory = StudentChatsViewModel.Factory(nav.app, relId))
    val ui by vm.ui.collectAsStateWithLifecycle()
    StudentClaudeChatsScreen(ui.copy(studentName = name), back = nav::back, open = nav::open, loadMore = vm::loadMore)
}

/** A cache-first read-only page: one CachedResource living in its own ViewModel (keyed by the cache key). */
class ResourceViewModel<T>(make: (kotlinx.coroutines.CoroutineScope) -> dev.jeromeswannack.chineselearning.lab.data.platform.CachedResource<T>) : androidx.lifecycle.ViewModel() {
    val resource = make(viewModelScope)
}

@Composable
private inline fun <reified T> cached(nav: LabNav, key: String, noinline fetch: suspend dev.jeromeswannack.chineselearning.lab.data.Api.() -> T): dev.jeromeswannack.chineselearning.lab.data.platform.CachedResource<T> {
    val vm: ResourceViewModel<T> = viewModel(
        key = key,
        factory = object : androidx.lifecycle.ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <V : androidx.lifecycle.ViewModel> create(modelClass: Class<V>): V =
                ResourceViewModel { scope -> nav.app.cachedResource<T>(scope, key, TeachingKeys.KIND, fetch = fetch) } as V
        },
    )
    return vm.resource
}

/**
 * 🕘 The student's games on the student page (GET /api/relationships/:relId/game-history; web GameHistorySection), read-only.
 * The last read is kept in the JsonCache for the train. Hidden until a game has been played.
 */
@Composable
private fun StudentGamesSection(app: dev.jeromeswannack.chineselearning.lab.LabApp, relId: String, name: String) {
    val key = "games/student/$relId"
    val history by androidx.compose.runtime.produceState<dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory.History?>(null, relId) {
        value = runCatching { app.cache.get<dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory.History>(key) }.getOrNull()
        if (app.online.value) {
            app.safely("student game history") { app.repo.api.studentGameHistory(relId) }?.let { fresh ->
                value = fresh
                runCatching { app.cache.put(key, "games", fresh) }
            }
        }
    }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val speaker = remember { dev.jeromeswannack.chineselearning.lab.ui.editor.LessonSpeaker(app, scope) }
    history?.let { h ->
        dev.jeromeswannack.chineselearning.lab.ui.calls.StudentGameHistory(h, name, onSpeak = { speaker.speak(it) }) { plays, n ->
            app.analytics.track("call.game_history_open", mapOf("view" to "student_page", "plays" to plays, "to_go_over" to n))
        }
    }
}
