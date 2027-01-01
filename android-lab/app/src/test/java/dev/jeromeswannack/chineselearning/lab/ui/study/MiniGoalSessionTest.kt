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
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 🎯 Mini goals in the Lab session (core MiniGoal; docs/STUDY_SESSION.md "Mini goals"): today's count = cards FINISHED
 * for the day, rebuilt from the study day's review events (so it carries on after leaving); Again on a card that comes
 * back today doesn't count; a rating that reaches a multiple of the chunk raises the banner while the next card is
 * already up (nothing to tap through), rating that card or the banner fading hides it, Undo takes one back, Off shows
 * nothing, and the last card of today's queue never shows it (the session-end celebration wins).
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
        // A zone where it is midday now: reviews from minutes ago are always in today's study day (it starts at 4 am).
        StudyDayStore.forTest(app, ZoneOffset.ofHours(12 - Instant.now().atOffset(ZoneOffset.UTC).hour))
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
        // Cards finished earlier in today's study (Easy on a new card: days away; cards since deleted / on another device): they count.
        if (earlierToday > 0) dao.insertEvents((1..earlierToday).map { ReviewEventEntity("t$it", "gone-$it", Rating.EASY, Js.toIsoString(now - 60_000L * it), 1000, null, synced = true) })
        // A card only stepped today (Good on a new card: back in 10 minutes) is not finished.
        dao.insertEvents(listOf(ReviewEventEntity("s1", "stepped-1", Rating.GOOD, Js.toIsoString(now - 120_000L), 1000, null, synced = true)))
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

    /** Rate (Good) and wait for the next card (or the end). */
    private fun rate(vm: StudyViewModel, rating: Int = Rating.GOOD): StudyUi {
        val before = (vm.ui.value.phase as StudyPhase.Showing).view.presentation
        vm.rate(rating, 2_000, null)
        return awaitUi(vm, "the next card") { u -> (u.phase as? StudyPhase.Showing)?.view?.presentation?.let { it != before } ?: (u.phase !is StudyPhase.Loading) }
    }

    @Test
    fun aMilestoneRaisesTheBannerOverTheNextCard_ratingItHidesIt_theCountCarriesOn() {
        seed(dueCards = 12, earlierToday = 3, chunk = 10)
        val vm = StudyViewModel(app, null)
        showing(vm)
        // 3 finished earlier today (the stepped card isn't): the next milestone is still 10, never 13.
        assertEquals(MiniGoal.Progress(3, 10, 0, 10), vm.ui.value.miniGoal)
        // Again: the card comes back today — not finished, the count stays.
        assertNull(rate(vm, Rating.AGAIN).miniGoalMoment)
        assertEquals(MiniGoal.Progress(3, 10, 0, 10), vm.ui.value.miniGoal)
        repeat(6) { assertNull(rate(vm).miniGoalMoment, "no milestone before 10") }
        assertEquals(MiniGoal.Progress(9, 10, 0, 10), vm.ui.value.miniGoal)
        val u = rate(vm)
        val moment = assertNotNull(u.miniGoalMoment, "the 10th card finished today")
        assertEquals(10, moment.reached)
        assertEquals(10, moment.chunk)
        assertTrue(u.phase is StudyPhase.Showing, "the next card is up and usable under the banner")
        assertEquals(MiniGoal.Progress(0, 10, 1, 20), u.miniGoal)

        // Rating that card hides the banner at once and counts on.
        val next = rate(vm)
        assertNull(next.miniGoalMoment)
        assertEquals(MiniGoal.Progress(1, 10, 1, 20), next.miniGoal)
        // Undo takes it back off (and brings that card back).
        val nextShown = (u.phase as StudyPhase.Showing).view.card.id
        vm.undoLast()
        awaitUi(vm, "undone") { it.miniGoal?.done == 0 && (it.phase as? StudyPhase.Showing)?.view?.card?.id == nextShown }
        assertNull(vm.ui.value.miniGoalMoment)
    }

    @Test
    fun undoOfTheMilestoneRatingTakesItBack_andItIsNotCelebratedTwice() {
        seed(dueCards = 12, earlierToday = 9, chunk = 10)
        val vm = StudyViewModel(app, null)
        val rated = showing(vm).card.id
        assertNotNull(rate(vm).miniGoalMoment)
        vm.undoLast()
        // Back on the card that was rated (Undo brings it back).
        val undone = awaitUi(vm, "undone") { it.miniGoal?.done == 9 && (it.phase as? StudyPhase.Showing)?.view?.card?.id == rated }
        assertNull(undone.miniGoalMoment, "Undo hides the banner")
        assertNull(rate(vm).miniGoalMoment, "10 was celebrated already today")
        assertEquals(MiniGoal.Progress(0, 10, 1, 20), vm.ui.value.miniGoal)
    }

    @Test
    fun theBannerFadesByItself() {
        seed(dueCards = 12, earlierToday = 9, chunk = 10)
        val vm = StudyViewModel(app, null)
        showing(vm)
        assertNotNull(rate(vm).miniGoalMoment)
        vm.miniGoalFaded()
        val u = awaitUi(vm, "faded") { it.miniGoalMoment == null }
        assertTrue(u.phase is StudyPhase.Showing)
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
