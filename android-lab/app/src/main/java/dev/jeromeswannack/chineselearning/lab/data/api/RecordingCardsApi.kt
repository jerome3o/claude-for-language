package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/* ✨ Make flashcards from a recording — worker routes/recording-cards.ts (docs/REAL_VOICES.md "Flashcards from a
 * recording"). Shapes: shared/recording-cards (RecordingCardsJob, RecordingCardItem, RecordingCardsAdded). */

@Serializable
data class RecordingLineDto(val i: Int = 0, val start_ms: Long = 0, val end_ms: Long = 0, val text: String = "", val pinyin: String? = null, val english: String? = null)

@Serializable
data class RecordingCardItemDto(
    val id: String,
    /** word | phrase | name */
    val kind: String = "word",
    val hanzi: String,
    val pinyin: String = "",
    val english: String = "",
    val fun_facts: String = "",
    val sentence_clue: String? = null,
    val line: RecordingLineDto? = null,
    val already_have: Boolean = false,
    val count: Int? = null,
)

@Serializable
data class RecordingCardsJobDto(
    val id: String,
    val src: String = "",
    val kind: String = "video",
    /** queued | running | ready | failed */
    val status: String = "queued",
    val progress: String? = null,
    val error: String? = null,
    val title: String = "",
    val label: String? = null,
    val default_deck_name: String = "",
    val items: List<RecordingCardItemDto> = emptyList(),
)

@Serializable
data class RecordingCardsJobResponse(val job: RecordingCardsJobDto)

@Serializable
data class RecordingCardsStartBody(val src: String, val fresh: Boolean = false)

@Serializable
data class RecordingCardsAddBody(val item_ids: List<String>, val deck_id: String? = null, val deck_name: String? = null)

@Serializable
data class RecordingCardsFailedDto(val hanzi: String = "", val error: String = "")

@Serializable
data class RecordingCardsAddedDto(
    val deck_id: String,
    val deck_name: String = "",
    val created: Int = 0,
    val note_ids: List<String> = emptyList(),
    val failed: List<RecordingCardsFailedDto> = emptyList(),
)

/** The suggestions for a recording (`video:<id>` / `upload:<id>` / `podcast:<id>`): the last ones, or a new job (`fresh`). */
suspend fun Api.startRecordingCards(src: String, fresh: Boolean = false): RecordingCardsJobDto =
    post<RecordingCardsStartBody, RecordingCardsJobResponse>("/api/recording-cards", RecordingCardsStartBody(src, fresh)).job

suspend fun Api.recordingCardsJob(id: String): RecordingCardsJobDto = get<RecordingCardsJobResponse>("/api/recording-cards/${rcSeg(id)}").job

suspend fun Api.addRecordingCards(id: String, body: RecordingCardsAddBody): RecordingCardsAddedDto = post("/api/recording-cards/${rcSeg(id)}/add", body)

private fun rcSeg(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
