package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.admin.AdminRules
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The admin screens' rules (core/admin/AdminRules.kt) — the web's AdminPage / AdminUserSheet / InviteList behaviour. */
class AdminRulesTest {
    private data class R(val id: String, val spam: String?)

    @Test fun likelyBotsAreListedApartAndKeepTheirOrder() {
        val list = listOf(R("a", null), R("b", "generated gmail"), R("c", ""), R("d", "generated gmail"), R("e", null))
        val (real, bots) = AdminRules.splitRequests(list) { it.spam }
        assertEquals(listOf("a", "c", "e"), real.map { it.id })
        assertEquals(listOf("b", "d"), bots.map { it.id })
    }

    @Test fun approveMessageNamesTheAppAndFallsBackToTheEmail() {
        assertEquals("Lin Mei can now sign in with lin@example.com — tell them to try again.", AdminRules.approvedMessage("Lin Mei", "lin@example.com", "zh"))
        assertEquals("ana@example.com can now sign in to the Spanish app with ana@example.com — tell them to try again.", AdminRules.approvedMessage("", "ana@example.com", "es"))
        assertEquals("x@example.com can now sign in with x@example.com — tell them to try again.", AdminRules.approvedMessage(null, "x@example.com", null))
    }

    @Test fun adminsAlwaysMayInvite() {
        assertTrue(AdminRules.canInviteOn(isAdmin = true, canInvite = false))
        assertEquals("Always", AdminRules.canInviteLabel(isAdmin = true, canInvite = false))
        assertEquals("Yes", AdminRules.canInviteLabel(isAdmin = false, canInvite = true))
        assertEquals("No", AdminRules.canInviteLabel(isAdmin = false, canInvite = false))
        assertFalse(AdminRules.canInviteOn(isAdmin = false, canInvite = false))
    }

    @Test fun userFilterMatchesEmailOrNameInAnyCase() {
        val users = listOf("lin@example.com" to "Lin Mei", "sam@example.com" to null, null to "Wang Fang")
        fun find(q: String) = AdminRules.filterUsers(users, q, { it.first }, { it.second }).map { it.first ?: it.second }
        assertEquals(listOf("lin@example.com", "sam@example.com", "Wang Fang"), find("  "))
        assertEquals(listOf("lin@example.com"), find("MEI"))
        assertEquals(listOf("sam@example.com"), find(" sam@"))
        assertEquals(listOf("Wang Fang"), find("wang"))
        assertEquals(emptyList(), find("nobody"))
    }

    @Test fun deleteNeedsTheExactEmailTyped() {
        assertFalse(AdminRules.deleteConfirmed("lin@example.com", ""))
        assertFalse(AdminRules.deleteConfirmed("lin@example.com", "lin@example.co"))
        assertTrue(AdminRules.deleteConfirmed("lin@example.com", "  LIN@Example.com "))
        assertFalse(AdminRules.deleteConfirmed(null, ""))
        assertFalse(AdminRules.deleteConfirmed("", ""))
    }

    @Test fun deletePreviewListsOnlyWhatIsThereWithTheWebsLabels() {
        val lines = AdminRules.deleteLines(linkedMapOf("decks" to 3, "notes" to 0, "review_events" to 1204, "some_new_table" to 2))
        assertEquals(listOf(3 to "Decks", 1204 to "Review events", 2 to "some_new_table"), lines)
    }

    @Test fun storageNumbersAreWrittenLikeTheWeb() {
        assertEquals("0", AdminRules.formatMb(0))
        assertEquals("1", AdminRules.formatMb(1024L * 1024))
        assertEquals("12.5", AdminRules.formatMb(12L * 1024 * 1024 + 512 * 1024))
        assertEquals("0.07", AdminRules.formatMb(70_000))
        assertEquals("Dry run: nothing to delete. Only files older than 7 days; nothing has been deleted yet.", AdminRules.dryRunLine(0, 0, 7))
        assertEquals(
            "Dry run: 42 unused files (3.5 MB) could be deleted. Only files older than 7 days; nothing has been deleted yet.",
            AdminRules.dryRunLine(42, 3L * 1024 * 1024 + 512 * 1024, 7),
        )
    }

