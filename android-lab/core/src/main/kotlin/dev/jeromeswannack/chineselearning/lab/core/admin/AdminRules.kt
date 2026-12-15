package dev.jeromeswannack.chineselearning.lab.core.admin

import dev.jeromeswannack.chineselearning.lab.core.Js

/**
 * The admin screens' rules (web: pages/AdminPage.tsx, components/admin/AdminUserSheet.tsx,
 * components/invites/InviteList.tsx): who is listed where, what the buttons say, what a
 * destructive action's confirmation repeats. Pure, so the Lab's Admin hub and its tests agree
 * with the web page line for line. The server enforces admin on every endpoint and re-checks
 * every safeguard (the typed e-mail, the admin / last-tutor blockers, the storage refusal);
 * these only decide what the phone shows and enables.
 */
object AdminRules {
    // ---------------------------------------------------------------- access requests

    /** An access request as the rules need it (`suspected_spam` = shared/security/accessRequestSpam.ts, marked by the API). */
    data class Request(val id: String, val email: String, val name: String?, val app: String?, val suspectedSpam: String?)

    /**
     * Port of the page's split: likely bots (the API marked them) are listed apart, folded away and
     * never counted in the badge; everyone else is a real request, in the API's order.
     */
    fun <T> splitRequests(list: List<T>, spam: (T) -> String?): Pair<List<T>, List<T>> =
        list.partition { spam(it).isNullOrEmpty() }

    /** The line after Approve (web handleAccessRequest). */
    fun approvedMessage(name: String?, email: String, app: String?): String {
        val who = name?.takeIf { it.isNotEmpty() } ?: email
        return if (app == "es") "$who can now sign in to the Spanish app with $email — tell them to try again."
        else "$who can now sign in with $email — tell them to try again."
    }

    // ---------------------------------------------------------------- users

    /** "Can invite": admins always may (their switch is fixed on). */
    fun canInviteOn(isAdmin: Boolean, canInvite: Boolean): Boolean = isAdmin || canInvite

    fun canInviteLabel(isAdmin: Boolean, canInvite: Boolean): String = when {
        isAdmin -> "Always"
        canInvite -> "Yes"
        else -> "No"
    }

    /** "Find by email or name": a case-insensitive substring of "<email> <name>" (web userFilter). */
    fun <T> filterUsers(users: List<T>, filter: String, email: (T) -> String?, name: (T) -> String?): List<T> {
        val text = filter.trim().lowercase()
        if (text.isEmpty()) return users
        return users.filter { "${email(it) ?: ""} ${name(it) ?: ""}".lowercase().contains(text) }
    }

    /** The role switch's line under it. */
    fun roleHint(role: String): String =
        if (role == "tutor") "Tutor app: opens on Students, Library tab, no study reminders; decks and lessons can be tried without recording anything."
        else "Learner app: Study home, streaks and daily cards."

    // ---------------------------------------------------------------- delete an account

    /** The delete button is only enabled once the account's own e-mail is typed (trimmed, any case). Admins can't be deleted. */
    fun deleteConfirmed(email: String?, typed: String): Boolean =
        !email.isNullOrEmpty() && typed.trim().lowercase() == email.lowercase()

    /** The preview's labels (web LABELS); an unknown key shows as itself. */
    val DELETE_LABELS: Map<String, String> = linkedMapOf(
        "decks" to "Decks",
        "notes" to "Notes",
        "cards" to "Cards",
        "review_events" to "Review events",
        "recordings" to "Recordings",
        "readers" to "Readers",
        "custom_lessons" to "Mini lessons",
        "library_lessons" to "Library lessons",
        "relationships" to "Tutor / student links",
        "conversations" to "Conversations",
        "messages" to "Chat messages",
        "calls" to "Video calls",
        "coach_conversations" to "Coach chats",
        "quests" to "Quests",
        "feature_requests" to "Feature requests",
        "invites" to "Invite links",
        "sessions" to "Sign-in sessions",
        "deck_copies_in_other_accounts" to "Deck copies in students' accounts",
        "reader_copies_in_other_accounts" to "Reader copies in students' accounts",
        "lessons_assigned_to_others" to "Lessons assigned to students",
    )

    /** One preview line per count above 0, in the server's order: (count, label). */
    fun deleteLines(counts: Map<String, Int>): List<Pair<Int, String>> =
        counts.entries.filter { it.value > 0 }.map { it.value to (DELETE_LABELS[it.key] ?: it.key) }

    // ---------------------------------------------------------------- storage

    /** Bytes → MB with two decimals, written like JS (12.5, 3, 0.07) — web formatMb. */
    fun formatMb(bytes: Long): String = Js.numberToString(Js.round(bytes / 1024.0 / 1024.0 * 100) / 100)

    data class Prefix(
        val prefix: String,
        val collectable: Boolean,
        val objects: Int,
        val bytes: Long,
        val referenced: Int,
        val tooRecent: Int,
        val unreferenced: Int,
        val unreferencedBytes: Long,
    )

