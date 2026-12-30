package dev.jeromeswannack.chineselearning.lab.ui.nav

import android.net.Uri

/**
 * Typed helpers for every web route. The Lab app navigates with the web app's own paths
 * (`nav.open(Routes.deck(id))` → "/decks/abc"): a path with a native screen opens it, any
 * other path opens a placeholder that hands off to the main app at the same route. So a
 * link written today keeps working when the native screen lands later.
 *
 * Adding a native screen: register its pattern in your feature's `<Feature>Nav.kt`
 * (`composable(route("/decks/{id}")) { … }`), keeping the web's shape; add a helper here
 * only if none exists yet. Keep the list in the web's order (frontend/src/App.tsx).
 */
object Routes {
    const val HOME = "/"
    const val DECKS = "/decks"
    const val MORE = "/more"
    const val SETTINGS = "/settings"
    const val PROGRESS = "/progress"
    const val CONNECTIONS = "/connections"
    const val LIBRARY = "/library"
    /** The Chats tab inbox. */
    const val CHATS = "/chats"

    // ---- study & home (packages A, B) ----
    fun study(deckId: String? = null) = "/study" + query("deck" to deckId)
    fun homework() = "/homework"
    fun homeworkPass(id: String) = "/homework/${seg(id)}"
    /** Lab-only "today split" (no web route): today's mini lessons, one of them, today's story. */
    /** Mini lessons are no longer today's study (Oct 2026): the Mini Lessons page. */
    fun todayLessons() = "/lessons"
    /** Mini lessons are no longer today's study (Oct 2026): a lesson opens its run. */
    fun todayLesson(id: String) = lessonPlay(id, "home")
    fun todayReader() = "/today/reader"
    fun tutorNotes() = "/tutor-notes"
    /** Practise the cards a tutor left notes on (a focused mini session; ids comma-separated). */
    fun tutorNotesPractice(cardIds: List<String>, noteIds: List<String>) =
        "/tutor-notes/practice" + query("cards" to cardIds.joinToString(","), "notes" to noteIds.joinToString(","))

    // ---- decks (package C) ----
    fun decks(q: String? = null) = DECKS + query("q" to q)
    /** "Find a card" — Home's 🔍 (docs/STUDY_SESSION.md "Find a card"). */
    const val FIND = "/find"
    fun find(query: String) = "$FIND?q=${android.net.Uri.encode(query)}"
    fun deck(id: String) = "/decks/${seg(id)}"
    fun deckTry(id: String) = "/decks/${seg(id)}/try"
    fun generate() = "/generate"
    fun cardHub(noteId: String) = "/cards/${seg(noteId)}"
    const val UP_NEXT = "/up-next"
    const val HELD_CARDS = "/cards/held"
    /** The tutor's view of a student's Up next list ([name] shown in the title). */
    fun studentUpNext(relId: String, name: String?) = "/connections/${seg(relId)}/up-next" + (name?.let { "?name=" + java.net.URLEncoder.encode(it, "UTF-8").replace("+", "%20") } ?: "")

    // ---- progress & settings (package D) ----
    fun progressDay(date: String) = "/progress/day/${seg(date)}"
    fun progressCard(date: String, cardId: String) = "/progress/day/${seg(date)}/card/${seg(cardId)}"
    fun sentenceCoverage() = "/settings/sentences"
    fun conversationVoices() = "/settings/voices"
    fun profile() = "/profile"
    fun duplicateFinder() = "/duplicate-finder"

    // ---- tutor tab for students (package E) ----
    /** The student / tutor page; [section] scrolls to it and flashes it (web `#homework`). */
    fun connection(relId: String, section: String? = null) = "/connections/${seg(relId)}" + query("section" to section)
    /** The student page's Homework section: the dashboard's homework pill / recent line land there. */
    const val SECTION_HOMEWORK = "homework"
    fun chat(relId: String, convId: String) = "/connections/${seg(relId)}/chat/${seg(convId)}"
    /** THE chat with the person of a relationship (one chat per pair; resolved by `/conversations/open`). */
    fun theChat(relId: String) = "/connections/${seg(relId)}/chat"
    fun claudeChats() = "/claude-chats"
    fun lessonNotes() = "/lesson-notes"

