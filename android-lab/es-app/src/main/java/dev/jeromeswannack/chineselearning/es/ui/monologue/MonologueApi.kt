package dev.jeromeswannack.chineselearning.es.ui.monologue

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.ApiResponse
import dev.jeromeswannack.chineselearning.lab.data.api.enc
import dev.jeromeswannack.chineselearning.lab.data.api.send
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.File

/*
 * 一分钟独白 — the worker's /api/es/monologue (routes/es/monologue.ts, docs/SPANISH_APP.md "一分钟独白"). Calls return
 * the raw answer ([ApiResponse]: only 401 and no connection throw), so the screen can tell "try again later" from
 * "the server will never take this".
 */

/** The fluency indicator — computed by the server from the recording and the transcript (never by a model). */
@Serializable
data class FluencyDto(
    val words: Int = 0,
    /** Words per minute of talking (pauses included); null = too short to say. */
    val wpm: Int? = null,
    val fillers: Int = 0,
    /** Pauses ≥ 0.7 s between her words; null when the recording couldn't be read. */
    val pauses: Int? = null,
    val longest_pause_ms: Long? = null,
    val pause_share: Double? = null,
    val duration_ms: Long = 0,
    val speech_ms: Long = 0,
)

/** One thing to say better ('' said = a useful phrase she didn't use) and its kind (shared/es/errors.ts). */
@Serializable
data class MonologueCorrectionDto(val said: String = "", val better: String = "", val meaning: String = "", val why: String = "", val tag: String = "other")

@Serializable
data class MonologueFeedbackDto(val overall: String = "", val corrections: List<MonologueCorrectionDto> = emptyList())

/** A monologue as the server keeps it. `status`: pending | ready | failed. The detail fields come with GET /:id. */
@Serializable
data class MonologueDto(
    val id: String,
    val topic_id: String = "",
    val study_day: String = "",
    val recorded_at: String = "",
    val duration_ms: Long = 0,
    val status: String = "pending",
    val error: String? = null,
    val fluency: FluencyDto? = null,
    /** How many corrections (the list); the items themselves come in [feedback]. */
    val corrections: Int = 0,
    val has_audio: Boolean = false,
    val transcript: String? = null,
    val unsure: List<String> = emptyList(),
    val feedback: MonologueFeedbackDto? = null,
    /** Corrections already made into cards (indexes). */
    val added: List<Int> = emptyList(),
)

@Serializable
data class MonologueListDto(val monologues: List<MonologueDto> = emptyList())

@Serializable
data class MonologueOneDto(val monologue: MonologueDto? = null, val error: String? = null, val retryable: Boolean? = null)

internal val monologueJson = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

/** What an upload / 重试 came to. */
sealed interface MonologueOutcome {
    /** Analysed: the feedback is there. */
    data class Ready(val monologue: MonologueDto) : MonologueOutcome
    /** Another request is analysing it (a double upload): read it again in a moment. */
    data class Busy(val monologue: MonologueDto?) : MonologueOutcome
    /**
     * Not analysed. [stored] = the server kept the recording (its answer carries the monologue: 重试 later); false =
     * it stored nothing (429 from the cost guard, a bodiless 5xx): the take stays in the phone's outbox.
     */
    data class Failed(val message: String?, val retryable: Boolean, val stored: Boolean = false) : MonologueOutcome
    /** The server will never take this (4xx): the phone keeps it with the reason. */
    data class Refused(val message: String?) : MonologueOutcome
}

object MonologueWire {
    /** An answer as the screen reads it. */
    fun outcome(res: ApiResponse): MonologueOutcome {
        val body = runCatching { monologueJson.decodeFromString(MonologueOneDto.serializer(), res.body.ifBlank { "{}" }) }.getOrNull()
        return when {
            res.code == 202 -> MonologueOutcome.Busy(body?.monologue)
            res.ok && body?.monologue != null && body.monologue.status == "ready" -> MonologueOutcome.Ready(body.monologue)
            res.ok -> MonologueOutcome.Busy(body?.monologue)
            res.code == 429 || res.code >= 500 -> MonologueOutcome.Failed(body?.error, body?.retryable ?: (res.code != 502), stored = body?.monologue != null)
            else -> MonologueOutcome.Refused(body?.error ?: errorOf(res))
        }
    }

