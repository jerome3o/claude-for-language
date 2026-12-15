package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.jeromeswannack.chineselearning.lab.core.admin.AdminRules
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.SyncRun
import dev.jeromeswannack.chineselearning.lab.data.api.AccessRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminFeatureRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminInviteDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserInspectionDto
import dev.jeromeswannack.chineselearning.lab.data.api.DeletionPreviewDto
import dev.jeromeswannack.chineselearning.lab.data.api.StorageCleanupDto
import dev.jeromeswannack.chineselearning.lab.data.api.StorageStatsDto
import dev.jeromeswannack.chineselearning.lab.data.api.accessRequests
import dev.jeromeswannack.chineselearning.lab.data.api.adminUsers
import dev.jeromeswannack.chineselearning.lab.data.api.allInvites
import dev.jeromeswannack.chineselearning.lab.data.api.approveAccessRequest
import dev.jeromeswannack.chineselearning.lab.data.api.deleteAdminUser
import dev.jeromeswannack.chineselearning.lab.data.api.deletionPreview
import dev.jeromeswannack.chineselearning.lab.data.api.dismissAccessRequest
import dev.jeromeswannack.chineselearning.lab.data.api.inspectAdminUser
import dev.jeromeswannack.chineselearning.lab.data.api.isOffline
import dev.jeromeswannack.chineselearning.lab.data.api.pendingFeatureRequests
import dev.jeromeswannack.chineselearning.lab.data.api.revokeInvite
import dev.jeromeswannack.chineselearning.lab.data.api.setAdminUserRole
import dev.jeromeswannack.chineselearning.lab.data.api.setFeatureRequestApproval
import dev.jeromeswannack.chineselearning.lab.data.api.setUserCanInvite
import dev.jeromeswannack.chineselearning.lab.data.api.storageCleanup
import dev.jeromeswannack.chineselearning.lab.data.api.storageDryRun
import dev.jeromeswannack.chineselearning.lab.data.api.storageStats
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * What the admin screens need, as plain functions so the ViewModels run against a fake API in tests.
 * Admin is network-only: nothing is cached on the phone, every screen says so calmly when offline.
 */
class AdminDeps(
    val api: Api,
    val online: () -> Boolean = { true },
    /** Usage analytics (ids / enums / counts only): `app.analytics.track`. */
    val track: (String, Map<String, Any?>) -> Unit = { _, _ -> },
    /** The phone's recent syncs, newest first (Repository.runLog). */
    val syncRuns: () -> List<SyncRun> = { emptyList() },
    /** Replay every card from its events (Repository.recomputeAllCardStates): (replayed, changed). */
    val recomputeAll: suspend () -> Pair<Int, Int> = { 0 to 0 },
)

/** A server list / record on an admin screen. */
data class AdminLoad<T>(val data: T? = null, val loading: Boolean = true, val error: String? = null, val offline: Boolean = false)

const val ADMIN_OFFLINE = "Admin needs a connection — you're offline. Nothing has changed."

/** One sentence for a failed admin action: offline says so, else the server's own words. */
fun adminError(e: Throwable, online: Boolean): String = if (!online || e.isOffline()) ADMIN_OFFLINE else e.userMessage()

/** Loads [fetch] into an [AdminLoad] (keeps the previous data while it reloads / when it fails). */
private suspend fun <T> AdminDeps.loadInto(state: MutableStateFlow<AdminLoad<T>>, fetch: suspend Api.() -> T) {
    if (!online()) {
        state.update { it.copy(loading = false, offline = true, error = null) }
        return
    }
    state.update { it.copy(loading = true, error = null, offline = false) }
    try {
        val v = withContext(Dispatchers.IO) { api.fetch() }
        state.value = AdminLoad(v, loading = false)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        state.update { it.copy(loading = false, offline = e.isOffline(), error = if (e.isOffline()) null else e.userMessage()) }
    }
}

// ---------------------------------------------------------------- hub

