package dev.jeromeswannack.chineselearning.lab.ui.dates

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.jeromeswannack.chineselearning.lab.core.dates.DateGuess
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesGenerator
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.runBlocking
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 📅 Dates by ear in the Lab app — the web's e2e/tests/dates-game.spec.ts on the phone: a 1-minute round from the
 * setup through 3-2-1, a right answer (moves on by itself), a wrong one (the answer shown, Next →), the clock running
 * out and the end screen with the score and the miss; offline with nothing cached says so; the year + weekday picker.
 */
class DatesGameTest : LabScreenshotTest() {
    private fun host(online: Boolean = true, pool: Int = 0) = FakeDatesHost(clock = { compose.mainClock.currentTime }, online = online, pool = pool)

    /** A picker cell / setup choice (inside the scrolling body). */
    private fun click(tag: String) {
        compose.onNodeWithTag(tag).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(50) // the clock is manual: let the click recompose
    }

    /** A footer button or the bar (never scrolls). */
    private fun tap(tag: String) {
        compose.onNodeWithTag(tag).performClick()
        compose.mainClock.advanceTimeBy(50)
    }

    @Test
    fun aOneMinuteRoundFromStartToTheEndScreen() {
        val h = host()
        val state = DatesGameState(h)
        compose.setContent { LabTheme { DatesGame(state, onBack = {}) } }
        compose.mainClock.autoAdvance = false
        click("dates-duration-60")
        click("dates-level-1")
        tap("dates-start")
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithTag("dates-countdown").assertExists()
        compose.mainClock.advanceTimeBy(3 * DATES_COUNTDOWN_MS + 300)
        assertEquals(DatesPhase.PLAY, state.phase)
        assertEquals("dates.start", h.tracked.first().first)
        assertEquals(mapOf("level" to 1, "duration" to 60, "offline" to false), h.tracked.first().second)

        // 1: right.
        val first = assertNotNull(state.current)
        assertEquals(listOf(first.key to 1f), h.played)
        compose.onNodeWithTag("dates-check").assertIsNotEnabled()
        click("dp-month-${first.answer.month}")
        click("dp-day-${first.answer.day}")
        compose.onNodeWithTag("dates-check").assertIsEnabled()
        tap("dates-check")
        compose.mainClock.advanceTimeBy(100)
        compose.onNodeWithTag("dates-right").assertExists()
        compose.onNodeWithTag("dates-tally").assertTextContains("✓ 1 / 1")
        compose.mainClock.advanceTimeBy(DATES_RIGHT_ADVANCE_MS + 200)
        val second = assertNotNull(state.current)
        assertTrue(second.key != first.key)

        // 2: wrong — the answer stays until Next →; the slow replay plays the same clip at 0.75×.
        tap("dates-slow")
        assertEquals(second.key to 0.75f, h.played.last())
        click("dp-month-${second.answer.month}")
        click("dp-day-${second.answer.day % 28 + 1}")
        tap("dates-check")
        compose.mainClock.advanceTimeBy(100)
        compose.onNodeWithTag("dates-wrong").assertExists()
        compose.onNodeWithText(second.hanzi).assertExists()
        assertEquals(1, h.misses)
        compose.mainClock.advanceTimeBy(DATES_RIGHT_ADVANCE_MS + 200)
        assertEquals(second.key, state.current?.key) // a miss waits for Next →
        tap("dates-next")
        compose.mainClock.advanceTimeBy(100)
        assertTrue(state.current?.key != second.key)

        // The clock runs out mid-item: that item doesn't count.
        compose.mainClock.advanceTimeBy(60_000)
        compose.onNodeWithTag("dates-done").assertExists()
        compose.onNodeWithTag("dates-score").assertTextContains("1")
        assertEquals(1, compose.onAllNodesWithTag("dates-miss").fetchSemanticsNodes().size)
        compose.onNodeWithTag("dates-new-best").assertExists()
        assertEquals("dates.finish" to mapOf("level" to 1, "duration" to 60, "right" to 1, "total" to 2, "best" to true), h.tracked.last())
        assertEquals(listOf(1), h.toppedUp)
        assertTrue(h.source!!.stopped)
    }

    @Test
    fun offlineWithNothingOnThePhoneSaysItNeedsAConnection() {
        val h = host(online = false, pool = 0)
        val state = DatesGameState(h)
        compose.setContent { LabTheme { DatesGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithText("Needs a connection for new dates.").assertExists()
        runBlocking { state.start() }
        assertEquals(DatesPhase.SETUP, state.phase)
        assertEquals("Needs a connection for new dates.", state.notice)
    }

    @Test
    fun yearAndWeekdayPickerBuildsTheGuess() {
        val item = (0 until 200).map { DatesGenerator.dateItem(2, it) }.first { it.answer.year != null && it.answer.weekday != null }
        var guess by mutableStateOf(DateGuess())
        compose.setContent { LabTheme { DatePicker(item, guess, onChange = { guess = it }) } }
        compose.onNodeWithTag("dp-year-digit-6").assertIsNotEnabled() // a decade first
        compose.onNodeWithTag("dp-decade-2020").performClick()
        compose.onNodeWithTag("dp-year-digit-6").assertIsEnabled().performClick()
        assertEquals(2026, guess.year)
        compose.onNodeWithTag("dp-weekday-3").performClick()
        assertEquals(3, guess.weekday)
        assertNull(guess.month)
    }
}
