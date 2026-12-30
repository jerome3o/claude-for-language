package dev.jeromeswannack.chineselearning.lab.data.misheard

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.data.LabDatabase
import dev.jeromeswannack.chineselearning.lab.data.api.MisheardDto
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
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
import java.io.IOException
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 👂 Things you misheard on the phone (docs/TONES.md): each change is kept and queued once, a changed or removed pair is
 * sent again with a newer `updated_at`, the server's list never undoes a change still waiting to go up, a pair removed on
 * another device goes, and the clips are fetched once per sentence + voice.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class MisheardStoreTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var db: LabDatabase
    private lateinit var cache: JsonCache
    private lateinit var store: MisheardStore
    private val outbox = LinkedHashMap<String, MisheardDto>()

    private fun pair(id: String, at: Long, heardEnglish: String? = null, deleted: Boolean = false, updated: Long = at) = MisheardPair(
        id = id, created_at = at, updated_at = updated, deleted = deleted,
        said = "我想买一个手机。", said_pinyin = "Wǒ xiǎng mǎi yí gè shǒujī", said_english = "I want to buy a phone.",
        heard = "我想卖一个手机。", heard_pinyin = "Wǒ xiǎng mài yí gè shǒujī", heard_english = heardEnglish, voice = "v1",
    )

    private fun answer(id: String, at: Long) = MisheardAnswer(id, "p1", at, Misheard.SAID, Misheard.HEARD, 0, Misheard.COMPARE)

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), LabDatabase::class.java).allowMainThreadQueries().build()
        cache = JsonCache(db.platform(), Json { ignoreUnknownKeys = true })
        store = MisheardStore(cache, { id, body -> outbox.putIfAbsent(id, body) }, { outbox.keys.toList() })
    }

    @After fun tearDown() = db.close()

    @Test fun aChangedAndARemovedPairAreSentAgainEachNewer() = runBlocking {
        store.put(pair("p1", 1_000))
        store.put(pair("p2", 2_000))
        assertEquals(listOf("p2", "p1"), store.pairs().map { it.id }) // newest first
        // The phone's clock went back: the change still counts as the newer one.
        val changed = store.update("p1", now = 500) { it.copy(heard_english = "I want to sell a phone.") }
        assertEquals(1_001, changed?.updated_at)
        store.remove("p1", now = 5_000)
        assertEquals(listOf("p2"), store.pairs().map { it.id })
        assertEquals(listOf("misheard-pair:p1@1000", "misheard-pair:p2@2000", "misheard-pair:p1@1001", "misheard-pair:p1@5000"), outbox.keys.toList())
        assertTrue(outbox.getValue("misheard-pair:p1@5000").pairs.single().deleted)
        assertNull(store.update("p1", 6_000) { it }) // removed: nothing to change
    }

    @Test fun theServersListNeverUndoesWhatWaitsHere() = runBlocking {
        store.put(pair("p1", 1_000))
        store.put(pair("p2", 2_000))
        store.put(pair("p3", 3_000))
        outbox.clear() // all three went up
        store.remove("p1", now = 4_000) // waits
        store.update("p2", now = 4_000) { it.copy(heard_english = "mine") } // waits
        store.merge(
            MisheardDto(
                pairs = listOf(pair("p1", 1_000), pair("p2", 2_000, "other device", updated = 9_000), pair("p3", 3_000, "English", updated = 3_500), pair("p4", 4_000)),
                answers = listOf(answer("a1", 10)),
            ),
        )
        assertEquals(listOf("p4", "p3", "p2"), store.pairs().map { it.id })
        assertEquals(listOf(null, "English", "mine"), store.pairs().map { it.heard_english })

        // Removed on the other device: gone here too, even with a change waiting (the server keeps it removed).
        store.merge(MisheardDto(pairs = listOf(pair("p2", 2_000, deleted = true, updated = 2_500))))
        assertEquals(listOf("p4", "p3"), store.pairs().map { it.id })
    }

    @Test fun answersFromBothDevicesOnce() = runBlocking {
        store.add(answer("a2", 20))
        store.add(answer("a3", 30))
        store.merge(MisheardDto(answers = listOf(answer("a1", 10), answer("a2", 20))))
        assertEquals(listOf("a1", "a2", "a3"), store.answers().map { it.id })
        assertEquals(listOf("misheard-answer:a2", "misheard-answer:a3"), outbox.keys.toList())
    }

    @Test fun clipsAreFetchedOncePerSentenceAndVoice() = runBlocking {
        val asked = ArrayList<Pair<String, String?>>()
        var down = true
        val clips = MisheardClips(tmp.root) { text, voice -> asked += text to voice; if (down) throw IOException("offline"); byteArrayOf(1, 2) }
        val p = pair("p1", 1_000)
        assertFalse(clips.fetch(p))
        assertFalse(clips.has(p))
        down = false
        asked.clear()
        assertTrue(clips.fetch(p))
        assertTrue(clips.fetch(p))
        assertEquals(listOf<Pair<String, String?>>(p.said to "v1", p.heard to "v1"), asked)
        assertTrue(clips.has(p))
        assertFalse(clips.has(p.copy(voice = null))) // another voice is another clip
    }
}
