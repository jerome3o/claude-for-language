package dev.jeromeswannack.chineselearning.lab.ui.settings

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.platform.Outbox
import dev.jeromeswannack.chineselearning.lab.data.signOutAllDevices
import dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore
import dev.jeromeswannack.chineselearning.lab.ui.more.DebugReportRow
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.launch

/** Where Lab builds are published (Obtainium follows the `Lab v0.N` pre-releases). */
private const val RELEASES_URL = "https://github.com/jerome3o/claude-for-language/releases"

/** Package D — `/settings`, `/settings/sentences`, `/settings/voices`, `/duplicate-finder` (web: SettingsPage, SentenceCoveragePage, DuplicateFinderPage). */
fun NavGraphBuilder.settingsGraph(nav: LabNav) {
    composable(Routes.route(Routes.SETTINGS)) {
        val app = nav.app
        val context = LocalContext.current
        val vm: SettingsViewModel = viewModel(factory = SettingsViewModel.Factory(app))
        val ui by vm.ui.collectAsStateWithLifecycle()
        val shell by nav.shell.collectAsStateWithLifecycle()
        val sync by app.repo.status.collectAsStateWithLifecycle()
        val online by app.online.collectAsStateWithLifecycle()
        val store = remember { SettingsStore.get(app) }
        val forced by store.forcedOffline.collectAsStateWithLifecycle()
        val pending by app.outbox.observe().collectAsStateWithLifecycle(emptyList())
        var sound by remember { mutableStateOf(app.prefs.soundOn) }
        var haptics by remember { mutableStateOf(app.prefs.hapticsOn) }
        val saveAs = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri: Uri? -> vm.finishExport(uri) }

        SettingsScreen(
            studySettings = {
                androidx.compose.foundation.layout.Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(androidx.compose.ui.unit.Dp(12f))) {
                    // "New day starts at" (core StudyDay, 4 am by default).
                    DayRolloverSettingsCard(app)
                    // "Example sentence style" (core SentenceStyle, everyday by default).
                    SentenceStyleSettingsCard(app)
                    // "Tone check" (core ToneCheck, fussy by default): how a spoken answer's tones are judged.
                    ToneCheckSettingsCard(app)
                    // "Listening speed" (core ListeningSpeed, "As made" by default): how fast stored card clips play.
                    ListeningSpeedSettingsCard(app)
                    dev.jeromeswannack.chineselearning.lab.ui.study.AskClaudeLanguageSettings(app)
                    dev.jeromeswannack.chineselearning.lab.ui.study.SpokenAnswerSettings(app)
                    // Suspend & snooze: sibling burying + the held cards list (core CardHolds).
                    dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.CardControlsSettingsCard(app) { nav.open(it) }
                    // 🎯 "Mini goal" (core MiniGoal, every 20 cards by default).
                    MiniGoalSettingsCard(app)
                    // "Revision a day" (core RevisionPool, about 20 minutes by default).
                    RevisionBoxSettingsCard(app)
                    // "Revisions in the homework stack a day" (core HomeworkStack, 5 by default).
                    StackRevisionsSettingsCard(app)
                    // "Skip handwriting exercises" (core Handwriting).
                    dev.jeromeswannack.chineselearning.lab.ui.lessons.SkipHandwritingSettingsCard(app)
                    // "🎧 Real voices (experimental)" (docs/REAL_VOICES.md).
                    dev.jeromeswannack.chineselearning.lab.ui.realvoices.RealVoicesSettingsCard(app)
                }
            },
            newCardOrder = { NewCardOrderSettingsCard(app) },
            feedback = { dev.jeromeswannack.chineselearning.lab.ui.feedback.FeedbackSettingsCard(app) },
            podcastFeed = { dev.jeromeswannack.chineselearning.lab.ui.audiolessons.PodcastFeedCard(app) },
            callAlerts = {
                androidx.compose.foundation.layout.Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(androidx.compose.ui.unit.Dp(12f))) {
                    dev.jeromeswannack.chineselearning.lab.ui.calls.CallAlertsSettings(app)
                    dev.jeromeswannack.chineselearning.lab.ui.chat.ChatEmailsSettings(app)
                    dev.jeromeswannack.chineselearning.lab.ui.homework.HomeworkEmailsSettings(app)
                    dev.jeromeswannack.chineselearning.lab.ui.chat.ChatListeningSettings(app)
                    dev.jeromeswannack.chineselearning.lab.ui.chat.ChatAutoCheckSettings(app)
                    if (!app.prefs.tutorApp) dev.jeromeswannack.chineselearning.lab.ui.chat.ClaudeTutorVisibilitySettings(app)
                    dev.jeromeswannack.chineselearning.lab.ui.checks.CardCheckSettings(app)
                }
            },
            ui = ui,
            env = SettingsEnv(
                role = shell?.role ?: NavRole(),
                sync = sync,
                online = online,
                forcedOffline = forced,
                soundOn = sound,
                hapticsOn = haptics,
                pendingWrites = pending.count { it.state == Outbox.PENDING },
                pendingRecordings = pending.count { it.state == Outbox.PENDING && it.filePath != null },
            ),
            actions = SettingsActions(
                onBack = if (nav.controller.previousBackStackEntry != null) nav::back else null,
                downloadAudio = { app.repo.prefetchAudioInBackground() },
                setForcedOffline = { store.setForcedOffline(it); app.haptics.tick(); app.analytics.track("settings.change", mapOf("setting" to "offline_mode", "value" to if (it) "forced" else "auto")) },
                exportBackup = { vm.startExport { name -> saveAs.launch(name) } },
                setBudget = vm::setBudgetDraft,
                setReviewCap = vm::setReviewCapDraft,
                saveBudget = {
                    if (ui.budgetDraft != ui.budget) app.analytics.track("settings.change", mapOf("setting" to "study_budget", "value" to "${ui.budgetDraft.newCardsPerDay}_${ui.budgetDraft.secondaryCardsPerDay}"))
                    vm.saveBudget()
                },
                chooseAppMode = { vm.chooseAppMode(it); app.analytics.track("settings.change", mapOf("setting" to "app_mode", "value" to (it?.wire ?: "auto"))) },
                chooseLanding = { vm.chooseLanding(it); app.analytics.track("settings.change", mapOf("setting" to "landing_page", "value" to (it ?: "auto"))) },
                toggleSound = { sound = it; app.prefs.soundOn = it; app.analytics.track("settings.change", mapOf("setting" to "sound", "value" to if (it) "on" else "off")) },
                toggleHaptics = { haptics = it; app.prefs.hapticsOn = it; if (it) app.haptics.tick(); app.analytics.track("settings.change", mapOf("setting" to "haptics", "value" to if (it) "on" else "off")) },
                signOut = { app.scope.launch { app.repo.signOut(); nav.onSignedOut() } },
                syncThenSignOut = { app.analytics.track("auth.unsynced_warning", mapOf("reason" to "sign_out", "choice" to "sync_first")); app.scope.launch { app.repo.syncThenSignOut { nav.onSignedOut() } } },
                signOutEverywhere = { onFailed ->
                    app.scope.launch {
                        val failed = runCatching { app.repo.api.signOutAllDevices() }.exceptionOrNull()
                        if (failed != null) {
                            onFailed("Nothing was signed out: ${failed.userMessage()}")
                        } else {
                            app.analytics.track("settings.sign_out_all")
                            app.repo.signOut()
                            nav.onSignedOut()
                        }
                    }
                },
                openAdvanced = { vm.loadAudioQuality(); vm.loadRequests() },
                classifyAudio = { vm.classifyAudio() },
                regenerateAudio = { vm.regenerateAudio() },
                open = nav::open,
                openRequest = { vm.openRequest(it) },
                fullSync = { app.analytics.track("settings.full_sync"); app.scope.launch { app.repo.sync(forceFull = true) } },
                checkForUpdates = { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(RELEASES_URL))) } },
                newFeedback = { dev.jeromeswannack.chineselearning.lab.data.feedback.FeedbackCenter.open(app, "settings") },
                setRequestsEveryone = vm::setRequestsEveryone,
            ),
            debugRow = { DebugReportRow(app) },
            shareUsage = { ShareUsageSettings(app) },
        )

        ui.openRequest?.let { detail ->
            FeatureRequestSheet(
                detail, ui.requestBusy, onComment = { text, done -> vm.comment(text, done) }, onDismiss = vm::closeRequest,
                screenshot = { url -> dev.jeromeswannack.chineselearning.lab.ui.feedback.FeedbackScreenshot(app, url) },
            )
        }
    }

    composable(Routes.route("/settings/sentences")) {
        val app = nav.app
        val vm: SentenceCoverageViewModel = viewModel(factory = SentenceCoverageViewModel.Factory(app))
        val ui by vm.ui.collectAsStateWithLifecycle()
        val online by app.online.collectAsStateWithLifecycle()
        SentenceCoverageScreen(
            ui, online,
            CoverageActions(
                onBack = nav::back,
                generate = { vm.generate(it) },
                clueAudio = { vm.clueAudio() },
                syncHere = { vm.syncHere() },
                openDeck = { nav.open(Routes.deck(it)) },
                retry = vm::refresh,
            ),
        )
    }

    composable(Routes.route(Routes.conversationVoices())) {
        val app = nav.app
        val vm: ConversationVoicesViewModel = viewModel(factory = ConversationVoicesViewModel.Factory(app))
        val ui by vm.ui.collectAsStateWithLifecycle()
        ConversationVoicesScreen(
            ui,
            ConversationVoicesActions(
                onBack = nav::back,
                toggle = vm::toggle,
                play = vm::play,
                setGender = vm::setGender,
                setStyle = vm::setStyle,
                setAccent = vm::setAccent,
                setOnlyOn = vm::setOnlyOn,
                reset = vm::reset,
                dismissNotice = vm::dismissNotice,
                setAudioSpeed = vm::setAudioSpeed,
                setAudioDelivery = vm::setAudioDelivery,
            ),
        )
    }

    composable(Routes.route("/duplicate-finder")) {
        val app = nav.app
        val vm: DuplicateFinderViewModel = viewModel(factory = DuplicateFinderViewModel.Factory(app))
        val ui by vm.ui.collectAsStateWithLifecycle()
        val online by app.online.collectAsStateWithLifecycle()
        DuplicateFinderScreen(ui, online, DuplicateActions(onBack = nav::back, scan = vm::scan, delete = { vm.delete(it) }))
    }
}
