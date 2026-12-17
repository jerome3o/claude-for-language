package dev.jeromeswannack.chineselearning.lab.ui.decks

import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.BumpPicker
import dev.jeromeswannack.chineselearning.lab.core.QueueCounts
import dev.jeromeswannack.chineselearning.lab.core.SiblingStatus
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.data.SyncStatus
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.add.AddActions
import dev.jeromeswannack.chineselearning.lab.ui.add.AddMethod
import dev.jeromeswannack.chineselearning.lab.ui.add.AddScreen
import dev.jeromeswannack.chineselearning.lab.ui.add.AddTags
import dev.jeromeswannack.chineselearning.lab.ui.add.AddUi
import dev.jeromeswannack.chineselearning.lab.ui.add.PhraseHave
import dev.jeromeswannack.chineselearning.lab.ui.add.PhraseUi
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BUMP_PICKER_SAVE_TAG
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpPickerFooter
import dev.jeromeswannack.chineselearning.lab.ui.bumps.bumpPickerRowTag
import dev.jeromeswannack.chineselearning.lab.ui.cards.CARD_ACTIONS_EDIT_TAG
import dev.jeromeswannack.chineselearning.lab.ui.cards.CARD_ACTIONS_EXPLORE_TAG
import dev.jeromeswannack.chineselearning.lab.ui.cards.CARD_ACTIONS_UP_NEXT_TAG
import dev.jeromeswannack.chineselearning.lab.ui.cards.CardActionsBody
import dev.jeromeswannack.chineselearning.lab.ui.cards.CardActionsSheet
import dev.jeromeswannack.chineselearning.lab.ui.cards.CardActionsUi
import dev.jeromeswannack.chineselearning.lab.ui.home.DeckSummary
import dev.jeromeswannack.chineselearning.lab.ui.home.HOME_FIND_BAR_TAG
import dev.jeromeswannack.chineselearning.lab.ui.home.HOME_FIND_ICON_TAG
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeActions
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeScreen
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf

/**
 * 🔍 Find a card (docs/STUDY_SESSION.md "Find a card"). Jerome: "I remembered that I have this card, 走一步看一步, and I
 * search for it … it immediately asks me to edit it." Home's bar / 🔍 → the search, best match first, ⚡ Today on bumped
 * rows → a row opens the card actions sheet (never the editor; its ✏️ still edits) → the sheet's ⚡ rows + ✏️ / 🔍 / ↑.
 * And ＋ Add's whole phrase: "You already have this card" / "Add it as one card".
 */
class FindCardTest : LabScreenshotTest() {
    private lateinit var f: DecksFixture

    @Before fun setUp() = runBlocking {
        DeviceWords.setForTests(Segmenter.shipped)
        f = DecksFixture()
        f.seed()
        val dao = f.db.dao()
        dao.upsertNotes(
            listOf(
                DecksFixture.note("n-back", "d1", "往后走", "wǎng hòu zǒu", "to walk backwards", "请往后走一步。"),
                DecksFixture.note("n-zou", "d1", "走一步看一步", "zǒu yí bù kàn yí bù", "to take it one step at a time"),
            ),
        )
        dao.upsertCards(
            listOf("n-back", "n-zou").flatMap { n ->
                listOf("hanzi_to_meaning", "meaning_to_hanzi", "audio_to_hanzi").map { t -> dev.jeromeswannack.chineselearning.lab.data.CardEntity("$n-$t", n, "d1", t) }
            },
        )
    }

    @After fun tearDown() {
        DeviceWords.setForTests(null)
        f.close()
    }

    private fun await(what: String, timeoutMs: Long = 5_000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (!cond()) {
            shadowOf(Looper.getMainLooper()).idle()
            if (System.currentTimeMillis() > end) fail("timed out waiting for $what")
            Thread.sleep(10)
        }
    }

