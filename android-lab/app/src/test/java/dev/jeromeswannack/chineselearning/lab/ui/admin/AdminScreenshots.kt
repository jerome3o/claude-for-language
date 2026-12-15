package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.data.SyncPhase
import dev.jeromeswannack.chineselearning.lab.data.SyncRun
import dev.jeromeswannack.chineselearning.lab.data.api.AccessRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminCountsDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminDeckDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminDeletedDeckDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminFeatureRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminInspectUserDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminInviteDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminPersonDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminRelationshipDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminReportDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminShareDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminSyncDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserDecksDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserDto
import dev.jeromeswannack.chineselearning.lab.data.api.AdminUserInspectionDto
import dev.jeromeswannack.chineselearning.lab.data.api.DeletionPreviewDto
import dev.jeromeswannack.chineselearning.lab.data.api.InviteRedemptionDto
import dev.jeromeswannack.chineselearning.lab.data.api.StorageCleanupDto
import dev.jeromeswannack.chineselearning.lab.data.api.StorageCountDto
import dev.jeromeswannack.chineselearning.lab.data.api.StoragePrefixDto
import dev.jeromeswannack.chineselearning.lab.data.api.StorageStatsDto
import dev.jeromeswannack.chineselearning.lab.data.api.StorageUnknownDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreActions
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreScreen
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreUi
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.ZoneOffset

/** The Admin hub and its screens (ui/admin/) — fake people at example.com, never real users. */
class AdminScreenshots : LabScreenshotTest() {
    private val hub = AdminLoad(AdminHubData(users = 14, decks = 61, notes = 4_812, reviews = 52_390, accessRequests = 2, likelyBots = 3, featureRequests = 4), loading = false)

    @Test fun hubPhone() = shootInShell("admin-01-hub", active = TabId.MORE) { AdminHubScreen(hub, AdminHubActions()) }

    @Test fun hubDark() = shoot("admin-02-hub-dark", dark = true) { AdminHubScreen(hub, AdminHubActions()) }

    @Test fun hubOffline() = shoot("admin-03-hub-offline") { AdminHubScreen(AdminLoad(loading = false, offline = true), AdminHubActions()) }

    @Config(qualifiers = UNFOLDED)
    @Test fun hubUnfolded() = shoot("admin-04-hub-unfolded") { AdminHubScreen(hub, AdminHubActions()) }

    private val requests = listOf(
        AccessRequestDto("r1", "wang.fang@example.com", name = "Wang Fang", attempts = 2, last_seen_at = "2026-12-14T09:12:00Z"),
        AccessRequestDto("r2", "ana@example.com", app = "es", name = "Ana García", attempts = 1, last_seen_at = "2026-12-15T07:40:00Z", email_unverified = 1),
        AccessRequestDto("r3", "alexmorgan.12345@example.com", name = "Alex Morgan", attempts = 1, last_seen_at = "2026-12-13T03:05:00Z", suspected_spam = "generated-looking address"),
        AccessRequestDto("r4", "samlee.54321@example.com", name = "Sam Lee", attempts = 1, last_seen_at = "2026-12-13T03:06:00Z", suspected_spam = "generated-looking address"),
    )

    @Test fun accessRequests() = shoot("admin-05-access-requests") {
        AccessRequestsScreen(
            AccessRequestsUi(AdminLoad(requests, loading = false), message = "Lin Mei can now sign in with lin.mei@example.com — tell them to try again."),
            AccessRequestsActions(),
            botsOpenInitially = true,
        )
    }

    @Test fun accessRequestsDark() = shoot("admin-06-access-requests-dark", dark = true) {
        AccessRequestsScreen(AccessRequestsUi(AdminLoad(requests, loading = false), busyId = "r1"), AccessRequestsActions())
    }

    @Test fun featureRequests() = shoot("admin-07-feature-requests") {
        FeatureApprovalScreen(
            FeatureApprovalUi(
                AdminLoad(
                    listOf(
                        AdminFeatureRequestDto("f1", "Let me hear the example sentence slower on the reader page", created_at = "2026-12-14T20:01:00Z", page_context = "/readers/abc", user_name = "Lin Mei"),
                        AdminFeatureRequestDto("f2", "The 汉字 card froze after I rated it Good", kind = "bug", context_line = "Lab app 0.212 · /study · Pixel 10 Pro Fold", created_at = "2026-12-15T06:30:00Z", user_name = "Sam Lee"),
                    ),
                    loading = false,
                ),
            ),
            FeatureApprovalActions(),
        )
    }

