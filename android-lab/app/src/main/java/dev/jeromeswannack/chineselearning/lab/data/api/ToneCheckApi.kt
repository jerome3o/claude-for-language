package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable
import java.io.File

// The live tone check of a spoken answer — the same endpoint as frontend/src/api/client.ts `assessPronunciation`
// (worker/src/routes/pronunciation.ts; docs/STUDY_SESSION.md "Tone check").

@Serializable
data class CharScoreDto(val char: String = "", val score: Double? = null, val error: String = "None", val tone_suspect: Boolean = false) {
    fun toCore() = ToneCheck.CharScore(char, score, error, tone_suspect)
}

/** `{ checked: true, status, score, char_scores, … }` or `{ checked: false, reason }`. */
@Serializable
data class PronunciationAssessDto(
    val checked: Boolean = false,
    val status: String? = null,
    val score: Double? = null,
    val char_scores: List<CharScoreDto> = emptyList(),
    val reason: String? = null,
)

/**
 * POST /api/pronunciation/assess — the take + the expected hanzi → Azure's per-character scores. The caller gives up
 * after [ToneCheck.TIMEOUT_MS]; a 429 (the cost guard) reads as `busy`.
 */
suspend fun Api.assessPronunciation(file: File, mime: String, reference: String, mode: String): PronunciationAssessDto {
    val res = upload("/api/pronunciation/assess", file, fileName = file.name, mime = mime, fields = mapOf("reference" to reference, "mode" to mode))
    if (res.code == 429) return PronunciationAssessDto(checked = false, reason = "busy")
    if (!res.ok) throw dev.jeromeswannack.chineselearning.lab.data.HttpException(res.code, res.body.take(200), res.body)
    return json.decodeFromString(PronunciationAssessDto.serializer(), res.body)
}

@Serializable
data class ToneCheckBody(val tone_check: String?)