data class AdminHubData(
    val users: Int,
    val decks: Int,
    val notes: Int,
    val reviews: Int,
    /** Real access requests (the badge); likely bots are counted apart and never badge. */
    val accessRequests: Int,
    val likelyBots: Int,
    val featureRequests: Int,
)

class AdminHubViewModel(private val deps: AdminDeps) : ViewModel() {
    private val _ui = MutableStateFlow(AdminLoad<AdminHubData>())
    val ui: StateFlow<AdminLoad<AdminHubData>> = _ui.asStateFlow()

    private var shown = false

    init { refresh() }

    /** The hub came back on screen (from a sub-screen): its counts are reloaded; the first showing already loads. */
    fun onShown() {
        if (shown) refresh() else shown = true
    }

    fun refresh() = viewModelScope.launch {
        deps.loadInto(_ui) {
            coroutineScope {
                val users = async { adminUsers() }
                val requests = async { accessRequests() }
                val features = async { pendingFeatureRequests() }
                val u = users.await()
                val (real, bots) = AdminRules.splitRequests(requests.await()) { it.suspected_spam }
                AdminHubData(
                    users = u.size,
                    decks = u.sumOf { it.deck_count },
                    notes = u.sumOf { it.note_count },
                    reviews = u.sumOf { it.review_count },
                    accessRequests = real.size,
                    likelyBots = bots.size,
                    featureRequests = features.await().size,
                )
            }
        }
    }
}

// ---------------------------------------------------------------- access requests

data class AccessRequestsUi(
    val load: AdminLoad<List<AccessRequestDto>> = AdminLoad(),
    val busyId: String? = null,
    /** "Lin Mei can now sign in with …" after Approve, or the failure. */
    val message: String? = null,
    val messageIsError: Boolean = false,
) {
    val real: List<AccessRequestDto> get() = AdminRules.splitRequests(load.data.orEmpty()) { it.suspected_spam }.first
    val bots: List<AccessRequestDto> get() = AdminRules.splitRequests(load.data.orEmpty()) { it.suspected_spam }.second
}

class AccessRequestsViewModel(private val deps: AdminDeps) : ViewModel() {
    private val load = MutableStateFlow(AdminLoad<List<AccessRequestDto>>())
    private val _ui = MutableStateFlow(AccessRequestsUi())
    val ui: StateFlow<AccessRequestsUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch { load.collect { l -> _ui.update { it.copy(load = l) } } }
        refresh()
    }

    fun refresh() = viewModelScope.launch { deps.loadInto(load) { accessRequests() } }

    /** Approve lets that address in the next time they sign in; dismiss just closes the request. */
    fun handle(req: AccessRequestDto, approve: Boolean) = viewModelScope.launch {
        if (_ui.value.busyId != null) return@launch
        _ui.update { it.copy(busyId = req.id, message = null) }
        try {
            withContext(Dispatchers.IO) { if (approve) deps.api.approveAccessRequest(req.id) else deps.api.dismissAccessRequest(req.id) }
            deps.track("admin.access_request", mapOf("action" to if (approve) "approve" else "dismiss", "likely_bot" to !req.suspected_spam.isNullOrEmpty(), "app" to (req.app ?: "zh")))
            load.update { l -> l.copy(data = l.data?.filterNot { it.id == req.id }) }
            _ui.update { it.copy(busyId = null, message = if (approve) AdminRules.approvedMessage(req.name, req.email, req.app) else null, messageIsError = false) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(busyId = null, message = "Failed: ${adminError(e, deps.online())}", messageIsError = true) }
        }
    }
}

// ---------------------------------------------------------------- feature requests waiting for approval

data class FeatureApprovalUi(val load: AdminLoad<List<AdminFeatureRequestDto>> = AdminLoad(), val busyId: String? = null, val error: String? = null)

