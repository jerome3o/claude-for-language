package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.serializer

// The tutor-student / Claude chat (package E; web: pages/ChatPage.tsx,
// MessageDiscussionModal, api/client.ts). Sending needs a connection — like the web, nothing is queued.

@Serializable
data class ChatSenderDto(val id: String = "", val name: String? = null, val picture_url: String? = null)

@Serializable
data class ChatReplyToDto(val id: String, val content: String = "", val sender: ChatSenderDto = ChatSenderDto(), val deleted_at: String? = null)

@Serializable
data class ReactionUserDto(val id: String, val name: String? = null)

@Serializable
data class ReactionDto(val emoji: String, val users: List<ReactionUserDto> = emptyList(), val count: Int = 0)

@Serializable
data class ChatMessageDto(
    val id: String,
    val conversation_id: String = "",
    val sender_id: String = "",
    val content: String = "",
    val created_at: String = "",
    val check_status: String? = null,
    val check_feedback: String? = null,
    val recording_url: String? = null,
    val reply_to_message_id: String? = null,
    val translation: String? = null,
    val segmentation: String? = null,
    val sender: ChatSenderDto = ChatSenderDto(),
    val reply_to: ChatReplyToDto? = null,
    val reactions: List<ReactionDto> = emptyList(),
    val has_discussion: Boolean = false,
    // ---- PR 2 (docs/CHAT.md): rich messages ----
    /** The sender's idempotency key: a pending bubble with this client id is replaced by this message. */
    val client_id: String? = null,
    /** Set on any change after creation (the `?since=` cursor covers it). */
    val updated_at: String? = null,
    val edited_at: String? = null,
    /** Soft delete: content '' and no attachment — rendered "Message deleted". */
    val deleted_at: String? = null,
    val attachment: ChatAttachmentDto? = null,
    /** `/api/chat-media/<messageId>` when there is an attachment (authenticated GET). */
    val media_url: String? = null,
    val pinned_at: String? = null,
    val pinned_by: String? = null,
    // ---- PR 3 (docs/CHAT.md): learning tools ----
    /** Word chips (`{ text, pinyin, gloss }`) concatenating to the text — null until split / when stale. */
    val words: List<ReaderWordDto>? = null,
    /** content | transcript (the words split `attachment.transcript`). */
    val words_source: String? = null,
    /** The tutor's correction of this (the student's text) message. */
    val correction: ChatCorrectionDto? = null,
    // ---- round 2 PR 3 ----
    /** The message this one was forwarded from — shown as "↪ Forwarded". */
    val forwarded_from: String? = null,
    // ---- photo albums (docs/CHAT.md "Photo albums") ----
    /** Photos picked together share it; the chat draws them as ONE album bubble (ChatBubbles). */
    val album_id: String? = null,
    /** 0-based place in the album as picked. */
    val album_index: Int? = null,
    // ---- auto-check (docs/CHAT.md "Auto-check") ----
    /** The background "Check my Chinese" of this text message — only on the SENDER's own view; null when stale / not checked. */
    val auto_check: AutoCheckDto? = null,
    // ---- system messages (docs/CHAT.md "System messages") ----
    /** A line the app posted on the sender's behalf (core chat/SystemMessages.kt) — drawn as a centred row. */
    val system_kind: String? = null,
    val system_data: kotlinx.serialization.json.JsonElement? = null,
) {
    val isDeleted: Boolean get() = !deleted_at.isNullOrEmpty()
    val isSystem: Boolean get() = !isDeleted && !system_kind.isNullOrEmpty()
    val isImage: Boolean get() = !isDeleted && attachment?.kind == "image"
    val isVoice: Boolean get() = !isDeleted && attachment?.kind == "voice"
    val isFile: Boolean get() = !isDeleted && attachment?.kind == "file"
    val isVideo: Boolean get() = !isDeleted && attachment?.kind == "video"
    val isForwarded: Boolean get() = !forwarded_from.isNullOrEmpty() && !isDeleted
}

/**
 * `ChatAttachment` (docs/CHAT.md PR 2): a photo or a voice message; round 2 PR 3 adds `file`
 * ([name], ≤ 20 MB) and `video` (duration / width / height as the sender's device measured them,
 * 0 = unknown).
 */
@Serializable
data class ChatAttachmentDto(
    val kind: String = "",
    val width: Int = 0,
    val height: Int = 0,
    val bytes: Long = 0,
    val mime: String = "",
    val duration_ms: Long = 0,
    /** pending | done | failed (voice). */
    val transcript_status: String? = null,
    val transcript: String? = null,
    val translation: String? = null,
    /** A file's name (kind file; round 2 PR 3). */
    val name: String? = null,
)

