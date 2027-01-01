package dev.jeromeswannack.chineselearning.lab.data.contextscenes

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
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
 * and looks again twice, and the download ahead gives up when nothing can be had.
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
    private var queued = 1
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
            ensure = { id -> ensured += id; queued },
            media = object : ContextSceneStore.Media {
                override suspend fun isHere(scene: ContextScene) = scene.noteId in here
                override suspend fun fetch(scene: ContextScene): Boolean { fetched += scene.noteId; return canFetch }
            },
        )
    }

    @After fun tearDown() { scope.cancel(); db.close() }

    private fun waitFor(what: String, ok: () -> Boolean) {
        repeat(500) { if (ok()) return; Thread.sleep(10) }
        error("timed out waiting for $what (asked $asked, ensured $ensured, fetched $fetched)")
    }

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

    @Test fun aCardWithoutOneAsksOnceAndLooksAgainTwice() = runBlocking {
        store.sync()
        val pulls = asked.size
        assertNull(store.forCard("n9", "油", isOnline = true))
        waitFor("the ask") { ensured == listOf("n9") }
        // The card's text was edited since: the same as none. Asked once per note, whatever comes.
        assertNull(store.forCard("n1", "打扫卫生", isOnline = true))
        waitFor("the second ask") { ensured == listOf("n9", "n1") }
        store.forCard("n9", "油", isOnline = true)
        store.forCard("n9", "油", isOnline = false)
        Thread.sleep(100)
        assertEquals(listOf("n9", "n1"), ensured)
        clock.advanceTimeBy(39_000)
        assertEquals(pulls, asked.size)
        clock.advanceTimeBy(1_500)
        waitFor("the look after 40 s") { asked.size == pulls + 2 }
        Thread.sleep(200)
        clock.advanceTimeBy(81_000)
        waitFor("the look after 120 s") { asked.size == pulls + 4 }
    }

    @Test fun neverAskedOfflineOrForAnAccountWithoutTheMode() = runBlocking {
        answer = { ContextScenesDto(active = false, version = "v1", scenes = listOf(scene("n1"))) }
        store.sync()
        store.forCard("n9", "油", isOnline = true)
        Thread.sleep(100)
        assertEquals(emptyList(), ensured)
    }

    @Test fun nothingQueuedMeansNoSecondLook() = runBlocking {
        queued = 0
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
        server.enqueue(MockResponse().setBody("""{"queued":1}"""))
        assertEquals(1, api.ensureContextScenes(listOf("n1")).queued)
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