    /** Does the server have this recording now? Only an answer that carries the monologue says so. */
    fun storedOnServer(outcome: MonologueOutcome): Boolean = when (outcome) {
        is MonologueOutcome.Ready, is MonologueOutcome.Busy -> true
        is MonologueOutcome.Failed -> outcome.stored
        is MonologueOutcome.Refused -> false
    }

    fun errorOf(res: ApiResponse): String? = runCatching {
        (monologueJson.parseToJsonElement(res.body) as? JsonObject)?.get("error")?.let { (it as? JsonPrimitive)?.content }
    }.getOrNull()
}

/** What the screens need from the server (a fake in the tests). Network failures throw (IOException); 401 throws. */
interface MonologueBackend {
    suspend fun list(): List<MonologueDto>
    suspend fun upload(local: LocalMonologue, audio: File): MonologueOutcome
    suspend fun detail(id: String): MonologueDto?
    suspend fun retry(id: String): MonologueOutcome
    /** "＋ 加成口语卡片": correction [index] as a speaking card, made ONCE by the server however often tapped. */
    suspend fun addCard(id: String, index: Int): Boolean
    suspend fun delete(id: String): Boolean
    /** Her recording, downloaded with her session (owner only). */
    suspend fun download(id: String, dest: File)
}

class ApiMonologueBackend(private val api: Api) : MonologueBackend {
    /**
     * The upload and 重试 wait for the analysis (≈ 10–30 s, at worst ≈ 100 s): a longer read timeout than the app's
     * 60 s, so the phone does not give up and send it again while the server is still on it.
     */
    private val slow by lazy { api.http.newBuilder().readTimeout(SLOW_READ_SECONDS, java.util.concurrent.TimeUnit.SECONDS).build() }

    private suspend fun slowCall(req: okhttp3.Request): ApiResponse = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        slow.newCall(req).execute().use { res ->
            if (res.code == 401) throw dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException()
            ApiResponse(res.code, res.body?.string().orEmpty())
        }
    }

    override suspend fun list(): List<MonologueDto> {
        val res = api.send("GET", "/api/es/monologue")
        if (!res.ok) throw java.io.IOException("list ${res.code}")
        return monologueJson.decodeFromString(MonologueListDto.serializer(), res.body).monologues
    }

    override suspend fun upload(local: LocalMonologue, audio: File): MonologueOutcome {
        val fields = buildMap {
            put("id", local.id)
            put("topic_id", local.topicId)
            put("study_day", local.studyDay)
            put("recorded_at", local.recordedAt)
            put("duration_ms", local.durationMs.toString())
            local.transcript?.let { put("transcript", it) }
            if (local.unsure.isNotEmpty()) put("unsure", kotlinx.serialization.json.JsonArray(local.unsure.map { JsonPrimitive(it) }).toString())
        }
        val body = okhttp3.MultipartBody.Builder().setType(okhttp3.MultipartBody.FORM).apply {
            addFormDataPart("audio", "monologue.wav", audio.asRequestBody("audio/wav".toMediaTypeOrNull()))
            fields.forEach { (k, v) -> addFormDataPart(k, v) }
        }.build()
        return MonologueWire.outcome(slowCall(api.request("/api/es/monologue").post(body).build()))
    }

    override suspend fun detail(id: String): MonologueDto? {
        val res = api.send("GET", "/api/es/monologue/${enc(id)}")
        if (res.code == 404) return null
        if (!res.ok) throw java.io.IOException("detail ${res.code}")
        return monologueJson.decodeFromString(MonologueOneDto.serializer(), res.body).monologue
    }

    override suspend fun retry(id: String): MonologueOutcome =
        MonologueWire.outcome(slowCall(api.request("/api/es/monologue/${enc(id)}/retry").post(ByteArray(0).toRequestBody(null)).build()))

    override suspend fun addCard(id: String, index: Int): Boolean = api.send("POST", "/api/es/monologue/${enc(id)}/corrections/$index/card").ok

    override suspend fun delete(id: String): Boolean = api.send("DELETE", "/api/es/monologue/${enc(id)}").let { it.ok || it.code == 404 }

    override suspend fun download(id: String, dest: File) = api.download("${api.baseUrl}/api/es/monologue/${enc(id)}/audio", dest)

    companion object {
        const val SLOW_READ_SECONDS = 180L
    }
}