/** How far each side has read (`last_read_at`, ISO); `other` drives "Seen". */
@Serializable
data class ReadStateDto(val me: String? = null, val other: String? = null)

@Serializable
data class MessagesDto(
    val messages: List<ChatMessageDto> = emptyList(),
    /** The next `?since=` cursor (null on an older page). */
    val latest_timestamp: String? = null,
    val read_state: ReadStateDto? = null,
    // ---- a bounded page (docs/CHAT.md "Opening a chat fast"); an older server leaves these out and sends everything ----
    /** There are messages older than this page's first. */
    val has_older: Boolean = false,
    /** Every pinned message of the chat (the newest page only). */
    val pinned: List<ChatMessageDto> = emptyList(),
    /** `since` had more changes than the limit: this is the newest page instead. */
    val reset: Boolean = false,
    /** The chat that answered: another id than the one asked for = it was merged into that chat. */
    val conversation_id: String? = null,
    /** An old Claude practice chat (it lives in its Claude thread now). */
    val is_ai: Boolean = false,
)

/** A page of messages is given up after this long: a chat asks one request at a time, so one that never answers stops the catching up. */
@Volatile internal var chatPageMaxMs = 15_000L

/** At most [limit] messages: the newest, what changed [since], or the ones before [before]. */
suspend fun Api.chatPage(conversationId: String, limit: Int, since: String? = null, before: ChatMessageDto? = null): MessagesDto {
    val res = send(
        "GET",
        "/api/conversations/${enc(conversationId)}/messages?limit=$limit" +
            (since?.let { "&since=${enc(it)}" } ?: "") +
            (before?.let { "&before=${enc(it.created_at)}&before_id=${enc(it.id)}" } ?: ""),
        maxMs = chatPageMaxMs,
    )
    if (!res.ok) throw HttpException(res.code, res.body.take(200), res.body)
    return withContext(Dispatchers.Default) { json.decodeFromString(MessagesDto.serializer(), res.body) }
}

/**
 * The server said this chat isn't there for me (removed, the relationship ended) — as opposed to not
 * answering, failing, or not knowing who I am (401: signed out), which say nothing about the chat.
 */
fun Throwable.isChatGone(): Boolean =
    this is HttpException && (code == 403 || code == 404 || (code == 400 && serverMessage() == "Conversation not found"))

@Serializable
data class SendMessageBody(val content: String, val reply_to_message_id: String? = null, val client_id: String? = null)

/** [clientId] makes the send idempotent (docs/CHAT.md §2): a retry returns the same message. */
suspend fun Api.sendChatMessage(conversationId: String, content: String, replyTo: String?, clientId: String? = null): ChatMessageDto =
    post("/api/conversations/${enc(conversationId)}/messages", SendMessageBody(content, replyTo, clientId))


@Serializable
data class ConversationTtsBody(val text: String, val voice_id: String? = null, val voice_speed: Double? = null, val message_id: String? = null)

@Serializable
data class ConversationTtsDto(val audio_base64: String, val content_type: String = "audio/mpeg")

/**
 * The fallback read-aloud: with [messageId] the server resolves the voice itself (shared/chats/voice.ts);
 * chat read-aloud normally goes through `/api/practice/tts` with the voice resolved on the phone.
 */
suspend fun Api.conversationTts(conversationId: String, text: String, voiceId: String?, speed: Double?, messageId: String? = null): ConversationTtsDto =
    post("/api/conversations/${enc(conversationId)}/tts", ConversationTtsBody(text, voiceId, speed, messageId))

/** A card Claude suggests (GeneratedNoteWithContext). */
@Serializable
data class SuggestedCard(
    val hanzi: String,
    val pinyin: String = "",
    val english: String = "",
    val fun_facts: String? = null,
    val context: String? = null,
)

@Serializable
data class CheckResultDto(val status: String, val feedback: String = "", val corrections: List<SuggestedCard>? = null)

suspend fun Api.checkChatMessage(messageId: String): CheckResultDto = exchange("POST", "/api/messages/${enc(messageId)}/check", "{}", CheckResultDto.serializer())

@Serializable
data class TranslateCardDto(val translation: String = "", val flashcard: SuggestedCard)

suspend fun Api.translateMessageCard(messageId: String): TranslateCardDto = post("/api/messages/${enc(messageId)}/translate-flashcard")

