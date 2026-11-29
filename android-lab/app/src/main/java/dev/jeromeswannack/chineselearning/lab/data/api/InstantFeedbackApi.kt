package dev.jeromeswannack.chineselearning.lab.data.api

import android.content.Context
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import java.util.concurrent.ConcurrentHashMap

/*
 * Instant feedback (docs/INSTANT_FEEDBACK.md): POST /api/instant-feedback — Jev's ~0.1 s read of what he said, as the
 * shared route (core InstantFeedback). The web's api/instantFeedback.ts: never throws (offline, a failure, no key on the
 * server → null), one request per distinct (surface, context, answer) for the app's life.
 */

@Serializable
data class InstantFeedbackBody(
    val surface: String,
    val answer: String,
    val input: String? = null,
    val words: List<String>? = null,
    val task: String? = null,
    val prompt_en: String? = null,
    val model_answer: String? = null,
    val model_pinyin: String? = null,
    val exercise_type: String? = null,
    val focus: String? = null,
    val hints: List<String>? = null,
)

@Serializable
data class InstantFeedbackResultDto(val route: String? = null, val flags: List<String> = emptyList(), val signals: InstantFeedback.Signals? = null)

@Serializable
data class InstantFeedbackDto(val result: InstantFeedbackResultDto? = null, val cached: Boolean = false, val ms: Double = 0.0)

/**
 * What a Claude check says about the instant pills (its reply's `instant` + `pills`; the web's `ClaudePills` /
 * `parseClaudePills`): the read it was told about and its word on each pill, re-checked by the shared rules.
 */
data class ClaudePills(val instant: InstantFeedback.Result?, val pills: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Reply) {
    companion object {
        /** A reply's `instant` + `pills` → this (null = the reply carries neither: an older server). */
        fun of(instant: InstantFeedbackResultDto?, pills: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Reply?): ClaudePills? {
            if (instant == null && pills == null) return null
            val read = InstantFeedback.parse(instant?.signals)
            val p = pills ?: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Reply()
            val review = dev.jeromeswannack.chineselearning.lab.core.InstantPills.normalizeReview(p.review, dev.jeromeswannack.chineselearning.lab.core.InstantPills.reviewPillIds(read))
            return ClaudePills(read, p.copy(review = review))
        }
    }
}

@Serializable
private data class PillReasonBody(
    val surface: String,
    val answer: String,
    val input: String? = null,
    val words: List<String>? = null,
    val task: String? = null,
    val prompt_en: String? = null,
    val model_answer: String? = null,
    val model_pinyin: String? = null,
    val exercise_type: String? = null,
    val focus: String? = null,
    val hints: List<String>? = null,
    val pill: String,
    val review: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Review? = null,
)

@Serializable
private data class PillReasonDto(val reason: String = "", val cached: Boolean = false)

/** A tapped pill's reason could not be had: [offline] = no connection (a server error says Claude couldn't explain). */
class PillReasonUnavailable(message: String, val offline: Boolean = false) : java.io.IOException(message)

object PillReasons {
    private val reasons = ConcurrentHashMap<String, String>()

    /**
     * A tapped pill's 1–2 line reason, specific to HIS answer (`POST /api/instant-feedback/explain`; the web's
     * `explainPill`). [review] = Claude's word on the pill. Once per (request, pill, review) for the app's life.
     */
    suspend fun get(api: Api, b: InstantFeedbackBody, pill: String, review: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Review?, online: Boolean): Pair<String, Boolean> {
        val k = InstantFeedbackCache.key(b) + "|" + pill + "|" + (review?.let { if (it.agree) "a" else "d" } ?: "-")
        reasons[k]?.let { return it to true }
        if (!online) throw PillReasonUnavailable("offline", offline = true)
        val body = PillReasonBody(b.surface, b.answer, b.input, b.words, b.task, b.prompt_en, b.model_answer, b.model_pinyin, b.exercise_type, b.focus, b.hints, pill, review)
        for (attempt in 0..1) {
            try {
                val dto = api.post<PillReasonBody, PillReasonDto>("/api/instant-feedback/explain", body)
                if (dto.reason.isBlank()) throw PillReasonUnavailable("bad reply")
                reasons[k] = dto.reason
                return dto.reason to dto.cached
            } catch (e: dev.jeromeswannack.chineselearning.lab.data.HttpException) {
                if (e.code == 503 && attempt == 0) continue
                throw PillReasonUnavailable("HTTP ${e.code}")
            } catch (e: PillReasonUnavailable) {
                throw e
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: java.io.IOException) {
                throw PillReasonUnavailable(e.message ?: "network", offline = true)
            }
        }
        throw PillReasonUnavailable("busy")
    }
}

/** A read, re-derived on the device by the shared rules (a rule changed since the server answered applies too). */
data class InstantRead(val result: InstantFeedback.Result, val cached: Boolean, val ms: Long)

/** How long the app waits for an instant read (the server's own budget is 2.5 s). */
const val INSTANT_CLIENT_TIMEOUT_MS = 4000L

object InstantFeedbackCache {
    private val reads = ConcurrentHashMap<String, InstantRead>()

    fun key(b: InstantFeedbackBody): String =
        listOf(b.surface, b.words.orEmpty().joinToString("、"), b.task.orEmpty(), b.prompt_en.orEmpty(), b.model_answer.orEmpty(), b.answer.trim()).joinToString("\n")

    fun cached(b: InstantFeedbackBody): InstantRead? = reads[key(b)]

    /** The instant read, or null (never throws). A failed read may be asked again later. */
    suspend fun get(api: Api, b: InstantFeedbackBody): InstantRead? {
        val k = key(b)
        reads[k]?.let { return it }
        val read = try {
            withTimeoutOrNull(INSTANT_CLIENT_TIMEOUT_MS) {
                val dto = api.post<InstantFeedbackBody, InstantFeedbackDto>("/api/instant-feedback", b)
                InstantFeedback.parse(dto.result?.signals)?.let { InstantRead(it, dto.cached, dto.ms.toLong()) }
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
        if (read != null) reads[k] = read
        return read
    }
}

/**
 * The read card's tip "say the word in a sentence for feedback" (core InstantFeedback.tipShows; the web's
 * services/sentenceTip.ts): shown on the first few word read cards of this device, never again once he made a
 * sentence attempt. Its own small preferences file.
 */
class SentenceTipPref(context: Context) {
    private val sp = context.getSharedPreferences("instant-feedback", Context.MODE_PRIVATE)

    /** Should this card show the tip? Counts it as shown when it does; returns the new count, or null. */
    fun take(): Int? {
        val shown = sp.getInt("tip_shown", 0)
        if (!InstantFeedback.tipShows(shown, sp.getBoolean("attempted", false))) return null
        sp.edit().putInt("tip_shown", shown + 1).apply()
        return shown + 1
    }

    fun markAttempted() {
        if (!sp.getBoolean("attempted", false)) sp.edit().putBoolean("attempted", true).apply()
    }
}
