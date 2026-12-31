package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/* 👂 Things you misheard (docs/TONES.md) — worker routes/misheard.ts. */

/** `POST /api/me/misheard` (what the outbox sends) and the answer of `GET /api/me/misheard`. */
@Serializable
data class MisheardDto(val pairs: List<MisheardPair> = emptyList(), val answers: List<MisheardAnswer> = emptyList())

const val MISHEARD_PATH = "/api/me/misheard"

/** His pairs (removed ones too, `deleted`) and newest answers, from every device. */
suspend fun Api.misheard(): MisheardDto = get(MISHEARD_PATH)

@Serializable
data class MisheardPrepareBody(val heard: String, val said_english: String? = null, val sentence_id: String? = null, val only: String)

@Serializable
data class MisheardPreparedDto(val voice: String? = null, val english: String? = null)

@Serializable
data class MisheardTakeBody(val text: String, val avoid: List<String>, val ahead: Boolean)

@Serializable
data class MisheardTakeDto(val audio_base64: String, val voice: String)

/** `POST /api/me/misheard/take` — a NEW recording of a sentence in a random voice (not one of `avoid` when there is another); null = not now. */
suspend fun Api.misheardTake(body: MisheardTakeBody, maxMs: Long = 12_000): MisheardTakeDto? {
    val res = send("POST", "$MISHEARD_PATH/take", json.encodeToString(MisheardTakeBody.serializer(), body), maxMs)
    return if (res.ok) runCatching { json.decodeFromString(MisheardTakeDto.serializer(), res.body) }.getOrNull() else null
}

/** `POST /api/me/misheard/prepare` — [MisheardPrepareBody.only] "voice" (quick) or "english" (one small model call); null = none to be had. */
suspend fun Api.prepareMisheard(body: MisheardPrepareBody, maxMs: Long): MisheardPreparedDto? {
    val res = send("POST", "$MISHEARD_PATH/prepare", json.encodeToString(MisheardPrepareBody.serializer(), body), maxMs)
    return if (res.ok) runCatching { json.decodeFromString(MisheardPreparedDto.serializer(), res.body) }.getOrNull() else null
}