    private val users = listOf(
        AdminUserDto("u1", "admin@example.com", "Admin Person", role = "student", is_admin = true, deck_count = 24, note_count = 3_012, review_count = 45_470, last_login_at = "2026-12-15T08:02:00Z"),
        AdminUserDto("u2", "lin.mei@example.com", "Lin Mei", role = "tutor", can_invite = true, deck_count = 6, note_count = 410, review_count = 0, last_login_at = "2026-12-14T19:45:00Z"),
        AdminUserDto("u3", "sam.lee@example.com", "Sam Lee", deck_count = 2, note_count = 85, review_count = 1_204, last_login_at = null),
    )

    @Test fun usersList() = shoot("admin-08-users") { AdminUsersScreen(AdminUsersUi(AdminLoad(users, loading = false)), AdminUsersActions()) }

    @Test fun usersFilteredDark() = shoot("admin-09-users-filter-dark", dark = true) {
        AdminUsersScreen(AdminUsersUi(AdminLoad(users, loading = false), filter = "lin", canInviteBusyId = "u2"), AdminUsersActions())
    }

    private val inspection = AdminUserInspectionDto(
        user = AdminInspectUserDto("u3", "sam.lee@example.com", "Sam Lee", role = "student", created_at = "2026-10-02T10:00:00Z", last_login_at = "2026-12-14T21:10:00Z"),
        counts = AdminCountsDto(decks = 2, notes = 85, review_events = 1_204, last_review_at = "2026-12-14T21:30:00Z"),
        sync = AdminSyncDto(last_opened_at = "2026-12-15T07:55:00Z", install_kind = "android", cached_audio_count = 412, last_event_sync_at = "2026-12-14T21:31:00Z", active_sessions = 2, mcp_tokens = 0),
        relationships = listOf(AdminRelationshipDto("rel1", "active", "student", AdminPersonDto("u2", "lin.mei@example.com", "Lin Mei"))),
        recent_feature_requests = listOf(AdminReportDto("f9", "2026-12-12T11:00:00Z", "Can the reader show pinyin over every word?", "/readers/r1", "new")),
        decks = AdminUserDecksDto(
            decks = listOf(AdminDeckDto("d1", "HSK 2 · 天气和季节", "2026-11-01T10:00:00Z", 60), AdminDeckDto("d2", "From your tutor · 第三课", "2026-11-20T10:00:00Z", 25)),
            deleted_decks = listOf(AdminDeletedDeckDto("d0", "2026-11-05T10:00:00Z", "Test deck", 4)),
            shares_received = listOf(AdminShareDto("s1", "2026-11-20T10:00:00Z", "dsrc", "第三课", "From your tutor · 第三课", source_exists = true, target_exists = true)),
        ),
    )

    @Test fun userDetail() = shoot("admin-10-user") { AdminUserScreen(AdminUserUi(AdminLoad(inspection, loading = false)), AdminUserActions()) }

    @Test fun userDetailTutorDark() = shoot("admin-11-user-dark", dark = true) {
        AdminUserScreen(AdminUserUi(AdminLoad(inspection.copy(user = inspection.user.copy(role = "tutor")), loading = false)), AdminUserActions())
    }

    private val preview = DeletionPreviewDto(
        will_delete = linkedMapOf("decks" to 2, "notes" to 85, "cards" to 255, "review_events" to 1_204, "recordings" to 31, "relationships" to 1, "messages" to 140, "sessions" to 2),
        will_keep = linkedMapOf("deck_copies_in_other_accounts" to 0, "lessons_assigned_to_others" to 0, "reader_copies_in_other_accounts" to 1),
        r2_objects = 96,
    )

