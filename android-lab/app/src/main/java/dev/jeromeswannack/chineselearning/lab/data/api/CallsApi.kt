package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement

// Video calls (package J) — worker/src/routes/calls.ts, web: frontend/src/api/calls.ts + types/calls.ts.

@Serializable
data class CallListItemDto(
    val id: String,
    val relationship_id: String? = null,
    val created_by: String = "",
    val title: String? = null,
    /** live | ended */
    val status: String = "ended",
    /** none | waiting_uploads | transcribing | summarizing | done | failed */
    val processing_status: String = "none",
    val started_at: Long? = null,
    val ended_at: Long? = null,
    val created_at: String = "",
    /** The lesson it belongs to (calls within two hours of each other since round 5, shared/calls/lessons.ts): the list shows one entry per lesson. */
    val lesson_id: String? = null,
    val other_user_name: String? = null,
    val segment_count: Int = 0,
    val has_summary: Boolean = false,
    /** Who is connected to the call's room right now (live calls; absent from an older server). */
    val present_user_ids: List<String>? = null,
)

@Serializable
data class CallInfoDto(
    val id: String,
    val relationship_id: String? = null,
    val created_by: String = "",
    val title: String? = null,
    val status: String = "ended",
    val processing_status: String = "none",
    val processing_error: String? = null,
    val started_at: Long? = null,
    val ended_at: Long? = null,
    val created_at: String = "",
)

@Serializable
data class CallParticipantDto(val id: String, val name: String? = null, val email: String = "", val picture_url: String? = null) {
    val displayName: String get() = name?.takeIf { it.isNotBlank() } ?: email.substringBefore('@')
}

@Serializable
data class CallPieceDto(
    val id: String,
    /** Which call of the lesson it was recorded in. */
    val call_id: String? = null,
    val user_id: String = "",
    val piece_index: Int = 0,
    val started_at: Long = 0,
    val duration_ms: Long? = null,
    /** recording | ready | queued | transcribing | done | failed */
    val status: String = "recording",
    val error: String? = null,
    val provider: String? = null,
    val audio_url: String? = null,
)

@Serializable
data class CallReportWordDto(
    val hanzi: String,
    val pinyin: String = "",
    val english: String = "",
    val fun_facts: String? = null,
    val sentence_clue: String? = null,
    val sentence_clue_pinyin: String? = null,
    val sentence_clue_translation: String? = null,
    val from_call: String? = null,
)

@Serializable
data class CallCorrectionDto(val said: String = "", val better: String = "", val pinyin: String? = null, val explanation: String = "")

@Serializable
data class CallReportDto(
    val summary: String = "",
    val topics: List<String> = emptyList(),
    val vocabulary: List<CallReportWordDto> = emptyList(),
    val corrections: List<CallCorrectionDto> = emptyList(),
    val follow_ups: List<String> = emptyList(),
)

@Serializable
data class TranscriptSegmentDto(
    val id: String,
    val user_id: String = "",
    val piece_id: String = "",
    val start_ms: Long = 0,
    val end_ms: Long = 0,
    val text: String = "",
    val language: String? = null,
    val pinyin: String? = null,
    val translation: String? = null,
)

@Serializable
data class CallChatDto(val id: String, val user_id: String = "", val name: String = "", val text: String = "", val at: Long = 0)

/** One call of a lesson (GET /api/calls/:id `lesson.calls`). */
@Serializable
data class CallLessonCallDto(
    val id: String,
    val status: String = "ended",
    val created_by: String = "",
    val started_at: Long? = null,
    val ended_at: Long? = null,
    val created_at: String = "",
)

/** The lesson a call is part of: its calls in order; the transcript, board, chat, pieces and report cover all of them. */
@Serializable
data class CallLessonDto(
    val id: String,
    val started_at: Long = 0,
    val last_ended_at: Long? = null,
    val processing_status: String = "none",
    val calls: List<CallLessonCallDto> = emptyList(),
)

@Serializable
data class CallDetailDto(
    val call: CallInfoDto,
    /** The whole lesson (null from an older server, or a call without a lesson). */
    val lesson: CallLessonDto? = null,
    val participants: List<CallParticipantDto> = emptyList(),
    /** Whiteboard items (shared/calls/board.ts) — parsed with core CallBoard.parseItems. */
    val board: JsonArray = JsonArray(emptyList()),
    /** What was typed on the shared text board (shared/calls/textDoc.ts). */
    val board_text: String = "",
    val chat: List<CallChatDto> = emptyList(),
    val report: CallReportDto? = null,
    val pieces: List<CallPieceDto> = emptyList(),
    val transcript: List<TranscriptSegmentDto> = emptyList(),
    val transcriber: String = "",
    /** The connection log both sides reported (shared/calls/connection.ts CallDiagEntry). */
    val diagnostics: List<CallDiagDto> = emptyList(),
    /** In-call activities played in the lesson (shared/call-activities), oldest first (absent from an older server). */
    val activities: List<CallActivityDto> = emptyList(),
    /** 🎯 Structures the student aimed to use in the lesson (shared/calls/goals.ts CallGoal JSON; parse with core CallGoals). */
    val goals: JsonArray = JsonArray(emptyList()),
    /** 🎲 Game feedback for the lesson's in-call games (shared/call-activities/gameFeedback.ts), oldest first. */
    val game_feedback: List<dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback.Item> = emptyList(),
)

