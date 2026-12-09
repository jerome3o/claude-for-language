package dev.jeromeswannack.chineselearning.es.ui.capture

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import dev.jeromeswannack.chineselearning.es.ui.EsScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** Where a capture is on its way to a Spanish sentence. */
enum class CaptureRowState { LOCAL, AWAITING_TRANSCRIPT, PENDING, READY, FAILED, REFUSED }

/** One capture as a row: her words, and (ready) the Spanish version with ▶ and the explanation. */
data class CaptureRowUi(
    val id: String,
    val text: String,
    val state: CaptureRowState,
    val spanish: String? = null,
    val explanation: String? = null,
    val hasAudio: Boolean = false,
    val used: Boolean = false,
    /** "今天" / "昨天" / "3 天前". */
    val whenLabel: String = "",
    /** Failed / refused: why (Chinese). */
    val problem: String? = null,
    val expanded: Boolean = false,
)

data class CapturesUi(
    val today: List<CaptureRowUi> = emptyList(),
    val earlier: List<CaptureRowUi> = emptyList(),
    val toAsk: List<CaptureRowUi> = emptyList(),
    val usedCount: Int = 0,
    val streak: Int = 0,
    val notice: String? = null,
    val confirmDelete: String? = null,
)

data class CapturesActions(
    val onBack: () -> Unit = {},
    val onAdd: () -> Unit = {},
    val onPlay: (String) -> Unit = {},
    val onToggle: (String) -> Unit = {},
    val onUsed: (String, Boolean) -> Unit = { _, _ -> },
    val onNotYet: (String) -> Unit = {},
    val onRetry: (String) -> Unit = {},
    val onDelete: (String) -> Unit = {},
    val onConfirmDelete: () -> Unit = {},
    val onCancelDelete: () -> Unit = {},
)

/** 「我没说出口的话」: today's new sentences (▶), the 今天用上了吗？ prompt, the ✓ count / streak, earlier ones. */
@Composable
fun CapturesScreen(ui: CapturesUi, actions: CapturesActions) {
    EsScreen(CaptureZh.LIST_TITLE, onBack = actions.onBack) {
        item {
            Text(CaptureZh.stats(ui.usedCount, ui.streak), style = MaterialTheme.typography.titleMedium, color = if (ui.usedCount > 0) Palette.Good else Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp))
        }
        ui.notice?.let { n -> item { InlineNotice(n, kind = NoticeKind.Info) } }
        if (ui.toAsk.isNotEmpty()) item { UsedPromptCard(ui.toAsk, onUsed = { actions.onUsed(it, true) }, onNotYet = actions.onNotYet) }
        item { PrimaryPill(CaptureZh.QUICK, Modifier.fillMaxWidth().height(56.dp).testTag("captures-add"), onClick = actions.onAdd) }
        item { SectionHeader(CaptureZh.TODAY) }
        if (ui.today.isEmpty()) {
            item { LabCard { EmptyState("📝", CaptureZh.TODAY_EMPTY, body = CaptureZh.TODAY_EMPTY_BODY) } }
        } else {
            item { CaptureList(ui.today, ui.confirmDelete, actions) }
        }
        if (ui.earlier.isNotEmpty()) {
            item { SectionHeader(CaptureZh.EARLIER) }
            item { CaptureList(ui.earlier, ui.confirmDelete, actions) }
        }
    }
}

@Composable
private fun CaptureList(rows: List<CaptureRowUi>, confirmDelete: String?, actions: CapturesActions) {
    LabCard {
        rows.forEachIndexed { i, row ->
            if (i > 0) RowDivider()
            CaptureRow(row, confirmDelete == row.id, actions)
        }
    }
}

