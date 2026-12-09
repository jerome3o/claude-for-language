package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.capture.UnsaidHomeUi
import dev.jeromeswannack.chineselearning.es.ui.capture.UnsaidQuickCapture
import dev.jeromeswannack.chineselearning.es.ui.capture.UnsaidTile
import dev.jeromeswannack.chineselearning.es.ui.capture.UsedPromptCard
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillHomeRow
import dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowHomeRow
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsZh
import dev.jeromeswannack.chineselearning.es.ui.monologue.MonologueZh
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** What 首页 shows. [due] null = no cards on this phone yet. */
data class HomeUi(
    val due: DueCounts? = null,
    val reviewedToday: Int = 0,
    val syncLine: String = "",
    val signedOut: Boolean = false,
    /** 口语卡片: today's speaking cards (Chinese → Spanish) still to say; null = no cards yet. */
    val speakingDue: Int? = null,
    /** 「我没说出口的话」(ui/capture). */
    val unsaid: UnsaidHomeUi = UnsaidHomeUi(),
    /** 跟读: sentences of her cards with a clip (ui/shadow); null = not counted yet. */
    val shadowSentences: Int? = null,
    /** 一分钟独白: today's topic ("今天：说说你上个周末做了什么"); null = the feature's line. */
    val monologueTopic: String? = null,
)

/** Today's queue (core StudyQueue.counts): new (blue + purple), learning, review. */
data class DueCounts(val new: Int, val learning: Int, val review: Int) {
    val total get() = new + learning + review
}

data class HomeActions(
    val onStudy: () -> Unit = {},
    val onSettings: () -> Unit = {},
    val onSync: () -> Unit = {},
    val onSignIn: () -> Unit = {},
    /** 口语卡片: a sitting of today's speaking cards only. */
    val onSpeaking: () -> Unit = {},
    /** 「我没说出口的话」: ✍️ quick capture, the list, and ✓ 用上了 / 还没 on the prompt. */
    val onCapture: () -> Unit = {},
    val onCaptures: () -> Unit = {},
    val onCaptureUsed: (String) -> Unit = {},
    val onCaptureNotYet: (String) -> Unit = {},
    /** 💬 情景对话 (ui/roleplay/). */
    val onRolePlay: () -> Unit = {},
    /** 🎧 跟读 (ui/shadow/) and 🔤 动词变位 (ui/drills/). */
    val onShadow: () -> Unit = {},
    val onDrills: () -> Unit = {},
    /** 🎙️ 一分钟独白 (ui/monologue/) and 🧩 我的常见错误 (ui/errors/). */
    val onMonologue: () -> Unit = {},
    val onErrors: () -> Unit = {},
)

/** The version-1 features not built yet (wave 2), shown as "即将推出". */
val COMING_FEATURES: List<Triple<String, String, String>> = emptyList()

@Composable
fun HomeScreen(ui: HomeUi, actions: HomeActions) {
    EsScreen(
        Zh.HOME_TITLE,
        actions = {
            TextButton(onClick = actions.onSettings, modifier = Modifier.heightIn(min = 48.dp)) { Text("⚙️ ${Zh.HOME_SETTINGS}", color = Lab.colors.ink, fontSize = 16.sp) }
        },
    ) {
        if (ui.signedOut) item { InlineNotice(Zh.SIGNED_OUT_BANNER, kind = NoticeKind.Warning, actionLabel = Zh.SIGN_IN_AGAIN, onAction = actions.onSignIn) }
        item { TodayCard(ui, actions) }
        item { UnsaidQuickCapture(actions.onCapture) }
        if (ui.unsaid.toAsk.isNotEmpty()) item { UsedPromptCard(ui.unsaid.toAsk, actions.onCaptureUsed, actions.onCaptureNotYet) }
        item { SectionHeader(Zh.HOME_PRACTICE) }
        ui.speakingDue?.let { n -> item { SpeakingEntry(n, actions.onSpeaking) } }
        item { UnsaidTile(ui.unsaid, actions.onCaptures) }
        item {
            LabCard {
                NavRow("💬", Zh.FEATURE_ROLEPLAY, desc = Zh.FEATURE_ROLEPLAY_DESC, modifier = Modifier.testTag("home-roleplay"), onClick = actions.onRolePlay)
            }
        }
        item { ShadowHomeRow(ui.shadowSentences, actions.onShadow) }
        item { DrillHomeRow(actions.onDrills) }
        item {
            LabCard {
                NavRow("🎙️", MonologueZh.TITLE, desc = ui.monologueTopic ?: MonologueZh.HOME_DESC, modifier = Modifier.testTag("home-monologue"), onClick = actions.onMonologue)
                RowDivider()
                NavRow("🧩", ErrorsZh.TITLE, desc = ErrorsZh.HOME_DESC, modifier = Modifier.testTag("home-errors"), onClick = actions.onErrors)
            }
        }
        if (COMING_FEATURES.isNotEmpty()) item { SectionHeader(Zh.HOME_COMING) }
        if (COMING_FEATURES.isNotEmpty()) item {
            LabCard {
                COMING_FEATURES.forEachIndexed { i, (icon, label, desc) ->
                    if (i > 0) RowDivider()
                    NavRow(icon, label, desc = desc, trailing = { StatusPill(Zh.HOME_COMING_PILL, Palette.Secondary) })
                }
            }
        }
        item {
            Text(
                ui.syncLine, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp, start = 4.dp),
            )
        }
    }
}

@Composable
private fun TodayCard(ui: HomeUi, actions: HomeActions) {
    val due = ui.due
    if (due == null) {
        LabCard { EmptyState("📭", Zh.HOME_NO_CARDS, body = Zh.HOME_NO_CARDS_BODY) }
        return
    }
    LabCard {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(Zh.HOME_TODAY, style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted)
            Row(verticalAlignment = Alignment.Bottom) {
                Text("${due.total}", fontSize = 56.sp, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
                Text(" ${Zh.HOME_DUE_UNIT}", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, modifier = Modifier.padding(bottom = 12.dp))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatusPill("${Zh.HOME_NEW} ${due.new}", Palette.New)
                StatusPill("${Zh.HOME_LEARNING} ${due.learning}", Palette.Learning)
                StatusPill("${Zh.HOME_REVIEW} ${due.review}", Palette.Review)
            }
            if (due.total > 0) {
                PrimaryPill(Zh.HOME_START, Modifier.fillMaxWidth().height(56.dp), onClick = actions.onStudy)
            } else {
                Text(Zh.HOME_ALL_DONE, style = MaterialTheme.typography.titleMedium, color = Palette.Good)
            }
            Text(Zh.homeReviewedToday(ui.reviewedToday), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
        }
    }
}