    private fun env(bumped: Set<String> = emptySet()) = DecksEnv(
        f.db.dao(), f.api, f.writes, f.cache, f.online, f.version,
        bumps = DeckBumps(bump = { _, _ -> "" }, clear = { _, _ -> }, openNoteIds = { bumped }),
    )

    // ---------------- the search ----------------

    @Test fun theCardHeMeansComesFirstAndBumpedRowsSaySo() {
        val vm = FindCardViewModel(env(bumped = setOf("n-zou")))
        vm.setQuery("走一步", debounce = false)
        await("results") { vm.ui.value.search?.results?.size == 2 }
        val rows = vm.ui.value.search!!.results
        assertEquals(listOf("走一步看一步", "往后走"), rows.map { it.hanzi })
        assertTrue(rows[0].bumped)
        assertEquals(false, rows[1].bumped)
        // Pinyin without tones or spaces.
        vm.setQuery("zouyibu", debounce = false)
        await("pinyin") { vm.ui.value.search?.query == "zouyibu" }
        assertEquals(listOf("走一步看一步"), vm.ui.value.search!!.results.map { it.hanzi })
        // Nothing typed: not searching (the empty state).
        vm.setQuery("")
        assertNull(vm.ui.value.search)
        assertEquals(0, f.server.requestCount)
    }

    @Test fun theDecksSearchRanksTheSameWay() {
        val vm = DecksViewModel(env())
        await("decks") { vm.ui.value.loaded }
        vm.setQuery("走", debounce = false)
        await("results") { vm.ui.value.search?.results?.isNotEmpty() == true }
        assertEquals(listOf("走一步看一步", "往后走"), vm.ui.value.search!!.results.map { it.hanzi })
    }

    // ---------------- taps ----------------

    private val results = SearchUi(
        "走一步", 2,
        listOf(
            SearchRowUi("n-zou", "d1", "第十二课 · 走路", "走一步看一步", "zǒu yí bù kàn yí bù", "to take it one step at a time", null, emptyMap(), 0, bumped = true),
            SearchRowUi("n-back", "d1", "第十二课 · 走路", "往后走", "wǎng hòu zǒu", "to walk backwards", "请往后走一步。", mapOf("hanzi_to_meaning" to listOf(2, 2, 0), "meaning_to_hanzi" to listOf(3)), 34),
        ),
        localNotes = 412,
    )

    @Test fun aRowOpensTheSheetNotTheEditorAndItsPencilEdits() {
        var sheet: String? = null
        var edit: String? = null
        compose.setContent { LabTheme { FindCardScreen(FindCardUi("走一步", results), FindCardActions(onCardActions = { sheet = it }, onEdit = { edit = it }), autoFocus = false) } }
        compose.onAllNodesWithTag(SEARCH_ROW_TAG).assertCountEquals(2)
        compose.onAllNodesWithTag(SEARCH_ROW_TODAY_TAG, useUnmergedTree = true).assertCountEquals(1)
        // A tap on the card (its hanzi, top-left), not on the deck chip or ✏️.
        compose.onAllNodesWithTag(SEARCH_ROW_TAG)[0].performTouchInput { click(androidx.compose.ui.geometry.Offset(60f, 40f)) }
        compose.waitForIdle()
        assertEquals("n-zou", sheet)
        assertNull(edit)
        compose.onAllNodesWithTag(SEARCH_ROW_EDIT_TAG)[1].performClick()
        assertEquals("n-back", edit)
    }

    @Test fun homeOpensFindACardFromTheBarAndTheIcon() {
        val from = mutableListOf<String>()
        compose.setContent { LabTheme { HomeScreen(homeUi, SyncStatus(lastSyncAt = System.currentTimeMillis() - 60_000), true, HomeActions(onFindCard = { from += it })) } }
        compose.onNodeWithTag(HOME_FIND_ICON_TAG).performClick()
        compose.onNodeWithTag(HOME_FIND_BAR_TAG).performClick()
        assertEquals(listOf("home_icon", "home_bar"), from)
    }

    // ---------------- the sheet ----------------

