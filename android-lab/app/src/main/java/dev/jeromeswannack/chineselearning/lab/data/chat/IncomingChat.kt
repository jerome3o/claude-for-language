package dev.jeromeswannack.chineselearning.lab.data.chat

import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.InboxMessageDto
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.serialization.Serializable

/**
 * One chat message to me, whichever way it arrived (docs/CHAT.md §5): an FCM data message,
 * the live socket (ChatHub) or the background inbox check. Notifications dedupe on [messageId].
 */
@Serializable
data class IncomingChat(
    val messageId: String,
    val conversationId: String,
    val relationshipId: String,
    val senderId: String,
    val senderName: String,
    val senderPicture: String? = null,
    val content: String,
    val createdAt: String,
    /** A photo of an album (docs/CHAT.md "Photo albums"): the whole album is ONE notification line. */
    val albumId: String? = null,
) {
    /** The web route the notification opens (`/connections/<rel>/chat/<conv>`). */
    val route: String get() = Routes.chat(relationshipId, conversationId)

    /** The notification line's dedupe key: the message, or its album (every photo of it, however it arrived). */
    val lineKey: String get() = albumId?.takeIf { it.isNotEmpty() }?.let { "album:$conversationId:$it" } ?: messageId

    companion object {
        fun fromInbox(m: InboxMessageDto) = IncomingChat(
            messageId = m.id,
            conversationId = m.conversation_id,
            relationshipId = m.relationship_id,
            senderId = m.sender.id,
            senderName = m.sender.name?.takeIf { it.isNotBlank() } ?: "New message",
            senderPicture = m.sender.picture_url,
            content = m.preview?.takeIf { it.isNotBlank() } ?: previewText(m.content, m.attachment_kind),
            createdAt = m.created_at,
            albumId = m.album_id,
        )

        /**
         * The notification text for a message — the worker's `messagePreviewText` (core
         * ChatFiles.previewText): "📷 Photo[: caption]", "🎤 Voice message", "📄 <name>", "🎬 Video", text as is.
         */
        fun previewText(content: String, attachmentKind: String?, fileName: String? = null): String =
            dev.jeromeswannack.chineselearning.lab.core.ChatFiles.previewText(content, attachmentKind, fileName)

        /** A live `message` event; [albumCount] = the event's `album_count` (a photo of an album: "📷 3 photos"). */
        fun fromMessage(m: ChatMessageDto, relationshipId: String, albumCount: Int? = null) = IncomingChat(
            messageId = m.id,
            conversationId = m.conversation_id,
            relationshipId = relationshipId,
            senderId = m.sender_id.ifEmpty { m.sender.id },
            senderName = m.sender.name?.takeIf { it.isNotBlank() } ?: "New message",
            senderPicture = m.sender.picture_url,
            content = if (!m.album_id.isNullOrEmpty() && albumCount != null && albumCount > 1)
                dev.jeromeswannack.chineselearning.lab.core.chat.ChatInbox.messagePreview(m.content, m.attachment?.kind, !m.deleted_at.isNullOrEmpty(), m.attachment?.name, albumCount.toDouble())
            else previewText(m.content, m.attachment?.kind, m.attachment?.name),
            createdAt = m.created_at,
            albumId = m.album_id,
        )
    }
}

/** What an FCM data message asks for (docs/CHAT.md §3 / §2 `chat_read`). */
sealed interface PushEvent {
    /**
     * [whole] = the message itself, when the push carries all of it (never a preview, a hidden text or a
     * cut-off one — the worker's `pushIsWholeMessage`); [recipientId] = whose message it is.
     */
    data class Message(val chat: IncomingChat, val whole: ChatMessageDto? = null, val recipientId: String? = null) : PushEvent
    data class Read(val conversationId: String, val lastReadAt: String?) : PushEvent

    /**
     * `chat_correction` (docs/CHAT.md PR 3): the tutor corrected my message — a line
     * "✏️ Minghui corrected your message" in that conversation's notification. [chat]'s
     * messageId is [correctionKey] (so it never clashes with the message's own line).
     */
    data class Correction(val chat: IncomingChat, val messageId: String) : PushEvent
}