class FeatureApprovalViewModel(private val deps: AdminDeps) : ViewModel() {
    private val load = MutableStateFlow(AdminLoad<List<AdminFeatureRequestDto>>())
    private val _ui = MutableStateFlow(FeatureApprovalUi())
    val ui: StateFlow<FeatureApprovalUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch { load.collect { l -> _ui.update { it.copy(load = l) } } }
        refresh()
    }

    fun refresh() = viewModelScope.launch { deps.loadInto(load) { pendingFeatureRequests() } }

    /** Approved requests go to the agents' queue (docs/FEEDBACK.md); declined ones stay with the author. */
    fun decide(id: String, approved: Boolean) = viewModelScope.launch {
        if (_ui.value.busyId != null) return@launch
        _ui.update { it.copy(busyId = id, error = null) }
        try {
            withContext(Dispatchers.IO) { deps.api.setFeatureRequestApproval(id, if (approved) "approved" else "declined") }
            deps.track("admin.feature_request_approval", mapOf("status" to if (approved) "approved" else "declined"))
            load.update { l -> l.copy(data = l.data?.filterNot { it.id == id }) }
            _ui.update { it.copy(busyId = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(busyId = null, error = adminError(e, deps.online())) }
        }
    }
}

// ---------------------------------------------------------------- users

data class AdminUsersUi(
    val load: AdminLoad<List<AdminUserDto>> = AdminLoad(),
    val filter: String = "",
    val canInviteBusyId: String? = null,
    val error: String? = null,
) {
    val shown: List<AdminUserDto> get() = AdminRules.filterUsers(load.data.orEmpty(), filter, { it.email }, { it.name })
}

class AdminUsersViewModel(private val deps: AdminDeps) : ViewModel() {
    private val load = MutableStateFlow(AdminLoad<List<AdminUserDto>>())
    private val _ui = MutableStateFlow(AdminUsersUi())
    val ui: StateFlow<AdminUsersUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch { load.collect { l -> _ui.update { it.copy(load = l) } } }
        refresh()
    }

    fun refresh() = viewModelScope.launch { deps.loadInto(load) { adminUsers() } }

    fun setFilter(text: String) = _ui.update { it.copy(filter = text) }

    /** The per-user "may invite new people" switch (admins are always on, their switch is fixed). */
    fun toggleCanInvite(user: AdminUserDto) = viewModelScope.launch {
        if (user.is_admin || _ui.value.canInviteBusyId != null) return@launch
        val next = !user.can_invite
        _ui.update { it.copy(canInviteBusyId = user.id, error = null) }
        try {
            withContext(Dispatchers.IO) { deps.api.setUserCanInvite(user.id, next) }
            deps.track("admin.can_invite", mapOf("on" to next))
            load.update { l -> l.copy(data = l.data?.map { if (it.id == user.id) it.copy(can_invite = next) else it }) }
            _ui.update { it.copy(canInviteBusyId = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(canInviteBusyId = null, error = adminError(e, deps.online())) }
        }
    }

    /** The account sheet changed a role / deleted the account: mirror it without a reload. */
    fun applyRole(id: String, role: String) = load.update { l -> l.copy(data = l.data?.map { if (it.id == id) it.copy(role = role) else it }) }
    fun applyDeleted(id: String) = load.update { l -> l.copy(data = l.data?.filterNot { it.id == id }) }
}

// ---------------------------------------------------------------- one account

data class AdminUserUi(
    val load: AdminLoad<AdminUserInspectionDto> = AdminLoad(),
    val roleBusy: Boolean = false,
    val roleError: String? = null,
    /** The delete sheet: the server's preview (what goes, what stays, blockers). */
    val preview: DeletionPreviewDto? = null,
    val previewLoading: Boolean = false,
    val confirm: String = "",
    val deleting: Boolean = false,
    val deleteError: String? = null,
    /** Set once the account is gone: the screen goes back to the list. */
    val deleted: Boolean = false,
) {
    val email: String? get() = load.data?.user?.email
    val confirmed: Boolean get() = AdminRules.deleteConfirmed(email, confirm)
}

class AdminUserViewModel(private val deps: AdminDeps, private val userId: String) : ViewModel() {
    private val load = MutableStateFlow(AdminLoad<AdminUserInspectionDto>())
    private val _ui = MutableStateFlow(AdminUserUi())
    val ui: StateFlow<AdminUserUi> = _ui.asStateFlow()

