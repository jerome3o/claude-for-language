package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.admin.AdminRules
import dev.jeromeswannack.chineselearning.lab.data.api.AccessRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminFeatureRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminInviteDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavSection
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.settings.feedbackKindLabel
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

// ================================================================ hub (/admin)

data class AdminHubActions(
    val onBack: () -> Unit = {},
    val open: (String) -> Unit = {},
    val refresh: () -> Unit = {},
)

/**
 * `/admin` — the Admin hub (web: pages/AdminPage.tsx, which is one long page; on the phone it is a
 * hub of sub-screens): the totals, then People (access requests, feature requests, users, invites),
 * App (audio providers, storage, this phone's sync & card states) and Teaching shortcuts.
 */
@Composable
fun AdminHubScreen(load: AdminLoad<AdminHubData>, actions: AdminHubActions) {
    val d = load.data
    LabScreen("Admin", onBack = actions.onBack, subtitle = "Admin works on the server — needs a connection") {
        if (d == null && !load.loading) item {
            if (load.offline) InlineNotice(ADMIN_OFFLINE, kind = NoticeKind.Offline, actionLabel = "Retry", onAction = actions.refresh)
            else InlineNotice(load.error ?: "Couldn't load the totals.", kind = NoticeKind.Error, actionLabel = "Retry", onAction = actions.refresh)
        }
        if (d != null && (load.offline || load.error != null)) item {
            InlineNotice(if (load.offline) ADMIN_OFFLINE else load.error!!, kind = if (load.offline) NoticeKind.Offline else NoticeKind.Error, actionLabel = "Retry", onAction = actions.refresh)
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AdminStat(d?.users?.let(::grouped) ?: "–", "Users")
                    AdminStat(d?.decks?.let(::grouped) ?: "–", "Decks")
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AdminStat(d?.notes?.let(::grouped) ?: "–", "Notes")
                    AdminStat(d?.reviews?.let(::grouped) ?: "–", "Reviews")
                }
            }
        }
        item {
            NavSection(
                "People",
                rows = listOf(
                    {
                        NavRow(
                            "🔑", "Access requests",
                            desc = when {
                                d == null -> "People who tried to sign in without an invite"
                                d.accessRequests == 0 && d.likelyBots == 0 -> "Nobody waiting"
                                else -> "${d.accessRequests} waiting" + if (d.likelyBots > 0) " · ${d.likelyBots} likely bots folded away" else ""
                            },
                            badge = d?.accessRequests?.takeIf { it > 0 }?.toString(),
                            onClick = { actions.open(AdminRoutes.ACCESS) },
                        )
                    },
                    {
                        NavRow(
                            "📋", "Feature requests",
                            desc = if (d == null) "Approve or decline before agents pick them up" else if (d.featureRequests == 0) "No pending requests — all caught up!" else "${d.featureRequests} waiting for approval",
                            badge = d?.featureRequests?.takeIf { it > 0 }?.toString(),
                            onClick = { actions.open(AdminRoutes.FEATURES) },
                        )
                    },
                    { NavRow("👥", "All users", desc = "Role · can invite · inspect · delete", onClick = { actions.open(AdminRoutes.USERS) }) },
                    { NavRow("✉️", "All invites", desc = "Every invite link, whoever made it · revoke", onClick = { actions.open(AdminRoutes.INVITES) }) },
                ),
            )
        }
        item {
            NavSection(
                "App",
                rows = listOf(
                    { NavRow("🔊", "Audio providers", desc = "MiniMax · Azure · Google — order, voices, backlog", onClick = { actions.open(AdminRoutes.AUDIO) }) },
                    { NavRow("🗄️", "Storage", desc = "Stored files · find and delete unused ones", onClick = { actions.open(AdminRoutes.STORAGE) }) },
                    { NavRow("🧪", "Sync & debug", desc = "This phone's recent syncs · recompute card states", onClick = { actions.open(AdminRoutes.DEBUG) }) },
                ),
            )
        }
        item {
            NavSection(
                "Teaching",
                rows = listOf(
                    { NavRow("🧭", "Exercise catalogue", desc = "All exercise types · try a sample (nothing recorded)", onClick = { actions.open("/library/catalogue") }) },
                    { NavRow("🗂️", "Lesson Library", desc = "Mini lessons to assign — tap one to try it", onClick = { actions.open("/library") }) },
                ),
            )
        }
    }
}

