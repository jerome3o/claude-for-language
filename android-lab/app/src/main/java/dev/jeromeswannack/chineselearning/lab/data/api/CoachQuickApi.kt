package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.util.concurrent.ConcurrentHashMap

/*
 * Jev in the Coach, the app side (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)"; the web's
 * services/coachQuick.ts): ✏️ Check's instant read started the moment he taps (beside Claude's check), and ⚡ Quick
 * check's help — `POST /api/coach/quick-help` (💡 hints, Explain, the answer), once per (attempt, pills) for the app's life.
 */

/** The instant-feedback body of a Coach sentence (core CoachQuick.request). */
fun CoachQuick.Request.body(): InstantFeedbackBody = InstantFeedbackBody(surface = surface, answer = answer, input = input, prompt_en = prompt_en)

object CoachInstant {
    private val tappedAt = ConcurrentHashMap<String, Long>()

    /** ✏️ Check: start the instant read now (never throws; nothing when offline). */
    fun prefetch(app: LabApp, text: String, spoken: Boolean) {
        val req = CoachQuick.request(text, spoken) ?: return
        tappedAt[req.answer] = System.currentTimeMillis()
        if (!app.online.value) return
        app.scope.launch { runCatching { InstantFeedbackCache.get(app.repo.api, req.body()) } }
    }

    fun tappedAt(text: String): Long? = tappedAt[text.trim()]
}

@Serializable
data class QuickHelpBody(val text: String, val meaning: String? = null, val pills: List<String>? = null, val input: String? = null)

@Serializable
data class QuickHelpDto(val help: CoachQuick.Help? = null, val cached: Boolean = false)

/** The help could not be had: [offline] = no connection. */
class QuickHelpUnavailable(message: String, val offline: Boolean = false) : java.io.IOException(message)

object QuickHelpCache {
    private val helps = ConcurrentHashMap<String, CoachQuick.Help>()

    fun key(b: QuickHelpBody): String = listOf(b.text.trim(), b.meaning.orEmpty(), b.pills.orEmpty().sorted().joinToString("|")).joinToString("\n")

    fun cached(b: QuickHelpBody): CoachQuick.Help? = helps[key(b)]

    /** The help for one attempt, (help, cached). Throws [QuickHelpUnavailable]. */
    suspend fun get(api: Api, b: QuickHelpBody, online: Boolean): Pair<CoachQuick.Help, Boolean> {
        val k = key(b)
        helps[k]?.let { return it to true }
        if (!online) throw QuickHelpUnavailable("offline", offline = true)
        for (attempt in 0..1) {
            try {
                val dto = api.post<QuickHelpBody, QuickHelpDto>("/api/coach/quick-help", b)
                val help = dto.help?.takeIf { it.hints.size == 3 && it.explanation.isNotBlank() } ?: throw QuickHelpUnavailable("bad reply")
                helps[k] = help
                return help to dto.cached
            } catch (e: HttpException) {
                if (e.code == 503 && attempt == 0) continue
                throw QuickHelpUnavailable("HTTP ${e.code}")
            } catch (e: QuickHelpUnavailable) {
                throw e
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: java.io.IOException) {
                throw QuickHelpUnavailable(e.message ?: "network", offline = true)
            }
        }
        throw QuickHelpUnavailable("busy")
    }
}
