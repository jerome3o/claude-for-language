package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.MiniGoal
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.core.ReviewEventInput
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.ReviewEventEntity
import dev.jeromeswannack.chineselearning.lab.data.study.StudyDayStore
import kotlinx.coroutines.runBlocking
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 🎯 Mini goals in the Lab session (core MiniGoal; docs/STUDY_SESSION.md "Mini goals"): today's count comes from the
 * study day's review events (so it carries on after leaving), a rating that reaches a multiple of the chunk shows the
 * milestone's card in place of the next card, Keep going brings the card, Undo takes one back, Off shows nothing, and
 * the last card of today's queue never shows it (the session-end celebration wins).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class MiniGoalSessionTest {
    private lateinit var app: LabApp
    private val now = System.currentTimeMillis()
    private val day = 86_400_000L
    private val words = listOf("一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千", "万", "亿")

    private fun seed(dueCards: Int, earlierToday: Int, chunk: Int) = runBlocking {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = null
        app.prefs.budget = StudyBudget(0, 0)
        app.prefs.miniGoal = chunk
        StudyDayStore.forTest(app, ZoneId.systemDefault())
        val dao = app.repo.dao
        dao.upsertDecks(listOf(DeckEntity("d1", "HSK 3", null, 20, 20, 1, "2026-01-01T00:00:00.000Z")))
        val ws = words.take(dueCards)
        dao.upsertNotes(ws.mapIndexed { i, h -> NoteEntity("n$i", "d1", h, "yī", "one", null, null, "f", "s", null, null, null, null, null) })
        val cards = ws.indices.map { CardEntity("c$it", "n$it", "d1", CardTypes.HANZI_TO_MEANING) }
        dao.insertCardsIfMissing(cards)
        // Each card reviewed once long ago → due now (Good sends it days away: one rating each).
        val old = cards.map { ReviewEventEntity("e-${it.id}", it.id, Rating.GOOD, Js.toIsoString(now - 40 * day), 1000, null, synced = true) }
        dao.insertEvents(old)
        dao.upsertCards(cards.map { c -> c.withState(CardScheduler.computeCardState(old.filter { it.cardId == c.id }.map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) })) })
        // Ratings made earlier in today's study (cards since deleted / on another device): they count.
        if (earlierToday > 0) dao.insertEvents((1..earlierToday).map { ReviewEventEntity("t$it", "gone-$it", Rating.GOOD, Js.toIsoString(now - 60_000L * it), 1000, null, synced = true) })
    }

    private fun idle() = shadowOf(android.os.Looper.getMainLooper()).idle()

    private fun awaitUi(vm: StudyViewModel, what: String, ok: (StudyUi) -> Boolean): StudyUi {
        repeat(300) {
            idle()
            val u = vm.ui.value
            if (ok(u)) return u
            Thread.sleep(10)
        }
        error("timed out waiting for $what: ${vm.ui.value.phase} ${vm.ui.value.miniGoal} ${vm.ui.value.miniGoalMoment}")
    }

    private fun showing(vm: StudyViewModel) = (awaitUi(vm, "a card") { it.phase is StudyPhase.Showing && it.miniGoal != null }.phase as StudyPhase.Showing).view

    /** Rate Good and wait for the next card (or the end). */
    private fun rate(vm: StudyViewModel): StudyUi {
        val before = (vm.ui.value.phase as StudyPhase.Showing).view.presentation
        vm.rate(Rating.GOOD, 2_000, null)
        return awaitUi(vm, "the next card") { u -> (u.phase as? StudyPhase.Showing)?.view?.presentation?.let { it != before } ?: (u.phase !is StudyPhase.Loading) }
    }

    @Test
    fun aMilestoneShowsItsCardAndKeepGoingContinues_theCountCarriesOn() {
        seed(dueCards = 12, earlierToday = 3, chunk = 10)
        val vm = StudyViewModel(app, null)
        showing(vm)
        // 3 earlier today: the next milestone is still 10, never 13.
        assertEquals(MiniGoal.Progress(3, 10, 0, 10), vm.ui.value.miniGoal)
        repeat(6) { assertNull(rate(vm).miniGoalMoment, "no milestone before 10") }
        assertEquals(MiniGoal.Progress(9, 10, 0, 10), vm.ui.value.miniGoal)
        val u = rate(vm)
        val moment = assertNotNull(u.miniGoalMoment, "the 10th review of the day")
        assertEquals(10, moment.reached)
        assertEquals(10, moment.chunk)
        assertEquals(u.counts.total, moment.leftToday)
        assertTrue(u.phase is StudyPhase.Showing, "the next card is dealt, waiting under the milestone's card")
        assertEquals(MiniGoal.Progress(0, 10, 1, 20), u.miniGoal)

        vm.miniGoalKeepGoing()
        val after = awaitUi(vm, "Keep going") { it.miniGoalMoment == null }
        assertTrue(after.phase is StudyPhase.Showing)
        // Undo takes one back; rating again doesn't celebrate 10 twice.
        vm.undoLast()
        awaitUi(vm, "undone") { it.miniGoal?.done == 9 }
        assertNull(rate(vm).miniGoalMoment, "10 was celebrated already today")
    }

    @Test
    fun offShowsNothing() {
        seed(dueCards = 12, earlierToday = 0, chunk = MiniGoal.OFF)
        val vm = StudyViewModel(app, null)
        awaitUi(vm, "a card") { it.phase is StudyPhase.Showing }
        repeat(11) {
            val u = rate(vm)
            assertNull(u.miniGoal)
            assertNull(u.miniGoalMoment)
        }
    }

    @Test
    fun theLastCardOfTheDayCelebratesTheFinishInstead() {
        seed(dueCards = 10, earlierToday = 0, chunk = 10)
        val vm = StudyViewModel(app, null)
        showing(vm)
        repeat(9) { rate(vm) }
        vm.rate(Rating.GOOD, 2_000, null)
        val end = awaitUi(vm, "the end") { it.phase is StudyPhase.Done || it.phase is StudyPhase.Extras }
        assertNull(end.miniGoalMoment, "no double celebration")
        assertEquals(MiniGoal.Progress(0, 10, 1, 20), end.miniGoal)
    }
}
