package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentenceSet
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/* 🎧 Tone ear (docs/TONES.md) — the In a sentence frames, the same endpoint as the web's services/toneEar.ts (worker routes/tone-ear.ts). */

@Serializable
data class ToneSentencesDto(val sets: List<ToneSentenceSet> = emptyList(), val pending: Int = 0, val queued: Int = 0)

@Serializable
class ToneSentencesBody

/** `POST /api/tone-ear/sentences` — opening Tone ear: the server writes the missing groups' sentences (a few a day). */
suspend fun Api.prepareToneSentences(): ToneSentencesDto = post<ToneSentencesBody, ToneSentencesDto>("/api/tone-ear/sentences", ToneSentencesBody())
