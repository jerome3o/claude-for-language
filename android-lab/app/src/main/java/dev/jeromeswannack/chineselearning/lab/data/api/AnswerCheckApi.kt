package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.AnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput
import dev.jeromeswannack.chineselearning.lab.core.HeardCheck
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonPrimitive
import java.io.IOException
import java.security.MessageDigest

/*
 * Claude's check of a self-assessed lesson answer (the web's services/answerCheck.ts):
 * `POST /api/lessons/answer-check` and the 💬 follow-up `POST /api/lessons/answer-check/ask`,
 * with the device cache first (JsonCache "lessons/answer-check/<sha256 of the cache text>", so a
 * check seen once shows offline). One retry on a busy 503.
 */

@Serializable
private data class AnswerCheckReply(
    val check: JsonElement? = null,
    val cached: Boolean = false,
    /** "quiet" = asked with skip_if_quiet and the server's instant read found nothing wrong: no Claude check. */
    val skipped: String? = null,
    val instant: InstantFeedbackResultDto? = null,
    val pills: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Reply? = null,
)

@Serializable
data class AskTurnDto(val role: String, val text: String)

@Serializable
private data class AnswerAskBody(
    @SerialName("prompt_en") val promptEn: String,
    @SerialName("model_answer") val modelAnswer: String,
    @SerialName("model_pinyin") val modelPinyin: String? = null,
    val answer: String,
    @SerialName("exercise_type") val exerciseType: String,
    val input: String? = null,
    val focus: String? = null,
    val hints: List<String>? = null,
    @SerialName("question_audio") val questionAudio: String? = null,
    val check: AnswerCheck? = null,
    val history: List<AskTurnDto> = emptyList(),
    val question: String,
)

@Serializable
private data class AnswerAskReply(val reply: String = "")

/** No check to be had (offline, busy, no key, declined): the exercise is self-assessed as before. */
class AnswerCheckUnavailable(message: String, val offline: Boolean = false) : IOException(message)

/** [claude] = what the check said about the instant pills (only when asked with `instant`; null from the device cache). */
data class AnswerCheckResult(val check: AnswerCheck, val cached: Boolean, val claude: ClaudePills? = null)

private fun cacheKey(input: AnswerCheckInput): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(LessonAnswerCheck.cacheText(input).toByteArray(Charsets.UTF_8))
    return "lessons/answer-check/" + digest.joinToString("") { "%02x".format(it) }
}

private suspend fun <T> retryBusy(block: suspend () -> T): T {
    for (attempt in 0..1) {
        try {
            return block()
        } catch (e: HttpException) {
            val retryable = runCatching { (Json.parseToJsonElement(e.body ?: "") as JsonObject)["retryable"]?.jsonPrimitive?.boolean == true }.getOrDefault(false)
            if (e.code == 503 && retryable && attempt == 0) continue
            throw AnswerCheckUnavailable("HTTP ${e.code}")
        } catch (e: AnswerCheckUnavailable) {
            throw e
        } catch (e: IOException) {
            throw AnswerCheckUnavailable(e.message ?: "network", offline = true)
        }
    }
    throw AnswerCheckUnavailable("busy")
}

/**
 * [instant] = the app shows the instant pills for this answer: the server tells Claude about them and returns its word
 * on each (docs/INSTANT_FEEDBACK.md "Pills Claude sees"; the web's `checkLessonAnswer(input, { instant })`).
 */
