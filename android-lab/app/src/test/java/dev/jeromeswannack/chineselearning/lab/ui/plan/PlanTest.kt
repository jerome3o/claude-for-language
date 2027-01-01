package dev.jeromeswannack.chineselearning.lab.ui.plan

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.ChoiceExercise
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.QueueCounts
import dev.jeromeswannack.chineselearning.lab.data.SyncStatus
import dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.home.DeckSummary
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeActions
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeScreen
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeUi
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeworkStackActions
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeworkStackScreen
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeworkStackUi
import dev.jeromeswannack.chineselearning.lab.ui.homework.StackCardUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseEnv
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.settings.DailyPlanSettingsView
import dev.jeromeswannack.chineselearning.lab.ui.study.SessionStats
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyActions
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyPhase
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyScreen
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyUi
import dev.jeromeswannack.chineselearning.lab.ui.study.TodaySummary
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * 🗒️ Today's plan (docs/DAILY_PLAN.md): the plan, Home's row, the end of a session, the pop-up over the homework stack and
 * the setting — what a tap does, and app/screenshots/daily-plan-*.png.
 */
class PlanTest : LabScreenshotTest() {
    private val story = DailyPlan.Story("Xiaoming in Paris", "/readers/r1")
    private fun view(cards: Int? = 0, day: DailyPlan.Day = DailyPlan.Day("2026-12-31"), steps: List<DailyPlan.Step> = DailyPlan.DEFAULT_STEPS, exercises: Int? = 34) =
        DailyPlan.view(steps, day, DailyPlan.Facts(cards, exercises, story))

    private val cardsDone = view()
    private val halfway = view(day = DailyPlan.Day("2026-12-31", counts = mapOf("homework" to 20)), exercises = 14)
    private val allDone = view(day = DailyPlan.Day("2026-12-31", counts = mapOf("homework" to 20, "china_map" to 1, "reader" to 1)), exercises = 14)

    private val opened = mutableListOf<String>()
    private val ticked = mutableListOf<Pair<String, Boolean>>()
    private val actions = PlanActions(onOpen = { opened += it.to }, onTick = { r, done -> ticked += r.id to done })

    private fun show(settleMs: Long = 2_000, content: @Composable () -> Unit) {
        compose.setContent { LabTheme { content() } }
        compose.mainClock.advanceTimeBy(settleMs)
    }

    // ---- the plan

    @Test fun theRowOpensTheCircleTicksAndNextIsTheBigButton() {
        show { PlanScreen(halfway, known = true, actions) }
        compose.onRoot().captureRoboImage("screenshots/daily-plan-01-plan.png")
        compose.onNodeWithText("20 done today · 14 waiting").assertIsDisplayed()
        compose.onNodeWithTag(PlanTags.tick("homework")).assertIsOn().performClick()
        compose.onNodeWithTag(PlanTags.tick("reader")).assertIsOff().performClick()
        assertEquals(listOf("homework" to false, "reader" to true), ticked)
        compose.onNodeWithText("Xiaoming in Paris").performClick()
        compose.onNodeWithTag(PlanTags.NEXT).performClick()
        assertEquals(listOf("/readers/r1", "/practice/geography"), opened)
    }

    @Test fun cardsNotCountedYetNamesNoNextStep() {
        show { PlanScreen(view(cards = null), known = false, actions) }
        compose.onNodeWithTag(PlanTags.NEXT).assertDoesNotExist()
        compose.onNodeWithTag(PlanTags.LIST).assertIsDisplayed()
    }

    @Test fun everythingDone() {
        show { PlanScreen(allDone, known = true, actions) }
        compose.onRoot().captureRoboImage("screenshots/daily-plan-02-all-done.png")
        compose.onNodeWithTag(PlanTags.ALL_DONE).assertIsDisplayed()
    }

    @Test fun planDark() = shoot("daily-plan-03-plan-dark", dark = true) { PlanScreen(halfway, known = true, actions) }

    // ---- Home

    private val sync = SyncStatus(lastSyncAt = System.currentTimeMillis() - 4 * 60_000, audioTotal = 830, audioCached = 812)
    private val decks = listOf(DeckSummary("d1", "HSK 3 · Plans & time", 120, QueueCounts(3, 2, 1, 9)), DeckSummary("d3", "Food & ordering", 58, QueueCounts(0, 0, 0, 3)))

    @Test fun home() = shootInShell("daily-plan-04-home", TabId.STUDY) {
        HomeScreen(
            HomeUi(loaded = true, userName = "Alex Chen", due = QueueCounts(3, 2, 1, 12), reviewedToday = 38, decks = decks), sync, online = true, HomeActions(),
            plan = { PlanHomeRow(view(cards = 18), onOpen = {}) },
        )
    }

    // ---- the end of a session

    private val finished = StudyUi(
        StudyPhase.Done, QueueCounts(0, 0, 0, 0), SessionStats(reviews = 24, correct = 21), canUndo = true, hasMoreNew = true,
        today = TodaySummary(23 * 60_000L + 20_000, 142, 121, celebrate = false),
    )

