package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/**
 * 💬 Conversation helper (worker routes/conversation-help.ts, docs/CONVERSATION_HELPER.md): the struggle
 * check and the saved sessions. Shapes mirror shared/conversation/sessions.ts.
 */
@Serializable
data class StruggleTriggerDto(val kind: String, val target: String? = null)

@Serializable
data class StruggleLineDto(val role: String, val text: String)

@Serializable
data class StruggleRequestDto(val trigger: StruggleTriggerDto, val lines: List<StruggleLineDto>)

@Serializable
data class StruggleAnswerDto(val show: Boolean = false, val hanzi: String = "", val pinyin: String = "", val english: String = "", val why: String = "")

/** POST /api/conversation-help/searching — "is he searching for a word?" (one Jev question, a router). */
@Serializable
data class SearchingRequestDto(val lines: List<StruggleLineDto>)

@Serializable
data class SearchingAnswerDto(val outcome: String? = null, val p_yes: Double = 0.0, val ms: Long = 0, val reason: String? = null)

/** POST /api/conversation-help/find-word — the word he is looking for (the dictionary, else one small model call). */
@Serializable
data class FindWordRequestDto(val trigger: StruggleTriggerDto, val lines: List<StruggleLineDto>)

@Serializable
data class FoundWordDto(
    val found: Boolean = false,
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val confidence: Double = 0.0,
    val source: String = "none",
)

@Serializable
data class ConversationWordDto(
    val id: String,
    val hanzi: String,
    val pinyin: String = "",
    val english: String = "",
    val sentence: String = "",
    val speaker_role: String = "unknown",
    val reason: String = "unknown",
    val at: String,
)

@Serializable
data class ConversationLineDto(
    val role: String,
    val text: String,
    val at: String,
    /** ms into the kept recording ("🎙 Keep the audio" only). */
    val start_ms: Long? = null,
    val end_ms: Long? = null,
)

@Serializable
data class ConversationSessionDto(
    val id: String,
    val kind: String = "table",
    val call_id: String? = null,
    val started_at: String,
    val ended_at: String? = null,
    val minutes: Int = 0,
    val words: List<ConversationWordDto> = emptyList(),
    val transcript: List<ConversationLineDto>? = null,
    /** Server only: the kept recording is stored. */
    val has_audio: Boolean = false,
)

@Serializable
data class ConversationSessionEnvelope(val session: ConversationSessionDto)

@Serializable
data class ConversationSummaryDto(
    val id: String,
    val kind: String = "table",
    val call_id: String? = null,
    val started_at: String,
    val ended_at: String? = null,
    val minutes: Int = 0,
    val word_count: Int = 0,
    val has_transcript: Boolean = false,
    val has_audio: Boolean = false,
)

@Serializable
data class ConversationSummariesDto(val sessions: List<ConversationSummaryDto> = emptyList())

suspend fun Api.checkStruggle(body: StruggleRequestDto): StruggleAnswerDto = post("/api/conversation-help/struggle", body)

suspend fun Api.checkSearching(body: SearchingRequestDto): SearchingAnswerDto = post("/api/conversation-help/searching", body)

suspend fun Api.findConversationWord(body: FindWordRequestDto): FoundWordDto = post("/api/conversation-help/find-word", body)

suspend fun Api.conversationSessions(callId: String? = null): ConversationSummariesDto =
    get("/api/conversation-sessions${if (callId != null) "?call_id=${enc(callId)}" else ""}")

@Serializable
data class CallWordsDto(val words: List<ConversationWordDto> = emptyList())

suspend fun Api.callWords(callId: String): CallWordsDto = get("/api/conversation-sessions/call-words?call_id=${enc(callId)}")

suspend fun Api.conversationSession(id: String): ConversationSessionEnvelope = get("/api/conversation-sessions/${enc(id)}")

suspend fun Api.deleteConversationSession(id: String): DeletedDto = delete("/api/conversation-sessions/${enc(id)}")

@Serializable
data class ConversationProposeBody(val session_id: String? = null, val call_id: String? = null, val word_ids: List<String>? = null)

/** "Make flashcards from this conversation": the chat's proposals for popped words (source_message_id = word id). */
suspend fun Api.proposeConversationFlashcards(body: ConversationProposeBody): ProposedCardsDto =
    post("/api/conversation-sessions/flashcards/propose", body)

@Serializable
data class ConversationLinkDto(val note_id: String, val word_id: String)

@Serializable
data class ConversationLinksBody(val links: List<ConversationLinkDto>)

@Serializable
data class LinkedDto(val linked: Int = 0)

/** The notes just made, linked back to the words (and the kept audio's moment) they came from. */
suspend fun Api.linkConversationNotes(links: List<ConversationLinkDto>): LinkedDto =
    post("/api/conversation-sessions/links", ConversationLinksBody(links))

suspend fun Api.deleteConversationWord(sessionId: String, wordId: String): DeletedDto =
    delete("/api/conversation-sessions/${enc(sessionId)}/words/${enc(wordId)}")