@Composable
private fun CaptureRow(row: CaptureRowUi, confirming: Boolean, actions: CapturesActions) {
    Column(
        Modifier.fillMaxWidth().clickable { actions.onToggle(row.id) }.padding(horizontal = 16.dp, vertical = 14.dp).testTag("capture-row-${row.id}"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (row.state == CaptureRowState.READY && row.spanish != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(row.spanish, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                if (row.hasAudio) SecondaryPill(CaptureZh.PLAY, horizontalPadding = 14.dp, onClick = { actions.onPlay(row.id) })
                else Text(CaptureZh.AUDIO_COMING, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
            Text(CaptureZh.YOU_WANTED + row.text, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
        } else {
            Text(if (row.state == CaptureRowState.AWAITING_TRANSCRIPT) CaptureZh.AWAITING_TRANSCRIPT else row.text, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(row.whenLabel, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            when (row.state) {
                CaptureRowState.LOCAL, CaptureRowState.AWAITING_TRANSCRIPT -> StatusPill(CaptureZh.LOCAL, Lab.colors.muted)
                CaptureRowState.PENDING -> StatusPill(CaptureZh.WAITING, Palette.Secondary)
                CaptureRowState.FAILED, CaptureRowState.REFUSED -> StatusPill(CaptureZh.FAILED_TAG, Palette.Again)
                CaptureRowState.READY -> if (row.used) StatusPill(CaptureZh.USED_TAG, Palette.Good)
            }
        }
        row.problem?.let { p ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(p, style = MaterialTheme.typography.bodyMedium, color = Palette.Again, modifier = Modifier.weight(1f))
                if (row.state == CaptureRowState.FAILED) {
                    TextButton(onClick = { actions.onRetry(row.id) }, modifier = Modifier.heightIn(min = 48.dp)) { Text(CaptureZh.RETRY, color = Lab.colors.accent) }
                }
            }
        }
        if (row.expanded) {
            if (!row.explanation.isNullOrBlank()) {
                Text(CaptureZh.EXPLANATION, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
                Text(row.explanation, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, lineHeight = 22.sp)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (row.state == CaptureRowState.READY) {
                    TextButton(onClick = { actions.onUsed(row.id, !row.used) }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(if (row.used) CaptureZh.UNDO + " " + CaptureZh.USED_TAG else CaptureZh.USED, color = Palette.Good)
                    }
                }
                Spacer(Modifier.weight(1f))
                if (!confirming) {
                    TextButton(onClick = { actions.onDelete(row.id) }, modifier = Modifier.heightIn(min = 48.dp)) { Text(CaptureZh.DELETE, color = Lab.colors.muted) }
                }
            }
            if (confirming) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(CaptureZh.DELETE_CONFIRM, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, modifier = Modifier.weight(1f))
                    TextButton(onClick = actions.onCancelDelete, modifier = Modifier.heightIn(min = 48.dp)) { Text(CaptureZh.CANCEL, color = Lab.colors.ink) }
                    TextButton(onClick = actions.onConfirmDelete, modifier = Modifier.heightIn(min = 48.dp).testTag("capture-delete-confirm")) { Text(CaptureZh.DELETE, color = Palette.Again) }
                }
            }
        }
    }
}

/** 今天用上了吗？ — yesterday's (and the days before) sentences with ✓ 用上了 / 还没. On Home and the list. */
@Composable
fun UsedPromptCard(rows: List<CaptureRowUi>, onUsed: (String) -> Unit, onNotYet: (String) -> Unit) {
    LabCard {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(CaptureZh.ASK_TITLE, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
            Text(CaptureZh.ASK_LEAD, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
            rows.forEach { row ->
                Column(Modifier.fillMaxWidth().testTag("ask-${row.id}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(row.spanish.orEmpty(), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                    Text("${row.whenLabel} · ${CaptureZh.YOU_WANTED}${row.text}", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PrimaryPill(CaptureZh.USED, Modifier.height(48.dp), color = Palette.Good, onClick = { onUsed(row.id) })
                        TextButton(onClick = { onNotYet(row.id) }, modifier = Modifier.heightIn(min = 48.dp)) { Text(CaptureZh.NOT_YET, color = Lab.colors.muted, fontSize = 16.sp) }
                    }
                }
            }
        }
    }
}