@Serializable
data class SegmentChunk(val hanzi: String, val pinyin: String = "", val english: String = "")

@Serializable
data class ChatBreakdownDto(val hanzi: String = "", val pinyin: String = "", val english: String = "", val chunks: List<SegmentChunk> = emptyList())


@Serializable
data class TranslationDto(val translation: String = "")

/** The message menu's Translate: one short reply, cached on the message for both people (routes/message-translate.ts). */
suspend fun Api.translateMessage(messageId: String): TranslationDto = post("/api/messages/${enc(messageId)}/translate")

@Serializable
data class ResponseOptionsBody(val intendedMeaning: String, val guess: String? = null)

@Serializable
data class ResponseOptionsDto(val explanation: String? = null, val options: List<SuggestedCard> = emptyList())

suspend fun Api.responseOptions(conversationId: String, intended: String, guess: String?): ResponseOptionsDto =
    post("/api/conversations/${enc(conversationId)}/generate-response-options", ResponseOptionsBody(intended, guess))

@Serializable
data class ReactionBody(val emoji: String)

@Serializable
data class ReactionAnswer(val added: Boolean = false)

suspend fun Api.toggleReaction(messageId: String, emoji: String): ReactionAnswer = post("/api/messages/${enc(messageId)}/reactions", ReactionBody(emoji))


// Discuss with Claude is a Claude thread now (ui/claude/DiscussClaudeSheet.kt, context chat_message);
// the old `/api/messages/:id/discuss|discussion` stay on the server for older builds only.

// ---------------- saving cards ----------------

/** POST /api/decks/:id/notes with the chat's `context` (the content service makes the cards + audio). */
@Serializable
data class ChatNoteBody(val hanzi: String, val pinyin: String, val english: String, val fun_facts: String? = null, val context: String? = null)

@Serializable
data class CreatedNoteDto(
    val id: String = "",
    /** When the deck was a source deck ref (`source:chats`): the deck it resolved to. */
    val deck: SourceDeckDto? = null,
)

suspend fun Api.addChatNote(deckId: String, card: ChatNoteBody): CreatedNoteDto = post("/api/decks/${enc(deckId)}/notes", card)

// ---------------- PR 2: edit / delete / pin / media ----------------

@Serializable
data class EditMessageBody(val content: String)

/** `PATCH /api/messages/:id` — sender only; returns the updated message. */
suspend fun Api.editChatMessage(messageId: String, content: String): ChatMessageDto = patch("/api/messages/${enc(messageId)}", EditMessageBody(content))

/** `DELETE /api/messages/:id` — sender only; soft delete (idempotent); returns the deleted message. */
suspend fun Api.deleteChatMessage(messageId: String): ChatMessageDto = exchange("DELETE", "/api/messages/${enc(messageId)}", null, ChatMessageDto.serializer())

@Serializable
data class PinBody(val pinned: Boolean)

/** `POST /api/messages/:id/pin` — either participant; returns the updated message. */
suspend fun Api.pinChatMessage(messageId: String, pinned: Boolean): ChatMessageDto = post("/api/messages/${enc(messageId)}/pin", PinBody(pinned))

/**
 * `POST /api/conversations/:id/media?kind=image|voice&client_id=&caption=&reply_to_message_id=&duration_ms=` —
 * the raw body is the photo / recording. Queued through the outbox (enqueueRaw), so the path carries everything.
 */
fun chatMediaUploadPath(
    conversationId: String,
    kind: String,
    clientId: String,
    caption: String? = null,
    replyTo: String? = null,
    durationMs: Long? = null,
    /** A file's name (kind file). */
    name: String? = null,
    /** A video's shape (kind video; 0 / null = unknown). */
    width: Int? = null,
    height: Int? = null,
    /** A photo of an album (docs/CHAT.md "Photo albums"): the album id, this photo's index, the album's size. */
    album: AlbumRef? = null,
): String =
    buildString {
        append("/api/conversations/${enc(conversationId)}/media?kind=${enc(kind)}&client_id=${enc(clientId)}")
        if (album != null) append("&album_id=${enc(album.id)}&album_index=${album.index}&album_count=${album.count}")
        if (!caption.isNullOrBlank()) append("&caption=${enc(caption)}")
        if (replyTo != null) append("&reply_to_message_id=${enc(replyTo)}")
        if (durationMs != null) append("&duration_ms=$durationMs")
        if (!name.isNullOrEmpty()) append("&name=${enc(name)}")
        if (width != null && width > 0) append("&width=$width")
        if (height != null && height > 0) append("&height=$height")
    }

