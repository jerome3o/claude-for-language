package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.serializer

/*
 * The Admin hub's endpoints — the SAME ones the web's /admin page calls (web: api/client.ts "Admin",
 * api/admin.ts, api/invites.ts "Admin"; worker: index.ts /api/admin/users + /api/admin/storage*,
 * routes/admin.ts, routes/invites.ts). The server checks admin on every one (adminMiddleware: 403
 * for anyone else); the app only hides the entry.
 */

// ---------------------------------------------------------------- users

@Serializable
data class AdminUserDto(
    val id: String,
    val email: String? = null,
    val name: String? = null,
    val picture_url: String? = null,
    val role: String = "student",
    val is_admin: Boolean = false,
    val can_invite: Boolean = false,
    val created_at: String? = null,
    val last_login_at: String? = null,
    val deck_count: Int = 0,
    val note_count: Int = 0,
    val review_count: Int = 0,
    val install_kind: String? = null,
    val last_opened_at: String? = null,
)

suspend fun Api.adminUsers(): List<AdminUserDto> = get("/api/admin/users")

@Serializable private data class CanInviteBody(val can_invite: Boolean)

suspend fun Api.setUserCanInvite(userId: String, canInvite: Boolean) {
    exchange("PUT", "/api/admin/users/${enc(userId)}/can-invite", encode(CanInviteBody(canInvite)), Unit.serializer())
}

// ---------------------------------------------------------------- one account (inspect · role · delete)

@Serializable
data class AdminInspectUserDto(
    val id: String,
    val email: String? = null,
    val name: String? = null,
    val role: String = "student",
    val is_admin: Boolean = false,
    val can_invite: Boolean = false,
    val created_at: String? = null,
    val last_login_at: String? = null,
)

@Serializable
data class AdminCountsDto(val decks: Int = 0, val notes: Int = 0, val review_events: Int = 0, val last_review_at: String? = null)

@Serializable
data class AdminSyncDto(
    val last_opened_at: String? = null,
    val install_kind: String? = null,
    val cached_audio_count: Int? = null,
    val last_event_sync_at: String? = null,
    val active_sessions: Int = 0,
    val mcp_tokens: Int = 0,
)

@Serializable data class AdminPersonDto(val id: String = "", val email: String? = null, val name: String? = null)

@Serializable data class AdminRelationshipDto(val id: String, val status: String = "", val my_role: String = "student", val other: AdminPersonDto = AdminPersonDto())

@Serializable
data class AdminReportDto(val id: String, val created_at: String = "", val content: String = "", val page_context: String? = null, val status: String = "", val screenshot_url: String? = null)

@Serializable data class AdminDeckDto(val id: String, val name: String = "", val created_at: String = "", val note_count: Int = 0)

@Serializable data class AdminDeletedDeckDto(val id: String, val deleted_at: String = "", val name_hint: String? = null, val notes_deleted_with_it: Int = 0)

@Serializable
data class AdminShareDto(
    val id: String,
    val shared_at: String = "",
    val source_deck_id: String = "",
    val source_name: String? = null,
    val target_name: String? = null,
    val source_exists: Boolean = false,
    val target_exists: Boolean = false,
)

@Serializable
data class AdminUserDecksDto(
    val decks: List<AdminDeckDto> = emptyList(),
    val deleted_decks: List<AdminDeletedDeckDto> = emptyList(),
    val shares_sent: List<AdminShareDto> = emptyList(),
    val shares_received: List<AdminShareDto> = emptyList(),
    val untombstoned_deleted_sources: List<String> = emptyList(),
)

@Serializable
data class AdminUserInspectionDto(
    val user: AdminInspectUserDto,
    val counts: AdminCountsDto = AdminCountsDto(),
    val sync: AdminSyncDto = AdminSyncDto(),
    val relationships: List<AdminRelationshipDto> = emptyList(),
    val recent_feature_requests: List<AdminReportDto> = emptyList(),
    val decks: AdminUserDecksDto = AdminUserDecksDto(),
)

@Serializable
data class DeletionPreviewDto(
    val blockers: List<String> = emptyList(),
    val will_delete: Map<String, Int> = emptyMap(),
    val will_keep: Map<String, Int> = emptyMap(),
    val r2_objects: Int = 0,
)

@Serializable data class DeletionResultDto(val deleted: Map<String, Int> = emptyMap(), val r2_objects_deleted: Int = 0)

private fun user(id: String) = "/api/admin/users/${enc(id)}"

suspend fun Api.inspectAdminUser(id: String): AdminUserInspectionDto = get("${user(id)}/inspect")

@Serializable private data class RoleBody(val role: String)

suspend fun Api.setAdminUserRole(id: String, role: String) {
    exchange("PUT", "${user(id)}/role", encode(RoleBody(role)), Unit.serializer())
}

suspend fun Api.deletionPreview(id: String): DeletionPreviewDto = get("${user(id)}/deletion-preview")

@Serializable private data class DeleteBody(val confirm_email: String)

/** DELETE with the typed e-mail in the body (the server compares it again). */
suspend fun Api.deleteAdminUser(id: String, confirmEmail: String): DeletionResultDto =
    exchange("DELETE", user(id), encode(DeleteBody(confirmEmail)), DeletionResultDto.serializer())

