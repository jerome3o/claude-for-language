package dev.jeromeswannack.chineselearning.lab.data.misheard

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.data.LabDatabase
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** New recordings for "Which one is it?" on the phone (the web's services/misheardTakes.test.ts). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class MisheardTakesTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var db: LabDatabase
    private lateinit var takes: MisheardTakes
    private val asked = ArrayList<Pair<String, Boolean>>()
    private var up = true
    private var clock = 100L
    private var slow = 0L

    private fun pair(id: String) = MisheardPair(id, 1, 1, "他想买书。", "a", null, "他想卖书。", "b")
    private fun files() = File(tmp.root, "misheard-takes").list().orEmpty().size

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), LabDatabase::class.java).allowMainThreadQueries().build()
        takes = MisheardTakes(JsonCache(db.platform(), Json { ignoreUnknownKeys = true }), tmp.root, { up }, { ++clock }) { text, avoid, ahead ->
            asked += text to ahead
            delay(slow)
            MisheardTakes.Made(byteArrayOf(1, 2), listOf("v1", "v2", "v3", "v4").first { it !in avoid })
        }
    }

    @After fun tearDown() = db.close()

    @Test fun threeUnheardOfEachInDifferentVoicesAndNoMore() = runBlocking {
        val p = pair("stock")
        takes.stock(listOf(p))
        assertEquals(6, asked.size)
        assertTrue(asked.all { it.second })
        assertEquals(setOf("v1", "v2", "v3"), takes.all().filter { it.side == Misheard.SAID }.map { it.voice }.toSet())
        takes.stock(listOf(p))
        assertEquals(6, asked.size)
        assertEquals(6, files())
    }

    @Test fun neverTheSameOneTwice() = runBlocking {
        val p = pair("twice")
        takes.stock(listOf(p))
        val seen = HashSet<String>()
        var last: String? = null
        repeat(7) {
            val t = assertNotNull(takes.claim(p, Misheard.SAID, last))
            assertTrue(seen.add(t.id))
            assertTrue(takes.file(t).exists())
            takes.heard(t)
            takes.release(t)
            last = t.voice
        }
        assertEquals(7, asked.count { it.first == p.said })
        // The old ones' audio goes with them.
        assertEquals(takes.all().size, files())
        assertTrue(takes.all().count { it.side == Misheard.SAID } <= Misheard.TAKES_HEARD_KEPT + 1)
    }

    @Test fun twoQuestionsAtOnceGetTwoRecordings() = runBlocking {
        slow = 20
        val p = pair("both")
        val a = async { takes.claim(p, Misheard.HEARD, null) }
        val b = async { takes.claim(p, Misheard.HEARD, null) }
        assertTrue(assertNotNull(a.await()).id != assertNotNull(b.await()).id)
        assertEquals(2, asked.size)
    }

    @Test fun withoutAConnectionTheOneHeardLongestAgo() = runBlocking {
        val p = pair("off")
        up = false
        assertNull(takes.claim(p, Misheard.SAID, null))
        up = true
        val t = assertNotNull(takes.claim(p, Misheard.SAID, null))
        takes.heard(t)
        takes.release(t)
        up = false
        assertEquals(t.id, takes.claim(p, Misheard.SAID, null)?.id)
        takes.release(t)
        takes.keepOnly(emptyList())
        assertEquals(0, takes.all().size + files())
    }
}