/** One in-call activity's record (worker services/calls/activities.ts `CallActivityResult`); [summary] = core ActivitySummary. */
@Serializable
data class CallActivityDto(
    val id: String = "",
    val call_id: String = "",
    val activity_id: String = "",
    val kind: String = "",
    val title: String = "",
    val started_by: String? = null,
    val started_at: Long = 0,
    val updated_at: Long = 0,
    val summary: dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySummary = dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySummary(),
)

/** One connection event: when (ms, reporter's clock), kind (pc / ice / room / restart / route / media / join / peer), who. */
@Serializable
data class CallDiagDto(val t: Long = 0, val kind: String = "", val detail: String = "", val user_id: String = "", val name: String = "")

@Serializable
data class IceServerDto(val urls: JsonElement, val username: String? = null, val credential: String? = null)

@Serializable
data class CallJoinDto(val ticket: String, val ws_path: String, val ice_servers: List<IceServerDto> = emptyList(), val turn: Boolean = false)

@Serializable
private data class CallsListDto(val calls: List<CallListItemDto> = emptyList())

@Serializable
data class NewCallRequest(val relationship_id: String? = null, val title: String? = null)

@Serializable
private data class NewCallDto(val call: CallInfoDto)

@Serializable
data class FlashcardsRequest(val deck_id: String? = null, val deck_name: String? = null, val words: List<CallReportWordDto>)

@Serializable
data class FlashcardsFailureDto(val index: Int = 0, val hanzi: String = "", val error: String = "")

@Serializable
data class FlashcardsResultDto(
    val deck_id: String,
    val created: Int = 0,
    val failed: List<FlashcardsFailureDto> = emptyList(),
    /** Since source decks: the deck's name, its key ("practice") and the new notes ("Change" moves them). */
    val deck_name: String? = null,
    val source_key: String? = null,
    val note_ids: List<String> = emptyList(),
)

@Serializable
/** Create, then send: auto_share stays false — the tutor sends what was made from the job card. */
data class CallHomeworkRequest(val priority: String = "core", val auto_share: Boolean = false, val log_lesson: Boolean = true)

@Serializable
private data class CallJobsDto(val jobs: List<SessionJobDto> = emptyList())

/** 202 `{ job }` new; 200 `{ job, jobs, existing: true }` when the lesson's homework is already made. */
@Serializable
data class CallHomeworkResultDto(val job: SessionJobDto, val jobs: List<SessionJobDto>? = null, val existing: Boolean = false)

@Serializable
data class RegisterPieceBody(val id: String, val piece_index: Int, val started_at: Long, val mime_type: String)

@Serializable
data class ClosePieceBody(val chunk_count: Int, val duration_ms: Long)

private fun callPath(id: String) = "/api/calls/${enc(id)}"

suspend fun Api.listCalls(): List<CallListItemDto> = get<CallsListDto>("/api/calls").calls

suspend fun Api.createCall(relationshipId: String?, title: String? = null): CallInfoDto = post<NewCallRequest, NewCallDto>("/api/calls", NewCallRequest(relationshipId, title)).call

suspend fun Api.getCall(id: String): CallDetailDto = get(callPath(id))

suspend fun Api.deleteCall(id: String) = delete<Unit>(callPath(id))

suspend fun Api.joinCall(id: String): CallJoinDto = post("${callPath(id)}/join")

suspend fun Api.endCall(id: String) = post<Unit>("${callPath(id)}/end")

suspend fun Api.processCall(id: String) = post<Unit>("${callPath(id)}/process")

suspend fun Api.makeCallFlashcards(id: String, body: FlashcardsRequest): FlashcardsResultDto = post("${callPath(id)}/flashcards", body)

suspend fun Api.callHomework(id: String): List<SessionJobDto> = get<CallJobsDto>("${callPath(id)}/homework").jobs

@Serializable
data class BoardGlossBody(val text: String, val direction: String)

/** direction "zh": pinyin + english; "en" (English typed): chinese + pinyin. */
@Serializable
data class BoardGlossDto(val pinyin: String = "", val english: String = "", val chinese: String = "")

