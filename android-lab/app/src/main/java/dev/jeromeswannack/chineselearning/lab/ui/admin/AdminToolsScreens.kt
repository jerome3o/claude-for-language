package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.admin.AdminRules
import dev.jeromeswannack.chineselearning.lab.data.SyncRun
import dev.jeromeswannack.chineselearning.lab.data.api.StorageCleanupDto
import dev.jeromeswannack.chineselearning.lab.data.api.StoragePrefixDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// ================================================================ storage

data class AdminStorageActions(
    val onBack: () -> Unit = {},
    val checkStorage: () -> Unit = {},
    val dryRun: () -> Unit = {},
    val cleanup: () -> Unit = {},
)

internal fun StoragePrefixDto.rules() = AdminRules.Prefix(prefix, collectable, objects, bytes, referenced, too_recent, unreferenced, unreferenced_bytes)

/**
 * Admin → Storage (web: AdminPage "Storage"): how much the bucket holds; "Find unused files" = the
 * server's dry run, per prefix; only after it, "Delete N unused files…" with a confirmation that
 * repeats exactly what it found. Recordings, photos, calls and unknown files are never touched.
 */
@Composable
fun AdminStorageScreen(ui: AdminStorageUi, actions: AdminStorageActions) {
    var confirm by remember { mutableStateOf(false) }
    val report = ui.dryRun
    LabScreen("Storage", onBack = actions.onBack, subtitle = "Audio, pictures, recordings and uploads") {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryPill(if (ui.busy == "stats") "Checking…" else "Check storage", Modifier.weight(1f).height(48.dp), enabled = ui.busy == null, onClick = actions.checkStorage)
                SecondaryPill(if (ui.busy == "dry_run") "Looking…" else "Find unused files", Modifier.weight(1f).height(48.dp), enabled = ui.busy == null, onClick = actions.dryRun)
            }
        }
        ui.stats?.let { s ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AdminStat(grouped(s.total_files), "Files")
                    AdminStat("${dev.jeromeswannack.chineselearning.lab.core.Js.numberToString(s.total_size_mb)} MB", "Total")
                }
            }
        }
        ui.error?.let { item { InlineNotice(it, kind = if (it == ADMIN_OFFLINE) NoticeKind.Offline else NoticeKind.Error) } }
        ui.result?.let { item { InlineNotice(it, kind = NoticeKind.Success) } }
        if (report != null) {
            item { DryRunReport(report) }
            if (report.deletable.count > 0) item {
                PrimaryPill(
                    if (ui.busy == "cleanup") "Deleting…" else "Delete ${grouped(report.deletable.count)} unused files…",
                    Modifier.fillMaxWidth().height(56.dp), enabled = ui.busy == null, color = Palette.Again,
                ) { confirm = true }
            }
        }
        if (report == null && ui.stats == null && ui.error == null && ui.result == null) item {
            MutedText("“Find unused files” is a dry run: it lists what could go and deletes nothing.")
        }
    }
    if (confirm && report != null) {
        val text = AdminRules.cleanupConfirm(report.deletable.count, report.deletable.bytes, report.min_age_days, report.prefixes.map { it.rules() })
        if (text != null) {
            ConfirmDialog("Delete unused files?", text, "Delete", onConfirm = actions.cleanup, onDismiss = { confirm = false }, danger = true)
        } else confirm = false
    }
}

@Composable
private fun DryRunReport(report: StorageCleanupDto) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        InlineNotice(
            AdminRules.dryRunLine(report.deletable.count, report.deletable.bytes, report.min_age_days),
            kind = if (report.deletable.count > 0) NoticeKind.Warning else NoticeKind.Success,
        )
        report.warnings.forEach { InlineNotice("⚠ $it", kind = NoticeKind.Warning) }
        AdminRules.shownPrefixes(report.prefixes.map { it.rules() }).forEach { p ->
            val dto = report.prefixes.first { it.prefix == p.prefix }
            PrefixCard(p, dto.sample_keys)
        }
        if (report.unknown.objects > 0) {
            AdminCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("unknown", fontFamily = FontFamily.Monospace, color = Lab.colors.ink, modifier = Modifier.weight(1f))
                    AdminTag("never deleted", Lab.colors.muted)
                }
                MutedText("${grouped(report.unknown.objects)} files · ${AdminRules.formatMb(report.unknown.bytes)} MB")
                MutedText(report.unknown.top_level.entries.joinToString(" · ") { "${it.key} ${it.value}" })
            }
        }
    }
}

