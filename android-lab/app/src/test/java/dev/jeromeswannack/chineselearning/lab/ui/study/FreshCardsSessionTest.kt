package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.core.ReviewEventInput
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.ReviewEventEntity
import dev.jeromeswannack.chineselearning.lab.data.api.ContextScenesDto
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.data.contextscenes.ContextSceneStore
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
import kotlin.test.assertTrue

/**
 * Fresh words wait in a Lab session (core FreshCards; web useStudySession.freshCards.test.tsx): a NEW word bumped
 * while a card is on screen — the sentence breakdown → explorer → "+ Add as card" → ⚡ — joins the session but is
 * NOT the next card: it comes once 8 other cards have been rated (the ⚡ mix is random, so "at least 8"), and at
 * once when nothing else is left.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class FreshCardsSessionTest {
    private lateinit var app: LabApp
    private val now = System.currentTimeMillis()
    private val day = 86_400_000L
    private val words = listOf("一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千")

    @Before
    fun setUp() = runBlocking {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = null
        app.prefs.budget = StudyBudget(0, 0) // the budget is spent: new cards only through the ⚡ pocket
        app.prefs.newCardOrder = app.prefs.newCardOrder.copy(newWordsByEar = true)
        StudyDayStore.forTest(app, ZoneId.systemDefault())
        val dao = app.repo.dao
        dao.upsertDecks(listOf(DeckEntity("d1", "HSK 3", null, 20, 20, 1, "2026-01-01T00:00:00.000Z")))
        dao.upsertNotes(words.mapIndexed { i, h -> NoteEntity("n$i", "d1", h, "yī", "one", null, null, "f", "s", null, null, null, null, null) })
        val read = words.indices.map { CardEntity("c$it", "n$it", "d1", CardTypes.HANZI_TO_MEANING) }
        dao.insertCardsIfMissing(read)
        val events = read.map { ReviewEventEntity("e-${it.id}", it.id, Rating.GOOD, Js.toIsoString(now - 40 * day), 1000, null, synced = true) }
        dao.insertEvents(events)
        dao.upsertCards(read.map { c -> c.withState(CardScheduler.computeCardState(events.filter { it.cardId == c.id }.map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) })) })
        // Two words just added (no clip yet): three NEW cards each.
        for ((id, hanzi) in listOf("w1" to "右侧", "w2" to "左边")) {
            dao.upsertNotes(listOf(NoteEntity("n-$id", "d1", hanzi, "", "", null, null, null, null, null, null, null, null, null)))
            dao.insertCardsIfMissing(
                listOf(
                    CardEntity("$id-h", "n-$id", "d1", CardTypes.HANZI_TO_MEANING),
                    CardEntity("$id-m", "n-$id", "d1", CardTypes.MEANING_TO_HANZI),
                    CardEntity("$id-a", "n-$id", "d1", CardTypes.AUDIO_TO_HANZI),
                ),
            )
        }
    }

    private fun idle() = shadowOf(android.os.Looper.getMainLooper()).idle()

    private fun awaitUi(vm: StudyViewModel, what: String, ok: (StudyUi) -> Boolean): StudyUi {
        repeat(300) {
            idle()
            val u = vm.ui.value
            if (ok(u)) return u
            Thread.sleep(10)
        }
        error("timed out waiting for $what: ${vm.ui.value.phase}")
    }

    private fun showing(vm: StudyViewModel) = (awaitUi(vm, "a card") { it.phase is StudyPhase.Showing }.phase as StudyPhase.Showing).view

    private fun rateAndNext(vm: StudyViewModel, current: Int): String {
        vm.rate(Rating.GOOD, 2_000, null)
        val next = awaitUi(vm, "next") { u -> (u.phase as? StudyPhase.Showing)?.view?.presentation != current }
        return (next.phase as StudyPhase.Showing).view.card.id
    }

    private fun showingCardId(vm: StudyViewModel) = showing(vm).card.id

    @Test
    fun aWordBumpedMidSessionWaitsForEightOtherCards() {
        val vm = StudyViewModel(app, null)
        val first = showing(vm)
        runBlocking { BumpStore.bumpNotes(app, listOf("n-w1"), "explorer") }
        // It joined the session (the counts grow) — the card on screen stays.
        awaitUi(vm, "the bump in the session") { it.counts.new + it.counts.secondaryNew == 1 }
        assertEquals(first.card.id, showingCardId(vm))
        val shown = ArrayList<String>()
        var current = first.presentation
        repeat(12) {
            if (vm.ui.value.phase !is StudyPhase.Showing) return@repeat
            shown += rateAndNext(vm, current).also { current = showing(vm).presentation }
        }
        val at = shown.indexOfFirst { it.startsWith("w1-") }
        // The card on screen + at least 7 more = 8 other cards before it…
        assertTrue(at >= 7, "the fresh word came after ${at + 1} ratings: $shown")
        // …and it does come, while reviews are still left.
        assertTrue(at in 7..11, "never came: $shown")
    }

    @Test
    fun nothingElseLeftTheFreshWordComesAtOnce() {
        runBlocking {
            val dao = app.repo.dao
            dao.deleteCards(words.indices.drop(1).map { "c$it" })
        }
        val vm = StudyViewModel(app, null)
        val first = showing(vm)
        assertEquals("c0", first.card.id)
        runBlocking { BumpStore.bumpNotes(app, listOf("n-w1"), "explorer") }
        awaitUi(vm, "the bump in the session") { it.counts.new + it.counts.secondaryNew == 1 }
        assertTrue(rateAndNext(vm, first.presentation).startsWith("w1-"))
    }

    /** 💬 Context mode on: a new listening card stays back while its conversation is written; off: straight in. */
    @Test
    fun aNewListeningCardWaitsForItsConversation() {
        val asked = java.util.concurrent.CopyOnWriteArrayList<String>()
        var ready = false
        val prefs = StudyPrefs.get(app)
        runBlocking {
            app.cache.put(ContextSceneStore.HEAD, ContextSceneStore.HEAD_KIND, ContextSceneStore.Head("v1", active = true), ContextSceneStore.Head.serializer())
            // Everything else done but one word: w1's listening card (bumped an hour ago, so not fresh) and the reviews.
            app.repo.dao.deleteCards(listOf("w1-h", "w1-m", "w2-h", "w2-m", "w2-a"))
        }
        val store = ContextSceneStore(
            app.cache, app.scope, { true },
            pull = { ContextScenesDto(true, if (ready) "v2" else "v1", if (ready) listOf(ContextScene("n-w1", "右侧", imageKey = "p.png")) else emptyList()) },
            ensure = { asked += it; it },
            media = object : ContextSceneStore.Media {
                override suspend fun isHere(scene: ContextScene) = true
                override suspend fun fetch(scene: ContextScene) = true
            },
        )
        ContextSceneStore.forTest(app, store)
        prefs.setContextMode(true)
        try {
            val vm = StudyViewModel(app, null)
            val first = showing(vm)
            runBlocking { BumpStore.bumpNotes(app, listOf("n-w1"), "explorer") }
            awaitUi(vm, "the bump in the session") { it.counts.new + it.counts.secondaryNew == 1 }
            // Held back from the moment it joined; the request itself goes out in the background.
            assertEquals(setOf("n-w1"), store.waiting().keys)
            awaitUi(vm, "the ask") { asked.isNotEmpty() }
            assertEquals(listOf("n-w1"), asked.toList())
            // 10 of the 12 reviews: past the 8 a fresh word waits, and it still isn't there.
            val shown = ArrayList<String>()
            var at = first.presentation
            repeat(10) { shown += rateAndNext(vm, at); at = showing(vm).presentation }
            assertTrue(shown.none { it.startsWith("w1-") }, "came without its conversation: $shown")
            ready = true
            runBlocking { store.sync() }
            assertEquals(emptyMap(), store.waiting())
            repeat(2) { shown += rateAndNext(vm, at); at = showing(vm).presentation }
            assertTrue(shown.takeLast(2).any { it.startsWith("w1-") }, "never came: $shown")
        } finally {
            prefs.setContextMode(false)
        }
    }
}