    @Composable
    private fun done(plan: DailyPlan.View?, closed: () -> Unit = {}) =
        StudyScreen(finished, playingKey = null, actions = StudyActions(plan = actions, onClose = closed), autoplay = false, plan = plan)

    @Test fun theEndOfASessionLeadsToTheNextStep() {
        var closed = 0
        show { done(cardsDone) { closed++ } }
        compose.onRoot().captureRoboImage("screenshots/daily-plan-05-done.png")
        compose.onNodeWithTag(PlanTags.NEXT).assertIsDisplayed().performClick()
        assertEquals(listOf("/homework-stack"), opened)
        compose.onNodeWithText("Study 10 more new words").assertIsDisplayed()
        compose.onNodeWithText("Done").performClick()
        assertEquals(1, closed)
    }

    @Test fun theEndWithEverythingDone() = shoot("daily-plan-06-done-all") { done(allDone) }

    @Config(qualifiers = UNFOLDED)
    @Test fun theEndUnfolded() = shoot("daily-plan-07-done-unfolded") { done(cardsDone) }

    // ---- the pop-up

    private val exercise = ChoiceExercise(
        "Which one is a correct 把 sentence?",
        listOf(
            LessonSentence("我把书放在桌子上了。", "Wǒ bǎ shū fàng zài zhuōzi shang le.", "I put the book on the table."),
            LessonSentence("我书把放在桌子上了。", "Wǒ shū bǎ fàng zài zhuōzi shang le.", "(wrong order)"),
        ),
        0,
    )
    private val popup = DailyPlanStore.Popup(DailyPlan.Moment("homework", 20, "Nice, you did 20!"), 1)

    @Composable
    private fun stackWithPopup(popup: DailyPlanStore.Popup?, onLater: () -> Unit = {}, onKeep: () -> Unit = {}, onNext: () -> Unit = {}) = Box {
        HomeworkStackScreen(
            HomeworkStackUi(loading = false, left = 14, counts = HomeworkStack.Counts(11, 1, 2), card = StackCardUi("k", "l", "把字句 · 我把书放好了", "🧩", exercise, again = false, canExplain = true, canLater = true)),
            ExerciseEnv(), HomeworkStackActions(onLater = onLater),
        )
        PlanPopupLayer(popup, onKeep, onNext, reduceMotion = false)
    }

    @Test fun thePopupIsOneRowOverTheHeaderAndTheExerciseStaysUsable() {
        var later = 0
        var kept = 0
        var next = 0
        compose.mainClock.autoAdvance = false // captured mid-burst (the confetti lasts under a second)
        show(settleMs = 350) { stackWithPopup(popup, { later++ }, { kept++ }, { next++ }) }
        compose.onRoot().captureRoboImage("screenshots/daily-plan-08-popup.png")
        compose.mainClock.autoAdvance = true
        val pill = compose.onNodeWithTag(PLAN_POPUP_TAG).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        assertTrue("one row: ${pill.height}px", pill.height <= 66 * 3)
        compose.onNodeWithText("Later", substring = true).performClick()
        compose.onNodeWithTag(PLAN_POPUP_KEEP_TAG).performClick()
        compose.onNodeWithTag(PLAN_POPUP_NEXT_TAG).performClick()
        assertEquals(listOf(1, 1, 1), listOf(later, kept, next))
    }

    @Test fun aLongStepNameStaysInThePopup() = shoot("daily-plan-09-popup-long", settleMs = 1_500) {
        stackWithPopup(DailyPlanStore.Popup(DailyPlan.Moment("misheard", 1, "🎧 Things you misheard done!"), 2))
    }

    @Test fun thePopupKeepsOffThePlanAndCalls() {
        listOf("/plan", "/plan?x=1", "/calls/c1", "/join/abc", "/conversation").forEach { assertTrue(it, popupStaysAway(it)) }
        listOf("/", "/homework-stack", "/study", "/practice/geography", "/conversations", "/chats").forEach { assertFalse(it, popupStaysAway(it)) }
    }

    // ---- the setting

    @Test fun theSettingMovesTakesOutAddsAndResets() {
        val saved = mutableListOf<Triple<List<String>?, String, String?>>()
        val plan = DailyPlanStore.Plan(listOf(DailyPlan.Step("homework", 30), DailyPlan.Step("china_map"), DailyPlan.Step("reader")))
        show { LabScreen("Study") { item { DailyPlanSettingsView(plan) { s, a, id -> saved += Triple(s?.map { it.id }, a, id) } } } }
        compose.onRoot().captureRoboImage("screenshots/daily-plan-10-setting.png")
        compose.onNodeWithTag("plan-reset").performClick()
        compose.onNodeWithTag("plan-add").performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithTag("plan-add-revision").performClick()
        assertEquals(
            listOf(Triple(null, "reset", null), Triple(listOf("homework", "china_map", "reader", "revision"), "add", "revision")),
            saved,
        )
    }

    @Test fun settingAdding() = shoot("daily-plan-11-setting-add", dark = true) {
        LabScreen("Study") { item { DailyPlanSettingsView(DailyPlanStore.Plan(setBy = "Ms Li"), startAdding = true) { _, _, _ -> } } }
    }
}
