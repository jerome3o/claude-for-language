package dev.jeromeswannack.chineselearning.lab.ui.more

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.chats.chatsCompose
import kotlinx.coroutines.launch
import dev.jeromeswannack.chineselearning.lab.data.api.pendingFeatureRequestCount

/** `/more` — the More tab (shell-owned; features add rows through MoreExtraRows.kt or by landing their route). */
fun NavGraphBuilder.moreGraph(nav: LabNav) {
    composable(Routes.route(Routes.MORE)) {
        val app = nav.app
        val context = androidx.compose.ui.platform.LocalContext.current
        val shell by nav.shell.collectAsStateWithLifecycle()
        val sync by app.repo.status.collectAsStateWithLifecycle()
        val pending by app.outbox.observe().collectAsStateWithLifecycle(emptyList())
        var sound by remember { mutableStateOf(app.prefs.soundOn) }
        var haptics by remember { mutableStateOf(app.prefs.hapticsOn) }
        val native = remember { MORE_PATHS.filter(nav::isNative).toSet() }
        // Admins: the pending feature-request badge on the Admin row (web: MorePage / Header). Best effort, online only.
        val adminPending by androidx.compose.runtime.produceState(0, app.prefs.isAdmin) {
            if (app.prefs.isAdmin && app.online.value) {
                value = runCatching { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { app.repo.api.pendingFeatureRequestCount() } }.getOrDefault(0)
            }
        }
        MoreScreen(
            ui = MoreUi(
                userName = app.prefs.userName,
                email = app.prefs.userEmail,
                pictureUrl = app.prefs.userPicture,
                role = shell?.role ?: dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole(),
                isAdmin = app.prefs.isAdmin,
                tutorRole = app.prefs.accountRole == "tutor",
                appMode = app.prefs.appMode,
                adminPending = adminPending,
                sync = sync,
                pendingWrites = pending.count { it.state == dev.jeromeswannack.chineselearning.lab.data.platform.Outbox.PENDING },
                pendingRecordings = pending.count { it.state == dev.jeromeswannack.chineselearning.lab.data.platform.Outbox.PENDING && it.filePath != null },
                soundOn = sound,
                hapticsOn = haptics,
                native = native,
            ),
            actions = MoreActions(
                // A web address (the public 🌍 Map quiz) opens in the browser; a path opens in the app.
                open = { path ->
                    if (path.startsWith("https://")) {
                        runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(path)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    } else {
                        nav.open(path)
                    }
                },
                onToggleSound = { sound = it; app.prefs.soundOn = it },
                onToggleHaptics = { haptics = it; app.prefs.hapticsOn = it; if (it) app.haptics.tick() },
                onFullSync = { app.scope.launch { app.repo.sync(forceFull = true) } },
                onOpenMainApp = { nav.openInMainApp("/") },
                onSignOut = { app.scope.launch { app.repo.signOut(); nav.onSignedOut() } },
                onSyncThenSignOut = { app.analytics.track("auth.unsynced_warning", mapOf("reason" to "sign_out", "choice" to "sync_first")); app.scope.launch { app.repo.syncThenSignOut { nav.onSignedOut() } } },
                onSendFeedback = { dev.jeromeswannack.chineselearning.lab.data.feedback.FeedbackCenter.open(app, "menu") },
            ),
            extraRows = labExtraRows(nav),
        )
    }
}

/** Every path a More row can open (to mark which ones are native). */
private val MORE_PATHS = listOf(
    Routes.DECKS, Routes.SETTINGS, Routes.profile(), Routes.CONNECTIONS, Routes.LIBRARY, Routes.readers(), Routes.calls(), Routes.coach(), Routes.chatsCompose(), Routes.analyze(),
    Routes.lessons(), Routes.claudeChats(), Routes.strokes(), Routes.quests(), Routes.pictureHunts(), Routes.datesGame(), Routes.toneEar(), Routes.geography(), Routes.audioLessons(), Routes.homework(), Routes.tutorNotes(), Routes.lessonNotes(),
    Routes.catalogue(), Routes.watch(), "/my-audio", Routes.duplicateFinder(), Routes.sentenceCoverage(), Routes.admin(),
)
