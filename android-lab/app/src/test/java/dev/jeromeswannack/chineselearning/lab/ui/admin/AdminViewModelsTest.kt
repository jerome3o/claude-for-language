package dev.jeromeswannack.chineselearning.lab.ui.admin

import android.os.Looper
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.SyncPhase
import dev.jeromeswannack.chineselearning.lab.data.SyncRun
import dev.jeromeswannack.chineselearning.lab.data.admin.SyncRunLog
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The Admin hub's ViewModels against a fake API (MockWebServer): the same calls and bodies as the
 * web's /admin page, the safeguards (typed e-mail, admins not deletable, clean-up only after a dry
 * run), offline and server refusals as sentences, and the analytics they emit (ids / enums / counts).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class AdminViewModelsTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var server: MockWebServer
    private lateinit var api: Api
    private var online = true
    private val requests = CopyOnWriteArrayList<Pair<String, String>>()
    private val routes = HashMap<String, (String) -> MockResponse>()
    private val tracked = CopyOnWriteArrayList<Pair<String, Map<String, Any?>>>()

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val key = "${request.method} ${request.path}"
                val body = request.body.readUtf8()
                requests += key to body
                return routes[key]?.invoke(body) ?: MockResponse().setResponseCode(404).setBody("""{"error":"no route $key"}""")
            }
        }
        server.start()
        api = Api(server.url("").toString().removeSuffix("/")) { "t" }
    }

    @After fun tearDown() = server.shutdown()

    private fun deps(runs: List<SyncRun> = emptyList(), recompute: suspend () -> Pair<Int, Int> = { 0 to 0 }) =
        AdminDeps(api, online = { online }, track = { e, p -> tracked += e to p }, syncRuns = { runs }, recomputeAll = recompute)

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
    private fun route(key: String, code: Int = 200, body: () -> String) { routes[key] = { json(body(), code) } }

    private fun await(what: String, timeoutMs: Long = 5_000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (!cond()) {
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(50))
            if (System.currentTimeMillis() > end) throw AssertionError("timed out waiting for $what; requests=${requests.map { it.first }}")
            Thread.sleep(10)
        }
    }

    private val users = """[
        {"id":"u1","email":"jerome@example.com","name":"Admin Person","role":"student","is_admin":true,"can_invite":false,"deck_count":24,"note_count":3000,"review_count":45000},
        {"id":"u2","email":"lin@example.com","name":"Lin Mei","role":"tutor","is_admin":false,"can_invite":false,"deck_count":3,"note_count":120,"review_count":0},
        {"id":"u3","email":"sam@example.com","name":null,"role":"student","is_admin":false,"can_invite":true,"deck_count":1,"note_count":10,"review_count":200}
    ]"""

    private val accessRequests = """[
        {"id":"r1","email":"wang@example.com","name":"Wang Fang","attempts":2,"last_seen_at":"2026-12-14 09:00:00","status":"pending"},
        {"id":"r2","email":"alex.12345@example.com","name":"Alex","attempts":1,"status":"pending","suspected_spam":"generated-looking address"},
        {"id":"r3","email":"ana@example.com","name":"","app":"es","attempts":1,"status":"pending","email_unverified":1}
    ]"""

    @Test fun hubTotalsAndCountsLikeTheWebPage() {
        route("GET /api/admin/users") { users }
        route("GET /api/admin/access-requests?status=pending") { accessRequests }
        route("GET /api/feature-requests?all=true") {
            """{"requests":[{"id":"f1","content":"a","approval_status":"pending","created_at":""},{"id":"f2","content":"b","approval_status":"approved","created_at":""}]}"""
        }
        val vm = AdminHubViewModel(deps())
        await("hub") { vm.ui.value.data != null }
        assertEquals(AdminHubData(users = 3, decks = 28, notes = 3130, reviews = 45200, accessRequests = 2, likelyBots = 1, featureRequests = 1), vm.ui.value.data)
    }

    @Test fun approveAndDismissAccessRequests() {
        route("GET /api/admin/access-requests?status=pending") { accessRequests }
        route("POST /api/admin/access-requests/r3/approve") { """{"request":{},"invite":{}}""" }
        route("POST /api/admin/access-requests/r2/dismiss") { """{"id":"r2"}""" }
        val vm = AccessRequestsViewModel(deps())
        await("list") { vm.ui.value.load.data != null }
        assertEquals(listOf("r1", "r3"), vm.ui.value.real.map { it.id })
        assertEquals(listOf("r2"), vm.ui.value.bots.map { it.id })

        vm.handle(vm.ui.value.real[1], approve = true)
        await("approved") { vm.ui.value.message != null }
        assertEquals("ana@example.com can now sign in to the Spanish app with ana@example.com — tell them to try again.", vm.ui.value.message)
        assertEquals(listOf("r1"), vm.ui.value.real.map { it.id })
        assertEquals("admin.access_request" to mapOf("action" to "approve", "likely_bot" to false, "app" to "es"), tracked.last())

        vm.handle(vm.ui.value.bots[0], approve = false)
        await("dismissed") { vm.ui.value.bots.isEmpty() }
        assertNull(vm.ui.value.message)
        assertEquals(mapOf("action" to "dismiss", "likely_bot" to true, "app" to "zh"), tracked.last().second)
    }

    @Test fun aFailedApprovalKeepsTheRequestAndSaysWhy() {
        route("GET /api/admin/access-requests?status=pending") { accessRequests }
        route("POST /api/admin/access-requests/r1/approve", 403) { """{"error":"Admin only"}""" }
        val vm = AccessRequestsViewModel(deps())
        await("list") { vm.ui.value.load.data != null }
        vm.handle(vm.ui.value.real[0], approve = true)
        await("failed") { vm.ui.value.message != null }
        assertEquals("Failed: Admin only", vm.ui.value.message)
        assertTrue(vm.ui.value.messageIsError)
        assertEquals(3, vm.ui.value.load.data!!.size)
        assertTrue(tracked.isEmpty())
    }

    @Test fun featureRequestsApproveAndDecline() {
        route("GET /api/feature-requests?all=true") {
            """{"requests":[{"id":"f1","content":"Dark mode for the reader","approval_status":"pending","created_at":"","user_name":"Lin Mei"},{"id":"f2","content":"x","approval_status":"declined","created_at":""},{"id":"f3","content":"🐛 crash","kind":"bug","approval_status":"pending","created_at":""}]}"""
        }
        route("PATCH /api/feature-requests/f1/approval") { """{"ok":true}""" }
        route("PATCH /api/feature-requests/f3/approval") { """{"ok":true}""" }
        val vm = FeatureApprovalViewModel(deps())
        await("list") { vm.ui.value.load.data != null }
        assertEquals(listOf("f1", "f3"), vm.ui.value.load.data!!.map { it.id })
        vm.decide("f1", approved = true)
        await("approved") { vm.ui.value.load.data!!.size == 1 }
        vm.decide("f3", approved = false)
        await("declined") { vm.ui.value.load.data!!.isEmpty() }
        val bodies = requests.filter { it.first.startsWith("PATCH") }.map { it.second }
        assertEquals(listOf("""{"approval_status":"approved"}""", """{"approval_status":"declined"}"""), bodies)
        assertEquals(listOf("approved", "declined"), tracked.map { it.second["status"] })
    }

    @Test fun usersFilterAndCanInvite() {
        route("GET /api/admin/users") { users }
        route("PUT /api/admin/users/u2/can-invite") { """{"ok":true}""" }
        val vm = AdminUsersViewModel(deps())
        await("users") { vm.ui.value.load.data != null }
        vm.setFilter("LIN")
        assertEquals(listOf("u2"), vm.ui.value.shown.map { it.id })
        vm.setFilter("")

        vm.toggleCanInvite(vm.ui.value.load.data!![0]) // an admin: always on, nothing sent
        vm.toggleCanInvite(vm.ui.value.load.data!![1])
        await("toggled") { vm.ui.value.load.data!![1].can_invite }
        assertEquals(listOf("PUT /api/admin/users/u2/can-invite" to """{"can_invite":true}"""), requests.filter { it.first.startsWith("PUT") })
        assertEquals(listOf("admin.can_invite" to mapOf<String, Any?>("on" to true)), tracked.toList())

        vm.applyRole("u3", "tutor")
        vm.applyDeleted("u2")
        assertEquals(listOf("u1", "u3"), vm.ui.value.load.data!!.map { it.id })
        assertEquals("tutor", vm.ui.value.load.data!![1].role)
    }

    private val inspection = """{
        "user":{"id":"u2","email":"lin@example.com","name":"Lin Mei","role":"student","is_admin":false},
        "counts":{"decks":3,"notes":120,"review_events":0},
        "sync":{"install_kind":"pwa","active_sessions":2,"mcp_tokens":0},
        "relationships":[{"id":"rel1","status":"active","my_role":"tutor","other":{"id":"u3","email":"sam@example.com","name":"Sam"}}],
        "recent_feature_requests":[],
        "decks":{"decks":[{"id":"d1","name":"HSK 2","created_at":"2026-11-01T10:00:00Z","note_count":120}]}
    }"""

    @Test fun roleThenDeleteOnlyWithTheEmailTyped() {
        route("GET /api/admin/users/u2/inspect") { inspection }
        route("PUT /api/admin/users/u2/role") { """{"id":"u2","role":"tutor"}""" }
        route("GET /api/admin/users/u2/deletion-preview") { """{"blockers":[],"will_delete":{"decks":3,"notes":120,"cards":360,"review_events":0},"will_keep":{"deck_copies_in_other_accounts":1},"r2_objects":42}""" }
        route("DELETE /api/admin/users/u2") { """{"deleted":{"decks":3},"r2_objects_deleted":42}""" }
        var changed: Pair<String, String>? = null
        var gone: String? = null
        val vm = AdminUserViewModel(deps(), "u2").apply {
            onRoleChanged = { id, r -> changed = id to r }
            onDeleted = { gone = it }
        }
        await("inspect") { vm.ui.value.load.data != null }

        vm.changeRole("tutor")
        await("role") { vm.ui.value.load.data!!.user.role == "tutor" }
        assertEquals("""{"role":"tutor"}""", requests.first { it.first == "PUT /api/admin/users/u2/role" }.second)
        assertEquals("u2" to "tutor", changed)

        vm.openDelete()
        await("preview") { vm.ui.value.preview != null }
        assertFalse(vm.ui.value.confirmed)
        vm.delete() // not confirmed: nothing sent
        vm.setConfirm("lin@example.co")
        assertFalse(vm.ui.value.confirmed)
        vm.delete()
        Thread.sleep(100)
        assertTrue(requests.none { it.first.startsWith("DELETE") })

        vm.setConfirm(" LIN@example.com ")
        assertTrue(vm.ui.value.confirmed)
        vm.delete()
        await("deleted") { vm.ui.value.deleted }
        assertEquals("""{"confirm_email":"LIN@example.com"}""", requests.first { it.first.startsWith("DELETE") }.second)
        assertEquals("u2", gone)
        assertEquals(listOf("preview", "deleted"), tracked.filter { it.first == "admin.user_delete" }.map { it.second["step"] })
    }

    @Test fun blockersAndAdminsStopTheDeletion() {
        route("GET /api/admin/users/u2/inspect") { inspection }
        route("GET /api/admin/users/u2/deletion-preview") { """{"blockers":["Lin Mei is the only tutor of 2 students."],"will_delete":{},"will_keep":{},"r2_objects":0}""" }
        val vm = AdminUserViewModel(deps(), "u2")
        await("inspect") { vm.ui.value.load.data != null }
        vm.openDelete()
        await("preview") { vm.ui.value.preview != null }
        vm.setConfirm("lin@example.com")
        vm.delete()
        Thread.sleep(100)
        assertTrue(requests.none { it.first.startsWith("DELETE") }, "a blocked deletion is never sent")

        route("GET /api/admin/users/u1/inspect") { inspection.replace("\"u2\"", "\"u1\"").replace("\"is_admin\":false", "\"is_admin\":true") }
        val admin = AdminUserViewModel(deps(), "u1")
        await("admin") { admin.ui.value.load.data != null }
        admin.openDelete()
        Thread.sleep(100)
        assertNull(admin.ui.value.preview)
        assertTrue(requests.none { it.first == "GET /api/admin/users/u1/deletion-preview" })
    }

    private val dryRun = """{"mode":"dry_run","min_age_days":7,"prefixes":[
        {"prefix":"tts/","collectable":true,"objects":120,"bytes":5000000,"referenced":100,"too_recent":5,"unreferenced":15,"unreferenced_bytes":1048576,"sample_keys":["tts/abc.mp3"]},
        {"prefix":"recordings/","collectable":false,"objects":10,"bytes":900000,"referenced":10,"too_recent":0,"unreferenced":0,"unreferenced_bytes":0}
    ],"unknown":{"objects":0,"bytes":0,"top_level":{}},"deletable":{"count":15,"bytes":1048576},"warnings":[],"deleted":{"count":0,"bytes":0,"failed":0}}"""

    @Test fun storageCleanupOnlyAfterADryRun() {
        route("GET /api/admin/storage") { """{"total_files":130,"total_size_bytes":5900000,"total_size_mb":5.63}""" }
        route("GET /api/admin/storage/orphans") { dryRun }
        route("POST /api/admin/storage/cleanup?apply=1") { dryRun.replace(""""mode":"dry_run"""", """"mode":"applied"""").replace(""""deleted":{"count":0,"bytes":0,"failed":0}""", """"deleted":{"count":15,"bytes":1048576,"failed":0}""") }
        val vm = AdminStorageViewModel(deps())
        vm.cleanup() // no dry run yet: nothing happens
        Thread.sleep(100)
        assertTrue(requests.isEmpty())

        vm.dryRun()
        await("dry run") { vm.ui.value.dryRun != null }
        assertEquals(15, vm.ui.value.dryRun!!.deletable.count)
        vm.cleanup()
        await("cleaned") { vm.ui.value.result != null && vm.ui.value.busy == null }
        assertEquals("Deleted 15 files (1 MB)", vm.ui.value.result)
        assertNull(vm.ui.value.dryRun)
        assertEquals(130, vm.ui.value.stats?.total_files)
        assertEquals(listOf("dry_run", "cleanup"), tracked.map { it.second["action"] })
    }

    @Test fun storageRefusalIsTheServersSentence() {
        route("GET /api/admin/storage/orphans") { dryRun }
        route("POST /api/admin/storage/cleanup?apply=1", 409) { """{"mode":"refused","error":"Refused — nothing deleted. More than half of tts/ is unreferenced."}""" }
        val vm = AdminStorageViewModel(deps())
        vm.dryRun()
        await("dry run") { vm.ui.value.dryRun != null }
        vm.cleanup()
        await("refused") { vm.ui.value.error != null }
        assertEquals("Cleanup failed: Refused — nothing deleted. More than half of tts/ is unreferenced.", vm.ui.value.error)
        assertNotNull(vm.ui.value.dryRun, "the dry run stays on screen")
    }

    @Test fun offlineSaysSoAndSendsNothing() {
        online = false
        val hub = AdminHubViewModel(deps())
        await("hub") { !hub.ui.value.loading }
        assertTrue(hub.ui.value.offline)
        assertNull(hub.ui.value.data)
        val storage = AdminStorageViewModel(deps())
        storage.dryRun()
        await("storage") { storage.ui.value.error != null }
        assertEquals(ADMIN_OFFLINE, storage.ui.value.error)
        assertTrue(requests.isEmpty())
    }

    @Test fun invitesRevokeAndReload() {
        var revoked = false
        routes["GET /api/invites?all=1"] = {
            json("""[{"id":"i1","status":"${if (revoked) "revoked" else "active"}","max_uses":1,"use_count":0,"created_at":"2026-12-01","creator_name":"Lin Mei","url":"https://example.com/join/x"}]""")
        }
        routes["DELETE /api/invites/i1"] = { revoked = true; json("""{"success":true}""") }
        val vm = AdminInvitesViewModel(deps())
        await("invites") { vm.ui.value.load.data != null }
        vm.revoke("i1")
        await("revoked") { vm.ui.value.load.data?.first()?.status == "revoked" }
        assertEquals("admin.invite_revoke", tracked.single().first)
    }

    @Test fun debugListsRunsAndRecomputes() {
        val runs = listOf(SyncRun(false, 2_000, 1200, true, listOf(SyncPhase("Profile", 100))), SyncRun(true, 1_000, 9000, false, emptyList(), "No connection"))
        val vm = AdminDebugViewModel(deps(runs) { 9000 to 12 })
        await("runs") { vm.ui.value.runs.size == 2 }
        vm.recomputeAll()
        await("recompute") { vm.ui.value.result != null }
        assertEquals("Fixed 12 of 9000 cards", vm.ui.value.result)
        assertEquals("admin.recompute_cards" to mapOf<String, Any?>("count" to 9000, "changed" to 12), tracked.single())
    }

    @Test fun syncRunLogKeepsTheNewestFiftyAndSurvivesABrokenFile() {
        val file = tmp.newFile("sync-runs.json")
        file.writeText("not json")
        val log = SyncRunLog(file)
        assertEquals(emptyList(), log.all())
        repeat(60) { log.add(SyncRun(it % 2 == 0, it.toLong(), it * 10L, it % 3 != 0, listOf(SyncPhase("Profile", 5, "x")), if (it % 3 == 0) "boom" else null)) }
        val all = SyncRunLog(file).all()
        assertEquals(SyncRunLog.MAX, all.size)
        assertEquals(59L, all.first().atMs)
        assertEquals("boom", all.first { !it.ok }.error)
        log.clear()
        assertEquals(emptyList(), log.all())
    }
}
