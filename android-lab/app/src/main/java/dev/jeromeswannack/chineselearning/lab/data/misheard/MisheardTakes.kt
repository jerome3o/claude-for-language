package dev.jeromeswannack.chineselearning.lab.data.misheard

import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardTake
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.MisheardTakeBody
import dev.jeromeswannack.chineselearning.lab.data.api.misheardTake
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import dev.jeromeswannack.chineselearning.lab.ui.misheard.text
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import java.io.File
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * New recordings for "Which one is it?" (docs/TONES.md "A new recording every time"; the web's services/misheardTakes.ts):
 * every question plays one he has never heard, in a random voice. A few of each sentence are made ahead and kept here
 * (the list in the JsonCache "misheard/takes", the audio in files/misheard-takes/), so a round starts at once and works
 * on the train; a heard one plays again only when no new one can be had.
 */
class MisheardTakes(
    private val cache: JsonCache,
    filesDir: File,
    private val online: () -> Boolean,
    private val now: () -> Long = System::currentTimeMillis,
    /** One new recording; null (or a throw) = not now. */
    private val make: suspend (text: String, avoid: List<String>, ahead: Boolean) -> Made?,
) {
    class Made(val bytes: ByteArray, val voice: String)

    private val dir = File(filesDir, "misheard-takes")

    fun file(take: MisheardTake) = File(dir, "${take.id}.mp3")

    suspend fun all(): List<MisheardTake> = cache.get(KEY, LIST).orEmpty()

    private suspend fun free(pair: MisheardPair, side: String) = all().filter { it.pair_id == pair.id && it.side == side && it.id !in CLAIMED && file(it).exists() }

    private suspend fun change(edit: (List<MisheardTake>) -> List<MisheardTake>) = LOCK.withLock {
        val before = all()
        val after = edit(before)
        if (after == before) return@withLock
        cache.put(KEY, MisheardStore.KIND, after, LIST)
        val kept = after.mapTo(HashSet()) { it.id }
        withContext(Dispatchers.IO) { before.filter { it.id !in kept }.forEach { file(it).delete() } }
    }

    private suspend fun add(pair: MisheardPair, side: String, ahead: Boolean): Boolean {
        val made = try {
            make(pair.text(side), free(pair, side).filter { it.heard_at == 0L }.map { it.voice }, ahead)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        } ?: return false
        if (made.bytes.isEmpty()) return false
        val take = MisheardTake(UUID.randomUUID().toString(), made.voice, now(), pair_id = pair.id, side = side)
        return withContext(NonCancellable) {
            try {
                withContext(Dispatchers.IO) {
                    dir.mkdirs()
                    file(take).writeBytes(made.bytes)
                }
                change { it + take }
                true
            } catch (e: Exception) {
                file(take).delete()
                false
            }
        }
    }

    /** The recording for a question, claimed for it (no other question of a running round gets it); null = none to be had. */
    suspend fun claim(pair: MisheardPair, side: String, lastVoice: String?): MisheardTake? {
        val ready = CLAIM.withLock { claimFrom(free(pair, side).filter { it.heard_at == 0L }, lastVoice) }
        if (ready != null) return ready
        // One being made for this sentence is waited for, not asked for again.
        return making(pair, side) {
            if (free(pair, side).none { it.heard_at == 0L } && online()) add(pair, side, ahead = false)
            CLAIM.withLock { claimFrom(free(pair, side), lastVoice) }
        }
    }

    private fun claimFrom(takes: List<MisheardTake>, lastVoice: String?) = Misheard.pickTake(takes, lastVoice)?.also { CLAIMED += it.id }

    fun release(take: MisheardTake) {
        CLAIMED -= take.id
    }

    /** It played: never a new one again. The oldest heard ones of that sentence go. */
    suspend fun heard(take: MisheardTake) = change { list ->
        val marked = list.map { if (it.id == take.id) it.copy(heard_at = now()) else it }
        val old = marked.filter { it.pair_id == take.pair_id && it.side == take.side && it.heard_at > 0 && it.id !in CLAIMED }
            .sortedByDescending { it.heard_at }.drop(Misheard.TAKES_HEARD_KEPT).mapTo(HashSet()) { it.id }
        marked.filter { it.id !in old }
    }

    /** Makes the new recordings these pairs are short of, one at a time; stops at the first that can't be had. */
    suspend fun stock(pairs: List<MisheardPair>) {
        for (pair in pairs) for (n in 1..Misheard.TAKES_READY) for (side in listOf(Misheard.SAID, Misheard.HEARD)) {
            if (!online()) return
            val ok = making(pair, side) { free(pair, side).count { it.heard_at == 0L } >= n || add(pair, side, ahead = true) }
            if (!ok) return
        }
    }

    /** The recordings of pairs no longer on the list go. */
    suspend fun keepOnly(pairs: List<MisheardPair>) {
        val keep = pairs.mapTo(HashSet()) { it.id }
        change { list -> list.filter { it.pair_id in keep } }
    }

    private suspend fun <T> making(pair: MisheardPair, side: String, block: suspend () -> T): T =
        MAKING.getOrPut("${pair.id}:$side") { Mutex() }.withLock { block() }

    companion object {
        const val KEY = "misheard/takes"
        private val LIST = ListSerializer(MisheardTake.serializer())

        fun of(cache: JsonCache, filesDir: File, api: Api, online: () -> Boolean) = MisheardTakes(cache, filesDir, online) { text, avoid, ahead ->
            api.misheardTake(MisheardTakeBody(text, avoid, ahead))?.let { Made(Base64.getMimeDecoder().decode(it.audio_base64), it.voice) }
        }

        /** One of each for the phone, whoever made the object (the page, the sheet, the sync). */
        private val LOCK = Mutex()
        private val CLAIM = Mutex()
        private val MAKING = ConcurrentHashMap<String, Mutex>()
        private val CLAIMED: MutableSet<String> = ConcurrentHashMap.newKeySet()
    }
}
