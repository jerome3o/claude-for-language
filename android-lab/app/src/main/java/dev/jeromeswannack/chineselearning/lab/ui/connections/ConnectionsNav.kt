package dev.jeromeswannack.chineselearning.lab.ui.connections

import dev.jeromeswannack.chineselearning.lab.ui.claude.claudeThread
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.data.api.CLAUDE_USER_ID
import dev.jeromeswannack.chineselearning.lab.data.api.other
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.placeholder.PlaceholderScreen

/**
 * `/connections` — More → Lessons & homework → "Tutors & connections" for a student (the Tutor tab went, Nov 2026), the
 * Students tab for a tutor (web:
 * ConnectionsPage renders StudentsDashboard once the account has an active student).
 * Package E owns this file and the student-side routes; package F adds the dashboard as
 * `ui/teaching/StudentsDashboardScreen.kt` and switches to it here on `role.hasStudents`,
 * and registers its own `/connections/{relId}/…` tutor routes in `ui/teaching/TeachingNav.kt`.
 */
fun NavGraphBuilder.connectionsGraph(nav: LabNav) {
    composable(Routes.route(Routes.CONNECTIONS)) {
        val shell by nav.shell.collectAsStateWithLifecycle()
        if (shell?.role?.hasStudents == true) {
            dev.jeromeswannack.chineselearning.lab.ui.teaching.StudentsDashboardRoute(nav) // F
        } else {
            val vm: ConnectionsViewModel = viewModel(factory = factory { ConnectionsViewModel(nav.app) })
            val ui by vm.ui.collectAsStateWithLifecycle()
            ConnectionsScreen(
                ui,
                ConnectionsActions(
                    onBack = nav::back,
                    onOpen = { nav.open(Routes.connection(it)) },
                    onAccept = vm::accept,
                    onRemove = vm::remove,
                    onCancelInvitation = vm::cancelInvitation,
                    onInvite = vm::invite,
                    onRetry = vm::retry,
                    onDismissNotice = vm::dismissNotice,
                ),
            )
        }
    }

    composable(Routes.route(Routes.claudeChats())) {
        val vm: ClaudeChatsViewModel = viewModel(factory = factory { ClaudeChatsViewModel(nav.app) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        ClaudeChatsScreen(ui, onBack = nav::back, onOpenThread = { nav.open(Routes.claudeThread(it)) }, onRetry = vm::retry)
    }

    composable(Routes.route(Routes.lessonNotes())) {
        val vm: LessonNotesViewModel = viewModel(factory = factory { LessonNotesViewModel(nav.app) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { vm.setFiles(it) }
        LessonNotesScreen(
            ui,
            LessonNotesActions(
                onBack = nav::back,
                onSave = vm::save,
                onPickFiles = { picker.launch("*/*") },
                onDelete = vm::delete,
                onRetry = vm::retry,
            ),
        )
    }
}

/**
 * `/connections/:relId` seen by the student (their tutor, or the Claude partner). The route is
 * registered by package F (ui/teaching/TeachingNav.kt), which shows the student page when the
 * other person is my student and this otherwise.
 */
@Composable
fun TutorPageRoute(nav: LabNav, relId: String, section: String? = null) {
    val vm: TutorPageViewModel = viewModel(factory = factory { TutorPageViewModel(nav.app, relId) })
    val ui by vm.ui.collectAsStateWithLifecycle()
    val rel = ui.relationship.data
    val iAmTutor = rel != null && ui.myId != null && rel.other(ui.myId)?.id != CLAUDE_USER_ID &&
        (if (rel.requester_role == "tutor") rel.requester_id else rel.recipient_id) == ui.myId
    if (iAmTutor) {
        // My student, but the relationships cache is behind (F shows the student page once it syncs).
        PlaceholderScreen(Routes.connection(relId), onBack = nav::back) { nav.openInMainApp(Routes.connection(relId)) }
    } else {
        val openChat = { convId: String -> nav.open(Routes.chat(relId, convId)) }
        val call = dev.jeromeswannack.chineselearning.lab.ui.calls.relationshipCallBanner(nav, relId, Routes.connection(relId))
        val boardPages = dev.jeromeswannack.chineselearning.lab.ui.calls.lessonBoardPageCount(nav.app, relId)
        val planned by nav.app.scheduledLessons.lessons.collectAsStateWithLifecycle()
        val nextLesson = dev.jeromeswannack.chineselearning.lab.ui.calls.nextLessonText(planned, System.currentTimeMillis(), relationshipId = relId)
        TutorPageScreen(
            (if (call == null) ui else ui.copy(liveCallId = call.callId, liveCallTitle = call.title, liveCallIncoming = call.kind == dev.jeromeswannack.chineselearning.lab.core.calls.CallAlerts.Kind.INCOMING)).copy(boardPages = boardPages, nextLesson = nextLesson, calendar = { dev.jeromeswannack.chineselearning.lab.ui.calendar.CalendarLinkFromStore(nav, relId, ui.relationship.data?.other(ui.myId)?.name ?: "your tutor") }),
            TutorPageActions(
                onBack = nav::back,
                onMessage = { vm.message(openChat) },
                onPracticeStarted = { id -> nav.open(Routes.claudeThread(id) + "?source=practice") },
                onVideoCall = { vm.videoCall { id -> nav.open(Routes.call(id)) } },
                onJoinCall = { nav.open(Routes.call(it)) },
                onOpenBoard = { nav.open(Routes.lessonBoard(relId)) },
                onOpenConversation = openChat,
                onOpenCard = { nav.openOrHandoff(Routes.cardHub(it)) },
                onToggleFlag = vm::toggleFlag,
                onDeleteFlag = vm::deleteFlag,
                onOpenClaudeChats = { nav.open(Routes.claudeChats()) },
                onRemoveConnection = { vm.removeConnection { nav.openTabPath(Routes.CONNECTIONS) } },
                onRetry = vm::retry,
            ),
            section = section,
        )
    }
}
