package dev.jeromeswannack.chineselearning.lab.data.lessons

import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswers
import dev.jeromeswannack.chineselearning.lab.core.SentenceFix
import kotlinx.coroutines.CompletableDeferred
import java.util.concurrent.ConcurrentHashMap

/**
 * ✨ Show a fixed version, remembered per (exercise words + task, his sentence — punctuation aside) for the app's life,
 * so a second tap (or a revisit of the same exercise) never asks again. The server caches it for everyone too
 * (web: the same map in api/lessonPractice.ts `fixMadeSentence`).
 */
object SentenceFixCache {
    private val fixes = ConcurrentHashMap<String, SentenceFix>()

    fun key(words: List<String>, task: String?, sentence: String, input: String?): String =
        listOf(words.joinToString("、"), task.orEmpty().trim(), LessonAnswers.normalizeHanzi(AnswerKey.spokenCheckAnswer(sentence, input))).joinToString("\n")

    suspend fun get(words: List<String>, task: String?, sentence: String, input: String?, fetch: suspend () -> SentenceFix): SentenceFix {
        val k = key(words, task, sentence, input)
        fixes[k]?.let { return it }
        return fetch().also { fixes[k] = it }
    }

    /** The automatic better version: the rewrite, or [fix] null = nothing to change. */
    data class AutoBetter(val fix: SentenceFix?, val cached: Boolean)

    private val sames = ConcurrentHashMap.newKeySet<String>()
    private val inFlight = ConcurrentHashMap<String, CompletableDeferred<AutoBetter>>()

    /**
     * The instant line's automatic better version (the web's `autoBetterSentence`): a rewrite shares [get]'s map, a
     * "nothing to change" is remembered, and a request already on its way is shared (the line recomposes / remounts as
     * the card re-renders) — so the same sentence is asked once.
     */
    suspend fun auto(words: List<String>, task: String?, sentence: String, input: String?, fetch: suspend () -> AutoBetter): AutoBetter {
        val k = key(words, task, sentence, input)
        fixes[k]?.let { return AutoBetter(it, cached = true) }
        if (k in sames) return AutoBetter(null, cached = true)
        val mine = CompletableDeferred<AutoBetter>()
        inFlight.putIfAbsent(k, mine)?.let { return it.await() }
        try {
            val r = fetch()
            if (r.fix != null) fixes[k] = r.fix else sames += k
            mine.complete(r)
            return r
        } catch (e: Throwable) {
            mine.completeExceptionally(e)
            throw e
        } finally {
            inFlight.remove(k, mine)
        }
    }
}
