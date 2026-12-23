package dev.jeromeswannack.chineselearning.lab.ui.readers

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.add.AddTab
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.Repository
import dev.jeromeswannack.chineselearning.lab.testing.awaitOnMain
import dev.jeromeswannack.chineselearning.lab.ui.add.AddViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A graded reader on a phone with no decks (a new account, or one that hasn't synced yet; docs/READERS.md "Known words
 * or the level's words"): ＋ Add → 📖 and `/readers/generate` ask for the story without a deck list — the server then
 * uses every learned word, or the level's — instead of sending an empty one or saying "Create a deck first".
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class NewAccountReaderTest {
    private lateinit var app: LabApp
    private val server = MockWebServer()
    private val asked = CopyOnWriteArrayList<JsonObject>()
    private val store = ViewModelStore()

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = "test-session"
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.path != "/api/readers/generate") return MockResponse().setResponseCode(404)
                asked += Json.parseToJsonElement(request.body.readUtf8()).jsonObject
                return MockResponse().setResponseCode(201).setHeader("Content-Type", "application/json")
                    .setBody("""{"id":"r1","title_chinese":"生成中...","status":"generating","vocabulary_used":[]}""")
            }
        }
        server.start()
        val old = app.repo
        app.repo = Repository(app, old.db, Api(server.url("").toString().removeSuffix("/")) { "test-session" }, app.prefs)
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as MutableStateFlow<Boolean>).value = true
    }

    @After fun tearDown() {
        store.clear()
        server.shutdown()
    }

    private inline fun <reified V : ViewModel> vm(crossinline make: () -> V): V = ViewModelProvider(store, object : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = make() as T
    })[V::class.java]

    private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.content

    @Test fun theAddTabAsksWithoutADeckList() {
        val vm = vm { AddViewModel(app) }
        vm.openSheet(AddTab.READER)
        vm.sheetLevel("elementary")
        vm.create("words for my first day at work", spoken = false) {}
        val result = awaitOnMain(describe = { "ui=${vm.ui.value}" }) { vm.ui.value.results.firstOrNull() }
        assertEquals("/readers/r1", result.path)
        assertNull(vm.ui.value.sheet)
        assertEquals("words for my first day at work", asked.single().text("topic"))
        assertEquals("elementary", asked.single().text("difficulty"))
        assertFalse("deck_ids" in asked.single())
    }

    @Test fun generateAStoryWithNoDecks() {
        val vm = vm { GenerateReaderViewModel(app) }
        awaitOnMain(describe = { "ui=${vm.ui.value}" }) { vm.ui.value.takeIf { it.noDecks } }
        assertTrue(vm.ui.value.canGenerate)
        var started = false
        vm.generate { started = true }
        awaitOnMain(describe = { "ui=${vm.ui.value}" }) { started.takeIf { it } }
        assertFalse("deck_ids" in asked.single())
        assertEquals("beginner", asked.single().text("difficulty"))
    }

    @Test fun noDeckPickedIsEveryDeckAndDueWordsNeedDueWords() {
        val decks = listOf(DeckChoice("d1", "HSK 2", null))
        assertTrue(GenerateUi(decks = decks).canGenerate)
        assertFalse(GenerateUi(decks = decks).noDecks)
        assertFalse(GenerateUi().noDecks, "still reading the decks")
        assertFalse(GenerateUi(decks = decks, source = "due_cards", dueWords = 0).canGenerate)
        assertTrue(GenerateUi(decks = decks, source = "due_cards", dueWords = 3).canGenerate)
        assertFalse(GenerateUi(decks = decks, online = false).canGenerate)
    }
}
