package dev.jeromeswannack.chineselearning.lab.data.contextscenes

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.core.ContextScenes
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.SceneLine
import dev.jeromeswannack.chineselearning.lab.core.SceneSpeaker
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.LabDatabase
import dev.jeromeswannack.chineselearning.lab.data.api.ContextScenesDto
import dev.jeromeswannack.chineselearning.lab.data.api.contextScenes
import dev.jeromeswannack.chineselearning.lab.data.api.ensureContextScenes
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.TestCoroutineScheduler
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.serialization.json.Json
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 💬 Context mode's conversations on the phone: the version is sent only while there are scenes here, null scenes keep
 * them, a new list replaces the old one whole, offline only a scene with every clip counts, a card without one asks once
 * and looks until it is here, a new one waits for it (not for long, not offline), and the download ahead gives up when nothing can be had.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class ContextSceneStoreTest {
    private lateinit var db: LabDatabase
    private lateinit var cache: JsonCache
    private val clock = TestCoroutineScheduler()
    private val scope = CoroutineScope(Job() + UnconfinedTestDispatcher(clock))
    private var online = true
    private val asked = ArrayList<String?>()
    private val ensured = ArrayList<String>()
    private val fetched = ArrayList<String>()
    private val here = HashSet<String>()
    private var onTheWay = true
    private var nowMs = 1_000_000L
    private var day = "2027-01-01"
    private val waited = ArrayList<Triple<Boolean, Boolean, Int>>()
    private var canFetch = true
    private var answer: () -> ContextScenesDto = { ContextScenesDto(active = true, version = "v1", scenes = listOf(scene("n1"), scene("n2"))) }
    private lateinit var store: ContextSceneStore

    private fun scene(id: String, word: String = "打扫") = ContextScene(
        id, word, "Two friends at home.", listOf(SceneSpeaker("Flatmate", "female"), SceneSpeaker("Friend", "male")),
        listOf(SceneLine(0, "房间${word}好了吗？", "p", "e"), SceneLine(1, "还没有。", "p", "e"), SceneLine(0, "好。", "p", "e")), "note-images/$id.png",
    )

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), LabDatabase::class.java).allowMainThreadQueries().build()
        cache = JsonCache(db.platform(), Json { ignoreUnknownKeys = true })
        store = ContextSceneStore(
            cache, scope, { online },
            pull = { v -> asked += v; answer() },
            ensure = { ids -> ensured += ids; if (onTheWay) ids else emptyList() },
            media = object : ContextSceneStore.Media {
                override suspend fun isHere(scene: ContextScene) = scene.id in here
                override suspend fun fetch(scene: ContextScene): Boolean { fetched += scene.noteId; return canFetch }
            },
            now = { nowMs },
            today = { day },
            onWaited = { ready, picture, seconds -> waited += Triple(ready, picture, seconds) },
        )
    }

    @After fun tearDown() { scope.cancel(); db.close() }

    private fun waitFor(what: String, ok: () -> Boolean) {
        repeat(500) { if (ok()) return; Thread.sleep(10) }
        error("timed out waiting for $what (asked $asked, ensured $ensured, fetched $fetched)")
    }

    /** Look after look: the store's wait starts on another thread, so one step of the clock could come before it. */
    private fun lookUntil(what: String, ok: () -> Boolean) = waitFor(what) { clock.advanceTimeBy(ContextScenes.POLL_MS + 100); ok() }

    @Test fun theVersionIsSentOnlyWithScenesHere() = runBlocking {
        answer = { ContextScenesDto(active = true, version = "v0", scenes = emptyList()) }
        store.sync()
        store.sync() // none here: everything is asked for again
        answer = { ContextScenesDto(active = true, version = "v1", scenes = listOf(scene("n1"), scene("n2"))) }
        store.sync()
        answer = { ContextScenesDto(active = false, version = "v1", scenes = null) }
        store.sync() // unchanged: kept, only `active` moves
        assertEquals(listOf(null, null, null, "v1"), asked)
        assertEquals(ContextSceneStore.Head("v1", false, listOf("n1", "n2")), store.head())
        assertEquals(scene("n1"), store.scene("n1"))
        store.sync(full = true)
        assertNull(asked.last())
    }

    @Test fun aNewListReplacesTheOldOneWhole() = runBlocking {
        store.sync()
        answer = { ContextScenesDto(active = true, version = "v2", scenes = listOf(scene("n2", "油"), scene("n3"))) }
        store.sync()
        assertNull(store.scene("n1"))
        assertEquals("油", store.scene("n2")?.word)
        assertNotNull(store.scene("n3"))
        assertEquals("v2", store.head().version)
        answer = { ContextScenesDto(active = false, version = "v3", scenes = emptyList()) }
        store.sync()
        assertNull(store.scene("n2"))
        assertEquals(ContextSceneStore.Status(available = false, active = false), store.status.filterNotNull().first { !it.available })
    }

    @Test fun aFailedPullChangesNothing() = runBlocking {
        store.sync()
        answer = { throw IOException("no network") }
        assertFailsWith<IOException> { store.sync() }
        assertEquals("v1", store.head().version)
        assertNotNull(store.scene("n1"))
        online = false
        val before = asked.size
        store.sync()
        assertEquals(before, asked.size) // offline: not asked at all
    }

    @Test fun theSwitchNeedsScenesOrAnActiveAccount() = runBlocking {
        assertEquals(ContextSceneStore.Status(available = false, active = false), store.status.filterNotNull().first())
        answer = { ContextScenesDto(active = true, version = "v0", scenes = emptyList()) }
        store.sync()
        assertEquals(ContextSceneStore.Status(available = true, active = true), store.status.filterNotNull().first { it.active })
        // Another account on the phone: the cache is cleared, and the switch goes with it.
        db.platform().deleteCacheKind(ContextSceneStore.HEAD_KIND)
        assertEquals(ContextSceneStore.Status(available = false, active = false), store.status.filterNotNull().first { !it.available })
    }

    @Test fun offlineOnlyASceneWithEveryClipCounts() = runBlocking {
        store.sync()
        assertEquals("n1", store.forCard("n1", "打扫", isOnline = true)?.noteId)
        assertNull(store.forCard("n1", "打扫", isOnline = false))
        here += "n1"
        assertEquals("n1", store.forCard("n1", "打扫", isOnline = false)?.noteId)
        assertEquals(emptyList(), ensured) // it has one: nothing to ask for
    }

    @Test fun aDifferentConversationEachDay() = runBlocking {
        fun nth(n: Int, word: String = "打扫") = scene("n1", word).copy(id = ContextScenes.sceneId("n1", n))
        suspend fun take(online: Boolean = true) = store.forCard("n1", "打扫", isOnline = online)?.id
        store.sync() // one so far
        assertEquals("n1", take())
        answer = { ContextScenesDto(active = true, version = "v2", scenes = listOf(nth(1), nth(2), scene("n2"))) }
        store.sync()
        assertEquals("n1", take()) // the same one all day
        day = "2027-01-02"
        assertEquals("n1~2", take())
        answer = { ContextScenesDto(active = true, version = "v3", scenes = listOf(nth(1), nth(2), nth(3))) }
        store.sync()
        day = "2027-01-05"
        assertEquals("n1~3", take())
        day = "2027-01-06"
        here += "n1~2"
        assertEquals("n1~2", take(online = false)) // offline: the next one that is whole on the phone
        day = "2027-01-07"
        assertEquals("n1", take())
        // Written for the card's old text: never, and one that is gone from the server goes here too.
        answer = { ContextScenesDto(active = true, version = "v4", scenes = listOf(nth(1), nth(2, "油"))) }
        store.sync()
        day = "2027-01-08"
        assertEquals("n1", take())
        assertNull(store.scene("n1~3"))
        store.askForSession(listOf(card("n1", CardTypes.AUDIO_TO_HANZI, 0)))
        assertEquals(emptyMap(), store.waiting())
        assertEquals(emptyList(), ensured)
    }

    /** A copy from before there were several a card has no id: it is the card's first. */
    @Test fun anOlderCopyIsTheFirstOne() {
        val old = Json { ignoreUnknownKeys = true }.decodeFromString(ContextScene.serializer(), """{"note_id":"n1","word":"打扫","situation":"s"}""")
        assertEquals("n1", old.id)
        assertEquals(listOf("n1"), Json { ignoreUnknownKeys = true }.decodeFromString(ContextSceneStore.Head.serializer(), """{"version":"v","active":true,"notes":["n1"]}""").ids)
    }

    @Test fun aCardWithoutOneAsksOnceAndLooksUntilItIsHere() = runBlocking {
        store.sync()
        assertNull(store.forCard("n9", "油", isOnline = true))
        waitFor("the ask") { ensured == listOf("n9") }
        // The card's text was edited since: the same as none. Asked once per note, whatever comes.
        assertNull(store.forCard("n1", "打扫卫生", isOnline = true))
        waitFor("the second ask") { ensured == listOf("n9", "n1") }
        store.forCard("n9", "油", isOnline = true)
        store.forCard("n9", "油", isOnline = false)
        Thread.sleep(200)
        assertEquals(listOf("n9", "n1"), ensured)
        val pulls = asked.size
        answer = { ContextScenesDto(active = true, version = "v2", scenes = listOf(scene("n1", "打扫卫生"), scene("n2"), scene("n9", "油"))) }
        clock.advanceTimeBy(ContextScenes.POLL_MS + 100)
        waitFor("the next look") { asked.size == pulls + 1 }
        waitFor("both here") { runBlocking { store.scene("n9") != null } }
        Thread.sleep(200)
        clock.advanceTimeBy(120_000)
        Thread.sleep(100)
        assertEquals(pulls + 1, asked.size) // here: nothing more to look for
        assertEquals(emptyMap(), store.waiting()) // a card on screen waits for nothing
    }

    private fun card(note: String, type: String, queue: Int) = QueueCard("$note-$type", note, "d1", type, CardScheduler.computeCardState(emptyList()).copy(queue = queue))

    @Test fun newListeningCardsWaitForTheirConversationWithItsPicture() = runBlocking {
        store.sync()
        store.askForSession(
            listOf(card("n1", CardTypes.AUDIO_TO_HANZI, 0), card("due", CardTypes.AUDIO_TO_HANZI, 2), card("new", CardTypes.AUDIO_TO_HANZI, 0), card("read", CardTypes.HANZI_TO_MEANING, 0)),
        )
        // Decided at once: the new one waits, the one he has met before doesn't, and both are written.
        assertEquals(mapOf("new" to nowMs), store.waiting())
        waitFor("the ask") { ensured == listOf("new", "due") }
        // Its text is here, the picture isn't yet.
        answer = { ContextScenesDto(active = true, version = "v2", scenes = listOf(scene("n1"), scene("due"), scene("new").copy(imageKey = null))) }
        lookUntil("the text") { runBlocking { store.scene("new") != null } }
        assertEquals(setOf("new"), store.waiting().keys)
        online = false
        assertEquals(emptyMap(), store.waiting()) // never held back without a connection
        online = true
        nowMs += 30_000
        answer = { ContextScenesDto(active = true, version = "v3", scenes = listOf(scene("n1"), scene("due"), scene("new"))) }
        lookUntil("the picture") { store.waiting().isEmpty() }
        assertEquals(listOf(Triple(true, true, 30)), waited)
    }

    @Test fun aNewCardNeverWaitsLongOrForNothing() = runBlocking {
        store.sync()
        store.askForSession(listOf(card("slow", CardTypes.AUDIO_TO_HANZI, 0)))
        assertEquals(setOf("slow"), store.waiting().keys)
        nowMs += ContextScenes.WAIT_MS
        assertEquals(emptyMap(), store.waiting())
        onTheWay = false // the server writes no more
        store.askForSession(listOf(card("none", CardTypes.AUDIO_TO_HANZI, 0)))
        waitFor("the ask") { "none" in ensured && store.waiting().isEmpty() }
        answer = { ContextScenesDto(active = false, version = "v9", scenes = null) }
        store.sync()
        store.askForSession(listOf(card("over", CardTypes.AUDIO_TO_HANZI, 0)))
        assertEquals(emptyMap(), store.waiting())
        assertTrue("over" !in ensured)
    }

    @Test fun neverAskedOfflineOrForAnAccountWithoutTheMode() = runBlocking {
        answer = { ContextScenesDto(active = false, version = "v1", scenes = listOf(scene("n1"))) }
        store.sync()
        store.forCard("n9", "油", isOnline = true)
        Thread.sleep(100)
        assertEquals(emptyList(), ensured)
    }

    @Test fun nothingQueuedMeansNoSecondLook() = runBlocking {
        onTheWay = false
        store.sync()
        val pulls = asked.size
        store.forCard("n9", "油", isOnline = true)
        waitFor("the ask") { ensured == listOf("n9") }
        clock.advanceTimeBy(200_000)
        Thread.sleep(100)
        assertEquals(pulls, asked.size)
    }

    @Test fun clipsAndPicturesAreFetchedAheadUntilNothingCanBeHad() = runBlocking {
        answer = { ContextScenesDto(active = true, version = "v1", scenes = (1..6).map { scene("n$it") }) }
        store.sync()
        waitFor("the download") { fetched.size == 6 }
        assertEquals((1..6).map { "n$it" }, fetched)
        fetched.clear()
        canFetch = false
        store.prefetch()
        assertEquals(listOf("n1", "n2", "n3"), fetched) // three in a row failed: the next sync goes on
        fetched.clear()
        online = false
        store.prefetch()
        assertEquals(emptyList(), fetched)
    }

    @Test fun apiShapes() = runBlocking {
        val server = MockWebServer().apply { start() }
        val api = Api(server.url("").toString().removeSuffix("/")) { "t" }
        server.enqueue(MockResponse().setBody("""{"active":true,"version":"3:a b","scenes":[{"note_id":"n1","word":"打扫","situation":"At home.","speakers":[{"name":"A","voice":"female"},{"name":"B","voice":"male"}],"lines":[{"speaker":1,"hanzi":"打扫。","pinyin":"dǎsǎo","english":"Clean."}],"image_key":null,"more":1}]}"""))
        val first = api.contextScenes(null)
        assertEquals("GET /api/me/context-scenes", server.takeRequest().let { "${it.method} ${it.path}" })
        assertEquals("打扫。", first.scenes!!.single().lines.single().hanzi)
        server.enqueue(MockResponse().setBody("""{"active":true,"version":"3:a b","scenes":null}"""))
        assertNull(api.contextScenes("3:a b").scenes)
        assertEquals("/api/me/context-scenes?version=3%3Aa+b", server.takeRequest().path)
        server.enqueue(MockResponse().setBody("""{"queued":1,"coming":["n1"]}"""))
        assertEquals(listOf("n1"), api.ensureContextScenes(listOf("n1")).coming)
        val post = server.takeRequest()
        assertEquals("POST /api/me/context-scenes/ensure", "${post.method} ${post.path}")
        assertEquals("""{"note_ids":["n1"]}""", post.body.readUtf8())
        server.shutdown()
    }

    /** The real files: a scene's clips are a lesson conversation's, under the same keys (so clips already there are found). */
    @Test fun theAppFindsALessonConversationsClips() = runBlocking(Dispatchers.Default) {
        val app: LabApp = ApplicationProvider.getApplicationContext()
        val s = scene("n1")
        app.cache.put(ContextSceneStore.key("n1"), ContextSceneStore.SCENE_KIND, s, ContextScene.serializer())
        val real = ContextSceneStore.of(app)
        assertNull(real.forCard("n1", "打扫", isOnline = false))
        val media = LessonRuntime.of(app).media
        s.lines.indices.forEach { i ->
            val key = media.conversationKey(ContextSceneStore.clip(app, s, i)!!)
            assertTrue(key.startsWith("tts/c-"))
            File(File(app.filesDir, "lesson-tts").apply { mkdirs() }, key.replace(Regex("[^A-Za-z0-9._-]"), "_")).writeText("mp3")
            assertEquals(if (i == s.lines.lastIndex) "n1" else null, real.forCard("n1", "打扫", isOnline = false)?.noteId)
        }
        // The two speakers have their own voices.
        assertEquals(2, listOf(0, 1).map { ContextSceneStore.clip(app, s, it)!!.voice }.toSet().size)
    }
}