@Composable
private fun PrefixCard(p: AdminRules.Prefix, samples: List<String>) {
    var open by rememberSaveable(p.prefix) { mutableStateOf(false) }
    AdminCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(p.prefix, fontFamily = FontFamily.Monospace, color = Lab.colors.ink, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            AdminTag(if (p.collectable) "collectable" else "protected", if (p.collectable) Palette.Hard else Palette.Good)
        }
        MutedText("${grouped(p.objects)} files · ${AdminRules.formatMb(p.bytes)} MB")
        Text(AdminRules.prefixCounts(p), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink)
        if (p.collectable && samples.isNotEmpty()) {
            FoldRow("Sample keys", open) { open = !open }
            if (open) samples.forEach { Text(it, fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = Lab.colors.muted) }
        }
    }
}

// ================================================================ sync & debug

data class AdminDebugActions(
    val onBack: () -> Unit = {},
    val refresh: () -> Unit = {},
    val recomputeAll: () -> Unit = {},
)

private val RUN_TIME = DateTimeFormatter.ofPattern("d MMM, HH:mm:ss", Locale.UK)

/**
 * Admin → Sync & debug (web: AdminPage "Sync Debug" + "Debug"): THIS phone's recent syncs (OK / ERR,
 * full or changes only, how long, each step) and "Recompute all card states" — replays every card from
 * its review events, never touching the events. Works offline.
 */
@Composable
fun AdminDebugScreen(ui: AdminDebugUi, version: String, actions: AdminDebugActions, zone: ZoneId = ZoneId.systemDefault(), expandedInitially: Long? = null) {
    var expanded by rememberSaveable { mutableStateOf(expandedInitially) }
    var confirm by remember { mutableStateOf(false) }
    LabScreen("Sync & debug", onBack = actions.onBack, subtitle = "This phone · $version") {
        item { SectionHeader("Card states") }
        item {
            AdminCard {
                MutedText("Recompute every card's scheduling state on this phone from its review events. Use this to fix cards that look wrong after a sync problem. Review events are never changed.")
                SecondaryPill(if (ui.recomputing) "Recomputing…" else "Recompute all card states", Modifier.fillMaxWidth().height(48.dp), enabled = !ui.recomputing) { confirm = true }
                ui.result?.let { InlineNotice(it, kind = NoticeKind.Success) }
                ui.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
            }
        }
        item { SectionHeader("Recent syncs", trailing = { Text("Refresh", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable(onClick = actions.refresh).heightIn(min = 44.dp).padding(horizontal = 10.dp, vertical = 10.dp)) }) }
        val summary = AdminRules.syncSummary(ui.runs.map { it.ok to it.totalMs })
        if (summary == null) item { MutedText("No sync logs yet. Logs will appear after sync operations run.") }
        else item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AdminStat(summary.total.toString(), "Total")
                AdminStat("${summary.successPct}%", "Success", Palette.Good)
                AdminStat(if (summary.avgMs >= 1000) "${dev.jeromeswannack.chineselearning.lab.core.Js.toFixed(summary.avgMs / 1000.0, 1)}s" else "${summary.avgMs}ms", "Avg")
                AdminStat(summary.errors.toString(), "Errors", if (summary.errors > 0) Palette.Again else Lab.colors.ink)
            }
        }
        ui.runs.forEach { run ->
            item { RunRow(run, expanded == run.atMs, zone) { expanded = if (expanded == run.atMs) null else run.atMs } }
        }
    }
    if (confirm) {
        ConfirmDialog(
            "Recompute all card states?",
            "Every card on this phone is replayed from its review events and its stored state rewritten where it differs. It can take a minute on a big account; study isn't affected.",
            "Recompute",
            onConfirm = actions.recomputeAll,
            onDismiss = { confirm = false },
        )
    }
}

@Composable
private fun RunRow(run: SyncRun, open: Boolean, zone: ZoneId, onToggle: () -> Unit) {
    AdminCard(Modifier.clip(RoundedCornerShape(18.dp)).clickable(onClick = onToggle)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            AdminTag(if (run.ok) "OK" else "ERR", if (run.ok) Palette.Good else Palette.Again)
            androidx.compose.foundation.layout.Spacer(Modifier.width(8.dp))
            Text(if (run.full) "Full sync" else "Changes", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = Lab.colors.ink, modifier = Modifier.weight(1f))
            Text("${grouped(run.totalMs.toInt())}ms", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
        MutedText(RUN_TIME.format(Instant.ofEpochMilli(run.atMs).atZone(zone)))
        if (open) {
            run.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
            run.phases.forEach { ph ->
                Row {
                    Text(ph.name, style = MaterialTheme.typography.bodySmall, color = Lab.colors.ink, modifier = Modifier.weight(1f))
                    Text("${grouped(ph.ms.toInt())}ms" + if (ph.detail.isNotEmpty()) " · ${ph.detail}" else "", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                }
            }
        }
    }
}
