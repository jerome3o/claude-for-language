package dev.jeromeswannack.chineselearning.es.ui.errors

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.EsScreen
import dev.jeromeswannack.chineselearning.es.ui.monologue.Bars
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

// ------------------------------------------------------------------ 我的常见错误

/** [stats] null = not loaded (loading, offline or failed: [notice]). */
data class ErrorsUi(
    val stats: ErrorsDto? = null,
    val loading: Boolean = false,
    val notice: String? = null,
    val canRetry: Boolean = false,
)

data class ErrorsActions(
    val onBack: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onOpen: (String) -> Unit = {},
)

@Composable
fun ErrorsScreen(ui: ErrorsUi, actions: ErrorsActions) {
    EsScreen(ErrorsZh.TITLE, onBack = actions.onBack) {
        item { Text(ErrorsZh.INTRO, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
        ui.notice?.let { n -> item { InlineNotice(n, kind = NoticeKind.Warning, actionLabel = if (ui.canRetry) ErrorsZh.RETRY else null, onAction = actions.onRetry) } }
        val stats = ui.stats
        when {
            stats == null && ui.loading -> item { LoadingState(text = ErrorsZh.LOADING) }
            stats == null -> Unit
            stats.total == 0 -> item { LabCard { EmptyState("🌱", ErrorsZh.EMPTY) } }
            else -> {
                item { Text(ErrorsZh.totalLine(stats.total), style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, modifier = Modifier.padding(horizontal = 4.dp)) }
                // The kinds she gets wrong most first; the empty ones last (still there: nothing to hide).
                val sorted = stats.types.sortedWith(compareByDescending<ErrorTypeStatsDto> { it.total }.thenBy { ErrorsZh.TYPES.indexOfFirst { t -> t.tag == it.tag } })
                sorted.forEach { s -> item(key = s.tag) { TypeCard(s, onClick = { actions.onOpen(s.tag) }) } }
            }
        }
    }
}

@Composable
private fun TypeCard(s: ErrorTypeStatsDto, onClick: () -> Unit) {
    val type = ErrorsZh.type(s.tag) ?: return
    LabCard(Modifier.clickable(onClick = onClick).testTag("errors-type-${s.tag}")) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(type.emoji, fontSize = 24.sp, modifier = Modifier.width(40.dp))
                Column(Modifier.weight(1f)) {
                    Text(type.title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                    Text(if (s.total == 0) ErrorsZh.NONE_OF_TYPE else ErrorsZh.countLine(s.total, s.recent), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                }
                Text("${s.total}", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = if (s.total > 0) Lab.colors.accent else Lab.colors.muted)
                Text(" ›", fontSize = 22.sp, color = Lab.colors.muted)
            }
            if (s.total > 0 && s.weekly.isNotEmpty()) Bars(s.weekly, Modifier.fillMaxWidth().height(36.dp).padding(start = 40.dp))
        }
    }
}

// ------------------------------------------------------------------ 一类的详情 + 专项练习

data class ErrorTypeUi(
    val tag: String,
    val stats: ErrorTypeStatsDto? = null,
    /** null = loading / offline. */
    val items: List<ErrorItemDto>? = null,
    val loading: Boolean = false,
    val practicing: Boolean = false,
    val notice: String? = null,
    val noticeKind: NoticeKind = NoticeKind.Warning,
)

data class ErrorTypeActions(
    val onBack: () -> Unit = {},
    val onPractice: () -> Unit = {},
)

/** At most this many cards in a practice (shared/es/errors.ts ES_FOCUS_REVIEW_MAX). */
const val FOCUS_REVIEW_MAX = 8

@Composable
fun ErrorTypeScreen(ui: ErrorTypeUi, actions: ErrorTypeActions) {
    val type = ErrorsZh.type(ui.tag)
    EsScreen("${type?.emoji ?: ""} ${type?.title ?: ui.tag}", onBack = actions.onBack) {
        item {
            LabCard {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(type?.desc.orEmpty(), fontSize = 16.sp, lineHeight = 24.sp, color = Lab.colors.ink)
                    ui.stats?.takeIf { it.total > 0 }?.let { s ->
                        Text(ErrorsZh.countLine(s.total, s.recent), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
                        Bars(s.weekly, Modifier.fillMaxWidth().height(48.dp))
                        Text(ErrorsZh.WEEKS_NOTE, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
                    }
                }
            }
        }
        val items = ui.items
        if (!items.isNullOrEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    PrimaryPill(
                        if (ui.practicing) ErrorsZh.PRACTICE_STARTING else "🎯 ${ErrorsZh.PRACTICE}",
                        Modifier.fillMaxWidth().height(56.dp).testTag("errors-practice"), enabled = !ui.practicing, onClick = actions.onPractice,
                    )
                    Text(ErrorsZh.practiceDesc(minOf(FOCUS_REVIEW_MAX, items.size)), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp))
                }
            }
        }
        ui.notice?.let { n -> item { InlineNotice(n, kind = ui.noticeKind) } }
        when {
            items == null && ui.loading -> item { LoadingState(text = ErrorsZh.LOADING) }
            items == null -> Unit
            items.isEmpty() -> item { Text(ErrorsZh.NONE_OF_TYPE, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
            else -> {
                item { Text(ErrorsZh.ITEMS, style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted, modifier = Modifier.padding(start = 4.dp, top = 8.dp)) }
                items.forEach { e -> item(key = e.id) { ItemCard(e) } }
            }
        }
    }
}

@Composable
private fun ItemCard(item: ErrorItemDto) {
    val it = item
    LabCard {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StatusPill(if (it.source == "roleplay") "💬 ${ErrorsZh.FROM_ROLEPLAY}" else "🎙️ ${ErrorsZh.FROM_MONOLOGUE}", Palette.Secondary)
                Text(it.created_at.take(10), style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted, modifier = Modifier.padding(start = 8.dp).weight(1f))
                if (it.note_id != null) Text(ErrorsZh.HAS_CARD, style = MaterialTheme.typography.labelMedium, color = Palette.Good)
            }
            Text(ErrorsZh.YOU_SAID, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, modifier = Modifier.padding(top = 4.dp))
            Text(it.said, fontSize = 16.sp, color = Lab.colors.muted)
            Text(ErrorsZh.BETTER, style = MaterialTheme.typography.labelMedium, color = Palette.Good, modifier = Modifier.padding(top = 2.dp))
            Text(it.better, fontSize = 19.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            if (it.meaning.isNotBlank()) Text(it.meaning, fontSize = 15.sp, color = Lab.colors.ink)
            if (it.why.isNotBlank()) Text(it.why, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.heightIn(min = 20.dp))
        }
    }
}