object ChatPushData {
    /** FCM data (all values strings) → the event, or null for anything this app doesn't handle. */
    fun parse(data: Map<String, String>): PushEvent? = when (data["type"]) {
        "chat_message" -> {
            val conv = data["conversation_id"].orEmpty()
            val id = data["message_id"].orEmpty()
            val rel = data["relationship_id"].orEmpty().ifEmpty { relFromUrl(data["url"]).orEmpty() }
            if (conv.isEmpty() || id.isEmpty() || rel.isEmpty()) null
            else PushEvent.Message(
                whole = wholeMessage(data, id, conv),
                recipientId = data["recipient_id"]?.takeIf { it.isNotEmpty() },
                chat = IncomingChat(
                    messageId = id,
                    conversationId = conv,
                    relationshipId = rel,
                    senderId = data["sender_id"].orEmpty(),
                    senderName = data["sender_name"]?.takeIf { it.isNotBlank() } ?: "New message",
                    senderPicture = data["sender_picture_url"]?.takeIf { it.isNotBlank() },
                    // Already the preview for photos / voice ("📷 Photo", "🎤 Voice message", "📷 3 photos").
                    content = data["content"].orEmpty(),
                    createdAt = data["created_at"].orEmpty(),
                    albumId = data["album_id"]?.takeIf { it.isNotEmpty() },
                ),
            )
        }
        "chat_read" -> data["conversation_id"]?.takeIf { it.isNotEmpty() }?.let { PushEvent.Read(it, data["last_read_at"]) }
        "chat_correction" -> {
            val conv = data["conversation_id"].orEmpty()
            val id = data["message_id"].orEmpty()
            val rel = data["relationship_id"].orEmpty().ifEmpty { relFromUrl(data["url"]).orEmpty() }
            val name = data["sender_name"]?.takeIf { it.isNotBlank() } ?: "Your tutor"
            if (conv.isEmpty() || id.isEmpty() || rel.isEmpty()) null
            else PushEvent.Correction(
                IncomingChat(
                    messageId = correctionKey(id),
                    conversationId = conv,
                    relationshipId = rel,
                    senderId = "",
                    senderName = name,
                    content = data["content"]?.takeIf { it.isNotBlank() } ?: "✏️ $name corrected your message",
                    createdAt = "",
                ),
                id,
            )
        }
        else -> null
    }

    /** The message as stored on the server, when `whole` says `content` is exactly that (and whose it is). */
    private fun wholeMessage(data: Map<String, String>, id: String, conv: String): ChatMessageDto? {
        if (data["whole"] != "1" || data["recipient_id"].isNullOrEmpty()) return null
        val sender = data["sender_id"].orEmpty()
        val at = data["created_at"].orEmpty()
        val content = data["content"].orEmpty()
        if (sender.isEmpty() || at.isEmpty() || content.isBlank()) return null
        return ChatMessageDto(
            id = id, conversation_id = conv, sender_id = sender, content = content, created_at = at,
            sender = dev.jeromeswannack.chineselearning.lab.data.api.ChatSenderDto(sender, data["sender_name"], data["sender_picture_url"]?.takeIf { it.isNotBlank() }),
        )
    }

    /** The notification line's dedupe key for a correction of message [messageId] (one line per message). */
    fun correctionKey(messageId: String) = "correction:$messageId"

    private fun relFromUrl(url: String?): String? =
        url?.let { Regex("^/connections/([^/]+)/chat/").find(it)?.groupValues?.get(1) }
}

/** The pinyin line under a message with hanzi in it (docs/CHAT.md §5); null when there's no hanzi. */
object ChatPinyin {
    private const val MAX = 300

    fun isHan(cp: Int): Boolean = Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN

    fun line(text: String): String? {
        val t = text.take(MAX)
        if (t.codePoints().noneMatch(::isHan)) return null
        val out = StringBuilder()
        val run = StringBuilder()
        fun flush() {
            if (run.isEmpty()) return
            val p = runCatching { dev.jeromeswannack.chineselearning.lab.core.ToneChange.autoPinyin(run.toString()) }.getOrNull() ?: return run.setLength(0)
            if (out.isNotEmpty() && !out.endsWith(" ")) out.append(' ')
            out.append(p)
            run.setLength(0)
        }
        var i = 0
        while (i < t.length) {
            val cp = t.codePointAt(i)
            val s = String(Character.toChars(cp))
            if (isHan(cp)) run.append(s) else {
                flush()
                val mapped = PUNCT[s] ?: s
                if (mapped.isBlank()) { if (out.isNotEmpty() && !out.endsWith(" ")) out.append(' ') } else out.append(mapped)
            }
            i += Character.charCount(cp)
        }
        flush()
        return out.toString().replace(Regex(" +"), " ").trim().takeIf { it.isNotEmpty() }
    }

    private val PUNCT = mapOf(
        "，" to ", ", "。" to ". ", "！" to "! ", "？" to "? ", "、" to ", ", "：" to ": ", "；" to "; ",
        "“" to "\"", "”" to "\"", "（" to " (", "）" to ") ", "《" to "«", "》" to "»", "～" to "~", "…" to "…", "\n" to " ",
    )
}
