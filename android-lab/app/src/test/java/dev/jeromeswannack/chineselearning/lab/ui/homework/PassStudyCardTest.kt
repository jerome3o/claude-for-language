package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.assertIsNotEnabled
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BUMP_PICKER_TAG
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BUMP_PICKER_SAVE_TAG
import dev.jeromeswannack.chineselearning.lab.ui.bumps.bumpPickerRowTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment
import dev.jeromeswannack.chineselearning.lab.core.HomeworkEvent
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkKeys
import dev.jeromeswannack.chineselearning.lab.data.study.StudyDayStore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BUMP_TOGGLE_TAG
import dev.jeromeswannack.chineselearning.lab.ui.study.CardStartState
import dev.jeromeswannack.chineselearning.lab.ui.study.PASS_UNDO_TAG
import dev.jeromeswannack.chineselearning.lab.ui.study.PassSpec
import dev.jeromeswannack.chineselearning.lab.ui.study.RecordAgainAutoplayTest
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyActions
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyPhase
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyScreen
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyViewModel
import dev.jeromeswannack.chineselearning.lab.ui.study.TakeUi
import dev.jeromeswannack.chineselearning.lab.ui.study.TranscriptionUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.ZoneId

/**
 * The homework pass on the STUDY CARD (web: HomeworkPassPage → StudyCard `pass`, e2e
 * homework-pass-voice.spec.ts): each word is its read card — Show answer / 🎤 Record, the back —
 * with Not yet / Got it where the ratings are. Nothing is a review event; the take is never kept
 * for upload; a "Not yet" word comes back as a fresh card; a matching "You said" suggests Got it;
 * ⚡ Study it today toggles the word in today's pocket (source homework_pass).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = LabScreenshotTest.PHONE, application = LabApp::class)
class PassStudyCardTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var app: LabApp

    @Before
    fun setUp() = runBlocking {
        app = ApplicationProvider.getApplicationContext()
        // The plain pass (Hard mode in the pass is its own test, PassHardModeTest).
        dev.jeromeswannack.chineselearning.lab.ui.study.StudyPrefs.get(app).setPassHardMode("off")
        app.prefs.sessionToken = null
        app.prefs.budget = StudyBudget(3, 6)
        StudyDayStore.forTest(app, ZoneId.systemDefault())
        val dao = app.repo.dao
        // A one-off-only homework copy (caps 0 + 0).
        dao.upsertDecks(listOf(DeckEntity("d1", "餐厅点菜", null, 0, 0, 1, "2026-09-30T00:00:00.000Z")))
        dao.upsertNotes(
            listOf(
                NoteEntity("n1", "d1", "服务员", "fúwùyuán", "waiter; waitress", null, null, null, null, null, null, null, null, null),
                NoteEntity("n2", "d1", "点菜", "diǎn cài", "to order food", null, null, null, null, null, null, null, null, null),
                NoteEntity("n3", "d1", "菜单", "càidān", "menu", null, null, null, null, null, null, null, null, null),
            ),
        )
        // n1's typing card is first in the table: the pass still deals its read card. n3 has no cards on the phone.
        dao.insertCardsIfMissing(
            listOf(
                CardEntity("c1m", "n1", "d1", "meaning_to_hanzi"), CardEntity("c1h", "n1", "d1", "hanzi_to_meaning"),
                CardEntity("c2h", "n2", "d1", "hanzi_to_meaning"),
            ),
        )
        app.cache.put(HomeworkKeys.ASSIGNMENTS, HomeworkKeys.KIND, listOf(HomeworkAssignment(id = "a1", kind = "deck", target_id = "d1", title = "餐厅点菜", mode = "one_off", due_date = "2026-10-12", item_ids = listOf("n1", "n2"), item_count = 2)))
        app.cache.put(HomeworkKeys.EVENTS, HomeworkKeys.KIND, emptyList<HomeworkEvent>())
    }

    private fun settle(what: String, state: () -> Any? = { null }, done: () -> Boolean) {
        val hangGuard = System.nanoTime() + 120_000_000_000L
        while (true) {
            compose.waitForIdle()
            shadowOf(android.os.Looper.getMainLooper()).idle()
            if (done()) return
            check(System.nanoTime() < hangGuard) { "Still waiting for $what after 2 minutes; ui = ${state()}" }
            Thread.sleep(5)
        }
    }

    private fun showAnswer() {
        // Right after an undo the pass can hand the study card the same word once more (the undo's
        // writes land one after the other), which starts it again on the question: a Show answer
        // tapped in between is lost. Tap again until the answer side is up.
        val hangGuard = System.nanoTime() + 120_000_000_000L
        while (true) {
            settle("the card's Show answer") { compose.onAllNodesWithText("Show answer").fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("Show answer").performClick()
            val retryAt = System.nanoTime() + 5_000_000_000L
            while (System.nanoTime() < retryAt) {
                compose.waitForIdle()
                shadowOf(android.os.Looper.getMainLooper()).idle()
                if (compose.onAllNodesWithTag("hw-gotit").fetchSemanticsNodes().isNotEmpty()) return
                Thread.sleep(5)
            }
            check(System.nanoTime() < hangGuard) { "Still waiting for the answer side after 2 minutes" }
        }
    }

    private fun events() = runBlocking { app.cache.get<List<HomeworkEvent>>(HomeworkKeys.EVENTS).orEmpty() }

    /**
     * Jerome (Oct 2026): every character of his tutor's homework sentence shimmered. The pass is not
     * the flashcard session — no new-character shimmer at all, whatever the seen set (here nothing
     * is reviewed, which used to make every character "new"), also on a card dealt before anything loaded.
     */
    @Test
    fun thePassNeverShimmersNewCharacters() {
        val vm = StudyViewModel(app, null, pass = PassSpec("a1"))
        vm.showPassCard("n1", 0)
        settle("n1's card", { vm.ui.value }) { (vm.ui.value.phase as? StudyPhase.Showing)?.view?.card?.id == "c1h" }
        assertEquals(emptyList<String>(), (vm.ui.value.phase as StudyPhase.Showing).view.newChars)
        vm.showPassCard("n3", 0)
        settle("n3's card", { vm.ui.value }) { (vm.ui.value.phase as? StudyPhase.Showing)?.view?.card?.id == "pass:n3" }
        assertEquals(emptyList<String>(), (vm.ui.value.phase as StudyPhase.Showing).view.newChars)
    }

    /** The card engine in pass mode: the read card, the take let go, never a review. */
    @Test
    fun theStudyViewModelDealsTheReadCardAndNeverReviewsOrKeepsTheTake() {
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as MutableStateFlow<Boolean>).value = true
        var rec: RecordAgainAutoplayTest.FakeRecorder? = null
        val vm = StudyViewModel(app, null, pass = PassSpec("a1"), newRecorder = { scope -> RecordAgainAutoplayTest.FakeRecorder(app, scope).also { rec = it } })
        vm.showPassCard("n1", 0)
        settle("n1's card", { vm.ui.value }) { (vm.ui.value.phase as? StudyPhase.Showing)?.view?.card?.id == "c1h" }

        vm.startRecording()
        shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(700))
        vm.stopRecording(false)
        settle("the take") { vm.ui.value.extras.take.hasTake }
        vm.onRevealed(null)
        // Rating is not how a pass word is answered: nothing happens.
        vm.rate(2, 1_000, null)
        vm.passAnswered(true)
        settle("the take let go") { rec?.recording == false }
        runBlocking {
            assertEquals(0, app.repo.dao.allEvents().size)
            assertFalse("no recording queued for upload", app.outbox.all().any { it.kind == "recording" })
        }

        // The next word, then a word whose cards aren't on the phone: a NEW read card for it, nothing written.
        vm.showPassCard("n2", 0)
        settle("n2's card", { vm.ui.value }) { (vm.ui.value.phase as? StudyPhase.Showing)?.view?.card?.id == "c2h" }
        vm.showPassCard("n3", 0)
        settle("n3's card", { vm.ui.value }) { (vm.ui.value.phase as? StudyPhase.Showing)?.view?.card?.id == "pass:n3" }
        assertEquals("hanzi_to_meaning", (vm.ui.value.phase as StudyPhase.Showing).view.card.cardType)
        assertFalse(vm.ui.value.showExplainer)
        runBlocking { assertTrue(app.repo.dao.cardsOfNotes(listOf("n3")).isEmpty()) }
    }

    /** The whole pass on the study card: Not yet brings the word back fresh, Got it twice ends it — homework events only. */
    @Test
    fun notYetBringsTheWordBackAndGotItEndsThePassWithoutAReview() {
        val vm = HomeworkPassViewModel(app, "a1")
        compose.setContent { LabTheme { HomeworkPassContent(app, vm, PassActions()) } }
        showAnswer()
        // The pass's choices, never the ratings; the pass's header, no queue counts.
        compose.onNodeWithText("Again").assertDoesNotExist()
        compose.onNodeWithText("Good").assertDoesNotExist()
        compose.onNodeWithText("0/2").assertExists()
        compose.onNodeWithText("服务员", useUnmergedTree = true).assertExists()

        compose.onNodeWithTag("hw-notyet").performClick()
        settle("the second word", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.note?.id == "n2" }
        showAnswer()
        compose.onNodeWithTag("hw-gotit").performClick()
        settle("the first word again", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.let { it.note?.id == "n1" && it.attempt == 1 } == true }
        // A fresh card: the question side again.
        showAnswer()
        compose.onNodeWithTag("hw-gotit").performClick()
        settle("the finish", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.progress?.complete == true }
        settle("the done screen") { compose.onAllNodesWithTag("hw-pass-done").fetchSemanticsNodes().isNotEmpty() }

        assertEquals(listOf("wrong", "right", "right"), events().map { it.result })
        runBlocking { assertEquals(0, app.repo.dao.allEvents().size) }
    }

    /**
     * ↺ (docs/HOMEWORK.md §3b, e2e homework.spec.ts): the top bar's undo takes back the last Not yet /
     * Got it with an `undo` event — that word is dealt again as a fresh card — and "↺ Undo last
     * answer" on the finish reopens a pass (also one the sync already marked done). Never a review.
     */
    @Test
    fun undoTakesBackTheLastAnswerAndReopensTheFinish() {
        val vm = HomeworkPassViewModel(app, "a1")
        // As HomeworkNav wires it.
        compose.setContent { LabTheme { HomeworkPassContent(app, vm, PassActions(onUndo = vm::undo)) } }
        settle("the first card") { compose.onAllNodesWithText("Show answer").fetchSemanticsNodes().isNotEmpty() }
        assertFalse((vm.ui.value as PassUi.Deck).canUndo)
        showAnswer()
        compose.onNodeWithTag("hw-notyet").performClick()
        settle("the second word", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.let { it.note?.id == "n2" && it.canUndo } == true }

        compose.onNodeWithTag(PASS_UNDO_TAG).performClick()
        settle("the first word back", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.let { it.note?.id == "n1" && it.progress.retrying == 0 && !it.canUndo } == true }
        assertEquals(listOf("wrong", "undo"), events().map { it.result })
        assertEquals(events()[0].id, events()[1].undoes)

        showAnswer()
        compose.onNodeWithTag("hw-gotit").performClick()
        settle("the second word", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.note?.id == "n2" }
        showAnswer()
        compose.onNodeWithTag("hw-gotit").performClick()
        settle("the done screen") { compose.onAllNodesWithTag("hw-pass-done").fetchSemanticsNodes().isNotEmpty() }
        // The sync has the pass done by now.
        runBlocking {
            val list = app.cache.get<List<HomeworkAssignment>>(HomeworkKeys.ASSIGNMENTS).orEmpty()
            app.cache.put(HomeworkKeys.ASSIGNMENTS, HomeworkKeys.KIND, list.map { it.copy(status = "done", completed_at = "2026-10-13T10:00:00.000Z") })
        }

        compose.onNodeWithTag("hw-pass-undo").performScrollTo().performClick()
        settle("the last word back", { vm.ui.value }) { (vm.ui.value as? PassUi.Deck)?.let { it.note?.id == "n2" && !it.progress.complete && it.progress.done == 1 } == true }
        // The pass reopens in the cache right after the undo event is written (the screen can follow the
        // event a moment before): wait for it rather than racing it.
        settle("the pass open again") { runBlocking { app.cache.get<List<HomeworkAssignment>>(HomeworkKeys.ASSIGNMENTS).orEmpty().single().status == "active" } }
        val a = runBlocking { app.cache.get<List<HomeworkAssignment>>(HomeworkKeys.ASSIGNMENTS).orEmpty().single() }
        assertEquals("active", a.status)
        assertEquals(null, a.completed_at)
        assertEquals(listOf("wrong", "undo", "right", "right", "undo"), events().map { it.result })
        assertTrue(runBlocking { app.outbox.all() }.count { it.path == "/api/me/homework/events" } >= 5)
        runBlocking { assertEquals(0, app.repo.dao.allEvents().size) }
    }

    /**
     * ⚡ on the answer side (core PassBump): a word with no audio bumps ONE card (its lead card, not
     * the whole note), opts the one-off copy's word into long-term review, and a second tap takes
     * both back; the queue follows.
     */
    @Test
    fun theBumpToggleBumpsAndClears() {
        val vm = HomeworkPassViewModel(app, "a1")
        compose.setContent { LabTheme { HomeworkPassContent(app, vm, PassActions()) } }
        showAnswer()
        compose.onNodeWithTag(BUMP_TOGGLE_TAG).performScrollTo().assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, androidx.compose.ui.state.ToggleableState.Off))
        compose.onNodeWithText("⚡ Study it today · 1 card").assertExists()

        compose.onNodeWithTag(BUMP_TOGGLE_TAG).performClick()
        settle("the bump", { vm.ui.value }) { runBlocking { BumpStore.active(app.repo.dao).any { it.noteId == "n1" } } && (vm.ui.value as? PassUi.Deck)?.bumped == true }
        val row = runBlocking { BumpStore.active(app.repo.dao).single { it.noteId == "n1" } }
        assertEquals("homework_pass", row.source)
        assertEquals(listOf("hanzi_to_meaning"), BumpStore.parseCardTypes(row.cardTypes))
        settle("the label", { vm.ui.value }) { compose.onAllNodesWithText("⚡ 中文 → meaning today ✓").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag(dev.jeromeswannack.chineselearning.lab.ui.study.PASS_BUMP_HINT_TAG).assertExists()
        assertTrue(runBlocking { app.outbox.all() }.any { it.method == "POST" && it.path == "/api/me/bumps" })
        // The one-off copy's word is first in today's study now — ONE card, outside the pools, past the caps —
        settle("the long-term opt-in", { vm.ui.value }) { runBlocking { app.repo.dao.notes(listOf("n1")).single().longTerm } == 1 }
        val queue = todaysQueue()
        assertEquals(listOf("c1h"), queue.bumped.map { it.id })
        assertEquals(listOf("c1h"), queue.dueCards.map { it.id }.filter { it.startsWith("c1") })

        compose.onNodeWithTag(BUMP_TOGGLE_TAG).performClick()
        settle("the clear", { vm.ui.value }) { runBlocking { BumpStore.active(app.repo.dao).none { it.noteId == "n1" } } && (vm.ui.value as? PassUi.Deck)?.bumped == false }
        compose.onNodeWithText("⚡ Study it today · 1 card").assertExists()
        assertTrue(runBlocking { app.outbox.all() }.any { it.method == "DELETE" && it.path == "/api/me/bumps/n1" })
        // …and the long-term choice ⚡ made is put back.
        settle("the long-term restore", { vm.ui.value }) { runBlocking { app.repo.dao.notes(listOf("n1")).single().longTerm } == null }
        runBlocking { assertEquals(0, app.repo.dao.allEvents().size) }
    }

    /** A word with audio and a listening card: ⚡ bumps ONLY the listening card; its siblings wait. */
    @Test
    fun theBumpIsTheListeningCardOnly() {
        runBlocking {
            val dao = app.repo.dao
            dao.upsertNotes(listOf(NoteEntity("n1", "d1", "服务员", "fúwùyuán", "waiter; waitress", "generated/n1.mp3", null, null, null, null, null, null, null, null)))
            dao.insertCardsIfMissing(listOf(CardEntity("c1a", "n1", "d1", "audio_to_hanzi")))
        }
        val vm = HomeworkPassViewModel(app, "a1")
        compose.setContent { LabTheme { HomeworkPassContent(app, vm, PassActions()) } }
        showAnswer()
        settle("the listening label", { vm.ui.value }) { compose.onAllNodesWithText("⚡ Study it today · listening card").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag(BUMP_TOGGLE_TAG).performScrollTo().performClick()
        settle("the bump", { vm.ui.value }) { runBlocking { BumpStore.active(app.repo.dao).any { it.noteId == "n1" } } && (vm.ui.value as? PassUi.Deck)?.bumped == true }
        val row = runBlocking { BumpStore.active(app.repo.dao).single { it.noteId == "n1" } }
        assertEquals(listOf("audio_to_hanzi"), BumpStore.parseCardTypes(row.cardTypes))
        settle("the label", { vm.ui.value }) { compose.onAllNodesWithText("⚡ Listening card today ✓").fetchSemanticsNodes().isNotEmpty() }
        settle("the long-term opt-in", { vm.ui.value }) { runBlocking { app.repo.dao.notes(listOf("n1")).single().longTerm } == 1 }
        // Today gains exactly ONE card of the word: the listening card. Its reading / meaning cards wait.
        val queue = todaysQueue()
        assertEquals(listOf("c1a"), queue.bumped.map { it.id })
        assertEquals(listOf("c1a"), queue.dueCards.map { it.id }.filter { it.startsWith("c1") })
    }

    /**
     * "Hold ⚡ to choose the card" (core BumpPicker; Jerome on 哪有哪有: "I want the English → Hanzi card, not the
     * listening card"): a LONG PRESS on the toggle opens the picker — the tap's choice ticked, a missing listening
     * card disabled —, English → 中文 only is saved as a card-level bump that REPLACES (sent with replace), the label
     * says so, and that card is the one in today's queue.
     */
    @Test
    fun aLongPressChoosesTheCard() {
        val vm = HomeworkPassViewModel(app, "a1")
        compose.setContent { LabTheme { HomeworkPassContent(app, vm, PassActions()) } }
        showAnswer()
        compose.onNodeWithTag(BUMP_TOGGLE_TAG).performScrollTo().performTouchInput { longClick() }
        settle("the picker") { compose.onAllNodesWithTag(BUMP_PICKER_TAG).fetchSemanticsNodes().isNotEmpty() && compose.onAllNodesWithTag(bumpPickerRowTag("meaning_to_hanzi")).fetchSemanticsNodes().isNotEmpty() }
        // Nothing toggled by the long press itself.
        runBlocking { assertTrue(BumpStore.active(app.repo.dao).none { it.noteId == "n1" }) }
        compose.onNodeWithTag(bumpPickerRowTag("hanzi_to_meaning")).assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, androidx.compose.ui.state.ToggleableState.On))
        compose.onNodeWithTag(bumpPickerRowTag("audio_to_hanzi")).assertIsNotEnabled()
        compose.onNodeWithText("No listening card (no audio)").assertExists()
        // (A click inside the sheet's dialog window doesn't reach it under Robolectric — BumpPickerTest drives the
        // sheet's content on its own.) Save what he would pick: English → 中文 only.
        runBlocking { BumpStore.applyPicker(app, listOf("n1"), listOf("meaning_to_hanzi"), "homework_pass", "long_press") }
        settle("the pick", { vm.ui.value }) { runBlocking { BumpStore.active(app.repo.dao).any { it.noteId == "n1" } } && (vm.ui.value as? PassUi.Deck)?.bumped == true }
        val row = runBlocking { BumpStore.active(app.repo.dao).single { it.noteId == "n1" } }
        assertEquals(listOf("meaning_to_hanzi"), BumpStore.parseCardTypes(row.cardTypes))
        assertTrue(runBlocking { app.outbox.all() }.any { it.method == "POST" && it.path == "/api/me/bumps" && it.bodyJson.orEmpty().contains("\"replace\":true") })
        settle("the label", { vm.ui.value }) { compose.onAllNodesWithText("⚡ English → 中文 today ✓").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(listOf("c1m"), todaysQueue().bumped.map { it.id })
        runBlocking { assertEquals(0, app.repo.dao.allEvents().size) }
    }

    private fun todaysQueue(): dev.jeromeswannack.chineselearning.lab.core.BuiltQueue = runBlocking {
        val dao = app.repo.dao
        val cards = dao.cards().map { it.toQueueCard() }
        val decks = dao.decks().map { dev.jeromeswannack.chineselearning.lab.core.QueueDeck(it.id, 0, it.createdAt, it.newCardsPerDay, it.secondaryCardsPerDay ?: 6) }
        dev.jeromeswannack.chineselearning.lab.core.StudyQueue.build(
            decks, cards, StudyBudget(3, 6), 0, emptyMap(),
            dev.jeromeswannack.chineselearning.lab.core.StudyQueue.cutoff(System.currentTimeMillis(), ZoneId.systemDefault(), dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour), null,
            longTerm = dao.noteLongTermRows().associate { it.id to it.longTerm }, bumps = BumpStore.queueBumps(dao),
        )
    }

    /** What the card saw suggests the answer: a matching take → Got it (ringed); nothing tried → nothing. He still chooses. */
    @Test
    fun aMatchingTakeSuggestsGotItAndTheChoiceIsHis() {
        val answers = mutableListOf<Triple<Boolean, String, String?>>()
        val take = mutableListOf(TakeUi(hasTake = true, transcription = TranscriptionUi.Done(PassStudyCardScreenshots.said)))
        compose.setContent {
            LabTheme {
                StudyScreen(
                    PassStudyCardScreenshots.ui(take.single()), playingKey = null,
                    actions = StudyActions(onPassAnswer = { r, a, s, _ -> answers += Triple(r, a, s) }),
                    cardStart = CardStartState(flipped = true), autoplay = false, pass = PassStudyCardScreenshots.pass(),
                )
            }
        }
        compose.onNodeWithText("✓ suggested").assertExists()
        compose.onNodeWithTag("hw-gotit").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Suggested"))
        // He disagrees: Not yet is his answer all the same.
        compose.onNodeWithTag("hw-notyet").performClick()
        compose.waitForIdle()
        assertEquals(listOf(Triple(false, "take", "right")), answers)
    }

    @Test
    fun nothingTriedSuggestsNothing() {
        val answers = mutableListOf<Triple<Boolean, String, String?>>()
        compose.setContent {
            LabTheme {
                StudyScreen(
                    PassStudyCardScreenshots.ui(), playingKey = null,
                    actions = StudyActions(onPassAnswer = { r, a, s, _ -> answers += Triple(r, a, s) }),
                    cardStart = CardStartState(flipped = true), autoplay = false, pass = PassStudyCardScreenshots.pass(),
                )
            }
        }
        compose.onNodeWithText("✓ suggested").assertDoesNotExist()
        compose.onNodeWithTag("hw-gotit").performClick()
        compose.waitForIdle()
        assertEquals(listOf(Triple(true, "none", null as String?)), answers)
    }
}
