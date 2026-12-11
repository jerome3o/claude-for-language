package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswer
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentenceSet
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/* 🎧 Tone ear (docs/TONES.md) — the In a sentence frames and the answers' upload, the same endpoints as the web's services/toneEar.ts (worker routes/tone-ear.ts). */

@Serializable
data class ToneSentencesDto(val sets: List<ToneSentenceSet> = emptyList(), val pending: Int = 0, val queued: Int = 0)

@Serializable
class ToneSentencesBody

/** `POST /api/tone-ear/sentences` — opening Tone ear: the server writes the missing groups' sentences (a few a day). */
suspend fun Api.prepareToneSentences(): ToneSentencesDto = post<ToneSentencesBody, ToneSentencesDto>("/api/tone-ear/sentences", ToneSentencesBody())

/** The body of `POST /api/me/tone-ear/answers` (one answer per outbox item; the legacy upload batches them). */
@Serializable
data class ToneAnswersBody(val answers: List<ToneEarAnswer>)

@Serializable
data class ToneAnswersResult(val accepted: List<String> = emptyList(), val stored: Int = 0, val rejected: List<String> = emptyList())

/** `POST /api/me/tone-ear/answers` — idempotent by answer id (worker routes/tone-ear.ts). */
suspend fun Api.uploadToneAnswers(answers: List<ToneEarAnswer>): ToneAnswersResult =
    post<ToneAnswersBody, ToneAnswersResult>("/api/me/tone-ear/answers", ToneAnswersBody(answers))