    /** Told to the list so it shows the change at once. */
    var onRoleChanged: (String, String) -> Unit = { _, _ -> }
    var onDeleted: (String) -> Unit = {}

    init {
        viewModelScope.launch { load.collect { l -> _ui.update { it.copy(load = l) } } }
        refresh()
    }

    fun refresh() = viewModelScope.launch { deps.loadInto(load) { inspectAdminUser(userId) } }

    fun changeRole(role: String) = viewModelScope.launch {
        val data = load.value.data ?: return@launch
        if (role == data.user.role || _ui.value.roleBusy) return@launch
        _ui.update { it.copy(roleBusy = true, roleError = null) }
        try {
            withContext(Dispatchers.IO) { deps.api.setAdminUserRole(userId, role) }
            deps.track("admin.user_role", mapOf("role" to role))
            load.update { l -> l.copy(data = l.data?.let { d -> d.copy(user = d.user.copy(role = role)) }) }
            onRoleChanged(userId, role)
            _ui.update { it.copy(roleBusy = false) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(roleBusy = false, roleError = adminError(e, deps.online())) }
        }
    }

    /** "Delete this account…": fetch the server's preview first (nothing is deleted). Admins can't be deleted. */
    fun openDelete() = viewModelScope.launch {
        if (load.value.data?.user?.is_admin != false || _ui.value.previewLoading) return@launch
        _ui.update { it.copy(previewLoading = true, deleteError = null, confirm = "") }
        try {
            val p = withContext(Dispatchers.IO) { deps.api.deletionPreview(userId) }
            deps.track("admin.user_delete", mapOf("step" to if (p.blockers.isEmpty()) "preview" else "blocked"))
            _ui.update { it.copy(previewLoading = false, preview = p) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(previewLoading = false, deleteError = adminError(e, deps.online())) }
        }
    }

    fun closeDelete() = _ui.update { it.copy(preview = null, confirm = "", deleteError = null) }

    fun setConfirm(text: String) = _ui.update { it.copy(confirm = text, deleteError = null) }

    /** Only once the account's own e-mail is typed; the server compares it again. */
    fun delete() = viewModelScope.launch {
        val s = _ui.value
        if (!s.confirmed || s.deleting || s.preview == null || s.preview.blockers.isNotEmpty()) return@launch
        _ui.update { it.copy(deleting = true, deleteError = null) }
        try {
            withContext(Dispatchers.IO) { deps.api.deleteAdminUser(userId, s.confirm.trim()) }
            deps.track("admin.user_delete", mapOf("step" to "deleted"))
            onDeleted(userId)
            _ui.update { it.copy(deleting = false, deleted = true, preview = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(deleting = false, deleteError = adminError(e, deps.online())) }
        }
    }
}

// ---------------------------------------------------------------- invites

data class AdminInvitesUi(val load: AdminLoad<List<AdminInviteDto>> = AdminLoad(), val busyId: String? = null, val error: String? = null)

class AdminInvitesViewModel(private val deps: AdminDeps) : ViewModel() {
    private val load = MutableStateFlow(AdminLoad<List<AdminInviteDto>>())
    private val _ui = MutableStateFlow(AdminInvitesUi())
    val ui: StateFlow<AdminInvitesUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch { load.collect { l -> _ui.update { it.copy(load = l) } } }
        refresh()
    }

    fun refresh() = viewModelScope.launch { deps.loadInto(load) { allInvites() } }

    fun revoke(id: String) = viewModelScope.launch {
        if (_ui.value.busyId != null) return@launch
        _ui.update { it.copy(busyId = id, error = null) }
        try {
            withContext(Dispatchers.IO) { deps.api.revokeInvite(id) }
            deps.track("admin.invite_revoke", emptyMap())
            _ui.update { it.copy(busyId = null) }
            refresh()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(busyId = null, error = adminError(e, deps.online())) }
        }
    }
}

