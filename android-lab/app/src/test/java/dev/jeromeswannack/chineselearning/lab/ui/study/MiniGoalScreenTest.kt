package dev.jeromeswannack.chineselearning.lab.ui.study

import android.Manifest
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import android.app.Application
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.MiniGoal
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.settings.MiniGoalSettingsView
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf

/**
 * 🎯 Mini goals on the study screen (core MiniGoal; docs/STUDY_SESSION.md "Mini goals"): the ring at the end of the top
 * bar's progress row (a tap shows "Mini goal · 7 / 20"), the milestone's banner over the top bar while the next card is
 * up and usable (Take a break; it fades by itself), nothing when Off, and the setting. Writes
 * app/screenshots/study-mini-goal-*.png.
 */
class MiniGoalScreenTest : LabScreenshotTest() {
    private val faded = mutableListOf<Unit>()
    private val breaks = mutableListOf<Unit>()
    private val reveals = mutableListOf<Unit>()

    @Before fun grantMic() {
        shadowOf(ApplicationProvider.getApplicationContext<Application>()).grantPermissions(Manifest.permission.RECORD_AUDIO)
    }

    private fun ui(miniGoal: MiniGoal.Progress?, moment: MiniGoalMoment? = null): StudyUi {
        val now = Js.parseDate("2026-12-19T09:30:00.000Z")
        val state = CardScheduler.initialCardState()
        val card = QueueCard("c1", Samples.note.id, "deck-42", CardTypes.HANZI_TO_MEANING, state)
        val view = CardView(card, Samples.note, Samples.sentences, CardScheduler.intervalPreviews(state, now), emptyList(), 1, "HSK 3", true)
        return StudyUi(StudyPhase.Showing(view), Samples.counts, SessionStats(reviews = 7), online = true, miniGoal = miniGoal, miniGoalMoment = moment)
    }

    private fun show(ui: StudyUi, settleMs: Long = 1_500) {
        val actions = StudyActions(onMiniGoalFaded = { faded += Unit }, onMiniGoalBreak = { breaks += Unit }, onReveal = { reveals += Unit })
        compose.setContent { LabTheme { StudyScreen(ui, playingKey = null, actions = actions, autoplay = false) } }
        compose.mainClock.advanceTimeBy(settleMs)
    }

    @Test fun theRingFillsTowardTheNextMilestoneAndATapSaysHowFar() {
        show(ui(MiniGoal.progress(47, 20)))
        compose.onRoot().captureRoboImage("screenshots/study-mini-goal-01-ring.png")
        compose.onNodeWithTag(MINI_GOAL_RING_TAG, useUnmergedTree = true).assertIsDisplayed().assertContentDescriptionEquals("Mini goal: 7 of 20 cards")
        compose.onNodeWithTag(MINI_GOAL_TIP_TAG).assertDoesNotExist()
        compose.onNodeWithTag(MINI_GOAL_RING_TAG, useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(400)
        compose.onNodeWithText("Mini goal · 7 / 20").assertIsDisplayed()
        compose.onRoot().captureRoboImage("screenshots/study-mini-goal-02-tip.png")
        compose.mainClock.advanceTimeBy(3_000)
        compose.onNodeWithTag(MINI_GOAL_TIP_TAG).assertDoesNotExist()
    }

    @Test fun aMilestoneRaisesTheBannerOverTheNextCard_whichStaysUsable_andItFadesByItself() {
        // Captured mid-burst (the confetti lasts under a second).
        show(ui(MiniGoal.progress(40, 20), MiniGoalMoment(reached = 40, chunk = 20, seq = 1)), settleMs = 350)
        compose.onNodeWithTag(MINI_GOAL_BANNER_TAG).assertIsDisplayed()
        compose.onNodeWithText("🎯 40 done · ${Samples.counts.total} left today").assertIsDisplayed()
        // The next card is up under it: its prompt and its button are there and take the tap — nothing to tap through.
        compose.onNodeWithText(Samples.note.hanzi).assertIsDisplayed()
        compose.onRoot().captureRoboImage("screenshots/study-mini-goal-03-banner.png")
        compose.onNodeWithText("Show answer").assertIsDisplayed().performClick()
        assertEquals(1, reveals.size)
        assertEquals(0, faded.size)
        compose.onNodeWithTag(MINI_GOAL_TAKE_BREAK_TAG).performClick()
        assertEquals(1, breaks.size)
        // Left alone it fades by itself.
        compose.mainClock.advanceTimeBy(MINI_GOAL_BANNER_MS + 200)
        assertEquals(1, faded.size)
    }

    @Test fun reduceMotion_theBannerWithoutConfetti() {
        compose.setContent { LabTheme { MiniGoalBanner(MiniGoalMoment(20, 20, 1), leftToday = 47, onBreak = {}, reduceMotion = true) } }
        compose.onNodeWithText("🎯 20 done · 47 left today").assertIsDisplayed()
        compose.onNodeWithTag(MINI_GOAL_BANNER_TAG).assertContentDescriptionEquals("Mini goal reached: 20 cards finished today. 47 left today.")
    }

    @Test fun offShowsNothing() {
        show(ui(null))
        compose.onNodeWithTag(MINI_GOAL_RING_TAG).assertDoesNotExist()
        compose.onNodeWithTag(MINI_GOAL_BANNER_TAG).assertDoesNotExist()
        compose.onNodeWithText("Show answer").assertIsDisplayed()
    }

    @Test fun setting() = shoot("study-mini-goal-04-setting") {
        Column(Modifier.padding(16.dp)) { MiniGoalSettingsView(20) {} }
    }
}