/**
 * The text board's tab-complete (cached server-side): [direction] "zh" = pinyin + meaning of the Chinese
 * typed, "en" = the Chinese + its pinyin for English typed. 503 without a key / 429 when asked too often.
 */
suspend fun Api.glossBoardText(id: String, text: String, direction: String): BoardGlossDto =
    post("${callPath(id)}/gloss", BoardGlossBody(text, direction))

@Serializable
data class GoalCheckBody(val name: String, val line: String? = null, val meaning: String? = null, val fixed: List<String>, val sentence: String)

@Serializable
data class GoalCheckDto(val ok: Boolean = true, val reason: String = "", val cached: Boolean = false)

/** 🎯 Is the structure really used in what he said (one small model check; 503 = no answer → count the words' match)? */
suspend fun Api.checkCallGoal(id: String, body: GoalCheckBody): GoalCheckDto = post("${callPath(id)}/goals/check", body)

/** 🎲 The call's student's best per in-call game (the games menu's ★) — to him, or to his tutor. */
@Serializable
data class GameBestsDto(val student_id: String = "", val bests: List<dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.GameBest> = emptyList())

suspend fun Api.gameBests(id: String): GameBestsDto = get("${callPath(id)}/game-bests")

/** 🕘 My game history (GET /api/me/game-history): every play, its game feedback with the "Got it" marks, my bests. */
suspend fun Api.myGameHistory(): dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory.History = get("/api/me/game-history")

/** 🕘 A student's game history, for their tutor (read-only). */
suspend fun Api.studentGameHistory(relId: String): dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory.History =
    get("/api/relationships/${java.net.URLEncoder.encode(relId, "UTF-8")}/game-history")

/** 🎲 Game feedback: a finished round from the student's phone (POST /api/calls/:id/game-feedback). */
@Serializable
data class GameRoundBody(
    val session_id: String,
    val activity_id: String,
    val activity_title: String,
    val round: Int,
    val round_title: String,
    val heard: String,
    val english: List<String>,
)

@Serializable
data class GameRoundResultDto(val verdict: String = "none", val waiting: Int = 0)

suspend fun Api.postGameRound(id: String, body: GameRoundBody): GameRoundResultDto = post("${callPath(id)}/game-feedback", body)

/** Homework is made once per LESSON: an existing (not failed / cancelled) job for any of its calls comes back with `existing`. */
suspend fun Api.makeCallHomework(id: String): CallHomeworkResultDto = post("${callPath(id)}/homework", CallHomeworkRequest())

/** Upload paths (queued through the Outbox by data/calls/CallUploads.kt). */
object CallPaths {
    fun pieces(callId: String) = "${callPath(callId)}/pieces"
    fun chunk(callId: String, pieceId: String, idx: Int) = "${callPath(callId)}/pieces/${enc(pieceId)}/chunks/$idx"
    fun close(callId: String, pieceId: String) = "${callPath(callId)}/pieces/${enc(pieceId)}/close"
    fun prefix(callId: String) = "${callPath(callId)}/"
}

// ---- board pages (shared/calls/pages.ts; worker/src/routes/board-pages.ts) — read-only outside a call

/** One page of a relationship's board with its text (numbered in strip order). */
@Serializable
data class BoardPageDto(
    val id: String,
    val number: Int = 0,
    val title: String? = null,
    val text: String = "",
    val chars: Int = 0,
    val created_at: Long = 0,
    val updated_at: Long = 0,
    val call_id: String? = null,
    /** Only on `GET /api/me/board-pages` (null: a solo test call's page). */
    val relationship_id: String? = null,
    /** 🖼 The page's pictures and link cards (core BoardItems.parseItems; absent from an older server). */
    val items: kotlinx.serialization.json.JsonElement? = null,
)

@Serializable
data class BoardPagesDto(val pages: List<BoardPageDto> = emptyList())

/** A page a call opened / wrote on, with its text when the call ended; [number] null = deleted since. */
@Serializable
data class CallBoardPageDto(val page_id: String, val number: Int? = null, val title: String? = null, val text: String = "", val edited: Boolean = false)

@Serializable
private data class CallBoardPagesDto(val pages: List<CallBoardPageDto> = emptyList())

suspend fun Api.relationshipBoardPages(relId: String): List<BoardPageDto> = get<BoardPagesDto>("/api/relationships/${enc(relId)}/board-pages").pages

/** Every page I can see (each with `relationship_id`) — the offline cache. */
suspend fun Api.myBoardPages(): List<BoardPageDto> = get<BoardPagesDto>("/api/me/board-pages").pages

suspend fun Api.callBoardPages(callId: String): List<CallBoardPageDto> = get<CallBoardPagesDto>("${callPath(callId)}/board-pages").pages