    /** The dry run's headline (web StorageDryRun). */
    fun dryRunLine(deletableCount: Int, deletableBytes: Long, minAgeDays: Int): String =
        (if (deletableCount > 0) "Dry run: $deletableCount unused files (${formatMb(deletableBytes)} MB) could be deleted." else "Dry run: nothing to delete.") +
            " Only files older than $minAgeDays days; nothing has been deleted yet."

    /** Rows the dry run lists: prefixes with any objects. */
    fun shownPrefixes(prefixes: List<Prefix>): List<Prefix> = prefixes.filter { it.objects > 0 }

    fun prefixCounts(p: Prefix): String =
        "${p.referenced} in use · ${p.tooRecent} too recent · ${p.unreferenced} unreferenced" + if (!p.collectable && p.unreferenced > 0) " (kept)" else ""

    /** The clean-up confirmation repeats exactly what the dry run found (web handleCleanup). Null = nothing to delete (no button). */
    fun cleanupConfirm(deletableCount: Int, deletableBytes: Long, minAgeDays: Int, prefixes: List<Prefix>): String? {
        if (deletableCount == 0) return null
        val byPrefix = prefixes.filter { it.collectable && it.unreferenced > 0 }
            .joinToString("\n") { "  ${it.prefix} ${it.unreferenced} files (${formatMb(it.unreferencedBytes)} MB)" }
        return "Delete $deletableCount unused files (${formatMb(deletableBytes)} MB)?\n\n$byPrefix\n\n" +
            "Only generated audio and pictures nothing refers to, older than $minAgeDays days. " +
            "Recordings, photos, calls and unknown files are never touched. This cannot be undone."
    }

    fun cleanupResult(count: Int, bytes: Long, failed: Int): String =
        "Deleted $count files (${formatMb(bytes)} MB)" + if (failed > 0) " · $failed failed" else ""

    // ---------------------------------------------------------------- invites

    data class Redemption(val name: String?, val email: String?)

    data class Invite(
        val status: String,
        val useCount: Int,
        val maxUses: Int,
        val openedAt: String?,
        val inviterRole: String?,
        val shareDeckIds: String?,
        val email: String?,
        val expiresAt: String?,
        val redemptions: List<Redemption>,
    )

    /** Port of InviteList describeStatus: (label, tone) where tone = revoked | expired | used | opened | active. */
    fun inviteStatus(i: Invite): Pair<String, String> {
        val who = i.redemptions.map { it.name?.takeIf(String::isNotEmpty) ?: it.email?.takeIf(String::isNotEmpty) ?: "someone" }
        return when (i.status) {
            "revoked" -> "Revoked" to "revoked"
            "expired" -> "Expired" to "expired"
            "used" -> (if (who.isNotEmpty()) "Used by ${who.joinToString(", ")}" else "Used") to "used"
            else -> when {
                i.useCount > 0 -> "Used by ${who.joinToString(", ")} · ${i.maxUses - i.useCount} left" to "active"
                i.openedAt != null -> "Link opened · not signed in yet" to "opened"
                else -> "Unused" to "active"
            }
        }
    }

    /** Port of InviteList describeTarget (the expiry date is formatted by the caller: [expires]). */
    fun inviteTarget(i: Invite, expires: (String) -> String = { it.take(10) }): String {
        val parts = mutableListOf<String>()
        parts += when (i.inviterRole) {
            "tutor" -> "as my student"
            "student" -> "as my tutor"
            else -> "access only"
        }
        i.shareDeckIds?.let { raw ->
            val n = Regex("\"[^\"]*\"").findAll(raw).count()
            if (n > 0) parts += "$n deck${if (n == 1) "" else "s"}"
        }
        if (!i.email.isNullOrEmpty()) parts += "only ${i.email}"
        if (i.maxUses > 1) parts += "${i.maxUses} uses"
        if (!i.expiresAt.isNullOrEmpty()) parts += "expires ${expires(i.expiresAt)}"
        return parts.joinToString(" · ")
    }

    // ---------------------------------------------------------------- sync debug

    data class SyncSummary(val total: Int, val successPct: Int, val avgMs: Long, val errors: Int)

    /** The Sync debug header (web: Total · Success % · Avg duration · Errors). Null = no runs yet. */
    fun syncSummary(runs: List<Pair<Boolean, Long>>): SyncSummary? {
        if (runs.isEmpty()) return null
        val ok = runs.count { it.first }
        return SyncSummary(
            total = runs.size,
            successPct = Js.round(ok.toDouble() / runs.size * 100).toInt(),
            avgMs = Js.round(runs.sumOf { it.second }.toDouble() / runs.size).toLong(),
            errors = runs.size - ok,
        )
    }

    /** "Fixed 12 of 9,000 cards" (web handleFixCardStates). */
    fun recomputeResult(changed: Int, total: Int, errors: Int = 0): String =
        "Fixed $changed of $total cards" + if (errors > 0) " ($errors errors)" else ""
}
