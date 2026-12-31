package dev.jeromeswannack.chineselearning.lab.data.misheard

import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.data.api.MISHEARD_PATH
import dev.jeromeswannack.chineselearning.lab.data.api.MisheardDto
import dev.jeromeswannack.chineselearning.lab.data.api.misheard
import dev.jeromeswannack.chineselearning.lab.data.api.practiceTts
import dev.jeromeswannack.chineselearning.lab.data.platform.FeatureSync
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import dev.jeromeswannack.chineselearning.lab.data.platform.Outbox
import dev.jeromeswannack.chineselearning.lab.data.platform.SyncContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.io.File
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap

/**
 * 👂 Things you misheard on the phone (docs/TONES.md): the pairs and answers in the JsonCache ("misheard/pairs",
 * "misheard/answers"), every change queued in the outbox (kind "misheard", one item per change: a pair's id carries its
 * `updated_at`, so a changed or removed pair goes up again) and the server's list merged in ([merge]). The outbox comes
 * in as two functions, so the tests run without a network.
 */
class MisheardStore(
    private val cache: JsonCache,
    private val queue: suspend (itemId: String, body: MisheardDto) -> Unit,
    /** The ids of this feature's items still in the outbox. */
    private val queued: suspend () -> Collection<String>,
) {
    constructor(cache: JsonCache, outbox: Outbox) : this(
        cache,
        queue = { id, body -> outbox.enqueueJson(KIND, "POST", MISHEARD_PATH, body, id) },
        queued = { outbox.all().filter { it.kind == KIND }.map { it.id } },
    )

    /** Newest first, removed ones left out. */
    val pairs: Flow<List<MisheardPair>> = cache.observe(PAIRS, PAIR_LIST).map { listed(it.orEmpty()) }
    val answers: Flow<List<MisheardAnswer>> = cache.observe(ANSWERS, ANSWER_LIST).map { it.orEmpty() }

    suspend fun pairs(): List<MisheardPair> = listed(allPairs())
    suspend fun allPairs(): List<MisheardPair> = cache.get(PAIRS, PAIR_LIST).orEmpty()
    suspend fun answers(): List<MisheardAnswer> = cache.get(ANSWERS, ANSWER_LIST).orEmpty()

    private fun listed(all: List<MisheardPair>) = all.filter { !it.deleted }.sortedWith(compareByDescending<MisheardPair> { it.created_at }.thenBy { it.id })

    /** Keep a new pair (or this version of one). */
    suspend fun put(pair: MisheardPair) = LOCK.withLock { write(pair, allPairs()) }

    /** Change a kept pair; its `updated_at` always moves forward (the newest wins on the server). Null = it isn't kept any more. */
    suspend fun update(id: String, now: Long, change: (MisheardPair) -> MisheardPair): MisheardPair? = LOCK.withLock {
        val all = allPairs()
        val cur = all.firstOrNull { it.id == id && !it.deleted } ?: return@withLock null
        val next = change(cur).copy(id = cur.id, updated_at = maxOf(now, cur.updated_at + 1))
        write(next, all)
        next
    }

    suspend fun remove(id: String, now: Long) = update(id, now) { it.copy(deleted = true) }

    private suspend fun write(pair: MisheardPair, all: List<MisheardPair>) {
        queue("$PAIR_ITEM${pair.id}@${pair.updated_at}", MisheardDto(pairs = listOf(pair)))
        cache.put(PAIRS, KIND, all.filter { it.id != pair.id } + pair, PAIR_LIST)
    }

    suspend fun add(answer: MisheardAnswer) = LOCK.withLock {
        queue("$ANSWER_ITEM${answer.id}", MisheardDto(answers = listOf(answer)))
        cache.put(ANSWERS, KIND, (answers() + answer).takeLast(Misheard.ANSWERS_KEPT), ANSWER_LIST)
    }

    /** The server's list into this phone's. */
    suspend fun merge(server: MisheardDto) = LOCK.withLock {
        val unsent = queued().filter { it.startsWith(PAIR_ITEM) }.mapTo(HashSet()) { it.removePrefix(PAIR_ITEM).substringBeforeLast('@') }
        cache.put(PAIRS, KIND, mergePairs(allPairs(), server.pairs, unsent), PAIR_LIST)
        cache.put(ANSWERS, KIND, mergeAnswers(answers(), server.answers), ANSWER_LIST)
    }

    companion object {
        const val KIND = "misheard"
        const val PAIRS = "misheard/pairs"
        const val ANSWERS = "misheard/answers"
        const val PULLED = "misheard/pulled"
        const val PAIR_ITEM = "misheard-pair:"
        const val ANSWER_ITEM = "misheard-answer:"
        private val PAIR_LIST = ListSerializer(MisheardPair.serializer())
        private val ANSWER_LIST = ListSerializer(MisheardAnswer.serializer())

        /** One writer at a time, whoever made the store (the sheet, the page, the sync). */
        private val LOCK = Mutex()

        /**
         * By id: a pair removed anywhere is removed; a change not uploaded yet ([unsent]) or newer than the server's copy
         * stays; else the server's. A pair the server doesn't know is kept.
         */
        fun mergePairs(local: List<MisheardPair>, server: List<MisheardPair>, unsent: Set<String>): List<MisheardPair> {
            val out = LinkedHashMap<String, MisheardPair>()
            local.associateByTo(out) { it.id }
            for (s in server) {
                val mine = out[s.id]
                out[s.id] = when {
                    mine == null || s.deleted -> s
                    s.id in unsent || mine.updated_at > s.updated_at -> mine
                    else -> s
                }
            }
            return out.values.toList()
        }

        /** Every answer once, oldest first, the newest [Misheard.ANSWERS_KEPT]. */
        fun mergeAnswers(local: List<MisheardAnswer>, server: List<MisheardAnswer>): List<MisheardAnswer> =
            (local + server).distinctBy { it.id }.sortedWith(compareBy({ it.answered_at }, { it.id })).takeLast(Misheard.ANSWERS_KEPT)
    }
}