// ---------------------------------------------------------------- storage

data class AdminStorageUi(
    val stats: StorageStatsDto? = null,
    val dryRun: StorageCleanupDto? = null,
    /** stats | dry_run | cleanup while that runs. */
    val busy: String? = null,
    val result: String? = null,
    val error: String? = null,
)

class AdminStorageViewModel(private val deps: AdminDeps) : ViewModel() {
    private val _ui = MutableStateFlow(AdminStorageUi())
    val ui: StateFlow<AdminStorageUi> = _ui.asStateFlow()

    private suspend fun run(kind: String, block: suspend () -> Unit) {
        if (_ui.value.busy != null) return
        if (!deps.online()) {
            _ui.update { it.copy(error = ADMIN_OFFLINE) }
            return
        }
        _ui.update { it.copy(busy = kind, error = null) }
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(error = (if (kind == "cleanup") "Cleanup failed: " else "") + adminError(e, deps.online())) }
        } finally {
            _ui.update { it.copy(busy = null) }
        }
    }

    fun checkStorage() = viewModelScope.launch {
        run("stats") {
            val s = withContext(Dispatchers.IO) { deps.api.storageStats() }
            deps.track("admin.storage", mapOf("action" to "stats", "count" to s.total_files))
            _ui.update { it.copy(stats = s) }
        }
    }

    /** "Find unused files": the server's DRY RUN — counts and sample keys per prefix, nothing deleted. */
    fun dryRun() = viewModelScope.launch {
        _ui.update { it.copy(dryRun = null, result = null) }
        run("dry_run") {
            val r = withContext(Dispatchers.IO) { deps.api.storageDryRun() }
            deps.track("admin.storage", mapOf("action" to "dry_run", "count" to r.deletable.count))
            _ui.update { it.copy(dryRun = r) }
        }
    }

    /** Only after a dry run that found something, and after the confirmation that repeats it. */
    fun cleanup() = viewModelScope.launch {
        val found = _ui.value.dryRun ?: return@launch
        if (found.deletable.count == 0) return@launch
        _ui.update { it.copy(result = null) }
        run("cleanup") {
            val r = withContext(Dispatchers.IO) { deps.api.storageCleanup() }
            deps.track("admin.storage", mapOf("action" to "cleanup", "count" to r.deleted.count))
            _ui.update { it.copy(dryRun = null, result = AdminRules.cleanupResult(r.deleted.count, r.deleted.bytes, r.deleted.failed)) }
            val s = runCatching { withContext(Dispatchers.IO) { deps.api.storageStats() } }.getOrNull()
            if (s != null) _ui.update { it.copy(stats = s) }
        }
    }
}

// ---------------------------------------------------------------- sync & debug (this phone)

data class AdminDebugUi(val runs: List<SyncRun> = emptyList(), val recomputing: Boolean = false, val result: String? = null, val error: String? = null)

class AdminDebugViewModel(private val deps: AdminDeps) : ViewModel() {
    private val _ui = MutableStateFlow(AdminDebugUi())
    val ui: StateFlow<AdminDebugUi> = _ui.asStateFlow()

    init { refresh() }

    fun refresh() = viewModelScope.launch {
        val runs = withContext(Dispatchers.IO) { runCatching { deps.syncRuns() }.getOrDefault(emptyList()) }
        _ui.update { it.copy(runs = runs) }
    }

    /** Replays every card on THIS phone from its review events (works offline: nothing leaves the phone). */
    fun recomputeAll() = viewModelScope.launch {
        if (_ui.value.recomputing) return@launch
        _ui.update { it.copy(recomputing = true, result = null, error = null) }
        try {
            val (total, changed) = deps.recomputeAll()
            deps.track("admin.recompute_cards", mapOf("count" to total, "changed" to changed))
            _ui.update { it.copy(recomputing = false, result = AdminRules.recomputeResult(changed, total)) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(recomputing = false, error = "Failed: ${e.message ?: e.javaClass.simpleName}") }
        }
    }
}