internal fun grouped(n: Int): String = "%,d".format(java.util.Locale.US, n)

// ================================================================ access requests

data class AccessRequestsActions(
    val onBack: () -> Unit = {},
    val refresh: () -> Unit = {},
    val approve: (AccessRequestDto) -> Unit = {},
    val dismiss: (AccessRequestDto) -> Unit = {},
)

/** People who tried to sign in without an invite (docs/AUTH.md "Invite-only sign-up"). */
@Composable
fun AccessRequestsScreen(ui: AccessRequestsUi, actions: AccessRequestsActions, botsOpenInitially: Boolean = false) {
    var botsOpen by rememberSaveable { mutableStateOf(botsOpenInitially) }
    var confirmDismiss by remember { mutableStateOf<AccessRequestDto?>(null) }
    LabScreen("Access requests", onBack = actions.onBack) {
        item {
            MutedText("People who tried to sign in without an invite. Approve lets that address in the next time they sign in (with Google or an e-mail code).")
        }
        ui.message?.let { m -> item { InlineNotice(m, kind = if (ui.messageIsError) NoticeKind.Error else NoticeKind.Success) } }
        item {
            AdminLoadState(ui.load, actions.refresh) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (ui.real.isEmpty()) EmptyState("🔑", "Nobody is waiting", body = "New requests show here, and you get a ping for each.")
                    ui.real.forEach { AccessRequestCard(it, ui.busyId, actions.approve) { confirmDismiss = it } }
                    if (ui.bots.isNotEmpty()) {
                        FoldRow("🤖 Likely bots (${ui.bots.size})", botsOpen) { botsOpen = !botsOpen }
                        if (botsOpen) {
                            MutedText("Generated-looking Google addresses (name.12345@gmail.com). You aren't pinged for these; they stay here until you approve or dismiss them.")
                            ui.bots.forEach { AccessRequestCard(it, ui.busyId, actions.approve) { confirmDismiss = it } }
                        }
                    }
                }
            }
        }
    }
    confirmDismiss?.let { req ->
        ConfirmDialog(
            title = "Dismiss this request?",
            text = "${req.name ?: req.email} (${req.email}) isn't let in. Nothing is sent to them.",
            confirmLabel = "Dismiss",
            danger = true,
            onConfirm = { actions.dismiss(req) },
            onDismiss = { confirmDismiss = null },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccessRequestCard(req: AccessRequestDto, busyId: String?, onApprove: (AccessRequestDto) -> Unit, onDismiss: (AccessRequestDto) -> Unit) {
    AdminCard {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(req.name ?: "No name", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
            if (req.app == "es") AdminTag("Spanish app", Palette.Secondary)
            if (req.email_unverified == 1) AdminTag("Typed e-mail · unverified", Palette.Hard)
        }
        Text(req.email, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
        MutedText("${req.attempts} attempt${if (req.attempts == 1) "" else "s"} · last ${adminWhen(req.last_seen_at, missing = "Never")}")
        if (req.email_unverified == 1) MutedText("Typed into the e-mail-code form; nobody has proven they own this address.")
        val busy = busyId == req.id
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill(if (busy) "…" else "Approve", Modifier.weight(1f).height(48.dp), enabled = busyId == null, color = Palette.Good) { onApprove(req) }
            SecondaryPill("Dismiss", Modifier.weight(1f).height(48.dp), enabled = busyId == null, danger = true) { onDismiss(req) }
        }
    }
}

// ================================================================ feature requests waiting for approval

data class FeatureApprovalActions(
    val onBack: () -> Unit = {},
    val refresh: () -> Unit = {},
    val decide: (String, Boolean) -> Unit = { _, _ -> },
)

/** "📋 Pending Feature Requests": approve (agents may build it) or decline. */
@Composable
fun FeatureApprovalScreen(ui: FeatureApprovalUi, actions: FeatureApprovalActions, screenshot: @Composable (String) -> Unit = {}) {
    var confirmDecline by remember { mutableStateOf<AdminFeatureRequestDto?>(null) }
    LabScreen("Feature requests", onBack = actions.onBack, subtitle = "Waiting for your approval") {
        ui.error?.let { item { InlineNotice(it, kind = NoticeKind.Error) } }
        item {
            AdminLoadState(ui.load, actions.refresh) { list ->
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (list.isEmpty()) EmptyState("📋", "No pending requests", body = "All caught up!")
                    list.forEach { r ->
                        AdminCard {
                            feedbackKindLabel(r.kind)?.let { AdminTag(it, if (r.kind == "bug") Palette.Again else Palette.Easy) }
                            Text(r.content, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
                            r.screenshot_url?.let { screenshot(it) }
                            MutedText(listOfNotNull(r.user_name ?: r.user_email ?: "Unknown user", "from ${r.context_line ?: r.page_context ?: "/"}", adminWhen(r.created_at)).joinToString(" · "))
                            val busy = ui.busyId == r.id
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                PrimaryPill(if (busy) "…" else "Approve", Modifier.weight(1f).height(48.dp), enabled = ui.busyId == null, color = Palette.Good) { actions.decide(r.id, true) }
                                SecondaryPill("Decline", Modifier.weight(1f).height(48.dp), enabled = ui.busyId == null, danger = true) { confirmDecline = r }
                            }
                        }
                    }
                }
            }
        }
    }
    confirmDecline?.let { r ->
        ConfirmDialog("Decline this request?", "It won't be built. ${r.user_name ?: "The author"} still sees it, marked declined.", "Decline", onConfirm = { actions.decide(r.id, false) }, onDismiss = { confirmDecline = null }, danger = true)
    }
}

// ================================================================ users

data class AdminUsersActions(
    val onBack: () -> Unit = {},
    val refresh: () -> Unit = {},
    val setFilter: (String) -> Unit = {},
    val toggleCanInvite: (AdminUserDto) -> Unit = {},
    val openUser: (String) -> Unit = {},
)

/** "All Users": find by e-mail or name; each account's counts, role, last login, can-invite switch → Manage · inspect. */
@Composable
fun AdminUsersScreen(ui: AdminUsersUi, actions: AdminUsersActions) {
    LabScreen("All users", onBack = actions.onBack, subtitle = ui.load.data?.let { "${it.size} accounts" }) {
        item {
            OutlinedTextField(
                value = ui.filter,
                onValueChange = actions.setFilter,
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                placeholder = { Text("Find by email or name") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            )
        }
        ui.error?.let { item { InlineNotice(it, kind = NoticeKind.Error) } }
        item {
            AdminLoadState(ui.load, actions.refresh) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (ui.shown.isEmpty()) EmptyState("🔍", "Nobody matches", body = "Try part of an e-mail or a name.")
                    ui.shown.forEach { u -> UserCard(u, ui.canInviteBusyId == u.id, actions) }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun UserCard(u: AdminUserDto, busy: Boolean, actions: AdminUsersActions) {
    AdminCard {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(u.name ?: "No name", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
            if (u.is_admin) AdminTag("Admin", Palette.Gold)
            AdminTag(if (u.role == "tutor") "🧑‍🏫 tutor" else "🎒 student", if (u.role == "tutor") Palette.Secondary else Palette.Easy)
        }
        Text(u.email ?: "-", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MiniStat(u.deck_count, "Decks")
            MiniStat(u.note_count, "Notes")
            MiniStat(u.review_count, "Reviews")
        }
        AdminField("Last login", adminWhen(u.last_login_at, missing = "Never"))
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Can invite", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.weight(1f))
            Text(AdminRules.canInviteLabel(u.is_admin, u.can_invite), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink)
            androidx.compose.foundation.layout.Spacer(Modifier.width(12.dp))
            Switch(
                checked = AdminRules.canInviteOn(u.is_admin, u.can_invite),
                onCheckedChange = { actions.toggleCanInvite(u) },
                enabled = !u.is_admin && !busy,
                colors = SwitchDefaults.colors(checkedTrackColor = Lab.colors.accent),
            )
        }
        SecondaryPill("Manage · inspect", Modifier.fillMaxWidth().height(48.dp)) { actions.openUser(u.id) }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.MiniStat(n: Int, label: String) {
    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(grouped(n), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
        MutedText(label)
    }
}

// ================================================================ invites

data class AdminInvitesActions(
    val onBack: () -> Unit = {},
    val refresh: () -> Unit = {},
    val revoke: (String) -> Unit = {},
    val showLink: (AdminInviteDto) -> Unit = {},
)

/** "All invites" (web: InviteList with showCreator): status, who made it, for whom; tap → link / QR / revoke. */
@Composable
fun AdminInvitesScreen(ui: AdminInvitesUi, actions: AdminInvitesActions, openInitially: String? = null) {
    var openId by rememberSaveable { mutableStateOf(openInitially) }
    var confirmRevoke by remember { mutableStateOf<AdminInviteDto?>(null) }
    LabScreen("All invites", onBack = actions.onBack) {
        ui.error?.let { item { InlineNotice(it, kind = NoticeKind.Error) } }
        item {
            AdminLoadState(ui.load, actions.refresh) { list ->
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (list.isEmpty()) EmptyState("✉️", "No invites yet", body = "No invite links have been created yet.")
                    list.forEach { inv -> InviteCard(inv, open = openId == inv.id, busy = ui.busyId == inv.id, onToggle = { openId = if (openId == inv.id) null else inv.id }, actions = actions) { confirmRevoke = inv } }
                }
            }
        }
    }
    confirmRevoke?.let { inv ->
        ConfirmDialog("Revoke this invite?", "The link will stop working. Anyone who already joined keeps their account.", "Revoke", onConfirm = { actions.revoke(inv.id) }, onDismiss = { confirmRevoke = null }, danger = true)
    }
}

internal fun AdminInviteDto.rules() = AdminRules.Invite(
    status, use_count, max_uses, opened_at, inviter_role, share_deck_ids, email, expires_at,
    redemptions.map { AdminRules.Redemption(it.user_name, it.user_email) },
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InviteCard(inv: AdminInviteDto, open: Boolean, busy: Boolean, onToggle: () -> Unit, actions: AdminInvitesActions, onRevoke: () -> Unit) {
    val (label, tone) = AdminRules.inviteStatus(inv.rules())
    val color = when (tone) {
        "revoked", "expired" -> Lab.colors.muted
        "used" -> Palette.Good
        "opened" -> Palette.Hard
        else -> Palette.Easy
    }
    AdminCard {
        Column(
            Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).clickable(onClick = onToggle),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("●", color = color)
                Text(label, style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
                if (inv.app == "es") AdminTag("Spanish app", Palette.Secondary)
            }
            MutedText(
                listOfNotNull(
                    inv.creator_name ?: inv.creator_email ?: "Unknown",
                    AdminRules.inviteTarget(inv.rules()) { adminDay(it) },
                    inv.note?.let { "“$it”" },
                    adminDay(inv.created_at),
                ).joinToString(" · "),
            )
        }
        if (open) {
            if (inv.url != null) {
                Text(inv.url, style = MaterialTheme.typography.bodySmall, color = Lab.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (inv.status == "active") SecondaryPill("Show QR · copy link", Modifier.fillMaxWidth().height(48.dp)) { actions.showLink(inv) }
            } else {
                MutedText("No link to share: ${inv.email ?: "the invited person"} signs in from the Spanish app with that Google account.")
            }
            if (inv.opened_at != null && inv.use_count == 0) {
                MutedText("Opened ${adminWhen(inv.opened_at)} but nobody has signed in. If they saw a blank page or a blocked sign-in, ask them to open the link in Chrome or Safari.")
            }
            if (inv.redemptions.isNotEmpty()) {
                MutedText("Joined: " + inv.redemptions.joinToString(", ") { "${it.user_name ?: it.user_email ?: "someone"} (${adminDay(it.redeemed_at)})" })
            }
            if (inv.status == "active") SecondaryPill(if (busy) "Revoking…" else "Revoke", Modifier.fillMaxWidth().height(48.dp), enabled = !busy, danger = true, onClick = onRevoke)
        }
    }
}