    // ---- teaching (package F) ----
    fun studentProgress(relId: String) = "/connections/${seg(relId)}/progress"
    fun insights(relId: String) = "/connections/${seg(relId)}/insights"
    fun studentHistory(relId: String) = "/connections/${seg(relId)}/history"
    fun recordings(relId: String) = "/connections/${seg(relId)}/recordings"
    fun sessionNotes(relId: String) = "/connections/${seg(relId)}/session-notes"
    fun homeworkDraft(relId: String, jobId: String) = "/connections/${seg(relId)}/homework/${seg(jobId)}"
    /** The homework library: one student's (docs/HOMEWORK.md §9) / every student's. */
    fun studentHomeworkLibrary(relId: String) = "/connections/${seg(relId)}/homework"
    const val HOMEWORK_LIBRARY = "/homework-library"
    fun studentCardHub(relId: String, noteId: String) = "/connections/${seg(relId)}/cards/${seg(noteId)}"
    fun studentClaudeChats(relId: String) = "/connections/${seg(relId)}/claude-chats"
    fun studentLessonAttempts(relId: String, attemptId: String? = null) =
        "/connections/${seg(relId)}/lesson-attempts" + (attemptId?.let { "/${seg(it)}" } ?: "")

    // ---- library, editors, lessons, readers (packages B, G) ----
    fun libraryItem(id: String) = "/library/${seg(id)}"
    fun libraryEdit(id: String) = "/library/${seg(id)}/edit"
    fun libraryTry(id: String) = "/library/${seg(id)}/try"
    fun catalogue() = "/library/catalogue"
    fun catalogueTrial(sampleId: String) = "/library/catalogue/${seg(sampleId)}"
    fun lessons() = "/lessons"
    fun lessonEdit(id: String) = "/lessons/${seg(id)}/edit"
    /** "▶ Do it again" / "▶ Start" outside the session; [from] = lessons_page | today | homework (analytics). */
    fun lessonPlay(id: String, from: String = "lessons_page", revision: Boolean = false) = "/lessons/${seg(id)}/play?from=$from" + (if (revision) "&mode=revision" else "")
    fun lessonAttempts(attemptId: String? = null) = "/lesson-attempts" + (attemptId?.let { "/${seg(it)}" } ?: "")
    fun readers() = "/readers"
    /** [page] (1-based): opened at that page (a reader page's Claude thread chip). */
    fun reader(id: String, page: Int? = null) = "/readers/${seg(id)}" + (if (page != null && page > 1) "?page=$page" else "")
    fun readerRecap(id: String, from: String? = null) = "/readers/${seg(id)}/recap" + (if (from != null) "?from=$from" else "")
    fun readerEdit(id: String) = "/readers/${seg(id)}/edit"

