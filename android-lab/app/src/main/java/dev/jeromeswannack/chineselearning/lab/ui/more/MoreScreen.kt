package dev.jeromeswannack.chineselearning.lab.ui.more

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AppMenu
import dev.jeromeswannack.chineselearning.lab.core.AppModes
import dev.jeromeswannack.chineselearning.lab.ui.decks.SearchField
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

data class MoreUi(
    val userName: String? = null,
    val email: String? = null,
    /** The profile photo (Profile screen / Google), shown on the user card. */
    val pictureUrl: String? = null,
    val role: NavRole = NavRole(),
    val isAdmin: Boolean = false,
    /** users.role is 'tutor', whichever app it uses. */
    val tutorRole: Boolean = false,
    /** "Use the app as" (null = automatic). */
    val appMode: AppModes.Mode? = null,
    /** Admins: feature requests waiting for approval (the web's badge on Admin). */
    val adminPending: Int = 0,
    /** What was opened from the menus on this phone (Prefs.menuRecents). */
    val recents: List<AppMenu.Recent> = emptyList(),
) {
    val context: AppMenu.Context get() = role.menuContext(isAdmin)
}

/** Who is looking at the menus (the web's `useMenuContext`). */
fun NavRole.menuContext(isAdmin: Boolean) = AppMenu.Context(layout = layout, hasStudents = hasStudents, isAdmin = isAdmin)

class MoreActions(
    val open: (String) -> Unit = {},
    /** A feature opened from the menus: from = shortcut | group | more | search. */
    val openItem: (AppMenu.Item, String) -> Unit = { _, _ -> },
    val openGroup: (String) -> Unit = {},
    /** 💬 Send feedback (docs/FEEDBACK.md): the sheet with a screenshot of the app. */
    val onSendFeedback: () -> Unit = {},
    /** A search ended: what was opened (or "none"), its id, how many results there were. Never the text. */
    val onSearchDone: (kind: String, id: String?, results: Int) -> Unit = { _, _, _ -> },
)

/**
 * The More tab (web pages/MorePage.tsx; docs/ROUTES.md "More and Settings"): about one folded screen — the profile
 * card, a search over every feature and setting, a few shortcuts, then the groups, each with its own page. What is in
 * them comes from the one list both apps share (core [AppMenu]): a new feature is an entry there, not a row here.
 */
@Composable
fun MoreScreen(ui: MoreUi, actions: MoreActions, listState: LazyListState = rememberLazyListState(), startQuery: String = "") {
    // Saved: ← from a result comes back to the results.
    var query by rememberSaveable { mutableStateOf(startQuery) }
    var searchOpen by remember { mutableStateOf(false) }
    val c = ui.context
    val hits = remember(query, c) { AppMenu.search(query, c) }
    val searching = query.isNotBlank()

    fun done(kind: String, id: String? = null) {
        if (!searchOpen) return
        actions.onSearchDone(kind, id, hits.size)
        searchOpen = false
    }
    val onLeave by rememberUpdatedState { done("none") }
    DisposableEffect(Unit) { onDispose { onLeave() } }

    LabScreen(title = "More", spacing = 10.dp, listState = listState) {
        item(key = "profile") { ProfileCard(ui, actions.open) }
        item(key = "search") {
            SearchField(
                query,
                onQuery = { q ->
                    if (q.isBlank()) done("none") else searchOpen = true
                    query = q
                },
                modifier = Modifier.fillMaxWidth().testTag("menu-search"),
                placeholder = "Find a feature or a setting",
            )
        }

        if (searching) {
            item(key = "results") {
                if (hits.isEmpty()) {
                    Text("Nothing in the menus is called that.", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp))
                } else {
                    MenuCard(
                        hits.map { h ->
                            MenuRowUi("${h.kind}-${h.id}", h.icon, h.label, h.place, h.zh, h.external) {
                                done(h.kind, h.id)
                                val item = if (h.kind == "item") AppMenu.visibleItems(c).firstOrNull { it.id == h.id } else null
                                if (item != null) actions.openItem(item, "search") else actions.open(h.to)
                            }
                        },
                    )
                }
            }
            item(key = "cards") {
                MenuCard(
                    listOf(
                        MenuRowUi("cards", "🃏", "Search your cards for “${query.trim()}”") {
                            done("cards")
                            actions.open(Routes.find(query.trim()))
                        },
                    ),
                )
            }
        } else {
            item(key = "shortcuts") {
                val shortcuts = remember(c, ui.recents) { AppMenu.shortcuts(c, ui.recents) }
                MenuTiles(shortcuts.pinned + shortcuts.recent, onOpen = { actions.openItem(it, "shortcut") })
            }
            item(key = "groups") {
                val myStudents = AppMenu.visibleItems(c).firstOrNull { it.id == "my-students" }
                MenuCard(
                    listOfNotNull(myStudents?.let { MenuRowUi(it.id, it.icon, it.label, "Progress · Homework") { actions.openItem(it, "more") } }) +
                        AppMenu.visibleGroups(c).map { g -> MenuRowUi(g.id, g.icon, g.label, g.hint) { actions.openGroup(g.id) } } +
                        MenuRowUi("settings", "⚙️", "Settings", "Study · Voices · Notifications · Sign out") { actions.openGroup("settings") },
                    columns = true,
                )
            }
            item(key = "foot") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
                    FootLink("💬 Send feedback", onClick = actions.onSendFeedback)
                    // Admins only (the server refuses everyone else): the native Admin hub (ui/admin/).
                    if (ui.isAdmin) FootLink("🛠️ Admin", badge = ui.adminPending) { actions.open(Routes.admin()) }
                }
            }
        }
    }
}

