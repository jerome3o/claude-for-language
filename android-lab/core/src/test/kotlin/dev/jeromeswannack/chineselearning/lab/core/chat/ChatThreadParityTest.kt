package dev.jeromeswannack.chineselearning.lab.core.chat

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** ChatThread reproduces shared/chats/thread.ts exactly (parity/fixtures/chat-thread.ts). */
class ChatThreadParityTest {
    @Serializable
    private data class Quote(val id: String, val content: String, val deleted_at: String? = null)

    @Serializable
    private data class Msg(
        val id: String, val sender_id: String, val created_at: String, val content: String,
        val updated_at: String? = null, val deleted_at: String? = null, val pinned_at: String? = null, val reply_to: Quote? = null,
    )

    @Serializable
    private data class PageJson(val messages: List<Msg>, val latest_timestamp: String? = null, val has_older: Boolean = false, val pinned: List<Msg> = emptyList(), val reset: Boolean = false) {
        fun page() = ChatThread.Page(messages, latest_timestamp, has_older, pinned, reset)
    }

    @Serializable
    private data class WindowJson(val messages: List<Msg>, val pinned: List<Msg>, val cursor: String? = null, val has_older: Boolean) {
        fun window() = ChatThread.Window(messages, pinned, cursor, has_older)
    }

    private object Ops : ChatThread.Ops<Msg> {
        override fun id(m: Msg) = m.id
        override fun createdAt(m: Msg) = m.created_at
        override fun updatedAt(m: Msg) = m.updated_at
        override fun deletedAt(m: Msg) = m.deleted_at
        override fun pinnedAt(m: Msg) = m.pinned_at
        override fun content(m: Msg) = m.content
        override fun quotedId(m: Msg) = m.reply_to?.id
        override fun quotedContent(m: Msg) = m.reply_to?.content.orEmpty()
        override fun quotedDeletedAt(m: Msg) = m.reply_to?.deleted_at
        override fun withQuote(m: Msg, content: String, deletedAt: String?) = m.copy(reply_to = m.reply_to!!.copy(content = content, deleted_at = deletedAt))
    }

    private val json = Json { ignoreUnknownKeys = true }
    private val f: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "chat-thread.json").readText()).jsonObject
    }
    private fun JsonObject.str(key: String): String? = this[key]?.let { if (it is JsonNull) null else it.jsonPrimitive.content }

    @Test fun everyRunEndsInTheSameWindows() {
        val seen = HashSet<String>()
        f["runs"]!!.jsonArray.forEachIndexed { r, run ->
            var win = ChatThread.Window<Msg>()
            run.jsonArray.forEachIndexed { i, step ->
                val o = step.jsonObject
                val op = o.str("op")!!
                seen += op
                fun page() = json.decodeFromJsonElement<PageJson>(o["page"]!!).page()
                val next = when (op) {
                    "merge" -> ChatThread.merge(win, json.decodeFromJsonElement<List<Msg>>(o["messages"]!!), Ops)
                    "newest" -> ChatThread.applyNewest(win, page(), Ops)
                    "changes" -> ChatThread.applyChanges(win, page(), Ops)
                    "older" -> ChatThread.applyOlder(win, page(), o.str("before")!!, Ops)
                    else -> ChatThread.trim(win, Ops, o["limit"]!!.jsonPrimitive.int)
                }
                val where = "run $r step $i ($op)"
                assertEquals(json.decodeFromJsonElement<WindowJson>(o["result"]!!).window(), next, where)
                assertEquals(o["same"]!!.jsonPrimitive.boolean, next === win, "$where: the same window when nothing changed")
                assertEquals(o["bar"]!!.jsonArray.map { it.jsonPrimitive.content }, ChatThread.pinned(next, Ops).map { it.id }, where)
                assertEquals(o["divider"]!!.jsonArray.map { it.jsonPrimitive.boolean }, listOf(null, "2026-10-01T00:00:05.000Z", "2026-10-01T00:00:40.000Z").map { ChatThread.dividerNeedsOlder(next, it, Ops) }, where)
                assertEquals(o["backfill"]!!.jsonPrimitive.int, ChatThread.backfillCount(next, 12), where)
                win = next
            }
        }
        assertEquals(setOf("merge", "newest", "changes", "older", "trim"), seen)
    }

    @Test fun cursorOverlapAndConstants() {
        for (c in f["cursors"]!!.jsonArray) c.jsonObject.let { assertEquals(it.str("result"), ChatThread.advanceCursor(it.str("a"), it.str("b")), it.toString()) }
        val since = f["since"]!!.jsonArray
        assertTrue(since.size >= 4)
        for (c in since) c.jsonObject.let { assertEquals(it.str("result"), ChatThread.catchUpSince(it.str("c")!!), it.toString()) }
        val k = f["constants"]!!.jsonObject
        assertEquals(
            listOf("CHAT_PAGE_SIZE", "CHAT_OLDER_PAGE_SIZE", "CHAT_MAX_PAGE_SIZE", "CHAT_CACHE_LIMIT", "CHAT_CATCH_UP_LIMIT", "CATCH_UP_OVERLAP_MS").map { k[it]!!.jsonPrimitive.long },
            listOf(ChatThread.PAGE_SIZE, ChatThread.OLDER_PAGE_SIZE, ChatThread.MAX_PAGE_SIZE, ChatThread.CACHE_LIMIT, ChatThread.CATCH_UP_LIMIT).map { it.toLong() } + ChatThread.CATCH_UP_OVERLAP_MS,
        )
    }
}
