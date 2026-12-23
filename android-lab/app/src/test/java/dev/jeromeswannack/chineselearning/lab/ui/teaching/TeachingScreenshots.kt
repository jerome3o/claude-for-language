package dev.jeromeswannack.chineselearning.lab.ui.teaching

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRules
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.teaching.TeachingSamples as S
import org.junit.Test
import org.robolectric.annotation.Config

/** Package F: the tutor's Students tab, student page and Send homework. */
class TeachingScreenshots : LabScreenshotTest() {
    private val tutorTabs = NavRules.tabsFor(NavRole(layout = dev.jeromeswannack.chineselearning.lab.core.AppModes.Layout.TUTOR_ACCOUNT, hasStudents = true, loaded = true))

    @Test fun dashboard() = shootInShell("teaching-01-dashboard", TabId.STUDENTS, tabs = tutorTabs) {
        StudentsDashboardScreen(S.loaded(S.dashboard), canInvite = true, actions = DashboardActions(), now = S.now)
    }

    @Config(qualifiers = TALL)
    @Test fun dashboardFull() = shoot("teaching-02-dashboard-full") {
        StudentsDashboardScreen(S.loaded(S.dashboard), canInvite = true, actions = DashboardActions(), now = S.now)
    }

    @Test fun dashboardOffline() = shootInShell("teaching-03-dashboard-offline", TabId.STUDENTS, tabs = tutorTabs) {
        StudentsDashboardScreen(Loadable(S.dashboard, offline = true, updatedAt = System.currentTimeMillis() - 3 * 3_600_000L), canInvite = true, actions = DashboardActions(), now = S.now)
    }

    @Test fun dashboardDark() = shootInShell("teaching-04-dashboard-dark", TabId.STUDENTS, tabs = tutorTabs, dark = true) {
        StudentsDashboardScreen(S.loaded(S.dashboard), canInvite = true, actions = DashboardActions(), now = S.now)
    }

    @Test fun studentPage() = shoot("teaching-05-student") { StudentPageScreen(S.studentPage(), StudentPageActions(), S.now) }

    @Config(qualifiers = TALL)
    @Test fun studentPageFull() = shoot("teaching-06-student-full") {
        StudentPageScreen(S.studentPage().copy(notice = "第四周作业：交通 is now first in their queue — the next new words come from it."), StudentPageActions(), S.now)
    }

    @Config(qualifiers = UNFOLDED)
    @Test fun studentPageUnfolded() = shoot("teaching-07-student-unfolded") { StudentPageScreen(S.studentPage(), StudentPageActions(), S.now) }

    @Config(qualifiers = TALL_UNFOLDED)
    @Test fun studentPageUnfoldedFull() = shoot("teaching-08-student-unfolded-full") { StudentPageScreen(S.studentPage(), StudentPageActions(), S.now) }

    @Config(qualifiers = TALL)
    @Test fun newStudent() = shoot("teaching-09-student-new") {
        StudentPageScreen(
            S.studentPage(S.lilyOverview).copy(
                homework = S.loaded(S.homework.copy(assignments = emptyList(), load = S.load.copy(one_off = S.load.one_off.copy(by_day = S.load.one_off.by_day.map { it.copy(items = 0, words = 0) }, items = 0, words = 0, other = 0, overdue_items = 0, overdue_words = 0), level = "light", summary = "No one-off homework pending · 15 words to go in long-term review (~5 days at 3/day)"))),
                flags = S.loaded(S.flags.copy(flags = emptyList(), open = 0)),
                claude = S.loaded(S.claude.copy(threads = emptyList(), total = 0)),
                conversations = S.loaded(emptyList()),
                lessons = S.loaded(emptyList()),
                lastLessonAt = null,
            ),
            StudentPageActions(), S.now,
        )
    }