    @Composable
    private fun SheetFrame(content: @Composable () -> Unit) {
        Box(Modifier.fillMaxSize().background(Color(0x80000000)), contentAlignment = Alignment.BottomCenter) {
            Column(Modifier.fillMaxWidth().heightIn(max = 720.dp).clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)).background(Lab.colors.card)) { content() }
        }
    }

    @Test fun deleteSheet() = shoot("admin-12-delete-sheet") {
        SheetFrame { DeleteAccountForm(inspection, preview, AdminUserUi(AdminLoad(inspection, loading = false), preview = preview, confirm = "sam.lee@example.com"), AdminUserActions()) }
    }

    @Test fun deleteSheetDark() = shoot("admin-13-delete-sheet-dark", dark = true) {
        SheetFrame { DeleteAccountForm(inspection, preview, AdminUserUi(AdminLoad(inspection, loading = false), preview = preview, confirm = "sam.lee@"), AdminUserActions()) }
    }

    @Test fun deleteBlocked() = shoot("admin-14-delete-blocked") {
        val blocked = DeletionPreviewDto(blockers = listOf("Lin Mei is the tutor of 2 students — remove those links first."))
        SheetFrame { DeleteAccountForm(inspection, blocked, AdminUserUi(AdminLoad(inspection, loading = false), preview = blocked), AdminUserActions()) }
    }

    private val invites = listOf(
        AdminInviteDto("i1", inviter_role = "tutor", share_deck_ids = """["d1","d2"]""", created_at = "2026-12-10T10:00:00Z", creator_name = "Lin Mei", url = "https://example.com/join/abc123", note = "For Sam"),
        AdminInviteDto("i2", status = "used", use_count = 1, created_at = "2026-11-02T10:00:00Z", creator_name = "Admin Person", redemptions = listOf(InviteRedemptionDto("Sam Lee", "sam.lee@example.com", "2026-11-03T10:00:00Z")), url = "https://example.com/join/def456"),
        AdminInviteDto("i3", email = "ana@example.com", app = "es", created_at = "2026-12-12T10:00:00Z", opened_at = "2026-12-12T12:00:00Z", creator_name = "Admin Person"),
        AdminInviteDto("i4", status = "revoked", created_at = "2026-10-01T10:00:00Z", creator_name = "Lin Mei", url = "https://example.com/join/ghi789"),
    )

    @Test fun invitesList() = shoot("admin-15-invites") { AdminInvitesScreen(AdminInvitesUi(AdminLoad(invites, loading = false)), AdminInvitesActions(), openInitially = "i1") }

    private val report = StorageCleanupDto(
        min_age_days = 7,
        prefixes = listOf(
            StoragePrefixDto("tts/", collectable = true, objects = 182_340, bytes = 2_850_000_000, referenced = 181_900, too_recent = 120, unreferenced = 320, unreferenced_bytes = 4_900_000, sample_keys = listOf("tts/minimax/9f2c1a.mp3", "tts/minimax/a01b77.mp3")),
            StoragePrefixDto("images/", collectable = true, objects = 1_204, bytes = 310_000_000, referenced = 1_190, too_recent = 2, unreferenced = 12, unreferenced_bytes = 3_100_000),
            StoragePrefixDto("recordings/", collectable = false, objects = 8_410, bytes = 640_000_000, referenced = 8_400, unreferenced = 10, unreferenced_bytes = 800_000),
        ),
        unknown = StorageUnknownDto(objects = 3, bytes = 12_000, top_level = mapOf("tmp" to 3)),
        deletable = StorageCountDto(count = 332, bytes = 8_000_000),
    )

    @Test fun storage() = shoot("admin-16-storage") {
        AdminStorageScreen(AdminStorageUi(stats = StorageStatsDto(191_957, 3_800_000_000, 3623.99), dryRun = report), AdminStorageActions())
    }

    @Test fun storageDark() = shoot("admin-17-storage-dark", dark = true) {
        AdminStorageScreen(AdminStorageUi(result = "Deleted 332 files (7.63 MB)", stats = StorageStatsDto(191_625, 3_792_000_000, 3616.36)), AdminStorageActions())
    }

    private val runs = listOf(
        SyncRun(false, 1_765_785_600_000, 1_840, true, listOf(SyncPhase("Profile", 210), SyncPhase("Changes", 380, "3 notes"), SyncPhase("Reviews", 690, "41 events"), SyncPhase("Card states", 160, "41 replayed · 3 changed"), SyncPhase("Sentences", 250), SyncPhase("Features", 150))),
        SyncRun(false, 1_765_782_000_000, 30_120, false, listOf(SyncPhase("Profile", 120), SyncPhase("Changes", 30_000)), "No connection — try again when you're online."),
        SyncRun(true, 1_765_700_000_000, 9_420, true, listOf(SyncPhase("Downloading decks", 2_100, "24 decks · 3,000 notes"))),
    )

    @Test fun debug() = shoot("admin-18-debug") {
        AdminDebugScreen(AdminDebugUi(runs, result = "Fixed 3 of 9000 cards"), "Lab 0.212", AdminDebugActions(), zone = ZoneOffset.UTC, expandedInitially = runs[1].atMs)
    }

    @Test fun debugDark() = shoot("admin-19-debug-dark", dark = true) {
        AdminDebugScreen(AdminDebugUi(runs), "Lab 0.212", AdminDebugActions(), zone = ZoneOffset.UTC, expandedInitially = runs[0].atMs)
    }

    @Test fun moreAdminRow() = shootInShell("admin-20-more-row", active = TabId.MORE) {
        MoreScreen(MoreUi(userName = "Admin Person", email = "admin@example.com", isAdmin = true, adminPending = 4), MoreActions(open = {}), listState = androidx.compose.foundation.lazy.rememberLazyListState(initialFirstVisibleItemIndex = 3))
    }

    // ---------------------------------------------------------------- /admin/audio

    private fun audioView(c: dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings.Config = dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings.DEFAULT) =
        kotlinx.serialization.json.Json { ignoreUnknownKeys = true }.decodeFromString(
            dev.jeromeswannack.chineselearning.lab.data.api.AudioSettingsViewDto.serializer(),
            """{"settings":${dev.jeromeswannack.chineselearning.lab.data.api.TtsJson.encode(c)},"providers":[
              {"id":"minimax","configured":true,"learned_rpm":48,"rpm_cap":55,"last_success_at":"2026-12-15T07:58:00Z","last_hour":{"ok":212,"failed":1,"rate_limited":3,"denied":0}},
              {"id":"azure","configured":true,"region":"westeurope","learned_rpm":12,"rpm_cap":15,"account_problem":{"code":401,"message":"Access denied due to invalid subscription key","paused_until":"2026-12-15T09:00:00Z"},"last_error":{"at":"2026-12-15T07:40:00Z","reason":"401 Access denied"}},
              {"id":"google","configured":false,"missing":["GOOGLE_TTS_API_KEY"]}],
             "effective":{"stored_order":["minimax"],"live_order":["minimax"],"primary_unavailable":false},
             "voice_pool":{"sample_text":"今天天气很好，我们去公园走走吧。"},"updated_at":"2026-12-10T10:00:00Z"}""",
        )

    private val audioUi: AdminAudioUi get() {
        val v = audioView()
        val draft = v.config.copy(voicePool = listOf(
            dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings.PoolVoice("Chinese (Mandarin)_Radio_Host", 1.0),
            dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings.PoolVoice("Chinese (Mandarin)_Gentleman", 1.05),
            dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings.PoolVoice("Chinese (Mandarin)_Kind-hearted_Antie", 0.95),
        ))
        return AdminAudioUi(
            view = v, loading = false, draft = draft,
            backlog = dev.jeromeswannack.chineselearning.lab.data.api.AudioBackfillDto(backlog = 1_240, kinds = mapOf("word" to dev.jeromeswannack.chineselearning.lab.data.api.ClipKindCountsDto(missing = 210, old_voice = 1_000, waiting_retry = 30)), eta_minutes = 26.0, eta_at = "2026-12-15T08:30:00Z"),
        )
    }

    @Test fun audioTop() = shoot("admin-21-audio") { AdminAudioScreen(audioUi, AdminAudioActions()) }

    @Test fun audioPool() = shoot("admin-22-audio-pool") { AdminAudioScreen(audioUi, AdminAudioActions(), androidx.compose.foundation.rememberScrollState(5200)) }

    @Test fun audioOrderDark() = shoot("admin-23-audio-order-dark", dark = true) {
        AdminAudioScreen(audioUi, AdminAudioActions(), androidx.compose.foundation.rememberScrollState(7600))
    }

    @Test fun audioProblems() = shoot("admin-24-audio-problems") {
        val ui = audioUi
        val bad = ui.draft!!.withProvider("azure") { it.copy(maxRpm = Double.NaN, conversationRate = 1.5) }
        AdminAudioScreen(ui.copy(draft = bad, fieldText = mapOf("azure.max_rpm" to "")), AdminAudioActions(), androidx.compose.foundation.rememberScrollState(1500))
    }

    @Test fun audioBacklogDark() = shoot("admin-25-audio-backlog-dark", dark = true) {
        AdminAudioScreen(audioUi.copy(backlogResult = "Queued 100 clips · backfill running."), AdminAudioActions(), androidx.compose.foundation.rememberScrollState(20_000))
    }

    @Test fun audioOffline() = shoot("admin-26-audio-offline") { AdminAudioScreen(AdminAudioUi(loading = false, offline = true), AdminAudioActions()) }
}
