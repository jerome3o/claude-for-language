package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.core.ReviewEventInput
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.ReviewEventEntity
import dev.jeromeswannack.chineselearning.lab.data.sentences.ListenShownStore
import dev.jeromeswannack.chineselearning.lab.data.study.StudyDayStore
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.ZoneId
import kotlin.test.assertEquals

/**
 * ↺ on a listening card (docs/STUDY_SESSION.md "Listen in context"): it comes back unanswered with its sentences in
 * the order they were in; every other showing — the same card later included — starts without one (picked afresh).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class BackKeepsListenOrderTest {
    private lateinit var app: LabApp
    private val now = System.currentTimeMillis()
    private val shown = listOf("s3", "s1", "n0-card")

    @Before
    fun setUp() = runBlocking {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = null
        app.prefs.budget = StudyBudget(0, 0)
        StudyDayStore.forTest(app, ZoneId.systemDefault())
        val dao = app.repo.dao
        dao.upsertDecks(listOf(DeckEntity("d1", "HSK 3", null, 20, 20, 1, "2026-01-01T00:00:00.000Z")))
        dao.upsertNotes(listOf("一", "二", "三").mapIndexed { i, h -> NoteEntity("n$i", "d1", h, "yī", "one", null, null, "f", "s", null, null, null, null, null) })
        val cards = (0..2).map { CardEntity("c$it", "n$it", "d1", CardTypes.AUDIO_TO_HANZI) }
        dao.insertCardsIfMissing(cards)
        val events = cards.map { ReviewEventEntity("e-${it.id}", it.id, Rating.GOOD, Js.toIsoString(now - 40 * 86_400_000L), 1000, null, synced = true) }
        dao.insertEvents(events)
        dao.upsertCards(cards.map { c -> c.withState(CardScheduler.computeCardState(events.filter { it.cardId == c.id }.map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) })) })
    }

    private fun card(vm: StudyViewModel, what: String, ok: (CardView) -> Boolean): CardView {
        repeat(1000) {
            shadowOf(android.os.Looper.getMainLooper()).idle()
            (vm.ui.value.phase as? StudyPhase.Showing)?.view?.takeIf(ok)?.let { return it }
            Thread.sleep(10)
        }
        error("timed out waiting for $what: ${vm.ui.value.phase}")
    }

    @Test
    fun backInTheSessionKeepsTheOrderOnce() {
        val vm = StudyViewModel(app, null)
        val first = card(vm, "a card") { true }
        assertEquals(emptyList(), first.start.listenShown)
        vm.onCardListen(first.presentation, shown)
        vm.onCardProgress(first.presentation, revealed = true, answer = "一", mcSlots = null)
        vm.rate(Rating.GOOD, 2_000, "一")
        val second = card(vm, "the next card") { it.presentation != first.presentation }
        assertEquals(emptyList(), second.start.listenShown)

        vm.undoLast()
        val back = card(vm, "the card back") { it.presentation != second.presentation }
        assertEquals(first.card.id, back.card.id)
        assertEquals(CardStartState(listenShown = shown), back.start)

        // Rated again, the next card has none of it.
        vm.rate(Rating.GOOD, 2_000, null)
        assertEquals(emptyList(), card(vm, "the next card again") { it.presentation != back.presentation }.start.listenShown)
    }

    @Test
    fun backInAHomeworkPassToo() {
        ListenShownStore.remember(app, "n0", shown)
        val vm = StudyViewModel(app, null, pass = PassSpec("a1"))
        vm.showPassCard("n0", 0, CardTypes.AUDIO_TO_HANZI)
        val first = card(vm, "the word") { it.card.id == "c0" }
        assertEquals(emptyList(), first.start.listenShown)
        vm.passAnswered(true)
        vm.showPassCard("n1", 0, CardTypes.AUDIO_TO_HANZI)
        card(vm, "the next word") { it.card.id == "c1" }

        vm.passUndone()
        vm.showPassCard("n0", 1, CardTypes.AUDIO_TO_HANZI)
        assertEquals(shown, card(vm, "the word back") { it.card.id == "c0" && it.presentation != first.presentation }.start.listenShown)

        vm.passAnswered(false)
        vm.showPassCard("n0", 2, CardTypes.AUDIO_TO_HANZI)
        card(vm, "the word again, afresh") { it.card.id == "c0" && it.start.listenShown.isEmpty() }
    }
}
