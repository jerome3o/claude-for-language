package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.admin.AdminRules
import dev.jeromeswannack.chineselearning.lab.data.api.AdminShareDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserInspectionDto
import dev.jeromeswannack.chineselearning.lab.data.api.DeletionPreviewDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabSheetFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetScaffold
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

data class AdminUserActions(
    val onBack: () -> Unit = {},
    val refresh: () -> Unit = {},
    val changeRole: (String) -> Unit = {},
    val openDelete: () -> Unit = {},
    val closeDelete: () -> Unit = {},
    val setConfirm: (String) -> Unit = {},
    val delete: () -> Unit = {},
)

/**
 * `/admin/users/:id` — one account (web: components/admin/AdminUserSheet.tsx; a full screen on the
 * phone, it is long): role switch, device & sync, links, decks (deleted ones, shares), recent reports,
 * then "Delete account" → the preview sheet with the typed-e-mail confirmation.
 */
@Composable
fun AdminUserScreen(ui: AdminUserUi, actions: AdminUserActions, screenshot: @Composable (String) -> Unit = {}) {
    val d = ui.load.data
    LabScreen(d?.user?.name ?: d?.user?.email ?: "Account", onBack = actions.onBack, subtitle = d?.user?.email) {
        item {
            AdminLoadState(ui.load, actions.refresh) { data -> UserBody(data, ui, actions, screenshot) }
        }
    }
    val preview = ui.preview
    if (preview != null && d != null) {
        LabFormSheetDelete(d, preview, ui, actions)
    }
}

@Composable
private fun UserBody(d: AdminUserInspectionDto, ui: AdminUserUi, actions: AdminUserActions, screenshot: @Composable (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (d.user.is_admin) AdminTag("Admin", Palette.Gold)

        SectionHeader("Role")
        AdminCard {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("student" to "🎒 Student", "tutor" to "🧑‍🏫 Tutor").forEach { (role, label) ->
                    val selected = d.user.role == role
                    Text(
                        label,
                        textAlign = TextAlign.Center,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        color = if (selected) Lab.colors.onAccent else Lab.colors.ink,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp))
                            .background(if (selected) Lab.colors.accent else Lab.colors.faint)
                            .selectable(selected = selected, enabled = !ui.roleBusy, role = Role.RadioButton) { actions.changeRole(role) }
                            .padding(vertical = 13.dp),
                    )
                }
            }
            MutedText(AdminRules.roleHint(d.user.role))
            ui.roleError?.let { InlineNotice(it, kind = NoticeKind.Error) }
        }

        SectionHeader("Device & sync")
        AdminCard {
            AdminField("Installed as", d.sync.install_kind ?: "unknown")
            AdminField("Last opened", adminWhen(d.sync.last_opened_at))
            AdminField("Last review sync", adminWhen(d.sync.last_event_sync_at))
            AdminField("Last review", adminWhen(d.counts.last_review_at))
            AdminField("Cached clips", d.sync.cached_audio_count?.let(::grouped) ?: "—")
            AdminField("Sessions", "${d.sync.active_sessions} active · ${d.sync.mcp_tokens} MCP")
            AdminField("Last login", adminWhen(d.user.last_login_at, missing = "Never"))
            AdminField("Joined", adminDay(d.user.created_at))
        }

        SectionHeader("Links")
        AdminCard {
            if (d.relationships.isEmpty()) MutedText("None")
            d.relationships.forEach { r ->
                Text(
                    (if (r.my_role == "tutor") "Tutor of " else "Student of ") + (r.other.name ?: r.other.email ?: "?") + " · ${r.status}",
                    style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink,
                )
            }
        }

        SectionHeader("Decks (${d.decks.decks.size})")
        AdminCard {
            if (d.decks.decks.isEmpty()) MutedText("None")
            d.decks.decks.forEach { deck ->
                Column {
                    Text(deck.name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = Lab.colors.ink)
                    MutedText("${grouped(deck.note_count)} words · made ${adminWhen(deck.created_at)}")
                }
            }
            if (d.decks.deleted_decks.isNotEmpty()) {
                Text("Deleted (${d.decks.deleted_decks.size})", style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted)
                d.decks.deleted_decks.forEach { del ->
                    MutedText("${del.name_hint ?: del.id.take(8)} · ${adminWhen(del.deleted_at)} · ${del.notes_deleted_with_it} words")
                }
            }
            val ghosts = d.decks.untombstoned_deleted_sources.size
            if (ghosts > 0) {
                InlineNotice("$ghosts deck${if (ghosts == 1) " was" else "s were"} deleted before deletions synced (23 Sep). Devices drop them on their next sync.", kind = NoticeKind.Warning)
            }
            if (d.decks.shares_sent.isNotEmpty()) {
                Text("Sent to students (${d.decks.shares_sent.size})", style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted)
                d.decks.shares_sent.forEach { ShareLine(it, sent = true) }
            }
            if (d.decks.shares_received.isNotEmpty()) {
                Text("From tutors (${d.decks.shares_received.size})", style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted)
                d.decks.shares_received.forEach { ShareLine(it, sent = false) }
            }
        }

        if (d.recent_feature_requests.isNotEmpty()) {
            SectionHeader("Recent reports")
            AdminCard {
                d.recent_feature_requests.forEach { r ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(r.content, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink)
                        MutedText("${adminWhen(r.created_at)} · ${r.page_context ?: "/"} · ${r.status}")
                        r.screenshot_url?.let { screenshot(it) }
                    }
                }
            }
        }

        SectionHeader("Delete account")
        AdminCard {
            MutedText("Deletes the account and everything only it owns. You see exactly what goes first, and type the e-mail to confirm.")
            SecondaryPill(
                when {
                    d.user.is_admin -> "Admins cannot be deleted"
                    ui.previewLoading -> "Checking what would go…"
                    else -> "Delete this account…"
                },
                Modifier.fillMaxWidth().height(48.dp),
                enabled = !d.user.is_admin && !ui.previewLoading,
                danger = true,
                onClick = actions.openDelete,
            )
            if (ui.preview == null) ui.deleteError?.let { InlineNotice(it, kind = NoticeKind.Error) }
        }
    }
}

