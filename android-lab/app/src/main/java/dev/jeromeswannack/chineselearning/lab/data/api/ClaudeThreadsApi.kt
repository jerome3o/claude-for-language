package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.claude.ClaudeChats
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/*
 * Claude threads — `/api/claude/threads*` (worker routes/claude-threads.ts; the shapes of
 * shared/claude/api.ts; the web's api/claudeThreads.ts). Every chat with Claude is a thread in a
 * context (general · card · practice · chat_message); a coach conversation IS a thread (same id).
 */

/** The thread's context descriptor + its badge snapshot (`StoredClaudeContext`). */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class ClaudeContextDto(
    /** Always sent: the API's Json drops defaults, and a context with no kind used to be refused. */
    @EncodeDefault val kind: String = ClaudeChats.GENERAL,
    val note_id: String? = null,
    val card_type: String? = null,
    /** A card thread asked right after a typed answer: `{ answer, correct? }`. */
    val typed: JsonObject? = null,
    val conversation_id: String? = null,
    val scenario: String? = null,
    /** A role-play (practice): who Claude plays, who he is, the level, the persona's voice (the server picks it). */
    val ai_role: String? = null,
    val user_role: String? = null,
    val level: String? = null,
    val voice_id: String? = null,
    val message_id: String? = null,
    /** A reader page's thread: the reader, its page (id + 1-based number), the page's looked-up / misread words. */
    val reader_id: String? = null,
    val page_id: String? = null,
    val page: Int? = null,
    val looked_up: List<String>? = null,
    val said_wrong: List<String>? = null,
    /** A mini lesson exercise's thread: the lesson, the exercise's key + type, his answer (+ its check). */
    val lesson_id: String? = null,
    val exercise_key: String? = null,
    val exercise_type: String? = null,
    val answer: JsonObject? = null,
    val label: String? = null,
    val sublabel: String? = null,
) {
    /** The core rules' view of it (chips, composer, header chip). */
    fun core() = ClaudeChats.Context(
        kind, noteId = note_id, messageId = message_id, conversationId = conversation_id, scenario = scenario, label = label, typed = typed != null,
        readerId = reader_id, pageId = page_id, page = page, lookedUp = looked_up.orEmpty(), saidWrong = said_wrong.orEmpty(),
        lessonId = lesson_id, exerciseKey = exercise_key, exerciseType = exercise_type,
        hasAnswer = answer != null, answerVerdict = (answer?.get("verdict") as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content,
    )

    /** What the API takes (the descriptor without the snapshot). */
    fun descriptor() = copy(label = null, sublabel = null)
}

/** One inbox row (`ClaudeThreadSummary`). */
@Serializable
data class ClaudeThreadDto(
    val id: String,
    val client_id: String? = null,
    val title: String = "",
    val context_kind: String = ClaudeChats.GENERAL,
    val context: ClaudeContextDto = ClaudeContextDto(),
    val first_intent: String? = null,
    val preview: String? = null,
    val last_message_at: String? = null,
    val created_at: String = "",
    val unread: Int = 0,
    val pending: Boolean = false,
    val failed: Boolean = false,
    val read_only: Boolean = false,
    val archived: Boolean = false,
    /** The chat's own "Share with my tutor" choice; null = the account's (core claude.TutorVisibility). */
    val tutor_visible: Boolean? = null,
    val language: String? = null,
    val source: String? = null,
)

/**
 * One message (`ClaudeThreadMessage`). The last four fields are this phone's own: [queued] =
 * written without a connection (in the outbox), [held] = written in a thread that isn't on the
 * server yet (queued once it is, with [send_language]), [seq] = the highest live `claude_turn`
 * frame applied.
 */
@Serializable
data class ClaudeMessageDto(
    val id: String,
    val thread_id: String = "",
    val client_id: String? = null,
    val role: String = "assistant",
    /** text | analysis (a Coach check / explain / translate result, JSON) | mistake_lesson (JSON). */
    val content_type: String = "text",
    val content: String = "",
    val intent: String? = null,
    /** null = done; 'pending' = being written (see [streaming]); 'failed' (see [error]; Retry). */
    val status: String? = null,
    val streaming: Boolean = false,
    val error: String? = null,
    val answer_lang: String? = null,
    val translation: String? = null,
    val tool_results: String? = null,
    /** My message in a card thread: the chat's "check my Chinese" of it (✎, How to say it better), once the server ran it. */
    val auto_check: AutoCheckDto? = null,
    val created_at: String = "",
    val updated_at: String? = null,
    val queued: Boolean = false,
    val held: Boolean = false,
    val seq: Int? = null,
    /** A held message: the answer language it goes with. */
    val send_language: String? = null,
) {
    val isPending: Boolean get() = status == "pending"

    /** The Coach's own shape (its result cards read it). */
    fun asCoach() = CoachMessageDto(id, thread_id, role, content_type, content, tool_results, created_at, status, error, answer_lang, translation)
}

@Serializable
data class ClaudeThreadRes(
    val thread: ClaudeThreadDto,
    val messages: List<ClaudeMessageDto> = emptyList(),
    val server_time: String? = null,
    val existing: Boolean = false,
)

/** `POST /api/claude/threads`: [client_id] = the thread's, [message_client_id] = the first message's; [text] '' = Claude speaks first (a role-play). */
@Serializable
data class ClaudeCreateBody(
    val client_id: String,
    val message_client_id: String,
    val context: ClaudeContextDto,
    val intent: String,
    val text: String,
    val language: String? = null,
    /** A suggestion chip (the app wrote it): not checked. */
    val quick: Boolean? = null,
    /**
     * "Open in Coach" from a chat message (a check / explain in a new chat): my message's stored auto-check is
     * the analysis at once (no Claude call) and opening it again reuses the chat (docs/CHAT.md "Chat ↔ Coach").
     */
    val chat_message_id: String? = null,
    /**
     * "Open in Coach" from a lesson's sentence_making check: `{ words, task?, input?, feedback?, instant?, pills? }` — the
     * thread starts with THAT check as its analysis, no Claude call (docs/STUDY_SESSION.md "Sentence making").
     */
    val sentence_check: kotlinx.serialization.json.JsonObject? = null,
    /** This app can show Translate's "Which do you mean?" (core CoachClarify); set by [createClaudeThread] for a translate. */
    val clarify: Boolean? = null,
)

/**
 * `POST /api/claude/threads/:id/messages`. [typed] (a card thread): the answer typed on this showing
 * of the card — a `{ answer, correct }` object, [kotlinx.serialization.json.JsonNull] = none (clears an
 * older one), null = leave it.
 */
@Serializable
data class ClaudeSendBody(
    val client_id: String,
    val text: String,
    val intent: String = "ask",
    val language: String? = null,
    val quick: Boolean? = null,
    val typed: JsonElement? = null,
    /** A reader thread: the page's looked-up / misread words now (JsonNull = none). */
    val looked_up: JsonElement? = null,
    val said_wrong: JsonElement? = null,
    /** An exercise thread: his answer + its check now (JsonNull = none). */
    val answer: JsonElement? = null,
)

/** `GET /api/claude/threads?…`: the rows; with `?since=`, the ids deleted since too (the Chats tab's list). */
@Serializable
data class ClaudeThreadListRes(
    val threads: List<ClaudeThreadDto> = emptyList(),
    val deleted_ids: List<String> = emptyList(),
    val server_time: String? = null,
)

/** The live `claude_turn` frame (ChatHub, my sockets only): [text] is the WHOLE text so far; keep the highest [seq]. */
@Serializable
data class ClaudeTurnEvent(
    val thread_id: String,
    val message_id: String,
    val seq: Int = 0,
    /** thinking | tool | streaming | done | failed */
    val status: String = "streaming",
    val text: String? = null,
    val tool: String? = null,
    val error: String? = null,
)

const val CLAUDE_THREADS_PATH = "/api/claude/threads"
fun claudeThreadPath(id: String) = "$CLAUDE_THREADS_PATH/${enc(id)}"
fun claudeMessagesPath(id: String) = "${claudeThreadPath(id)}/messages"

suspend fun Api.createClaudeThread(body: ClaudeCreateBody): ClaudeThreadRes =
    post(CLAUDE_THREADS_PATH, if (body.intent == "translate") body.copy(clarify = true) else body)

suspend fun Api.claudeThread(id: String, since: String? = null): ClaudeThreadRes =
    get(claudeThreadPath(id) + (since?.let { "?since=${enc(it)}" } ?: ""))

suspend fun Api.sendClaudeMessage(id: String, body: ClaudeSendBody): ClaudeThreadRes = post(claudeMessagesPath(id), body)

/** One card's threads (Ask Claude on a study card: the resume rule + "Earlier about 银行"). */
suspend fun Api.cardClaudeThreads(noteId: String): ClaudeThreadListRes =
    get("$CLAUDE_THREADS_PATH?context_kind=${ClaudeChats.CARD}&note_id=${enc(noteId)}&limit=50")

/** One reader page's / exercise's threads (`context_ref` = its canonical ref: `reader:page`, `lesson:s0e1`). */
suspend fun Api.contextClaudeThreads(kind: String, ref: String): ClaudeThreadListRes =
    get("$CLAUDE_THREADS_PATH?context_kind=${enc(kind)}&context_ref=${enc(ref)}&limit=20")
/** The Discuss-with-Claude threads (context chat_message): the sheet resumes a message's own. */
suspend fun Api.messageClaudeThreads(): ClaudeThreadListRes =
    get("$CLAUDE_THREADS_PATH?context_kind=${ClaudeChats.CHAT_MESSAGE}&limit=100")

suspend fun Api.retryClaudeMessage(id: String, messageId: String): ClaudeThreadRes =
    exchange("POST", "${claudeMessagesPath(id)}/${enc(messageId)}/retry", "{\"clarify\":true}", ClaudeThreadRes.serializer()) // a first Translate may ask "Which do you mean?" — this app shows it

/** `GET /api/claude/threads?since=&limit=` — the Chats tab's thread list: changed threads + the ids deleted since. */
suspend fun Api.claudeThreadList(since: String? = null, limit: Int = 200): ClaudeThreadListRes =
    get("$CLAUDE_THREADS_PATH?limit=$limit" + (since?.let { "&since=${enc(it)}" } ?: ""))

/**
 * The thread ⋯ → Share with my tutor / Hide from my tutor (null = follow "Your tutor can see").
 * A JsonObject body: the client's Json leaves null properties out, and null is a value here.
 */
@Serializable
data class ClaudeThreadPatchRes(val thread: ClaudeThreadDto)

suspend fun Api.setClaudeThreadTutorVisible(id: String, value: Boolean?): ClaudeThreadPatchRes =
    patch(claudeThreadPath(id), kotlinx.serialization.json.buildJsonObject { put("tutor_visible", kotlinx.serialization.json.JsonPrimitive(value)) })

@Serializable
data class ClaudeTutorVisibilityRes(val claude_tutor_visibility: String = "card_only")

/** Settings → Claude & chat → "Your tutor can see" (null = back to the default, card questions). */
suspend fun Api.setClaudeTutorVisibility(value: String?): ClaudeTutorVisibilityRes =
    put("/api/profile/claude-tutor-visibility", kotlinx.serialization.json.buildJsonObject { put("claude_tutor_visibility", kotlinx.serialization.json.JsonPrimitive(value)) })
