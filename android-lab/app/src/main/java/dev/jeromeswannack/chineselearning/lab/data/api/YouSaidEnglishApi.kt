package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.YouSaidEnglish
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.Serializable
import java.util.concurrent.ConcurrentHashMap

/*
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"): POST /api/you-said/english — the English of
 * exactly what a spoken sentence said. The web's api/youSaidEnglish.ts: never throws (offline → Offline, anything else
 * → Failed), one request per distinct text for the app's life (a failure may be asked again), the answer kept in
 * memory so the box shows it at once.
 */

@Serializable
private data class YouSaidEnglishBody(val text: String)

@Serializable
private data class YouSaidEnglishDto(val translation: String? = null, val alternative: String? = null, val cached: Boolean = false)

object YouSaidEnglishCache {
    sealed interface Outcome {
        data class Done(val reply: YouSaidEnglish.Reply) : Outcome
        data object Offline : Outcome
        data class Failed(val error: String) : Outcome
    }

    private val done = ConcurrentHashMap<String, YouSaidEnglish.Reply>()
    private val inflight = ConcurrentHashMap<String, CompletableDeferred<Outcome>>()

    /** The translation already here (a prefetch that landed), or null. */
    fun peek(text: String): YouSaidEnglish.Reply? = done[text]

    /** The English of [text] (already `YouSaidEnglish.text`). A second caller waits for the same request. */
    suspend fun get(api: Api, text: String, online: Boolean): Outcome {
        done[text]?.let { return Outcome.Done(it) }
        if (!online) return Outcome.Offline
        val mine = CompletableDeferred<Outcome>()
        inflight.putIfAbsent(text, mine)?.let { return it.await() }
        try {
            val out = fetch(api, text)
            mine.complete(out)
            return out
        } finally {
            mine.complete(Outcome.Failed("cancelled"))
            inflight.remove(text, mine)
        }
    }

    private suspend fun fetch(api: Api, text: String): Outcome = try {
        val dto = api.post<YouSaidEnglishBody, YouSaidEnglishDto>("/api/you-said/english", YouSaidEnglishBody(text))
        val reply = YouSaidEnglish.parse(dto.translation, dto.alternative)
        if (reply == null) Outcome.Failed("Couldn’t translate") else { done[text] = reply; Outcome.Done(reply) }
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: dev.jeromeswannack.chineselearning.lab.data.HttpException) {
        Outcome.Failed("HTTP ${e.code}")
    } catch (_: java.io.IOException) {
        // Never reached the server (no connection on the train): the offline line, not an error.
        Outcome.Offline
    } catch (e: Exception) {
        Outcome.Failed(e.message ?: "failed")
    }

    /** Tests / previews: a translation as if it had come back. */
    fun put(text: String, reply: YouSaidEnglish.Reply) { done[text] = reply }

    fun clear() { done.clear(); inflight.clear() }
}