    // ---- practice (package H) ----
    /** [focus] (`?focus=1`): open with the sentence box focused and the keyboard up (the widget's ✏️). */
    /** [draft] (`?draft=`): fill the sentence box without sending it (study card ⋯ → Sentence coach). */
    /** [action] (check | explain | translate) runs at once on [text] (CoachActions.deepLinkAction). */
    /** [from] = "card": the study card's ✎ Check — stays on the Coach (with its way back) instead of a Claude thread. */
    fun coach(text: String? = null, focus: Boolean = false, draft: String? = null, action: String? = null, from: String? = null) =
        "/coach" + query("text" to text, "action" to action, "draft" to draft, "focus" to (if (focus) "1" else null), "from" to from)
    fun analyze() = "/analyze"
    fun quests() = "/quests"
    fun quest(id: String) = "/quests/${seg(id)}"
    fun pictureHunts() = "/picture-hunt"
    fun pictureHunt(id: String) = "/picture-hunt/${seg(id)}"
    fun pictureHuntGame(id: String) = "/picture-hunt/${seg(id)}/game"
    /** 成语 Idioms (beta): the list and one idiom ([from] = list | search | explorer | related, for analytics). */
    fun idioms() = "/idioms"
    fun idiom(hanzi: String, from: String? = null) = "/idioms/${seg(hanzi)}" + query("from" to from)
    /** 梗 Meme review (prototype): the issue list and one month ([from] = list | link, for analytics). */
    fun memeReview() = "/meme-review"
    /** 📱 Phone practice (docs/PHONE_PRACTICE.md): the task list and one task, played on a simulated Chinese phone. */
    fun phone() = "/phone"
    /** 💬 Conversation helper (docs/CONVERSATION_HELPER.md): the live screen and past conversations. */
    fun conversation() = "/conversation"
    fun phoneScenario(id: String) = "/phone/${seg(id)}"
    fun clips() = "/clips"
    fun clip(id: String, scene: Int? = null) = "/clips/${seg(id)}" + query("scene" to scene?.toString())
    fun memeIssue(month: String, from: String? = null) = "/meme-review/${seg(month)}" + query("from" to from)
    fun audioLessons() = "/audio-lessons"
    fun audioLesson(id: String) = "/audio-lessons/${seg(id)}"
    /** 🎙 Podcasts (docs/PODCASTS.md, Lab only for now): the list, one feed, one episode's segment player. */
    fun podcasts() = "/podcasts"
    fun podcastFeed(url: String) = "/podcasts/feed" + query("url" to url)
    fun podcastEpisode(id: String) = "/podcasts/episodes/${seg(id)}"
    /** 📺 Watch (docs/WATCH.md): my videos, one video's player, a link shared from YouTube. */
    fun watch() = "/watch"
    fun watchVideo(id: String) = "/watch/${seg(id)}"
    fun watchShare(text: String?) = "/watch/share" + query("text" to text)
    fun strokes(text: String? = null) = "/practice/strokes" + query("text" to text)
    /** 📅 Dates by ear (docs/DATES_GAME.md): the timed listening round. */
    fun datesGame() = "/practice/dates"
    /** 🎧 Tone ear (docs/TONES.md): quick-fire tone listening from his own words. */
    fun toneEar() = "/practice/tones"
    fun misheard() = "/practice/tones/misheard"

    /** 🗺️ China map (docs/GEOGRAPHY.md): name the provinces, then each province's cities. */
    fun geography() = "/practice/geography"

    // ---- calls (package J) ----
    /** 🗓️ The lesson calendar with one tutor / student (docs/CALENDAR.md). */
    fun calendar(relId: String? = null) = if (relId == null) "/calendar" else "/calendar/${seg(relId)}"
    fun calls() = "/calls"
    fun call(id: String) = "/calls/${seg(id)}"
    fun callReview(id: String) = "/calls/${seg(id)}/review"
    /** The relationship's lesson board outside a call (board pages, read-only). */
    fun lessonBoard(relId: String) = "/connections/${seg(relId)}/board"
    /** Lesson materials (calls round 4 PR 5): the list and one material page by page. */
    fun materials() = "/materials"
    fun material(id: String) = "/materials/${seg(id)}"

    fun admin() = "/admin"

    // ---------------- path ↔ navigation route ----------------

    /**
     * The Navigation-Compose route pattern for a web path pattern: "/decks/{id}" → "decks/{id}",
     * "/" → "home". Use it when registering: `composable(route("/decks/{id}")) { … }`.
     */
    fun route(webPattern: String): String = if (webPattern == "/" || webPattern.isEmpty()) HOME_ROUTE else webPattern.removePrefix("/")

    /** The concrete navigation route for a concrete web path ("/decks/abc?x=1" → "decks/abc?x=1"). */
    fun routeForPath(path: String): String = when {
        path.isEmpty() || path == "/" -> HOME_ROUTE
        path.startsWith("/?") -> HOME_ROUTE
        else -> path.removePrefix("/")
    }

    /** The Navigation route of the "not native yet" screen (package-free: see ui/placeholder). */
    const val PLACEHOLDER_ROUTE = "lab-placeholder?path={path}"
    fun placeholder(path: String) = "lab-placeholder?path=${Uri.encode(path)}"
    const val HOME_ROUTE = "home"
    /** The study session's navigation route (LabNav.openStudy always opens it; closeStudy pops every stacked copy). */
    const val STUDY_ROUTE = "study?deck={deck}"

    /** Path segment encoder (keeps ids with odd characters routable). */
    fun seg(s: String): String = Uri.encode(s)

    private fun query(vararg pairs: Pair<String, String?>): String {
        val present = pairs.filter { it.second != null }
        if (present.isEmpty()) return ""
        return "?" + present.joinToString("&") { (k, v) -> "$k=${Uri.encode(v)}" }
    }
}
