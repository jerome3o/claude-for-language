package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.AdminInviteDto
import dev.jeromeswannack.chineselearning.lab.ui.feedback.FeedbackScreenshot
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.teaching.InviteQrSheet
import dev.jeromeswannack.chineselearning.lab.ui.teaching.copyToClipboard
import dev.jeromeswannack.chineselearning.lab.ui.teaching.shareLink
import kotlinx.coroutines.launch

/** The Admin hub's paths. `/admin` and `/admin/audio` are the web's; the rest are the hub's sub-screens (the web shows them all on `/admin`). */
object AdminRoutes {
    const val HUB = "/admin"
    const val ACCESS = "/admin/access-requests"
    const val FEATURES = "/admin/feature-requests"
    const val USERS = "/admin/users"
    fun user(id: String) = "/admin/users/${android.net.Uri.encode(id)}"
    const val INVITES = "/admin/invites"
    const val AUDIO = "/admin/audio"
    const val STORAGE = "/admin/storage"
    const val DEBUG = "/admin/debug"
}

fun LabApp.adminDeps() = AdminDeps(
    api = repo.api,
    online = { online.value },
    track = { e, p -> analytics.track(e, p) },
    syncRuns = { repo.runLog.all() },
    recomputeAll = { repo.recomputeAllCardStates() },
)

private inline fun <reified T : ViewModel> factory(crossinline make: () -> T) = object : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <V : ViewModel> create(modelClass: Class<V>): V = make() as V
}

/**
 * Admin (web: pages/AdminPage.tsx, components/admin/AdminUserSheet.tsx; docs/AUTH.md). Only admins see
 * the entry (More → Admin); the server refuses everyone else on every endpoint (403), which these screens
 * show as the server's sentence.
 */
