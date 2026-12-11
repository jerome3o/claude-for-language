package dev.jeromeswannack.chineselearning.lab.data.toneear

import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswer
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswers
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneNote
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.data.api.uploadToneAnswers
import dev.jeromeswannack.chineselearning.lab.data.platform.FeatureSync
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import dev.jeromeswannack.chineselearning.lab.data.platform.SyncContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer

/**
 * 🎧 Tone ear: the answers kept on the phone before answers were synced (JsonCache "tone-ear/results") go up ONCE
 * (docs/TONES.md "Answers on the server"; the web's `queueLegacyToneAnswers`): core ToneEarAnswers.legacyAnswer — their
 * stored id (or one derived from their content), the hanzi from his notes — posted in batches in the sync, then marked
 * done ("tone-ear/legacy-uploaded"). A failed batch leaves it undone: the next sync posts them again (the server dedupes
 * by id, and the full answer of one made after the update replaces its legacy copy, whichever arrives first).
 */
object ToneEarLegacyUpload : FeatureSync {
    const val DONE_KEY = "tone-ear/legacy-uploaded"
    const val BATCH = 200

    @Serializable
    data class Done(val at: Long, val count: Int)

    override suspend fun sync(ctx: SyncContext) {
        run(ctx.cache, { ctx.db.dao().allNotes().map { ToneNote(it.id, it.hanzi, it.pinyin, it.english) } }) { ctx.api.uploadToneAnswers(it) }
    }

    /** Uploads the kept answers once; returns how many went up (0 when already done or none). */
    suspend fun run(cache: JsonCache, notes: suspend () -> List<ToneNote>, upload: suspend (List<ToneEarAnswer>) -> Unit): Int {
        if (runCatching { cache.get(DONE_KEY, Done.serializer()) }.getOrNull() != null) return 0
        val results = runCatching { cache.get(ToneEarAppHost.RESULTS, ListSerializer(ToneResult.serializer())) }.getOrNull().orEmpty()
        var sent = 0
        if (results.isNotEmpty()) {
            val mine = notes()
            val answers = results.map { ToneEarAnswers.legacyAnswer(it, mine, "lab") }.distinctBy { it.id }
            for (batch in answers.chunked(BATCH)) {
                upload(batch) // throws → not done; the next sync tries again
                sent += batch.size
            }
        }
        cache.put(DONE_KEY, "tone-ear", Done(System.currentTimeMillis(), sent), Done.serializer())
        return sent
    }
}