/** The spoken sentences, kept in files/tone-ear-clips/ by text + voice + speed. */
class MisheardClips(filesDir: File, private val tts: suspend (text: String, voice: String?) -> ByteArray) {
    private val dir = File(filesDir, "tone-ear-clips")

    fun file(text: String, voice: String?): File {
        val hash = MessageDigest.getInstance("SHA-1").digest("$text|${voice.orEmpty()}|${Misheard.SPEED}".toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, "$hash.mp3")
    }

    fun has(text: String, voice: String?) = file(text, voice).exists()

    /** Both sentences are on this phone. */
    fun has(pair: MisheardPair) = has(pair.said, pair.voice) && has(pair.heard, pair.voice)

    /** Fetch + keep one clip; true when it is on the phone. A clip two screens want is fetched once. */
    suspend fun fetch(text: String, voice: String?): Boolean {
        val file = file(text, voice)
        return FETCHING.getOrPut(file.name) { Mutex() }.withLock {
            if (file.exists()) return@withLock true
            try {
                val bytes = tts(text, voice)
                withContext(Dispatchers.IO) {
                    dir.mkdirs()
                    val tmp = File(dir, file.name + ".part")
                    tmp.writeBytes(bytes)
                    bytes.isNotEmpty() && tmp.renameTo(file)
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                false
            }
        }
    }

    suspend fun fetch(pair: MisheardPair): Boolean = fetch(pair.said, pair.voice) && fetch(pair.heard, pair.voice)

    companion object {
        private val FETCHING = ConcurrentHashMap<String, Mutex>()

        fun of(filesDir: File, api: dev.jeromeswannack.chineselearning.lab.data.Api) = MisheardClips(filesDir) { text, voice ->
            Base64.getMimeDecoder().decode(api.practiceTts(text, Misheard.SPEED, voice).audioBase64)
        }
    }
}

/**
 * The sync step: pull the account's pairs and answers (at most every [PULL_MS]; the page pulls each time it opens), then
 * fetch the clips this phone hasn't got, newest first, a few a sync. Uploads are the outbox's, drained just before.
 */
object MisheardSync : FeatureSync {
    const val PULL_MS = 6 * 60 * 60 * 1000L
    const val CLIP_PAIRS = 20
    const val STOCKED_PAIRS = 30

    @Serializable
    data class Pulled(val at: Long)

    override suspend fun sync(ctx: SyncContext) {
        val store = MisheardStore(ctx.cache, ctx.outbox)
        if (ctx.full || !ctx.cache.isFresh(MisheardStore.PULLED, PULL_MS)) pull(ctx.cache, store) { ctx.api.misheard() }
        val clips = MisheardClips.of(ctx.outbox.dir.parentFile ?: ctx.outbox.dir, ctx.api)
        val pairs = store.pairs()
        fetchMissing(pairs, clips)
        // New recordings for the questions, made ahead for the newest pairs.
        val takes = MisheardTakes.of(ctx.cache, ctx.outbox.dir.parentFile ?: ctx.outbox.dir, ctx.api) { true }
        takes.keepOnly(pairs)
        takes.stock(pairs.filter { clips.has(it) && !Misheard.sameSound(it.said_pinyin, it.heard_pinyin) }.take(STOCKED_PAIRS))
    }

    suspend fun pull(cache: JsonCache, store: MisheardStore, get: suspend () -> MisheardDto) {
        store.merge(get())
        cache.put(MisheardStore.PULLED, MisheardStore.KIND, Pulled(System.currentTimeMillis()), Pulled.serializer())
    }

    /** Stops at the first clip that can't be had (offline, the voice busy): the next sync goes on. */
    suspend fun fetchMissing(pairs: List<MisheardPair>, clips: MisheardClips) {
        for (p in pairs.filter { !clips.has(it) }.take(CLIP_PAIRS)) if (!clips.fetch(p)) return
    }
}
