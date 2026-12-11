package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

// 🔁 New audio → pick a voice + speed for one sentence (docs/AUDIO.md "Pick the voice and speed"): the same endpoints
// as the web's api/client.ts `getSentenceAudioChoices` / `previewSentenceAudio` / `applySentenceAudioPreview` /
// `discardSentenceAudioPreview`. A busy voice (503), the hourly cap (429), a gone take (404), a changed sentence (409)
// throw [dev.jeromeswannack.chineselearning.lab.data.HttpException].

@Serializable
data class AudioVoiceDto(val id: String, val name: String = "", val gender: String? = null, val note: String? = null)

@Serializable
data class AudioChoicesDto(
    val voices: List<AudioVoiceDto> = emptyList(),
    val current_voice: String? = null,
    val current_speed: Double? = null,
    val speed: Double = 0.8,
    val min_speed: Double = 0.5,
    val max_speed: Double = 1.0,
    val step: Double = 0.05,
)

@Serializable
data class AudioPreviewBody(val voice: String, val speed: Double, val discard: String? = null)

@Serializable
data class AudioPreviewDto(val status: String = "failed", val preview_key: String = "", val voice: String = "", val speed: Double = 0.8)

@Serializable
data class AudioPreviewKeyBody(val preview_key: String)

suspend fun Api.sentenceAudioChoices(sentenceId: String): AudioChoicesDto =
    get<AudioChoicesDto>("/api/sentences/${enc(sentenceId)}/audio-choices")

suspend fun Api.previewSentenceAudio(sentenceId: String, voice: String, speed: Double, discard: String?): AudioPreviewDto =
    post<AudioPreviewBody, AudioPreviewDto>("/api/sentences/${enc(sentenceId)}/audio-preview", AudioPreviewBody(voice, speed, discard))

suspend fun Api.applySentenceAudioPreview(sentenceId: String, key: String): SentenceAudioAnswer =
    post<AudioPreviewKeyBody, SentenceAudioAnswer>("/api/sentences/${enc(sentenceId)}/audio-preview/use", AudioPreviewKeyBody(key))

suspend fun Api.discardSentenceAudioPreview(sentenceId: String, key: String) {
    post<AudioPreviewKeyBody, kotlinx.serialization.json.JsonObject>("/api/sentences/${enc(sentenceId)}/audio-preview/discard", AudioPreviewKeyBody(key))
}