    @Test fun cleanupConfirmRepeatsWhatTheDryRunFound() {
        val prefixes = listOf(
            AdminRules.Prefix("tts/", true, 100, 5_000_000, 80, 5, 15, 1024L * 1024),
            AdminRules.Prefix("recordings/", false, 50, 9_000_000, 40, 0, 10, 2_000_000),
            AdminRules.Prefix("images/", true, 0, 0, 0, 0, 0, 0),
        )
        assertNull(AdminRules.cleanupConfirm(0, 0, 7, prefixes))
        val text = AdminRules.cleanupConfirm(15, 1024L * 1024, 7, prefixes)!!
        assertTrue(text.startsWith("Delete 15 unused files (1 MB)?\n\n  tts/ 15 files (1 MB)\n\n"))
        assertFalse(text.contains("recordings/"), "protected prefixes are never in the list")
        assertTrue(text.endsWith("This cannot be undone."))
        assertEquals(listOf("tts/", "recordings/"), AdminRules.shownPrefixes(prefixes).map { it.prefix })
        assertEquals("40 in use · 0 too recent · 10 unreferenced (kept)", AdminRules.prefixCounts(prefixes[1]))
        assertEquals("80 in use · 5 too recent · 15 unreferenced", AdminRules.prefixCounts(prefixes[0]))
        assertEquals("Deleted 15 files (1 MB) · 2 failed", AdminRules.cleanupResult(15, 1024L * 1024, 2))
        assertEquals("Deleted 0 files (0 MB)", AdminRules.cleanupResult(0, 0, 0))
    }

    private fun invite(status: String = "active", use: Int = 0, max: Int = 1, opened: String? = null, role: String? = null, decks: String? = null, email: String? = null, expires: String? = null, who: List<AdminRules.Redemption> = emptyList()) =
        AdminRules.Invite(status, use, max, opened, role, decks, email, expires, who)

    @Test fun inviteStatusMatchesInviteList() {
        assertEquals("Revoked" to "revoked", AdminRules.inviteStatus(invite("revoked")))
        assertEquals("Expired" to "expired", AdminRules.inviteStatus(invite("expired")))
        assertEquals("Used" to "used", AdminRules.inviteStatus(invite("used")))
        assertEquals("Used by Lin Mei, sam@example.com, someone" to "used", AdminRules.inviteStatus(invite("used", who = listOf(AdminRules.Redemption("Lin Mei", null), AdminRules.Redemption(null, "sam@example.com"), AdminRules.Redemption("", "")))))
        assertEquals("Used by Lin Mei · 2 left" to "active", AdminRules.inviteStatus(invite(use = 1, max = 3, who = listOf(AdminRules.Redemption("Lin Mei", null)))))
        assertEquals("Link opened · not signed in yet" to "opened", AdminRules.inviteStatus(invite(opened = "2026-12-01 10:00:00")))
        assertEquals("Unused" to "active", AdminRules.inviteStatus(invite()))
    }

    @Test fun inviteTargetMatchesInviteList() {
        assertEquals("access only", AdminRules.inviteTarget(invite()))
        assertEquals("as my student · 2 decks · only lin@example.com · 5 uses · expires 2027-01-01", AdminRules.inviteTarget(invite(role = "tutor", decks = """["d1","d2"]""", email = "lin@example.com", max = 5, expires = "2027-01-01T00:00:00Z")))
        assertEquals("as my tutor · 1 deck", AdminRules.inviteTarget(invite(role = "student", decks = """["d1"]""")))
        assertEquals("access only", AdminRules.inviteTarget(invite(decks = "[]")))
    }

    @Test fun syncSummaryLikeTheWebHeader() {
        assertNull(AdminRules.syncSummary(emptyList()))
        val s = AdminRules.syncSummary(listOf(true to 1000L, true to 2000L, false to 501L))!!
        assertEquals(AdminRules.SyncSummary(total = 3, successPct = 67, avgMs = 1167, errors = 1), s)
        assertEquals("Fixed 12 of 9000 cards", AdminRules.recomputeResult(12, 9000))
        assertEquals("Fixed 0 of 10 cards (1 errors)", AdminRules.recomputeResult(0, 10, 1))
    }

    @Test fun roleHints() {
        assertTrue(AdminRules.roleHint("tutor").startsWith("Tutor app"))
        assertTrue(AdminRules.roleHint("student").startsWith("Learner app"))
    }
}