    private val cutoff = 1_797_220_799_999L // 2026-12-18 03:59:59.999 UTC
    private val today = "2026-12-17"
    private val newCards = listOf(
        SiblingStatus.Card("c-h", "hanzi_to_meaning", 0, null),
        SiblingStatus.Card("c-m", "meaning_to_hanzi", 0, null),
        SiblingStatus.Card("c-a", "audio_to_hanzi", 0, null),
    )

    private fun sheetUi(inToday: List<String>? = null, place: Int? = null, canUpNext: Boolean = true) = CardActionsUi(
        "n-zou", "走一步看一步", "zǒu yí bù kàn yí bù", "to take it one step at a time", "第十二课 · 走路",
        BumpStore.PickerState(BumpPicker.rows(newCards, inToday, listOf("audio_to_hanzi"), cutoff, today), inToday, "走一步看一步", 1),
        place, canUpNext,
    )

    @Test fun theSheetChoosesTheCardAndOffersEditExploreUpNext() {
        val s = sheetUi()
        var saved: List<String>? = null
        val taps = mutableListOf<String>()
        compose.setContent {
            LabTheme {
                var picked by remember { mutableStateOf(s.picker!!.rows.filter { it.checked }.map { it.cardType }) }
                Column {
                    CardActionsBody(s, picked, busy = false, onToggle = { t -> picked = if (t in picked) picked - t else picked + t }, onEdit = { taps += "edit" }, onExplore = { taps += "explore" }, onUpNext = { taps += "up_next" })
                    Row { BumpPickerFooter(s.picker, picked, busy = false, onDismiss = {}, onSave = { saved = picked }) }
                }
            }
        }
        compose.onNodeWithText("⚡ Study it today").assertExists()
        compose.onNodeWithTag(bumpPickerRowTag("audio_to_hanzi")).performClick() // untick the tap's listening card
        compose.onNodeWithTag(bumpPickerRowTag("meaning_to_hanzi")).performClick()
        compose.onNodeWithText("⚡ Study English → 中文 today").assertExists()
        compose.onNodeWithTag(BUMP_PICKER_SAVE_TAG).performClick()
        assertEquals(listOf("meaning_to_hanzi"), saved)
        compose.onNodeWithTag(CARD_ACTIONS_EDIT_TAG).performClick()
        compose.onNodeWithTag(CARD_ACTIONS_EXPLORE_TAG).performClick()
        compose.onNodeWithTag(CARD_ACTIONS_UP_NEXT_TAG).performClick()
        assertEquals(listOf("edit", "explore", "up_next"), taps)
    }

    @Test fun upNextOnlyWhileTheWordHasANewCard() {
        compose.setContent { LabTheme { CardActionsBody(sheetUi(canUpNext = false), emptyList(), false, {}, {}, {}, {}) } }
        compose.onAllNodesWithTag(CARD_ACTIONS_UP_NEXT_TAG).assertCountEquals(0)
    }

    // ---------------- ＋ Add's whole phrase ----------------

    private val have = PhraseUi("走一步看一步", checking = false, have = PhraseHave("n-zou", "走一步看一步", "zǒu yí bù kàn yí bù", "to take it one step at a time", "第十二课 · 走路", 1))
    private val whole = PhraseUi("三天打鱼两天晒网", checking = false)

