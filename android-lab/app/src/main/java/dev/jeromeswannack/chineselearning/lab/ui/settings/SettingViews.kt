package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.shell.NotificationsRow
import dev.jeromeswannack.chineselearning.lab.shell.WidgetRow
import dev.jeromeswannack.chineselearning.lab.ui.audiolessons.PodcastFeedCard
import dev.jeromeswannack.chineselearning.lab.ui.calls.CallAlertsSettings
import dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.CardControlsSettingsCard
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatAutoCheckSettings
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatEmailsSettings
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatListeningSettings
import dev.jeromeswannack.chineselearning.lab.ui.chat.ClaudeTutorVisibilitySettings
import dev.jeromeswannack.chineselearning.lab.ui.checks.CardCheckSettings
import dev.jeromeswannack.chineselearning.lab.ui.feedback.FeedbackSettingsCard
import dev.jeromeswannack.chineselearning.lab.ui.home.LastSyncDetails
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeworkEmailsSettings
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.ToggleRow
import dev.jeromeswannack.chineselearning.lab.ui.lessons.SkipHandwritingSettingsCard
import dev.jeromeswannack.chineselearning.lab.ui.more.DebugReportRow
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.realvoices.RealVoicesSettingsCard
import dev.jeromeswannack.chineselearning.lab.ui.study.AskClaudeLanguageSettings
import dev.jeromeswannack.chineselearning.lab.ui.study.SpokenAnswerSettings

/** What a setting drawn from the screen's own state reads. */
class SettingScope(val ui: SettingsUi, val env: SettingsEnv, val actions: SettingsActions)

/*
 * The control of every setting the Lab app has, by its id in core AppMenu.SETTINGS (which decides where it shows).
 * SettingViewsTest holds the two maps to that list: a new setting is an entry there and one here.
 */

/** Drawn from [SettingScope]: they render in screenshots without the app. */
internal val SETTING_VIEWS: Map<String, @Composable (SettingScope) -> Unit> = mapOf(
    "new-cards" to { BudgetSection(it.ui, it.env, it.actions) },

    "conversation-voices" to { s ->
        NavRow("🗣️", "Conversation voices", desc = "Hear and choose the voices in lesson conversations", onClick = { s.actions.open(Routes.conversationVoices()) })
    },

    "app-mode" to { AppModeSection(it.ui, it.env.role, it.actions) },
    "start-on" to { StartOnSection(it.ui, it.env.role, it.actions) },
    "offline-audio" to { OfflineAudioLine(it.env, it.actions) },
    "offline-mode" to { OfflineModeSection(it.env, it.actions) },
    "sounds" to { ToggleRow("🔔", "Sounds", it.env.soundOn, desc = "Flip, rating and celebration sounds", onChange = it.actions.toggleSound) },
    "haptics" to { ToggleRow("📳", "Haptics", it.env.hapticsOn, desc = "Taps you can feel on every rating", onChange = it.actions.toggleHaptics) },
    "dark-mode" to { NavRow("🌙", "Dark mode", desc = "Follows your phone: change it in the phone's display settings", external = true, onClick = it.actions.openDisplaySettings) },
    "main-app" to { NavRow("🌐", "Open the main app", desc = "Everything the Lab app doesn't do yet", external = true, onClick = it.actions.openMainApp) },
    "update" to { NavRow("⬇️", "Update the app", desc = "New versions on GitHub (Obtainium installs them for you)", external = true, onClick = it.actions.checkForUpdates) },

    "backup" to { BackupSection(it.ui, it.actions, it.env) },
    "sign-out" to { SignOutSection(it.env, it.actions) },

    "full-sync" to { s ->
        Column {
            val waiting = s.env.sync.unsynced + s.env.pendingWrites
            NavRow(
                "🔄", if (s.env.sync.running) "Syncing…" else "Full sync",
                desc = if (waiting > 0) "$waiting change${if (waiting == 1) "" else "s"} waiting to upload · recomputes every card" else "Everything here is uploaded · recomputes every card",
                enabled = !s.env.sync.running, onClick = s.actions.fullSync,
            )
            if (s.env.sync.lastRun != null) {
                Box(Modifier.padding(start = 60.dp, end = 16.dp, bottom = 8.dp)) { LastSyncDetails(s.env.sync.lastRun, startOpen = s.env.syncDetailsOpen) }
            }
        }
    },
    "sentence-coverage" to { s ->
        NavRow("💬", "Sentence coverage", desc = "How many words have example sentences · make more now", onClick = { s.actions.open(Routes.sentenceCoverage()) })
    },
    "audio-quality" to { AudioQualitySection(it.ui, it.env, it.actions) },
    "feature-requests" to { FeatureRequestsSection(it.ui, it.actions) },
)

/** Wired to the app themselves (their own store, saved at once). */
internal val APP_SETTING_VIEWS: Map<String, @Composable (LabApp) -> Unit> = mapOf(
    "new-card-order" to { NewCardOrderSettingsCard(it) },
    "day-start" to { DayRolloverSettingsCard(it) },
    "mini-goal" to { MiniGoalSettingsCard(it) },
    "bury-siblings" to { CardControlsSettingsCard(it) },

    "hard-mode" to { SpokenAnswerSettings(it, "hard-mode") },
    "sentences-by-ear" to { SpokenAnswerSettings(it, "sentences-by-ear") },
    "spoken-answers" to { SpokenAnswerSettings(it, "spoken-answers") },
    "tone-check" to { ToneCheckSettingsCard(it) },
    "sentence-style" to { SentenceStyleSettingsCard(it) },
    "word-tags" to { SpokenAnswerSettings(it, "word-tags") },
    "card-pictures" to { SpokenAnswerSettings(it, "card-pictures") },
    "new-characters" to { SpokenAnswerSettings(it, "new-characters") },
    "card-check" to { CardCheckSettings(it) },

    "homework-hard-mode" to { SpokenAnswerSettings(it, "homework-hard-mode") },
    "revision" to { RevisionBoxSettingsCard(it) },
    "stack-revisions" to { StackRevisionsSettingsCard(it) },
    "handwriting" to { SkipHandwritingSettingsCard(it) },

    "listening-speed" to { ListeningSpeedSettingsCard(it) },
    "real-voices" to { RealVoicesSettingsCard(it) },
    "podcast-feed" to { PodcastFeedCard(it) },

    "ask-claude-language" to { AskClaudeLanguageSettings(it) },
    "chat-listening" to { ChatListeningSettings(it) },
    "chat-check" to { ChatAutoCheckSettings(it) },
    "tutor-visibility" to { ClaudeTutorVisibilitySettings(it) },

    "reminders" to { NotificationsRow(it) },
    "notifications" to {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            CallAlertsSettings(it)
            ChatEmailsSettings(it)
            HomeworkEmailsSettings(it)
        }
    },

    "widget" to { WidgetRow(it) },
    "shake" to { FeedbackSettingsCard(it) },

    "usage-data" to { ShareUsageSettings(it) },
    "debug" to { DebugReportRow(it) },
)
