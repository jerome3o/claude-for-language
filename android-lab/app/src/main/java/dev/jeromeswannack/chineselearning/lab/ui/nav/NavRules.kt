package dev.jeromeswannack.chineselearning.lab.ui.nav

import dev.jeromeswannack.chineselearning.lab.core.AppModes
import dev.jeromeswannack.chineselearning.lab.data.api.MyRelationshipsDto

/*
 * Pure port of the web's navigation rules — keep in step with
 *   frontend/src/components/nav/navRole.ts   (deriveNavRole)
 *   frontend/src/components/nav/tabs.ts      (tabsFor, activeTab, isImmersiveRoute)
 *   frontend/src/components/nav/landing.ts   (resolveLanding, LANDING_PATHS)
 * NavRulesTest mirrors navRole.test.ts / landing.test.ts case by case.
 *
 * The Lab app's navigation speaks the web's paths ("/decks/abc", "/connections/1/chat/2"),
 * so these rules apply to it unchanged (see LabNav.pathOf).
 */

/**
 * What the navigation needs to know about the account. Derived, never stored. Two different questions
 * (docs/ROUTES.md "Learner or teacher"): [layout] = how this person uses the app (tabs, landing, what a
 * menu leads with; one rule, core `AppModes`); [hasStudents] / [hasTutor] = who they are connected to.
 */
data class NavRole(
    val layout: AppModes.Layout = AppModes.Layout.LEARNER,
    /** At least one active student. */
    val hasStudents: Boolean = false,
    /** At least one active tutor → Lesson Notes is worth showing. */
    val hasTutor: Boolean = false,
    /** False until the relationships have been fetched (or read from the cache). */
    val loaded: Boolean = false,
) {
    /** The teacher's app in any form (Students comes first). */
    val teacherApp: Boolean get() = layout != AppModes.Layout.LEARNER

    /** The teacher's app with nothing of its own to study: no study-side extras. */
    val isTutorOnly: Boolean get() = layout == AppModes.Layout.TEACHER_ONLY || layout == AppModes.Layout.TUTOR_ACCOUNT

    /** The tutor-first app of a `tutor` account (Students · Chats · Decks · Library · More). */
    val isTutorAccount: Boolean get() = layout == AppModes.Layout.TUTOR_ACCOUNT
}

object NavRules {
    val STUDENT_ROLE = NavRole()

    fun deriveNavRole(
        relationships: MyRelationshipsDto?,
        deckCount: Int,
        dueCount: Int,
        countsLoading: Boolean = false,
        accountRole: String? = null,
        /** `users.app_mode` (Settings → App → "Use the app as"); null = automatic. */
        appMode: String? = null,
        lastKnown: AppModes.Layout? = null,
    ): NavRole {
        val hasStudents = relationships?.students?.any { it.status == "active" }
        return NavRole(
            layout = AppModes.resolveLayout(AppModes.Mode.parse(appMode), accountRole, hasStudents, deckCount, dueCount, countsLoading, lastKnown),
            hasStudents = hasStudents == true,
            hasTutor = relationships?.tutors?.any { it.status == "active" } == true,
            loaded = relationships != null,
        )
    }

    // ---------------- tabs ----------------

    // "/today" = the Lab-only "today split" screens (today's lessons / reader; no web route).
    val STUDY = TabSpec(TabId.STUDY, "Study", "/", listOf("/", "/study", "/today", "/find"))
    /** The Chats inbox (every conversation, Signal style) — took the Decks tab's place. */
    val CHATS = TabSpec(TabId.CHATS, "Chats", "/chats", listOf("/chats"))
    /** Tutor accounts only (Minghui asked for Decks one tap away); everyone else finds Decks first in More. */
    val DECKS = TabSpec(TabId.DECKS, "Decks", "/decks", listOf("/decks", "/generate", "/search"))
    val STUDENTS = TabSpec(TabId.STUDENTS, "Students", "/connections", listOf("/connections"))
    val LIBRARY = TabSpec(TabId.LIBRARY, "Library", "/library", listOf("/library"))
    val PROGRESS = TabSpec(TabId.PROGRESS, "Progress", "/progress", listOf("/progress"))
    /**
     * A learner's ＋ Add tab (docs/ADD_TAB.md; Jerome, Nov 2026: "a landing page where it's super easy
     * to add a new card, super easy to ask for new content"): 📷 / ✏️ / 🎤 a word → the explorer, and
     * one tile per thing Claude can make. It took the ✦ Claude tab's slot (the Claude box is on Chats;
     * `/claude` goes there).
     */
    val ADD = TabSpec(TabId.ADD, "Add", "/add", listOf("/add"))
    val MORE = TabSpec(
        TabId.MORE, "More", "/more",
        listOf(
            // The learner's Tutor tab went (Nov 2026): the tutor page is the chat header's name and
            // connections are More → Lessons & homework → "Tutors & connections", so /connections lights More — except
            // where a Students tab comes first in tabsFor and wins the tie.
            "/more", "/connections", "/settings", "/profile", "/coach", "/analyze", "/readers", "/lessons", "/lesson-notes",
            "/quests", "/picture-hunt", "/idioms", "/meme-review", "/clips", "/audio-lessons", "/podcasts", "/library", "/duplicate-finder", "/admin",
            // Decks live under More since the Chats tab took their tab — except for a tutor
            // account, whose Decks tab comes first in tabsFor and wins the tie.
            "/decks", "/generate", "/search",
        ),
    )