suspend fun Api.checkLessonAnswer(input: AnswerCheckInput, cache: JsonCache, online: Boolean, instant: Boolean = false): AnswerCheckResult {
    // The model answer itself: no call (LessonAnswerCheckState shows it before ever getting here).
    LessonAnswerCheck.exact(input)?.let { return AnswerCheckResult(it, cached = false) }
    val key = cacheKey(input)
    // Heard only (listen_translate): he / she / it, an unmarked tense are never faults by ear (core HeardCheck).
    runCatching { cache.get<AnswerCheck>(key) }.getOrNull()?.let { return AnswerCheckResult(HeardCheck.forgive(it, input), cached = true) }
    if (!online) throw AnswerCheckUnavailable("offline", offline = true)
    val reply = retryBusy {
        if (!instant) post<AnswerCheckInput, AnswerCheckReply>("/api/lessons/answer-check", input)
        else {
            val body = JsonObject(Json.encodeToJsonElement(AnswerCheckInput.serializer(), input).let { it as JsonObject } + ("instant" to kotlinx.serialization.json.JsonPrimitive(true)))
            post<JsonObject, AnswerCheckReply>("/api/lessons/answer-check", body)
        }
    }
    val parsed = LessonAnswerCheck.parse(reply.check, input.answer, input.modelAnswer) ?: throw AnswerCheckUnavailable("bad reply")
    val check = HeardCheck.forgive(parsed, input)
    runCatching { cache.put(key, "lesson_answer_check", check) }
    return AnswerCheckResult(check, reply.cached, if (instant) ClaudePills.of(reply.instant, reply.pills) else null)
}

/** A card's sentence row's check: Claude's, or the server's quiet instant read alone (Claude never asked). */
sealed interface SentenceRowAnswer {
    data class Check(val result: AnswerCheckResult) : SentenceRowAnswer
    data class Quiet(val instant: dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.Result) : SentenceRowAnswer
}

/**
 * A card's sentence row (docs/STUDY_SESSION.md "Instant read first"; the web's `checkSentenceRowAnswer`): sent at the
 * same moment as the device's own instant read, with `skip_if_quiet` — a quiet server read answers alone (the row takes a
 * quiet read as final, so Claude's verdict would only be dropped). Device cache first. Throws [AnswerCheckUnavailable].
 */
suspend fun Api.checkSentenceRowAnswer(input: AnswerCheckInput, cache: JsonCache, online: Boolean): SentenceRowAnswer {
    LessonAnswerCheck.exact(input)?.let { return SentenceRowAnswer.Check(AnswerCheckResult(it, cached = false)) }
    val key = cacheKey(input)
    runCatching { cache.get<AnswerCheck>(key) }.getOrNull()?.let { return SentenceRowAnswer.Check(AnswerCheckResult(HeardCheck.forgive(it, input), cached = true)) }
    if (!online) throw AnswerCheckUnavailable("offline", offline = true)
    val reply = retryBusy {
        val flags = mapOf("instant" to kotlinx.serialization.json.JsonPrimitive(true), "skip_if_quiet" to kotlinx.serialization.json.JsonPrimitive(true))
        val body = JsonObject((Json.encodeToJsonElement(AnswerCheckInput.serializer(), input) as JsonObject) + flags)
        post<JsonObject, AnswerCheckReply>("/api/lessons/answer-check", body)
    }
    if (reply.skipped == "quiet") {
        val read = dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.parse(reply.instant?.signals) ?: throw AnswerCheckUnavailable("bad reply")
        return SentenceRowAnswer.Quiet(read)
    }
    val parsed = LessonAnswerCheck.parse(reply.check, input.answer, input.modelAnswer) ?: throw AnswerCheckUnavailable("bad reply")
    val check = HeardCheck.forgive(parsed, input)
    runCatching { cache.put(key, "lesson_answer_check", check) }
    return SentenceRowAnswer.Check(AnswerCheckResult(check, reply.cached, ClaudePills.of(reply.instant, reply.pills)))
}

suspend fun Api.askAboutLessonAnswer(input: AnswerCheckInput, check: AnswerCheck?, history: List<AskTurnDto>, question: String): String =
    retryBusy {
        post<AnswerAskBody, AnswerAskReply>(
            "/api/lessons/answer-check/ask",
            AnswerAskBody(input.promptEn, input.modelAnswer, input.modelPinyin, input.answer, input.exerciseType, input.input, input.focus, input.hints, input.questionAudio, check, history, question),
        ).reply
    }
