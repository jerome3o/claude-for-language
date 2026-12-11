package dev.jeromeswannack.chineselearning.lab.data.toneear

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswer
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneNote
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.data.LabDatabase
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * 🎧 Tone ear's one-time upload of the answers kept on the phone before answers were synced (docs/TONES.md "Answers on
 * the server"): Jerome played rounds on the Lab app before the update — they go up once, in batches, with their stored
 * ids and the hanzi from his notes; a failed upload is tried again on the next sync; after that, nothing more.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class ToneEarLegacyUploadTest {
    private lateinit var db: LabDatabase
    private lateinit var cache: JsonCache

    private val notes = listOf(ToneNote("n-buy", "买", "mǎi", "to buy"), ToneNote("n-sell", "卖", "mài", "to sell"))

    private fun result(i: Int, right: Boolean = i % 3 == 0) =
        ToneResult("lrq${i.toString(36)}-q$i", 1_765_000_000_000L + i, "word", "word:mai:n-buy", "n-buy", "买|卖", right, "mǎi", if (right) "mǎi" else "mài")

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), LabDatabase::class.java).allowMainThreadQueries().build()
        cache = JsonCache(db.platform(), Json { ignoreUnknownKeys = true })
    }

    @After fun tearDown() = db.close()

    @Test fun keptAnswersGoUpOnceInBatches() = runBlocking {
        val kept = (0 until 250).map { result(it) }
        cache.put(ToneEarAppHost.RESULTS, "tone-ear", kept, ListSerializer(ToneResult.serializer()))
        val posts = ArrayList<List<ToneEarAnswer>>()
        assertEquals(250, ToneEarLegacyUpload.run(cache, { notes }) { posts += it })
        assertEquals(listOf(200, 50), posts.map { it.size })
        val sent = posts.flatten()
        assertEquals(kept.map { it.id }, sent.map { it.id })
        assertTrue(sent.all { it.legacy && it.client == "lab" && it.mode == null && it.hanzi == "买" })
        assertEquals("卖", sent[1].picked_hanzi)
        assertEquals("n-sell", sent[1].picked_note_id)
        assertEquals("n-buy", sent[0].picked_note_id) // right: he picked the answer

        // Done: the next syncs send nothing.
        assertEquals(0, ToneEarLegacyUpload.run(cache, { notes }) { posts += it })
        assertEquals(2, posts.size)
    }

    @Test fun aFailedUploadIsTriedAgainNextSync() = runBlocking {
        cache.put(ToneEarAppHost.RESULTS, "tone-ear", listOf(result(1), result(2)), ListSerializer(ToneResult.serializer()))
        val failed = runCatching { ToneEarLegacyUpload.run(cache, { notes }) { throw IOException("offline") } }
        assertTrue(failed.isFailure)
        val posts = ArrayList<List<ToneEarAnswer>>()
        assertEquals(2, ToneEarLegacyUpload.run(cache, { notes }) { posts += it })
        assertEquals(1, posts.size)
    }

    @Test fun nothingKeptMarksItDone() = runBlocking {
        val posts = ArrayList<List<ToneEarAnswer>>()
        assertEquals(0, ToneEarLegacyUpload.run(cache, { notes }) { posts += it })
        cache.put(ToneEarAppHost.RESULTS, "tone-ear", listOf(result(1)), ListSerializer(ToneResult.serializer()))
        // Answers made after the update went through the outbox; the one-time pass is over.
        assertEquals(0, ToneEarLegacyUpload.run(cache, { notes }) { posts += it })
        assertTrue(posts.isEmpty())
    }
}
