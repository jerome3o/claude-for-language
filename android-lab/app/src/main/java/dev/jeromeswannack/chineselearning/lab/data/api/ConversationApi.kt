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
data class ConversationLineDto(val role: String, val text: String, val at: String)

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
)

@Serializable
data class ConversationSummariesDto(val sessions: List<ConversationSummaryDto> = emptyList())

suspend fun Api.checkStruggle(body: StruggleRequestDto): StruggleAnswerDto = post("/api/conversation-help/struggle", body)

suspend fun Api.conversationSessions(callId: String? = null): ConversationSummariesDto =
    get("/api/conversation-sessions${if (callId != null) "?call_id=${enc(callId)}" else ""}")

@Serializable
data class CallWordsDto(val words: List<ConversationWordDto> = emptyList())

suspend fun Api.callWords(callId: String): CallWordsDto = get("/api/conversation-sessions/call-words?call_id=${enc(callId)}")

suspend fun Api.conversationSession(id: String): ConversationSessionEnvelope = get("/api/conversation-sessions/${enc(id)}")

suspend fun Api.deleteConversationSession(id: String): DeletedDto = delete("/api/conversation-sessions/${enc(id)}")

suspend fun Api.deleteConversationWord(sessionId: String, wordId: String): DeletedDto =
    delete("/api/conversation-sessions/${enc(sessionId)}/words/${enc(wordId)}")