    @Test fun studentPageLoading() = shoot("teaching-10-student-loading") {
        StudentPageScreen(StudentPageUi("rel-jerome", "Jerome Swannack"), StudentPageActions(), S.now)
    }

    @Test fun sendHomeworkDecks() = shoot("teaching-11-send-decks") {
        Sheet { SendHomeworkContent("Jerome", S.deckOptions, Loadable(), S.homeworkDecks, emptyList(), online = true, today = S.TODAY, actions = SendHomeworkActions()) }
    }

    @Test fun sendHomeworkConfirm() = shoot("teaching-12-send-confirm") {
        Sheet { SendHomeworkContent("Jerome", S.deckOptions, Loadable(), S.homeworkDecks, emptyList(), online = true, today = S.TODAY, actions = SendHomeworkActions(), initialDeck = S.deckOptions[2]) }
    }

    // Opens on Both, due at the next logged lesson (Thu 1 Oct), offered as the first chip.
    @Test fun sendHomeworkNextLesson() = shoot("teaching-38-send-next-lesson") {
        Sheet { SendHomeworkContent("Jerome", S.deckOptions, Loadable(), S.homeworkDecks, emptyList(), online = true, today = S.TODAY, actions = SendHomeworkActions(), initialDeck = S.deckOptions[2], lessonDays = listOf("2026-09-22", "2026-10-01")) }
    }

    @Test fun sendHomeworkOneOffSplit() = shoot("teaching-16-send-one-off-split") {
        Sheet { SendHomeworkContent("Jerome", S.deckOptions, Loadable(), S.homeworkDecks, emptyList(), online = true, today = S.TODAY, actions = SendHomeworkActions(), initialDeck = S.deckOptions[2], initialMode = HomeworkMode.BOTH, initialSplit = 3) }
    }

    @Test fun sendHomeworkAlreadySent() = shoot("teaching-13-send-already-sent") {
        Sheet { SendHomeworkContent("Jerome", S.deckOptions, Loadable(), S.homeworkDecks, emptyList(), online = true, today = S.TODAY, actions = SendHomeworkActions(), initialDeck = S.deckOptions[0]) }
    }

    @Test fun sendHomeworkLessons() = shoot("teaching-14-send-lessons") {
        Sheet { SendHomeworkContent("Jerome", S.deckOptions, S.loaded(S.library), S.homeworkDecks, S.jeromeOverview.homework.lessons, online = false, today = S.TODAY, actions = SendHomeworkActions(), initialTab = 1) }
    }

    @Test fun loadGauge() = shoot("teaching-15-load-gauge") {
        Sheet { LoadGauge(S.load, "Jerome", after = S.load.copy(level = "heavy", summary = "5 one-off items pending (30 words, 1 lesson / reader) · 1 overdue", one_off = S.load.one_off.copy(by_day = S.load.one_off.by_day.mapIndexed { i, d -> if (i in 1..3) d.copy(words = d.words + 4, items = d.items + 1) else d }))) }
    }

    @Test fun inviteForm() = shoot("teaching-17-invite") {
        Sheet { InviteForm(S.deckOptions, online = true, create = { _, _, _ -> }) {} }
    }

    @Test fun inviteResult() = shoot("teaching-18-invite-result") {
        Sheet {
            InviteResult(
                dev.jeromeswannack.chineselearning.lab.data.api.InviteDto("inv3", "https://chinese-learning-2x9.pages.dev/join/Qm9vay1sZWFybmVy", inviter_role = "tutor", share_deck_ids = "[\"d1\",\"d4\"]", welcome_message = "欢迎！"),
                {}, {}, {},
            )
        }
    }

    private val P = TutorPagesSamples

    @Config(qualifiers = TALL)
    @Test fun insights() = shoot("teaching-19-insights") {
        InsightsScreen(
            InsightsUi("rel-jerome", "Jerome Swannack", report = S.loaded(P.report), lessonLog = S.loaded(P.lessonLog), summaries = listOf(P.summary)),
            InsightsActions(), S.now,
        )
    }