/** A photo's place in an album: the album id, its 0-based index, the album's size (2–10). */
data class AlbumRef(val id: String, val index: Int, val count: Int)

/**
 * `POST /api/messages/:id/forward` (round 2 PR 3): idempotent by [client_id]. "Forward all" of an
 * album sends each photo with one new [album_id], so it stays one album there (docs/CHAT.md "Photo albums").
 */
@Serializable
data class ForwardBody(
    val conversation_id: String,
    val client_id: String,
    val album_id: String? = null,
    val album_index: Int? = null,
    val album_count: Int? = null,
)

fun chatForwardPath(messageId: String): String = "/api/messages/${enc(messageId)}/forward"

/** Downloads `GET /api/chat-media/:id` (or the message's [mediaUrl]) into [dest] with the session's auth. */
suspend fun Api.downloadChatMedia(mediaUrl: String, dest: java.io.File): Unit = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
    http.newCall(request(mediaUrl).get().build()).execute().use { res ->
        if (res.code == 401) throw dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException()
        if (!res.isSuccessful) throw dev.jeromeswannack.chineselearning.lab.data.HttpException(res.code, "media ${res.code}", null)
        dest.parentFile?.mkdirs()
        val tmp = java.io.File(dest.parentFile, dest.name + ".part")
        res.body!!.byteStream().use { input -> tmp.outputStream().use { input.copyTo(it) } }
        if (!tmp.renameTo(dest)) { tmp.copyTo(dest, overwrite = true); tmp.delete() }
    }
}

// A new deck from the picker: Api.createDeck (DecksApi.kt, package C).

/** The MiniMax voices a Claude conversation can speak with (web: MINIMAX_VOICES). */
val MINIMAX_VOICES: List<Pair<String, String>> = listOf(
    "Chinese (Mandarin)_Gentleman" to "Gentleman (Male, Formal)",
    "Chinese (Mandarin)_Male_Announcer" to "Male Announcer",
    "Chinese (Mandarin)_Southern_Young_Man" to "Southern Young Man",
    "Chinese (Mandarin)_Gentle_Youth" to "Gentle Youth (Male)",
    "Chinese (Mandarin)_Straightforward_Boy" to "Straightforward Boy",
    "Chinese (Mandarin)_Pure-hearted_Boy" to "Pure-hearted Boy",
    "Chinese (Mandarin)_Unrestrained_Young_Man" to "Unrestrained Young Man",
    "Chinese (Mandarin)_Sincere_Adult" to "Sincere Adult (Male)",
    "Chinese (Mandarin)_Humorous_Elder" to "Humorous Elder (Male)",
    "Chinese (Mandarin)_Kind-hearted_Elder" to "Kind-hearted Elder (Male)",
    "Chinese (Mandarin)_Gentle_Senior" to "Gentle Senior (Male)",
    "Chinese (Mandarin)_Sweet_Lady" to "Sweet Lady",
    "Chinese (Mandarin)_Wise_Women" to "Wise Woman",
    "Chinese (Mandarin)_Warm_Bestie" to "Warm Bestie (Female)",
    "Chinese (Mandarin)_Warm_Girl" to "Warm Girl",
    "Chinese (Mandarin)_Crisp_Girl" to "Crisp Girl",
    "Chinese (Mandarin)_Soft_Girl" to "Soft Girl",
    "Chinese (Mandarin)_IntellectualGirl" to "Intellectual Girl",
    "Chinese (Mandarin)_Cute_Spirit" to "Cute Spirit (Female)",
    "Chinese (Mandarin)_Lyrical_Voice" to "Lyrical Voice (Female)",
    "Chinese (Mandarin)_Kind-hearted_Antie" to "Kind-hearted Auntie",
    "Chinese (Mandarin)_Radio_Host" to "Radio Host",
)

// ---------------- PR 3: learning tools in the chat (docs/CHAT.md) ----------------

/** `{ text, note, by, at }` — the tutor's corrected version of a message. */
@Serializable
data class ChatCorrectionDto(val text: String = "", val note: String? = null, val by: String = "", val at: String = "")

// ---------------- auto-check: "How to say it better" (shared/chats/autoCheck.ts) ----------------

/** `AutoCheckCard`: a card the sheet hands to the add-card sheet as it is (CARD_STANDARD fields). */
@Serializable
data class AutoCheckCardDto(val hanzi: String = "", val pinyin: String = "", val english: String = "", val fun_facts: String = "")