@Composable
private fun FootLink(label: String, badge: Int = 0, onClick: () -> Unit) {
    Row(
        Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(24.dp)).clickable(onClick = onClick).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
        if (badge > 0) {
            Spacer(Modifier.width(8.dp))
            Box(Modifier.heightIn(min = 20.dp).clip(CircleShape).background(Lab.colors.accent).padding(horizontal = 7.dp, vertical = 1.dp).semantics { contentDescription = "$badge waiting" }) {
                Text("$badge", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

/** The person, and — for someone on both sides — which app they use ("Use the app as"). */
@Composable
private fun ProfileCard(ui: MoreUi, open: (String) -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).heightIn(min = 60.dp).clickable { open(Routes.profile()) }.padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (ui.pictureUrl != null) {
                dev.jeromeswannack.chineselearning.lab.ui.profile.ProfilePhoto(ui.pictureUrl, ui.userName, ui.email, size = 40.dp)
            } else {
                Box(Modifier.size(40.dp).clip(CircleShape).background(Lab.colors.accent), contentAlignment = Alignment.Center) {
                    Text((ui.userName ?: ui.email ?: "?").take(1).uppercase(), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
                }
            }
            Spacer(Modifier.width(12.dp))
            Column {
                Text(ui.userName ?: "You", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("Profile", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
        }
        if (ui.role.hasStudents || ui.tutorRole || ui.appMode != null) {
            val mode = if (ui.role.teacherApp) "Teacher" else "Learner"
            Box(
                Modifier.padding(end = 10.dp).heightIn(min = 48.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape)
                    .clickable { open(AppMenu.settingsPath("app", "app-mode")) }.padding(horizontal = 14.dp)
                    .semantics { contentDescription = "Use the app as: $mode. Change" }.testTag("menu-app-mode"),
                contentAlignment = Alignment.Center,
            ) { Text("$mode ⇄", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink) }
        }
    }
}

/** `/more/{group}`: one of More's groups, its experiments at the end (web pages/more/MoreGroupPage.tsx). */
@Composable
fun MoreGroupScreen(
    group: AppMenu.Group,
    context: AppMenu.Context,
    onBack: () -> Unit,
    onOpen: (AppMenu.Item) -> Unit,
    /** The item has a native screen (the rest show ↗ and open the main app). */
    isNative: (AppMenu.Item) -> Boolean = { !it.external },
) {
    val (main, experiments) = remember(group.id, context) { AppMenu.groupItems(group.id, context) }
    fun rows(items: List<AppMenu.Item>) = items.map { i -> MenuRowUi(i.id, i.icon, i.label, i.desc, i.zh, external = !isNative(i)) { onOpen(i) } }
    LabScreen(title = group.label, onBack = onBack) {
        if (main.isNotEmpty()) item { MenuCard(rows(main)) }
        if (experiments.isNotEmpty()) {
            item { SectionHeader("Experiments") }
            item { MenuCard(rows(experiments)) }
        }
    }
}
