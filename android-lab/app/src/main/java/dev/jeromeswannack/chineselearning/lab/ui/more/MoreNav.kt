package dev.jeromeswannack.chineselearning.lab.ui.more

import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.Config
import dev.jeromeswannack.chineselearning.lab.core.AppMenu
import dev.jeromeswannack.chineselearning.lab.data.api.pendingFeatureRequestCount
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Opens a feature from the menus: remembered for the shortcuts, counted (ids only); a public web page opens the browser. */
private fun LabNav.openMenuItem(item: AppMenu.Item, from: String) {
    val context = (shell.value?.role ?: NavRole()).menuContext(app.prefs.isAdmin)
    app.prefs.menuRecents = AppMenu.recordUse(context, app.prefs.menuRecents, item.id, System.currentTimeMillis())
    // A search counts itself (menu.search).
    if (from != "search") app.analytics.track("menu.open_item", mapOf("item" to item.id, "from" to from))
    if (item.external) {
        runCatching { app.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Config.WEB_URL + item.to)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    } else {
        open(item.to)
    }
}

/** `/more` and `/more/{group}` (web: MorePage, MoreGroupPage). What they list is core [AppMenu]. */
fun NavGraphBuilder.moreGraph(nav: LabNav) {
    composable(Routes.route(Routes.MORE)) {
        val app = nav.app
        val shell by nav.shell.collectAsStateWithLifecycle()
        // Admins: the pending feature-request badge (web: MorePage / Header). Best effort, online only.
        val adminPending by produceState(0, app.prefs.isAdmin) {
            if (app.prefs.isAdmin && app.online.value) {
                value = runCatching { withContext(Dispatchers.IO) { app.repo.api.pendingFeatureRequestCount() } }.getOrDefault(0)
            }
        }
        MoreScreen(
            ui = MoreUi(
                userName = app.prefs.userName,
                email = app.prefs.userEmail,
                pictureUrl = app.prefs.userPicture,
                role = shell?.role ?: NavRole(),
                isAdmin = app.prefs.isAdmin,
                tutorRole = app.prefs.accountRole == "tutor",
                appMode = app.prefs.appMode,
                adminPending = adminPending,
                recents = remember { app.prefs.menuRecents },
            ),
            actions = MoreActions(
                open = nav::open,
                openItem = nav::openMenuItem,
                openGroup = { id ->
                    app.analytics.track("menu.group_open", mapOf("group" to id))
                    nav.open(if (id == "settings") Routes.SETTINGS else AppMenu.groupPath(id))
                },
                onSendFeedback = { dev.jeromeswannack.chineselearning.lab.data.feedback.FeedbackCenter.open(app, "menu") },
                onSearchDone = { kind, id, results ->
                    app.analytics.track("menu.search", buildMap { put("results", results); put("kind", kind); if (id != null) put("item", id) })
                },
            ),
        )
    }

    composable(Routes.route("/more/{group}")) { entry ->
        val group = AppMenu.GROUPS.firstOrNull { it.id == entry.arguments?.getString("group") }
        val shell by nav.shell.collectAsStateWithLifecycle()
        if (group == null) {
            LaunchedEffect(Unit) { nav.back() }
        } else {
            MoreGroupScreen(
                group,
                (shell?.role ?: NavRole()).menuContext(nav.app.prefs.isAdmin),
                onBack = nav::back,
                onOpen = { nav.openMenuItem(it, "group") },
                isNative = { !it.external && nav.isNative(it.to) },
            )
        }
    }
}