    @Test fun thePhraseRowOpensHisCardOrTheWholePhrase() {
        var opened: String? = null
        var lookedUp: String? = null
        var ui by mutableStateOf(AddUi(method = AddMethod.TYPE, typedLine = "走一步看一步", phrase = have))
        compose.setContent { LabTheme { AddScreen(ui, AddActions(onPhraseHave = { opened = it }, onPhraseWhole = { lookedUp = it }), voicePreview = VoiceDictationUi(mode = "type")) } }
        compose.onNodeWithText("📚 You already have this card").assertExists()
        compose.onNodeWithTag(AddTags.PHRASE_HAVE).performClick()
        assertEquals("n-zou", opened)
        ui = AddUi(method = AddMethod.TYPE, typedLine = "三天打鱼两天晒网。", phrase = whole)
        compose.waitForIdle()
        compose.onNodeWithTag(AddTags.PHRASE_WHOLE).performClick()
        assertEquals("三天打鱼两天晒网", lookedUp)
        // Still checking the phone's cards: no row yet (never "Add" for a card he has).
        ui = AddUi(method = AddMethod.TYPE, typedLine = "走一步看一步", phrase = PhraseUi("走一步看一步"))
        compose.waitForIdle()
        compose.onAllNodesWithTag(AddTags.PHRASE_WHOLE).assertCountEquals(0)
        compose.onAllNodesWithTag(AddTags.PHRASE_HAVE).assertCountEquals(0)
    }

    // ---------------- screenshots ----------------

    private val homeUi = HomeUi(
        loaded = true, userName = "Jerome", due = QueueCounts(0, 0, 0, 6), reviewedToday = 31, bumped = 0,
        decks = listOf(
            DeckSummary("d1", "第十二课 · 走路", 18, QueueCounts(0, 0, 0, 4)),
            DeckSummary("d2", "HSK 3", 300, QueueCounts(0, 0, 0, 2)),
        ),
    )

    @OptIn(ExperimentalRoborazziApi::class)
    private fun shootSheet(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    @Test fun shotHome() = shootInShell("find-card-01-home", TabId.STUDY) {
        HomeScreen(homeUi, SyncStatus(lastSyncAt = System.currentTimeMillis() - 60_000), true, HomeActions())
    }

    @Test fun shotEmpty() = shootInShell("find-card-02-empty", TabId.STUDY) { FindCardScreen(FindCardUi(), FindCardActions(), autoFocus = false) }

    @Test fun shotResults() = shootInShell("find-card-03-results", TabId.STUDY) { FindCardScreen(FindCardUi("走一步", results), FindCardActions(), autoFocus = false) }

    @Test fun shotSheet() = shootSheet("find-card-04-sheet") {
        Box(Modifier.fillMaxSize().background(Lab.colors.background)) { FindCardScreen(FindCardUi("走一步", results), FindCardActions(), autoFocus = false) }
        CardActionsSheet(sheetUi(), listOf("meaning_to_hanzi"), false, {}, {}, {}, {}, {}, {})
    }

    @Test fun shotSheetInToday() = shootSheet("find-card-05-sheet-in-today") {
        Box(Modifier.fillMaxSize().background(Lab.colors.background)) { FindCardScreen(FindCardUi("走一步", results), FindCardActions(), autoFocus = false) }
        CardActionsSheet(sheetUi(inToday = listOf("meaning_to_hanzi"), place = 2), listOf("meaning_to_hanzi", "hanzi_to_meaning"), false, {}, {}, {}, {}, {}, {})
    }

    @Test fun shotSheetDark() = shootSheet("find-card-06-sheet-dark", dark = true) {
        Box(Modifier.fillMaxSize().background(Lab.colors.background)) { FindCardScreen(FindCardUi("走一步", results), FindCardActions(), autoFocus = false) }
        CardActionsSheet(sheetUi(), listOf("meaning_to_hanzi"), false, {}, {}, {}, {}, {}, {})
    }

    @Test fun shotAddHave() = shootInShell("find-card-07-add-have", TabId.ADD) {
        AddScreen(AddUi(method = AddMethod.TYPE, typedLine = "走一步看一步", phrase = have), AddActions(), voicePreview = VoiceDictationUi(mode = "type"))
    }

    @Test fun shotAddWhole() = shootInShell("find-card-08-add-whole", TabId.ADD) {
        AddScreen(AddUi(method = AddMethod.TYPE, typedLine = "三天打鱼两天晒网。", phrase = whole), AddActions(), voicePreview = VoiceDictationUi(mode = "type"))
    }
}