    @Test fun insightsTop() = shoot("teaching-20-insights-top") {
        InsightsScreen(InsightsUi("rel-jerome", "Jerome Swannack", report = S.loaded(P.report), lessonLog = S.loaded(P.lessonLog), summaries = listOf(P.summary)), InsightsActions(), S.now)
    }

    @Test fun history() = shoot("teaching-21-history") {
        HistoryScreen(HistoryUi("rel-jerome", "Jerome Swannack", events = P.history, decks = P.decks, range = P.report.range, loading = false, hasMore = true), HistoryActions(), S.now)
    }

    @Test fun historyByWord() = shoot("teaching-22-history-by-word") {
        HistoryScreen(HistoryUi("rel-jerome", "Jerome Swannack", events = P.history, decks = P.decks, range = P.report.range, loading = false, byWord = true), HistoryActions(), S.now)
    }

    @Config(qualifiers = TALL)
    @Test fun recordings() = shoot("teaching-23-recordings-queue") {
        RecordingQueueScreen(RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queue, loading = false, playingKey = "recordings/q1.webm"), RecordingQueueActions(), S.now)
    }

    @Test fun recordingsQueueTop() = shoot("teaching-23b-recordings-queue-top") {
        RecordingQueueScreen(RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queue, loading = false), RecordingQueueActions(), S.now)
    }

    @Test fun recordingsAll() = shoot("teaching-23c-recordings-all") {
        RecordingQueueScreen(RecordingQueueUi("rel-jerome", "Jerome Swannack", view = "all", data = P.queueAll, loading = false), RecordingQueueActions(), S.now)
    }

    /** The note box with the tutor's model recording: a take waiting for Save. */
    @Test fun recordingsModelTake() = shoot("teaching-23g-recordings-model-take") {
        RecordingQueueScreen(
            RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queue, loading = false, model = ModelRecUi(drafts = mapOf("q1" to ModelDraftUi(durationMs = 2_400, mime = "audio/webm")))),
            RecordingQueueActions(), S.now,
        )
    }

    /** Recording the model answer: ⏹ Stop with the clock and the level. */
    @Test fun recordingsModelRecording() = shoot("teaching-23h-recordings-model-recording") {
        RecordingQueueScreen(
            RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queue, loading = false, model = ModelRecUi(recordingFor = "q1", elapsedMs = 3_200, level = 0.22f)),
            RecordingQueueActions(), S.now,
        )
    }

    @Config(qualifiers = LabScreenshotTest.UNFOLDED)
    @Test fun recordingsModelUnfolded() = shoot("teaching-23i-recordings-model-unfolded") {
        RecordingQueueScreen(
            RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queue, loading = false, model = ModelRecUi(drafts = mapOf("q1" to ModelDraftUi(durationMs = 2_400, mime = "audio/webm")))),
            RecordingQueueActions(), S.now,
        )
    }

    @Test fun recordingsEmpty() = shoot("teaching-23d-recordings-empty") {
        RecordingQueueScreen(RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queueEmpty, loading = false), RecordingQueueActions(), S.now)
    }

    @Test fun recordingsDark() = shoot("teaching-23e-recordings-dark", dark = true) {
        RecordingQueueScreen(RecordingQueueUi("rel-jerome", "Jerome Swannack", data = P.queue, loading = false), RecordingQueueActions(), S.now)
    }

    @Test fun mixUps() = shoot("teaching-23f-insights-mixups") {
        androidx.compose.foundation.layout.Box(Modifier.fillMaxSize().background(Lab.colors.background).padding(16.dp)) { MixUpsCard(P.report.mix_ups) }
    }

    @Config(qualifiers = UNFOLDED)
    @Test fun insightsUnfolded() = shoot("teaching-24-insights-unfolded") {
        InsightsScreen(InsightsUi("rel-jerome", "Jerome Swannack", report = S.loaded(P.report), lessonLog = S.loaded(P.lessonLog), summaries = listOf(P.summary)), InsightsActions(), S.now)
    }

    private val D = DraftSamples

    @Config(qualifiers = TALL)
    @Test fun draft() = shoot("teaching-25-draft") {
        HomeworkDraftScreen(DraftUi("rel-jerome", D.view, loading = false), DraftActions(), S.now)
    }

    @Test fun draftChat() = shoot("teaching-26-draft-chat") {
        HomeworkDraftScreen(DraftUi("rel-jerome", D.view, loading = false), DraftActions(), S.now, initialTab = 1)
    }

    @Test fun draftWorking() = shoot("teaching-27-draft-working") {
        HomeworkDraftScreen(DraftUi("rel-jerome", D.working, loading = false), DraftActions(), S.now)
    }

    @Config(qualifiers = TALL_UNFOLDED)
    @Test fun draftUnfolded() = shoot("teaching-28-draft-unfolded") {
        HomeworkDraftScreen(DraftUi("rel-jerome", D.view, loading = false), DraftActions(), S.now)
    }

    @Test fun lessonNotes() = shoot("teaching-29-lesson-notes") {
        Sheet { androidx.compose.foundation.layout.Column(Modifier.padding(horizontal = 20.dp)) { LessonNotesSection("rel-jerome", "Jerome", D.entries, null, null, LessonNotesActions(), S.now) } }
    }

    @Test fun lessonNotesForm() = shoot("teaching-30-lesson-notes-form") { Sheet { LessonNotesForm(true, { _, _, _, _, _ -> }) {} } }

    @Config(qualifiers = TALL)
    @Test fun sessionNotes() = shoot("teaching-31-session-notes") {
        SessionNotesScreen(SessionNotesUi("rel-jerome", "Jerome", D.jobs), JobActions(), back = {}, submit = { _, _, _, _, _, _, _ -> }, now = S.now)
    }

    private val G = ProgressSamples

    @Config(qualifiers = TALL)
    @Test fun studentCardHub() = shoot("teaching-32-card-hub") {
        StudentCardHubScreen(
            StudentHubUi("rel-jerome", "Jerome", S.loaded(G.hub), threads = S.loaded(S.claude.copy(threads = S.claude.threads.take(1), total = 1))),
            StudentHubActions(), S.now,
        )
    }

    @Test fun studentChats() = shoot("teaching-33-claude-chats") {
        StudentClaudeChatsScreen(StudentChatsUi("rel-jerome", "Jerome", S.claude.threads, S.claude.visibility, S.claude.total, hasMore = true), {}, {}, {}, S.now)
    }

    @Test fun progress() = shoot("teaching-34-progress") {
        StudentProgressScreen("Jerome Swannack", S.loaded(G.daily), {}, {}, today = java.time.LocalDate.parse(S.TODAY))
    }

    @Test fun day() = shoot("teaching-35-progress-day") { StudentDayScreen("2026-09-26", S.loaded(G.day), {}, {}) }

    @Test fun cardDay() = shoot("teaching-36-progress-card") { StudentCardDayScreen("2026-09-26", S.loaded(G.cardDay), null, { _, _ -> }, {}, now = S.now) }

    @Config(qualifiers = TALL)
    @Test fun sharedDeck() = shoot("teaching-37-shared-deck-progress") { SharedDeckProgressScreen(S.loaded(G.sharedDeck), {}, now = S.now) }

    @androidx.compose.runtime.Composable
    private fun Sheet(content: @androidx.compose.runtime.Composable () -> Unit) {
        Box(Modifier.fillMaxSize().background(Lab.colors.card).padding(top = 16.dp)) { content() }
    }

    companion object {
        const val TALL = "w412dp-h2600dp-xxhdpi"
        const val TALL_UNFOLDED = "w841dp-h1700dp-xxhdpi"
    }
}