fun NavGraphBuilder.adminGraph(nav: LabNav) {
    composable(Routes.route(AdminRoutes.HUB)) {
        val vm: AdminHubViewModel = viewModel(factory = factory { AdminHubViewModel(nav.app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        // Back from a sub-screen (an approval, a deletion): the counts follow.
        LaunchedEffect(Unit) { vm.onShown() }
        AdminHubScreen(ui, AdminHubActions(onBack = nav::back, open = nav::open, refresh = { vm.refresh() }))
    }
    composable(Routes.route(AdminRoutes.ACCESS)) {
        val vm: AccessRequestsViewModel = viewModel(factory = factory { AccessRequestsViewModel(nav.app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        AccessRequestsScreen(
            ui,
            AccessRequestsActions(
                onBack = nav::back,
                refresh = { vm.refresh() },
                approve = { nav.app.haptics.tick(); vm.handle(it, approve = true) },
                dismiss = { vm.handle(it, approve = false) },
            ),
        )
    }
    composable(Routes.route(AdminRoutes.FEATURES)) {
        val vm: FeatureApprovalViewModel = viewModel(factory = factory { FeatureApprovalViewModel(nav.app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        val app = nav.app
        FeatureApprovalScreen(
            ui,
            FeatureApprovalActions(onBack = nav::back, refresh = { vm.refresh() }, decide = { id, ok -> if (ok) app.haptics.tick(); vm.decide(id, ok) }),
            screenshot = { url -> FeedbackScreenshot(app, url) },
        )
    }
    composable(Routes.route(AdminRoutes.USERS)) {
        val vm: AdminUsersViewModel = viewModel(factory = factory { AdminUsersViewModel(nav.app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        // Coming back from an account: its role / deletion is already mirrored (AdminUserBus); refresh quietly too.
        LaunchedEffect(Unit) {
            AdminUserBus.drain(vm)
        }
        AdminUsersScreen(
            ui,
            AdminUsersActions(
                onBack = nav::back,
                refresh = { vm.refresh() },
                setFilter = vm::setFilter,
                toggleCanInvite = { nav.app.haptics.tick(); vm.toggleCanInvite(it) },
                openUser = { nav.open(AdminRoutes.user(it)) },
            ),
        )
    }
    composable(Routes.route("/admin/users/{id}")) { entry ->
        val id = entry.arguments?.getString("id").orEmpty()
        val app = nav.app
        val vm: AdminUserViewModel = viewModel(key = "admin-user-$id", factory = factory {
            AdminUserViewModel(app.adminDeps(), id).apply {
                onRoleChanged = { uid, role -> AdminUserBus.roleChanged(uid, role) }
                onDeleted = { uid -> AdminUserBus.deleted(uid) }
            }
        })
        val ui by vm.ui.collectAsStateWithLifecycle()
        LaunchedEffect(ui.deleted) { if (ui.deleted) { app.haptics.tick(); nav.back() } }
        AdminUserScreen(
            ui,
            AdminUserActions(
                onBack = nav::back,
                refresh = { vm.refresh() },
                changeRole = { app.haptics.tick(); vm.changeRole(it) },
                openDelete = { vm.openDelete() },
                closeDelete = vm::closeDelete,
                setConfirm = vm::setConfirm,
                delete = { vm.delete() },
            ),
            screenshot = { url -> FeedbackScreenshot(app, url) },
        )
    }
    composable(Routes.route(AdminRoutes.INVITES)) {
        val vm: AdminInvitesViewModel = viewModel(factory = factory { AdminInvitesViewModel(nav.app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        val context = LocalContext.current
        var qr by remember { mutableStateOf<AdminInviteDto?>(null) }
        AdminInvitesScreen(ui, AdminInvitesActions(onBack = nav::back, refresh = { vm.refresh() }, revoke = { vm.revoke(it) }, showLink = { qr = it }))
        qr?.url?.let { url ->
            InviteQrSheet(url, "Invite link", "The same link as when it was made.", { context.copyToClipboard(it) }, { context.shareLink(it) }) { qr = null }
        }
    }
    composable(Routes.route(AdminRoutes.AUDIO)) {
        val app = nav.app
        val runtime = remember { dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime.of(app) }
        val vm: AdminAudioViewModel = viewModel(factory = factory { AdminAudioViewModel(app.adminDeps(), appSamplePlayer(app, runtime)) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        androidx.compose.runtime.DisposableEffect(Unit) { onDispose { runtime.audio.stop() } }
        AdminAudioScreen(
            ui,
            AdminAudioActions(
                onBack = nav::back,
                reload = { vm.load(); vm.loadBacklog() },
                setEnabled = { id, on -> app.haptics.tick(); vm.setEnabled(id, on) },
                setNumber = vm::setNumber,
                setVoice = vm::setVoice,
                playRole = { id, role -> vm.playRoleSample(id, role) },
                checkAzure = { vm.checkAzure() },
                togglePool = { id, on -> app.haptics.tick(); vm.togglePool(id, on) },
                setPoolSpeed = vm::setPoolSpeed,
                playPool = { vm.playPoolSample(it) },
                checkMiniMax = { vm.checkMiniMax() },
                setOrder = { list, order -> app.haptics.tick(); vm.setOrder(list, order) },
                setUpgrade = vm::setUpgrade,
                setWindow = vm::setWindow,
                setCardSpeed = vm::setCardSpeed,
                retryFailed = { vm.retryFailed() },
                runBackfill = { vm.runBackfill() },
                save = { app.haptics.tick(); vm.save() },
                reset = { vm.reset() },
            ),
        )
    }
    composable(Routes.route(AdminRoutes.STORAGE)) {
        val vm: AdminStorageViewModel = viewModel(factory = factory { AdminStorageViewModel(nav.app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        AdminStorageScreen(ui, AdminStorageActions(onBack = nav::back, checkStorage = { vm.checkStorage() }, dryRun = { vm.dryRun() }, cleanup = { vm.cleanup() }))
    }
    composable(Routes.route(AdminRoutes.DEBUG)) {
        val app = nav.app
        val vm: AdminDebugViewModel = viewModel(factory = factory { AdminDebugViewModel(app.adminDeps()) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        val version = remember { runCatching { app.packageManager.getPackageInfo(app.packageName, 0).let { "Lab ${it.versionName}" } }.getOrDefault("Lab") }
        AdminDebugScreen(ui, version, AdminDebugActions(onBack = nav::back, refresh = { vm.refresh() }, recomputeAll = { vm.recomputeAll() }))
    }
}

/** A sample from the server (base64) → a cache file → the lessons' player (one clip at a time). */
private fun appSamplePlayer(app: LabApp, runtime: dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime) = SamplePlayer { key, b64, type ->
    app.scope.launch {
        app.safely("admin audio sample") {
            val ext = if (type.contains("wav")) "wav" else if (type.contains("ogg")) "ogg" else "mp3"
            val dir = java.io.File(app.cacheDir, "admin-samples").apply { mkdirs() }
            val file = java.io.File(dir, key.hashCode().toUInt().toString(16) + "." + ext)
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { file.writeBytes(android.util.Base64.decode(b64, android.util.Base64.DEFAULT)) }
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) { runtime.audio.playFileFor("admin_sample", file) }
        }
    }
}

/** The account screen tells the list what changed (role, deleted) so it never shows a stale row. */
internal object AdminUserBus {
    private val roles = HashMap<String, String>()
    private val gone = HashSet<String>()

    @Synchronized fun roleChanged(id: String, role: String) { roles[id] = role }
    @Synchronized fun deleted(id: String) { gone += id; roles.remove(id) }

    @Synchronized fun drain(vm: AdminUsersViewModel) {
        roles.forEach { (id, role) -> vm.applyRole(id, role) }
        gone.forEach { vm.applyDeleted(it) }
        roles.clear()
        gone.clear()
    }
}
