package dev.jeromeswannack.chineselearning.es.data.captures

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.ApiResponse
import dev.jeromeswannack.chineselearning.lab.data.api.enc
import dev.jeromeswannack.chineselearning.lab.data.api.send
import dev.jeromeswannack.chineselearning.lab.data.api.upload
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

/*
 * 「我没说出口的话」— the server's /api/es/captures (worker routes/es/captures.ts, docs/SPANISH_APP.md). Every call
 * returns the raw answer ([ApiResponse]: only 401 and no connection throw), so the outbox can tell "try again
 * later" (5xx, 429, offline) from "the server will never take this" (4xx).
 */

/** One capture as the server keeps it. `status`: pending | ready | failed. Times are ISO. */
@Serializable
data class CaptureDto(
    val id: String,
    val text: String,
    val source: String = "typed",
    val captured_at: String,
    val status: String = "pending",
    val spanish: String? = null,
    val meaning: String? = null,
    val explanation: String? = null,
    val note_id: String? = null,
    /** The note's es-ES clip (▶). */
    val audio_url: String? = null,
    val used_at: String? = null,
    val error: String? = null,
    /** Its last change (SQLite UTC): pending and older than STALE_MINUTES = stuck (重试). */
    val updated_at: String? = null,
)

/** One ✓ 用上了 (every one the account has, uncapped: the count and the streak). */
@Serializable
data class UsedDto(val id: String, val used_at: String)

@Serializable
data class CaptureListDto(val captures: List<CaptureDto> = emptyList(), val used: List<UsedDto> = emptyList())

@Serializable
data class CaptureOneDto(val capture: CaptureDto? = null)

@Serializable
data class CaptureTextDto(val text: String = "")

@Serializable
private data class NewCaptureBody(val id: String, val text: String, val source: String, val captured_at: String)

@Serializable
private data class UsedBody(val used: Boolean, val used_at: String? = null)

internal val captureJson = Json { ignoreUnknownKeys = true; encodeDefaults = true }

suspend fun Api.captureList(): ApiResponse = send("GET", "/api/es/captures")

/** A typed capture (or a spoken one already transcribed on the phone). */
suspend fun Api.uploadCapture(id: String, text: String, source: String, capturedAt: String): ApiResponse =
    send("POST", "/api/es/captures", captureJson.encodeToString(NewCaptureBody.serializer(), NewCaptureBody(id, text, source, capturedAt)))

/** A spoken capture recorded offline: the server transcribes the audio (Mandarin), then stores it. */
suspend fun Api.uploadSpokenCapture(id: String, capturedAt: String, audio: File): ApiResponse =
    upload("/api/es/captures", audio, fileField = "audio", fileName = "capture.m4a", mime = "audio/mp4", fields = mapOf("id" to id, "captured_at" to capturedAt, "source" to "spoken"))

/** What she said (Chinese) as text she can edit before saving. */
suspend fun Api.transcribeCapture(audio: File): ApiResponse =
    upload("/api/es/captures/transcribe", audio, fileField = "audio", fileName = "capture.m4a", mime = "audio/mp4")

suspend fun Api.setCaptureUsed(id: String, used: Boolean, usedAt: String?): ApiResponse =
    send("PUT", "/api/es/captures/${enc(id)}/used", captureJson.encodeToString(UsedBody.serializer(), UsedBody(used, usedAt)))

suspend fun Api.retryCapture(id: String): ApiResponse = send("POST", "/api/es/captures/${enc(id)}/retry")

suspend fun Api.deleteCapture(id: String): ApiResponse = send("DELETE", "/api/es/captures/${enc(id)}")

/** The server's `{ error }` sentence (Chinese for these routes), or null. */
internal fun errorOf(res: ApiResponse): String? = runCatching {
    captureJson.parseToJsonElement(res.body).let { it as? kotlinx.serialization.json.JsonObject }?.get("error")
        ?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
}.getOrNull()
