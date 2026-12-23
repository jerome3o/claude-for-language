package dev.jeromeswannack.chineselearning.lab.ui.nav

import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.decks.DecksTabScreen
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeActions
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeScreen
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeUi
import dev.jeromeswannack.chineselearning.lab.ui.home.TutorHomeScreen
import dev.jeromeswannack.chineselearning.lab.ui.home.TutorHomeUi
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreActions
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreScreen
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreUi
import dev.jeromeswannack.chineselearning.lab.ui.placeholder.PlaceholderScreen
import dev.jeromeswannack.chineselearning.lab.data.SyncPhase
import dev.jeromeswannack.chineselearning.lab.data.SyncRun
import dev.jeromeswannack.chineselearning.lab.data.SyncStatus
import dev.jeromeswannack.chineselearning.lab.core.AppMenu
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreGroupScreen
import dev.jeromeswannack.chineselearning.lab.ui.settings.SettingsActions
import dev.jeromeswannack.chineselearning.lab.ui.settings.SettingsCategoryScreen
import dev.jeromeswannack.chineselearning.lab.ui.settings.SettingsEnv
import dev.jeromeswannack.chineselearning.lab.ui.settings.SettingsUi
import org.junit.Test
import org.robolectric.annotation.Config

/** The shell: tab bar per role, Home / More / Decks / placeholders. */
class ShellScreenshots : LabScreenshotTest() {
    private val student = NavRole(hasTutor = true, loaded = true)
    private val tutorAccount = NavRole(layout = dev.jeromeswannack.chineselearning.lab.core.AppModes.Layout.TUTOR_ACCOUNT, hasStudents = true, loaded = true)

    private fun more(role: NavRole, admin: Boolean = false) = MoreUi(userName = "Alex Chen", email = "alex@example.com", role = role, isAdmin = admin, adminPending = if (admin) 2 else 0)

    @Test fun studyTab() = shootInShell("shell-01-study-tab", TabId.STUDY) {
        HomeScreen(HomeUi(loaded = true, userName = "Alex Chen", due = Samples.counts, decks = Samples.decks, reviewedToday = 31), Samples.sync(), online = true, actions = HomeActions())
    }

    @Test fun decksTab() = shootInShell("shell-02-decks-tab", TabId.MORE) {
        DecksTabScreen(dev.jeromeswannack.chineselearning.lab.ui.decks.DecksSamples.list, dev.jeromeswannack.chineselearning.lab.ui.decks.DecksActions())
    }

    @Test fun tutorTabPlaceholder() = shootInShell("shell-03-tutor-placeholder", TabId.MORE) {
        PlaceholderScreen("/connections", onBack = null, onOpenInMainApp = {})
    }

    @Test fun moreTab() = shootInShell("shell-04-more", TabId.MORE) {
        MoreScreen(more(student), MoreActions())
    }

    @Test fun pushedPlaceholder() = shootInShell("shell-05-placeholder-pushed", TabId.MORE) {
        PlaceholderScreen("/coach", onBack = {}, onOpenInMainApp = {})
    }

    @Test fun tutorAccountHome() = shootInShell("shell-06-tutor-account-home", active = null, tabs = NavRules.tabsFor(tutorAccount)) {
        TutorHomeScreen(TutorHomeUi("Lin", 4, Samples.decks.map { it.id to it.name }), onOpen = {})
    }

    @Test fun tutorAccountMore() = shootInShell("shell-07-tutor-account-more", TabId.MORE, tabs = NavRules.tabsFor(tutorAccount)) {
        MoreScreen(more(tutorAccount), MoreActions())
    }

    /** A tutor account's own Decks tab (Minghui: Decks one tap away), lit on the deck list. */
    @Test fun tutorAccountDecks() = shootInShell("shell-11-tutor-account-decks-tab", TabId.DECKS, tabs = NavRules.tabsFor(tutorAccount)) {
        DecksTabScreen(dev.jeromeswannack.chineselearning.lab.ui.decks.DecksSamples.list, dev.jeromeswannack.chineselearning.lab.ui.decks.DecksActions())
    }

    @Test fun studentWithStudentsDark() = shootInShell("shell-08-dark-more", TabId.MORE, dark = true) {
        MoreScreen(more(NavRole(hasStudents = true, hasTutor = true, loaded = true), admin = true), MoreActions())
    }

    /** A learner with one student: the learner's tabs, "My students" and "Use the app as" under the profile card. */
    @Test fun learnerWithAStudent() = shootInShell("shell-12-learner-with-student-more", TabId.MORE) {
        MoreScreen(more(NavRole(hasStudents = true, hasTutor = true, loaded = true)), MoreActions())
    }

    /** Settings → Advanced: "Last sync" opened with per-step timings (Repository.sync). */
    @Test fun syncTimings() = shootInShell("shell-10-sync-timings", TabId.MORE) {
        val run = SyncRun(
            full = true, atMs = System.currentTimeMillis() - 60_000, totalMs = 5_699, ok = true,
            phases = listOf(
                SyncPhase("Profile", 113),
                SyncPhase("Downloading decks", 580, "24 decks · 3,000 notes"),
                SyncPhase("Saving decks", 2150, "3,000 notes · 9,000 cards"),
                SyncPhase("Downloading reviews", 1048, "45,470 received · 45,470 new · 10 pages"),
                SyncPhase("Card states", 1748, "9,000 replayed · 6,487 changed"),
                SyncPhase("Sentences", 14, "0 sentences"),
            ),
        )
        SettingsCategoryScreen(
            "advanced", SettingsUi(),
            SettingsEnv(sync = SyncStatus(lastSyncAt = System.currentTimeMillis() - 60_000, audioTotal = 6200, audioCached = 1450, lastRun = run), syncDetailsOpen = true),
            SettingsActions(onBack = {}),
        )
    }

    /** A teacher's search: only what this account has. */
    @Test fun searchTutorAccount() = shootInShell("shell-13-more-search", TabId.MORE, tabs = NavRules.tabsFor(tutorAccount)) {
        MoreScreen(more(tutorAccount), MoreActions(), startQuery = "lesson")
    }

    @Test fun games() = shootInShell("shell-14-more-games", TabId.MORE) { group("games") }
    @Test fun lessonsDark() = shootInShell("shell-15-more-lessons-dark", TabId.MORE, dark = true) { group("lessons") }

    @androidx.compose.runtime.Composable
    private fun group(id: String) = MoreGroupScreen(AppMenu.GROUPS.first { it.id == id }, more(student).context, onBack = {}, onOpen = {})

    @Config(qualifiers = LabScreenshotTest.UNFOLDED)
    @Test fun unfoldedMore() = shootInShell("shell-09-unfolded-more", TabId.MORE) {
        MoreScreen(more(student), MoreActions())
    }
}