/** `AutoCheckMistake`: the span written ("" = something missing), what it should be, why, and a card for the fix. */
@Serializable
data class AutoCheckMistakeDto(val quote: String = "", val fix: String = "", val why: String = "", val card: AutoCheckCardDto? = null)

/** `AutoCheckAlternative`: a more natural way to say it. */
@Serializable
data class AutoCheckAlternativeDto(val hanzi: String = "", val pinyin: String = "", val english: String = "", val note: String? = null)

/** `AutoCheckResult`: about [text] exactly (served only while the message still says it); status 'ok' | 'improvable'. */
@Serializable
data class AutoCheckDto(
    val text: String = "",
    val status: String = "",
    val corrected: String = "",
    val corrected_pinyin: String = "",
    val corrected_english: String = "",
    val mistakes: List<AutoCheckMistakeDto> = emptyList(),
    val alternative: AutoCheckAlternativeDto? = null,
    val severity: String? = null,
    val card: AutoCheckCardDto? = null,
    val checked_at: String = "",
)

@Serializable
data class MessageWordsDto(val words: List<ReaderWordDto>? = null, val source: String? = null, val cached: Boolean = false)

/** `POST /api/messages/:id/words` — the message's word chips, made now when missing (null = no Chinese / not transcribed). */
suspend fun Api.messageWords(messageId: String): MessageWordsDto = post("/api/messages/${enc(messageId)}/words")

@Serializable
data class ProposeFlashcardsBody(val message_ids: List<String>? = null, val since: String? = null, val focus: String? = null)

@Serializable
data class ProposedCardDto(
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val fun_facts: String = "",
    val sentence_clue: String? = null,
    val sentence_clue_pinyin: String? = null,
    val sentence_clue_translation: String? = null,
    val already_have: Boolean = false,
    val source_message_id: String? = null,
)

@Serializable
data class ProposedCardsDto(val cards: List<ProposedCardDto> = emptyList())

/** `POST /api/conversations/:id/flashcards/propose` — Claude's cards from these messages (nothing saved). */
suspend fun Api.proposeChatFlashcards(conversationId: String, body: ProposeFlashcardsBody): ProposedCardsDto =
    post("/api/conversations/${enc(conversationId)}/flashcards/propose", body)

@Serializable
data class CorrectionBody(val text: String, val note: String? = null)

/** `PUT /api/messages/:id/correction` — the tutor's correction (returns the message). */
suspend fun Api.setMessageCorrection(messageId: String, text: String, note: String?): ChatMessageDto =
    exchange("PUT", "/api/messages/${enc(messageId)}/correction", encode(CorrectionBody(text, note)), ChatMessageDto.serializer())

suspend fun Api.clearMessageCorrection(messageId: String): ChatMessageDto =
    exchange("DELETE", "/api/messages/${enc(messageId)}/correction", null, ChatMessageDto.serializer())

@Serializable
data class BatchNotesBody(val notes: List<NewNoteBody>)

@Serializable
data class BatchFailureDto(val index: Int = 0, val hanzi: String = "", val error: String = "")

@Serializable
data class BatchCreatedDto(val id: String = "", val hanzi: String = "")

/** With `skip_existing=1`: a row not added because the word is already in one of my decks. */
@Serializable
data class BatchExistingDto(val index: Int = 0, val hanzi: String = "", val note_id: String = "", val deck_name: String = "")

@Serializable
data class BatchNotesDto(
    val created: List<BatchCreatedDto> = emptyList(),
    val failed: List<BatchFailureDto> = emptyList(),
    val existing: List<BatchExistingDto> = emptyList(),
    /** When the deck was a source deck ref (`source:chats`): the deck it resolved to. */
    val deck: SourceDeckDto? = null,
)

/** `POST /api/decks/:id/notes/batch` — every row stands alone; failures come back by index. */
suspend fun Api.addNotesBatch(deckId: String, notes: List<NewNoteBody>, skipExisting: Boolean = false): BatchNotesDto =
    post("/api/decks/${enc(deckId)}/notes/batch" + (if (skipExisting) "?skip_existing=1" else ""), BatchNotesBody(notes))

@Serializable
data class CoachSentenceBody(val sentence: String)

/** `POST /api/sentence/coach` — the composer's ✓ "Check my Chinese" (correction + short critique). */
suspend fun Api.coachDraft(sentence: String): CoachResultDto = post("/api/sentence/coach", CoachSentenceBody(sentence))