    /**
     * A learner's tabs (web LEARNER_TABS). The Tutor tab went (Jerome, Nov 2026: "it seems like a dud
     * page"); its slot became ✦ Claude, then ＋ Add ("I don't really use this page").
     */
    val LEARNER_TABS: List<TabSpec> get() = listOf(STUDY, CHATS, ADD, PROGRESS, MORE)

    private val TABS = listOf(STUDY, CHATS, ADD, DECKS, STUDENTS, LIBRARY, PROGRESS, MORE).associateBy { it.id.name.lowercase() }

    /**
     * The tab bar of the account's layout (core `AppModes.Layout.tabs`, the web's LAYOUT_TABS):
     *   LEARNER        Study · Chats · ＋ Add · Progress · More — also a learner who has students
     *   TEACHER        Students · Chats · Study · Progress · More
     *   TEACHER_ONLY   Students · Chats · Study · More
     *   TUTOR_ACCOUNT  Students · Chats · Decks · Library · More
     * Decks are also one tap away for everyone: More → Decks & words → Decks, and Home's deck list.
     */
    fun tabsFor(role: NavRole): List<TabSpec> = role.layout.tabs.map(TABS::getValue)

    /** Which tab is active for a path (the longest matching prefix wins); query strings are ignored. */
    fun activeTab(tabs: List<TabSpec>, path: String): TabId? {
        val pathname = path.substringBefore('?')
        var best: TabId? = null
        var bestLen = -1
        for (tab in tabs) for (prefix in tab.match) {
            val hit = if (prefix == "/") pathname == "/" else pathname == prefix || pathname.startsWith("$prefix/")
            if (hit && prefix.length > bestLen) { best = tab.id; bestLen = prefix.length }
        }
        return best
    }

    /** Routes that take over the whole screen: no tab bar. */
    private val IMMERSIVE = listOf(
        Regex("^/study/?$"),
        Regex("^/quests/[^/]+/?$"),
        Regex("^/picture-hunt/[^/]+/?$"),
        Regex("^/phone/[^/]+/?$"),
        Regex("^/practice/dates/?$"), // 📅 Dates by ear: a timed round, its own chrome
        Regex("^/practice/tones(/misheard)?/?$"), // 🎧 Tone ear: quick-fire listening, its own chrome
        Regex("^/practice/geography/?$"), // 🗺️ China map: the map + input, its own chrome
        Regex("^/conversation/?$"), // 💬 Conversation helper: the dark live screen
        Regex("^/in-person/[^/]+/?$"), // 🤝 Games in person: one game
        Regex("^/party-games/[^/]+/?$"), // 🎉 Family party games: one party
        Regex("^/coach/chat/[^/]+(/recap)?/?$"),
        Regex("^/chats/claude/[^/]+(/recap)?/?$"),
        Regex("^/connections/[^/]+/claude/[^/]+/?$"),
        Regex("^/audio-lessons/[^/]+/?$"),
        Regex("^/podcasts/episodes/[^/]+/?$"),
        Regex("^/watch/(?!share/?$)[^/]+/?$"), // 📺 Watch player (the list and /watch/share keep the bar)
        Regex("^/readers/(?!generate$)[^/]+(/(edit|print|recap))?/?$"),
        Regex("^/library/[^/]+/(edit|print|try)/?$"),
        Regex("^/library/catalogue/[^/]+/?$"),
        Regex("^/decks/[^/]+/try/?$"),
        Regex("^/lessons/[^/]+/(edit|print|play)/?$"),
        // 🔁 Today's revision: the lesson player.
        Regex("^/revision/?$"),
        // 📚 The homework stack: one exercise per card.
        Regex("^/homework-stack/?$"),
        Regex("^/coach/[^/]+/lesson/[^/]+/?$"),
        Regex("^/connections/[^/]+/chat(/|$)"),
        Regex("^/join/"),
        Regex("^/calls/[^/]+/?$"),
        Regex("^/homework/[^/]+/?$"),
        Regex("^/tutor-notes/practice/?$"),
        Regex("^/clips(/[^/]+)?/?$"),
        Regex("^/today/(lessons/[^/]+|reader)/?$"), // Lab-only "today split": a lesson / the story from Home
    )

    fun isImmersiveRoute(path: String): Boolean {
        val pathname = path.substringBefore('?')
        return IMMERSIVE.any { it.containsMatchIn(pathname) }
    }

    // ---------------- landing ----------------

    val LANDING_PATHS = mapOf(LandingPage.STUDY to "/", LandingPage.STUDENTS to "/connections", LandingPage.DECKS to "/decks")

    /** Which tab the app opens on: an explicit "Start on" wins, Automatic follows the layout (core `AppModes.landing`). */
    fun resolveLanding(pref: LandingPage?, layout: AppModes.Layout): LandingPage =
        LandingPage.fromWire(AppModes.landing(pref?.wire, layout)) ?: LandingPage.STUDY
}

enum class TabId { STUDY, CHATS, ADD, DECKS, STUDENTS, LIBRARY, PROGRESS, MORE }

data class TabSpec(val id: TabId, val label: String, val to: String, val match: List<String>)

enum class LandingPage(val wire: String) {
    STUDY("study"), STUDENTS("students"), DECKS("decks");

    companion object {
        /** `users.landing_page` from /api/auth/me; anything else (null) = automatic. */
        fun fromWire(s: String?): LandingPage? = entries.firstOrNull { it.wire == s }
    }
}