// ---------------------------------------------------------------- access requests (invite-only sign-up)

@Serializable
data class AccessRequestDto(
    val id: String,
    val email: String,
    val app: String? = null,
    val name: String? = null,
    val picture_url: String? = null,
    val first_seen_at: String = "",
    val last_seen_at: String = "",
    val attempts: Int = 1,
    val status: String = "pending",
    val email_unverified: Int = 0,
    val suspected_spam: String? = null,
)

suspend fun Api.accessRequests(): List<AccessRequestDto> = get("/api/admin/access-requests?status=pending")

suspend fun Api.approveAccessRequest(id: String) {
    exchange("POST", "/api/admin/access-requests/${enc(id)}/approve", null, Unit.serializer())
}

suspend fun Api.dismissAccessRequest(id: String) {
    exchange("POST", "/api/admin/access-requests/${enc(id)}/dismiss", null, Unit.serializer())
}

// ---------------------------------------------------------------- invites (everyone's)

@Serializable
data class InviteRedemptionDto(val user_name: String? = null, val user_email: String? = null, val redeemed_at: String = "")

@Serializable
data class AdminInviteDto(
    val id: String,
    val email: String? = null,
    val inviter_role: String? = null,
    val share_deck_ids: String? = null,
    val max_uses: Int = 1,
    val use_count: Int = 0,
    val expires_at: String? = null,
    val created_at: String = "",
    val note: String? = null,
    val opened_at: String? = null,
    val status: String = "active",
    val creator_name: String? = null,
    val creator_email: String? = null,
    val redemptions: List<InviteRedemptionDto> = emptyList(),
    val url: String? = null,
    val app: String? = null,
)

suspend fun Api.allInvites(): List<AdminInviteDto> = get("/api/invites?all=1")

// Revoke: TeachingApi.kt revokeInvite (DELETE /api/invites/:id), the same call as Connections.

// ---------------------------------------------------------------- feature requests waiting for approval

@Serializable
data class AdminFeatureRequestDto(
    val id: String,
    val content: String = "",
    val kind: String = "request",
    val page_context: String? = null,
    val context_line: String? = null,
    val screenshot_url: String? = null,
    val approval_status: String = "",
    val created_at: String = "",
    val user_name: String? = null,
    val user_email: String? = null,
)

@Serializable private data class AdminFeatureRequestsDto(val requests: List<AdminFeatureRequestDto> = emptyList())

/** Everyone's requests (admins: `all=true`), filtered to those waiting for approval like the web page. */
suspend fun Api.pendingFeatureRequests(): List<AdminFeatureRequestDto> =
    get<AdminFeatureRequestsDto>("/api/feature-requests?all=true").requests.filter { it.approval_status == "pending" }

@Serializable private data class ApprovalBody(val approval_status: String)

suspend fun Api.setFeatureRequestApproval(id: String, status: String) {
    exchange("PATCH", "/api/feature-requests/${enc(id)}/approval", encode(ApprovalBody(status)), Unit.serializer())
}

@Serializable private data class CountDto(val count: Int = 0)

suspend fun Api.pendingFeatureRequestCount(): Int = get<CountDto>("/api/feature-requests/pending-count").count

// ---------------------------------------------------------------- storage

@Serializable data class StorageStatsDto(val total_files: Int = 0, val total_size_bytes: Long = 0, val total_size_mb: Double = 0.0)

@Serializable
data class StoragePrefixDto(
    val prefix: String,
    val what: String = "",
    val collectable: Boolean = false,
    val protected_reason: String? = null,
    val objects: Int = 0,
    val bytes: Long = 0,
    val referenced: Int = 0,
    val too_recent: Int = 0,
    val unreferenced: Int = 0,
    val unreferenced_bytes: Long = 0,
    val sample_keys: List<String> = emptyList(),
)

@Serializable data class StorageUnknownDto(val objects: Int = 0, val bytes: Long = 0, val top_level: Map<String, Int> = emptyMap())
@Serializable data class StorageCountDto(val count: Int = 0, val bytes: Long = 0, val failed: Int = 0)

@Serializable
data class StorageCleanupDto(
    val mode: String = "dry_run",
    val min_age_days: Int = 7,
    val prefixes: List<StoragePrefixDto> = emptyList(),
    val unknown: StorageUnknownDto = StorageUnknownDto(),
    val deletable: StorageCountDto = StorageCountDto(),
    val warnings: List<String> = emptyList(),
    val deleted: StorageCountDto = StorageCountDto(),
)

suspend fun Api.storageStats(): StorageStatsDto = get("/api/admin/storage")

/** Dry run: what the clean-up would delete, per prefix. Deletes nothing. */
suspend fun Api.storageDryRun(): StorageCleanupDto = get("/api/admin/storage/orphans")

/** Deletes the unreferenced, old-enough objects under collectable prefixes (409 + `error` when the server refuses). */
suspend fun Api.storageCleanup(): StorageCleanupDto = post("/api/admin/storage/cleanup?apply=1")