@Composable
private fun ShareLine(s: AdminShareDto, sent: Boolean) {
    val name = (if (sent) s.source_name else s.target_name) ?: s.target_name ?: s.source_name ?: s.source_deck_id.take(8)
    val ghost = !s.source_exists && !s.target_exists
    Column {
        Text(name, style = MaterialTheme.typography.bodyMedium, color = if (ghost) Lab.colors.muted else Lab.colors.ink)
        MutedText("tutor deck ${if (s.source_exists) "✓" else "deleted"} · student copy ${if (s.target_exists) "✓" else "deleted"} · ${adminWhen(s.shared_at)}")
    }
}

/** The delete sheet: what goes, what stays, the typed e-mail, then "Delete forever" — pinned. */
@Composable
private fun LabFormSheetDelete(d: AdminUserInspectionDto, preview: DeletionPreviewDto, ui: AdminUserUi, actions: AdminUserActions) {
    LabSheetFrame(onDismiss = actions.closeDelete) { DeleteAccountForm(d, preview, ui, actions) }
}

/** The delete form (a [SheetScaffold]: header, the scrolling preview, the pinned Cancel / Delete forever). */
@Composable
fun DeleteAccountForm(d: AdminUserInspectionDto, preview: DeletionPreviewDto, ui: AdminUserUi, actions: AdminUserActions, modifier: Modifier = Modifier) {
    SheetScaffold(
        modifier = modifier,
        header = { SheetTitle("Delete ${d.user.name ?: d.user.email ?: "this account"}?") },
        footerAbove = ui.deleteError?.let { err -> { InlineNotice(err, kind = NoticeKind.Error) } },
        footer = {
            SecondaryPill(if (preview.blockers.isEmpty()) "Cancel" else "Close", Modifier.weight(1f).height(52.dp), onClick = actions.closeDelete)
            if (preview.blockers.isEmpty()) {
                PrimaryPill(if (ui.deleting) "Deleting…" else "Delete forever", Modifier.weight(1f).height(52.dp), enabled = ui.confirmed && !ui.deleting, color = Palette.Again, onClick = actions.delete)
            }
        },
    ) { DeletePreviewBody(d, preview, ui, actions) }
}

/** The sheet's body alone (screenshot-tested in a [SheetScaffold]). */
@Composable
fun DeletePreviewBody(d: AdminUserInspectionDto, preview: DeletionPreviewDto, ui: AdminUserUi, actions: AdminUserActions) {
    if (preview.blockers.isNotEmpty()) {
        InlineNotice(preview.blockers.joinToString(" "), kind = NoticeKind.Error)
        return
    }
    Text("This permanently deletes:", style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        AdminRules.deleteLines(preview.will_delete).forEach { (n, label) -> CountLine(n, label) }
        CountLine(preview.r2_objects, "stored audio / image files")
    }
    val keep = AdminRules.deleteLines(preview.will_keep)
    if (keep.isNotEmpty()) {
        Text("Kept (they belong to other people now):", style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) { keep.forEach { (n, label) -> CountLine(n, label) } }
    }
    val email = d.user.email.orEmpty()
    Text("Type $email to confirm", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, fontWeight = FontWeight.Medium)
    OutlinedTextField(
        value = ui.confirm,
        onValueChange = actions.setConfirm,
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
        placeholder = { Text(email) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, autoCorrectEnabled = false),
        isError = ui.confirm.isNotBlank() && !ui.confirmed,
    )
    MutedText("This cannot be undone.")
}

@Composable
private fun CountLine(n: Int, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(grouped(n), fontWeight = FontWeight.Bold, color = Lab.colors.ink, modifier = Modifier.padding(end = 8.dp))
        Text(label, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink)
    }
}
