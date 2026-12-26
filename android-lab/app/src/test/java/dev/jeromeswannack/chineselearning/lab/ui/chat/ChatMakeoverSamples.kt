package dev.jeromeswannack.chineselearning.lab.ui.chat

import dev.jeromeswannack.chineselearning.lab.core.ChatLearning
import dev.jeromeswannack.chineselearning.lab.data.api.AutoCheckDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatAttachmentDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatConversationDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatCorrectionDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatReplyToDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatSenderDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReactionDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReactionUserDto
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * One long, made-up conversation with everything a chat holds: both languages, voice messages, a photo and an
 * album, reactions, a quote, a correction, a ✎ mark, a system line, two days, unread — what the makeover's
 * screenshots and its recomposition counts draw (docs/CHAT.md "The Lab chat: look and smoothness").
 */
object ChatMakeoverSamples {
    private val today = LocalDate.now()
    /** [day] days ago at [time], local. */
    private fun at(day: Long, time: String) = today.minusDays(day).atTime(LocalTime.parse(time)).atZone(ZoneId.systemDefault()).toInstant().toString()

    val lin = ChatSenderDto("t1", "林老师")
    val sam = ChatSenderDto("me", "Sam")

    private fun msg(id: String, from: ChatSenderDto, content: String, at: String) =
        ChatMessageDto(id, conversation_id = "c1", sender_id = from.id, sender = from, content = content, created_at = at)

    private fun react(emoji: String, vararg by: ChatSenderDto) = ReactionDto(emoji, by.map { ReactionUserDto(it.id, it.name) }, by.size)

    private fun photo(id: String, from: ChatSenderDto, at: String, album: String? = null, index: Int? = null, caption: String = "", w: Int = 1600, h: Int = 1200) =
        msg(id, from, caption, at).copy(
            attachment = ChatAttachmentDto("image", width = w, height = h, bytes = 320_000, mime = "image/jpeg"), media_url = "/api/chat-media/$id", album_id = album, album_index = index,
        )

    val yesterday = listOf(
        msg("y1", lin, "今天的课上得很好！你的声调进步了很多。", at(1, "18:02")),
        msg("y2", lin, "Homework: write five sentences with 把.", at(1, "18:03")),
        msg("y3", sam, "谢谢老师！我今天晚上写。", at(1, "18:20")).copy(reactions = listOf(react("👍", lin))),
        ChatMessageDto(
            "y4", conversation_id = "c1", sender_id = "t1", sender = lin, content = "", created_at = at(1, "18:31"), system_kind = "study_budget",
            system_data = kotlinx.serialization.json.buildJsonObject {
                put("new_cards_per_day", kotlinx.serialization.json.JsonPrimitive(4)); put("secondary_cards_per_day", kotlinx.serialization.json.JsonPrimitive(6)); put("is_default", kotlinx.serialization.json.JsonPrimitive(false))
            },
        ),
    )

    val morning = listOf(
        msg("m1", sam, "老师早上好！我把作业做了完。", at(0, "09:12")).copy(correction = ChatCorrectionDto("老师早上好！我把作业做完了。", "做完 stays together: 了 goes after it.", "t1", at(0, "09:20"))),
        msg("m2", sam, "Was that sentence right?", at(0, "09:13")),
        msg("m3", lin, "差一点！「做完」是一个词，所以「了」放在后面。", at(0, "09:21")).copy(
            translation = "Nearly! 做完 is one word, so 了 goes after it.",
            reply_to = ChatReplyToDto("m1", "老师早上好！我把作业做了完。", sam), reactions = listOf(react("🙏", sam)),
        ),
        photo("p1", lin, at(0, "09:40"), caption = "我家门口的雪，好漂亮！"),
        msg("v1", lin, "", at(0, "09:41")).copy(
            attachment = ChatAttachmentDto("voice", duration_ms = 7_400, mime = "audio/mp4", transcript_status = "done", transcript = "你那边下雪了吗？", translation = "Is it snowing where you are?"), media_url = "/api/chat-media/v1",
        ),
        msg("m4", sam, "没下，可是很冷。我周末去山上看雪！", at(0, "09:50")).copy(auto_check = AutoCheckDto(status = "improvable", text = "没下，可是很冷。我周末去山上看雪！", corrected = "没下，可是很冷。我周末要去山上看雪！")),
        photo("a1", sam, at(0, "10:05"), "al", 0), photo("a2", sam, at(0, "10:05"), "al", 1, w = 1200, h = 1600), photo("a3", sam, at(0, "10:05"), "al", 2, caption = "去年冬天的照片").copy(reactions = listOf(react("😍", lin))),
    )

    val noon = listOf(
        msg("n1", lin, "哇，太美了！", at(0, "11:30")),
        msg("n2", lin, "这是哪儿？", at(0, "11:30")),
        msg("n3", lin, "I want to go there too 😄", at(0, "11:31")),
        msg("n4", sam, "在苏格兰。坐火车三个小时就到了。", at(0, "11:42")),
        msg("n5", sam, "下次我们一起去吧！", at(0, "11:42")),
        msg("n6", lin, "好啊！明天下午三点上课，别忘了。", at(0, "11:58")),
        msg("n7", sam, "不会忘的，明天见！", at(0, "12:01")),
    )

    val thread = yesterday + morning + noon

    val person = ChatUi(
        loading = false, otherName = "林老师", myId = "me", viewerRole = "student", relationshipId = "rel1",
        conversation = ChatConversationDto("c1", "rel1"), messages = thread, otherReadAt = at(0, "12:02"),
        aids = ChatLearning.Aids(translationFlipped = setOf("m3", "v1")),
    )

    /** A long history: [n] messages, the last on top of a day's chat, for counting and timing. */
    fun long(n: Int): List<ChatMessageDto> {
        val lines = listOf("你今天忙不忙？", "I'm on the train, back in twenty minutes.", "我们下午去图书馆学习，你要不要一起来？", "好的！", "昨天的电影很有意思，我想再看一次。", "这个词怎么用？", "对，没问题。")
        val start = java.time.Instant.parse("2026-12-01T08:00:00Z")
        return (0 until n).map { i ->
            val from = if ((i / 3) % 2 == 0) lin else sam
            msg("l%05d".format(i), from, lines[i % lines.size], start.plusSeconds(i * 420L).toString().replace("Z", ".000Z"))
        }
    }
}

/** The Chats tab beside it. */
object ChatMakeoverInbox {
    private fun row(id: String, name: String, role: String, text: String, at: String, unread: Int = 0) = dev.jeromeswannack.chineselearning.lab.core.chat.ChatListRow(
        id, "rel-$id", null, false, dev.jeromeswannack.chineselearning.lab.core.chat.ChatListPerson("u-$id", name, null), role,
        dev.jeromeswannack.chineselearning.lab.core.chat.ChatListLastMessage("m-$id", "u-$id", text, at), unread = unread, lastActivityAt = at,
    )

    val ui = dev.jeromeswannack.chineselearning.lab.ui.chats.UnifiedSamples.learner.copy(
        rows = listOf(
            row("lin", "林老师", "tutor", "好啊！明天下午三点上课，别忘了。", "2026-10-03T11:58:00Z", unread = 3),
            row("zhang", "张老师", "tutor", "好的，明天见！", "2026-10-02T19:03:00Z"),
            row("mei", "Mei", "student", "🎤 Voice message", "2026-09-28T16:20:00Z"),
        ),
    )
}
