package dev.jeromeswannack.chineselearning.lab.ui.coach

import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.Repository
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.awaitOnMain
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * ⚡ Quick check — a new sentence gets a new page (Jerome, Dec 2026: "it keeps the old hints and the old guesses from a
 * previous time … it should give me a new page if it's a new sentence"; docs/CHAT.md "⚡ Quick check (beta)", core
 * `CoachQuick.freshReason`). The real ViewModel over a stored chain (an earlier sentence, its hints and English meaning)
 * against a fake `/api/instant-feedback`: a sentence handed in from the Chats box shows on a fresh page — the old tries,
 * hints and meaning gone, on screen and on the phone; an edit typed in the box continues the chain, a clearly different
 * one starts fresh; New sentence wipes it by hand; a chain left over an hour opens on a fresh page.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = LabScreenshotTest.PHONE, application = LabApp::class)
class CoachQuickNewSentenceTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var app: LabApp
    private val server = MockWebServer()
    private val json = Json { ignoreUnknownKeys = true }
    private val asked = mutableListOf<String>()
    private var now = 1_800_000_000_000L

    private val off = InstantFeedback.route(InstantFeedback.Signals("yes", 0.95, 4, 2, "none", 0.85))
    private val oldChain = CoachQuick.Chain(
        attempts = listOf(CoachQuick.Attempt("我很期待要中国的爱好", off), CoachQuick.Attempt("我很期待学中国的爱好", off)),
        hints = listOf(
            CoachQuick.Hint(1, "Look at 期待 + 要.", 1),
            CoachQuick.Hint(2, "期待 takes a noun or a clause — no 要.", 2),
        ),
    )

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = "test-session"
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.path?.startsWith("/api/instant-feedback") != true) return MockResponse().setResponseCode(404)
                synchronized(asked) { asked += request.body.readUtf8() }
                // Not quite yet: unnatural, no issue fired.
                return MockResponse().setHeader("Content-Type", "application/json").setBody(
                    """{"result":{"route":"flagged","flags":[],"signals":{"meaning":"yes","p_meaning_yes":0.95,"understandable":4,"natural":2,"errors":"none","p_better":0.85}},"issues":{},"cached":false,"ms":12}""",
                )
            }
        }
        server.start()
        val old = app.repo
        app.repo = Repository(app, old.db, Api(server.url("").toString().removeSuffix("/")) { "test-session" }, app.prefs)
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as MutableStateFlow<Boolean>).value = true
    }

    @After fun tearDown() = server.shutdown()

    private fun store(chain: CoachQuick.Chain, meaning: String = "I'm looking forward to a Chinese hobby") {
        app.prefs.coachQuickChain = json.encodeToString(CoachQuick.Chain.serializer(), chain)
        app.prefs.coachQuickMeaning = meaning
    }

    private fun stored(): CoachQuick.Chain = json.decodeFromString(CoachQuick.Chain.serializer(), app.prefs.coachQuickChain!!)

    private fun open(vm: CoachQuickViewModel) {
        compose.setContent {
            val ui by vm.ui.collectAsState()
            LabTheme {
                CoachQuickScreen(ui, CoachQuickActions(onCheck = vm::check, onTryAgain = vm::tryAgain, onNewSentence = vm::newSentence, onNext = vm::next))
            }
        }
        compose.waitForIdle()
    }

    private fun awaitAttempts(vm: CoachQuickViewModel, n: Int, text: String) = awaitOnMain(describe = { "chain=${vm.ui.value.chain}" }) {
        vm.ui.value.takeIf { !it.reading && it.chain.attempts.size == n && it.chain.attempts.last().text == text }
    }

    @Test fun aSentenceFromTheChatsBoxOpensOnAFreshPage() {
        store(CoachQuick.touch(oldChain, now - 5 * 60_000))
        val vm = CoachQuickViewModel(app) { now }
        open(vm)
        // The stored page, as he left it five minutes ago.
        compose.onNodeWithTag(CoachQuickTags.hint(1)).assertExists()
        compose.onNodeWithTag(CoachQuickTags.EARLIER).assertExists()

        // The Chats box hands in a different sentence.
        vm.check("住在新西兰怎么感受？", spoken = false, handedIn = true)
        awaitAttempts(vm, 1, "住在新西兰怎么感受？")
        compose.waitForIdle()
        compose.onNodeWithTag(CoachQuickTags.SENTENCE).assertTextEquals("住在新西兰怎么感受？")
        compose.onNodeWithTag(CoachQuickTags.MAIN_PILL).assertExists()
        compose.onNodeWithTag(CoachQuickTags.hint(1)).assertDoesNotExist()
        compose.onNodeWithTag(CoachQuickTags.hint(2)).assertDoesNotExist()
        compose.onNodeWithTag(CoachQuickTags.EARLIER).assertDoesNotExist()
        compose.onNodeWithTag(CoachQuickTags.NEW).assertExists()
        // On the phone too: one try, no hints, no old meaning (the read asked without it).
        assertEquals(listOf("住在新西兰怎么感受？"), stored().attempts.map { it.text })
        assertTrue(stored().hints.isEmpty())
        assertEquals("", app.prefs.coachQuickMeaning)
        assertEquals("", vm.ui.value.meaning)
        assertFalse(synchronized(asked) { asked.last() }.contains("\"prompt_en\":\""), asked.toString())
    }

    @Test fun anEditContinuesADifferentSentenceStartsFreshNewSentenceWipes() {
        store(CoachQuick.touch(oldChain, now - 60_000))
        val vm = CoachQuickViewModel(app) { now }
        open(vm)

        // An edit of the last try (typed in the box): try 3, the hints kept, the meaning in the box used.
        vm.check("我很期待有一个中国的爱好", spoken = false)
        awaitAttempts(vm, 3, "我很期待有一个中国的爱好")
        compose.waitForIdle()
        compose.onNodeWithTag(CoachQuickTags.hint(1)).assertExists()
        assertEquals("I'm looking forward to a Chinese hobby", app.prefs.coachQuickMeaning)

        // A clearly different sentence in the box: fresh (the meaning in the box came with it, so it stays).
        vm.check("住在新西兰怎么感受？", spoken = false)
        awaitAttempts(vm, 1, "住在新西兰怎么感受？")
        compose.waitForIdle()
        compose.onNodeWithTag(CoachQuickTags.hint(1)).assertDoesNotExist()
        compose.onNodeWithTag(CoachQuickTags.EARLIER).assertDoesNotExist()

        // New sentence: the page wiped by hand — and the meaning.
        compose.onNodeWithTag(CoachQuickTags.NEW).performClick()
        compose.waitForIdle()
        compose.onNodeWithTag(CoachQuickTags.INTRO).assertExists()
        compose.onNodeWithTag(CoachQuickTags.RESULT).assertDoesNotExist()
        assertTrue(stored().attempts.isEmpty())
        assertEquals("", app.prefs.coachQuickMeaning)
    }

    @Test fun aChainLeftOverAnHourOpensOnAFreshPage() {
        store(CoachQuick.touch(oldChain, now - CoachQuick.STALE_MS - 1))
        val vm = CoachQuickViewModel(app) { now }
        open(vm)
        compose.onNodeWithTag(CoachQuickTags.INTRO).assertExists()
        compose.onNodeWithTag(CoachQuickTags.hint(1)).assertDoesNotExist()
        assertTrue(stored().attempts.isEmpty())
        assertEquals("", app.prefs.coachQuickMeaning)

        // A chain stored by an older app (no stamp) is stale too; a fresh one is kept.
        store(oldChain)
        assertTrue(CoachQuickViewModel(app) { now }.ui.value.chain.attempts.isEmpty())
        store(CoachQuick.touch(oldChain, now - CoachQuick.STALE_MS))
        assertEquals(2, CoachQuickViewModel(app) { now }.ui.value.chain.attempts.size)
    }
}
