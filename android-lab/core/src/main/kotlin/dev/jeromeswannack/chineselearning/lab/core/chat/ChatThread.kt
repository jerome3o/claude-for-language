package dev.jeromeswannack.chineselearning.lab.core.chat

import dev.jeromeswannack.chineselearning.lab.core.Js

/**
 * The part of a chat the phone holds (docs/CHAT.md "Opening a chat fast"): the newest messages in
 * one unbroken run, kept on the phone and caught up with what changed (`?since=`), older ones
 * fetched a page at a time (`?before=`). Port of shared/chats/thread.ts (parity-tested:
 * parity/fixtures/chat-thread.ts) — the invariants are described there.
 */
object ChatThread {
    /** How the rules read (and re-quote) the app's message type. */
    interface Ops<T> {
        fun id(m: T): String
        fun createdAt(m: T): String
        fun updatedAt(m: T): String?
        fun deletedAt(m: T): String?
        fun pinnedAt(m: T): String?
        fun content(m: T): String
        /** The message [m] quotes (`reply_to`), or null. */
        fun quotedId(m: T): String?
        fun quotedContent(m: T): String
        fun quotedDeletedAt(m: T): String?
        fun withQuote(m: T, content: String, deletedAt: String?): T
    }

    data class Window<T>(
        /** Oldest first, no gaps. */
        val messages: List<T> = emptyList(),
        /** Pinned messages older than the oldest one held. */
        val pinned: List<T> = emptyList(),
        /** Everything created or changed up to here is in; null = never loaded from the server. */
        val cursor: String? = null,
        /** The server has messages older than the oldest one held. */
        val hasOlder: Boolean = false,
    )

    /** An answer of `GET /api/conversations/:id/messages?limit=…`. */
    data class Page<T>(
        val messages: List<T>,
        val latestTimestamp: String? = null,
        val hasOlder: Boolean = false,
        val pinned: List<T> = emptyList(),
        /** `?since=` with more changes than `limit`: this is the newest page instead. */
        val reset: Boolean = false,
    )

    const val PAGE_SIZE = 50
    const val OLDER_PAGE_SIZE = 100
    const val MAX_PAGE_SIZE = 500
    const val CACHE_LIMIT = 300
    const val CATCH_UP_LIMIT = 200
    const val CATCH_UP_OVERLAP_MS = 2 * 60 * 1000L

    /** A message's version: its last change, else its creation (ISO strings compare as strings). */
    fun <T> version(m: T, ops: Ops<T>): String {
        val updated = ops.updatedAt(m)
        return if (!updated.isNullOrEmpty() && updated > ops.createdAt(m)) updated else ops.createdAt(m)
    }

    /** Oldest first; the same instant in id order. */
    fun <T> compare(a: T, b: T, ops: Ops<T>): Int {
        val t = ops.createdAt(a).compareTo(ops.createdAt(b))
        return if (t != 0) t else ops.id(a).compareTo(ops.id(b))
    }

    fun advanceCursor(current: String?, candidate: String?): String? = when {
        candidate.isNullOrEmpty() -> current
        current.isNullOrEmpty() || candidate > current -> candidate
        else -> current
    }

    /** Merge by id: a newer (or equal) version replaces, an older one is ignored. [prev] itself when nothing changed. */
    fun <T> merge(prev: List<T>, incoming: List<T>, ops: Ops<T>): List<T> {
        if (incoming.isEmpty()) return prev
        val index = HashMap<String, Int>(prev.size * 2)
        prev.forEachIndexed { i, m -> index[ops.id(m)] = i }
        var next: MutableList<T>? = null
        var needsSort = false
        for (m in incoming) {
            val id = ops.id(m)
            if (id.isEmpty()) continue
            val i = index[id]
            if (i == null) {
                val list = next ?: prev.toMutableList().also { next = it }
                val last = list.lastOrNull()
                if (last != null && compare(last, m, ops) > 0) needsSort = true
                index[id] = list.size
                list += m
                continue
            }
            val held = (next ?: prev)[i]
            if (version(m, ops) < version(held, ops)) continue
            if (held == m) continue
            (next ?: prev.toMutableList().also { next = it })[i] = m
        }
        val out = next ?: return prev
        if (needsSort) out.sortWith { a, b -> compare(a, b, ops) }
        return out
    }

    /** Replies quoting one of [originals] show it as it is now (a deleted message: no text). */
    private fun <T> requote(messages: List<T>, originals: Map<String, T>, ops: Ops<T>): List<T> {
        if (originals.isEmpty()) return messages
        var next: MutableList<T>? = null
        messages.forEachIndexed { i, m ->
            val original = ops.quotedId(m)?.let { originals[it] } ?: return@forEachIndexed
            val deletedAt = ops.deletedAt(original)
            val content = if (!deletedAt.isNullOrEmpty()) "" else ops.content(original)
            if (ops.quotedContent(m) == content && ops.quotedDeletedAt(m) == deletedAt) return@forEachIndexed
            (next ?: messages.toMutableList().also { next = it })[i] = ops.withQuote(m, content, deletedAt)
        }
        return next ?: messages
    }

    private fun <T> isPinned(m: T, ops: Ops<T>) = !ops.pinnedAt(m).isNullOrEmpty() && ops.deletedAt(m).isNullOrEmpty()

    /** New and changed messages from anywhere (socket, push, `?since=`, my own edits). [win] itself when nothing changed. */
    fun <T> merge(win: Window<T>, incoming: List<T>, ops: Ops<T>): Window<T> {
        val oldest = win.messages.firstOrNull()
        val held = win.messages.associateBy { ops.id(it) }
        val originals = LinkedHashMap<String, T>()
        val inside = ArrayList<T>()
        var pinned = win.pinned
        for (m in incoming) {
            val id = ops.id(m)
            if (id.isEmpty()) continue
            val seen = originals[id] ?: held[id]
            if (seen != null && version(m, ops) < version(seen, ops)) continue
            if (id !in held && win.hasOlder && oldest != null && compare(m, oldest, ops) < 0) {
                // Older than what is held: only the pinned bar needs it.
                val p = pinned.firstOrNull { ops.id(it) == id }
                if (p != null && version(m, ops) < version(p, ops)) continue
                val pin = isPinned(m, ops)
                if (if (pin) p != m else p != null) pinned = pinned.filter { ops.id(it) != id } + (if (pin) listOf(m) else emptyList())
            } else {
                inside += m
            }
            originals[id] = m
        }
        val messages = requote(merge(win.messages, inside, ops), originals, ops)
        if (messages !== win.messages && pinned.isNotEmpty()) {
            val ids = messages.mapTo(HashSet()) { ops.id(it) }
            if (pinned.any { ops.id(it) in ids }) pinned = pinned.filter { ops.id(it) !in ids }
        }
        pinned = requote(pinned, originals, ops)
        if (messages === win.messages && pinned === win.pinned) return win
        return win.copy(messages = messages, pinned = pinned)
    }

    /** The newest page (`?limit=`): what was held before it goes, what arrived while it was on its way stays. */
    fun <T> applyNewest(win: Window<T>, page: Page<T>, ops: Ops<T>): Window<T> {
        val newest = page.messages.lastOrNull()
        val inPage = page.messages.associateBy { ops.id(it) }
        val kept = win.messages.filter { newest == null || ops.id(it) in inPage || compare(it, newest, ops) > 0 }
        val ahead = HashMap<String, T>()
        for (m in kept) {
            val p = inPage[ops.id(m)]
            if (p == null || version(m, ops) > version(p, ops)) ahead[ops.id(m)] = m
        }
        val messages = requote(merge(kept, page.messages, ops), ahead, ops)
        val ids = messages.mapTo(HashSet()) { ops.id(it) }
        var cursor = page.latestTimestamp?.takeIf { it.isNotEmpty() }
        if (cursor == null) for (m in page.messages) cursor = advanceCursor(cursor, version(m, ops))
        return Window(messages, page.pinned.filter { isPinned(it, ops) && ops.id(it) !in ids }, advanceCursor(win.cursor, cursor), page.hasOlder)
    }

    /** The answer to `?since=catchUpSince(cursor)&limit=`: the changes, or ([Page.reset]) the newest page. */
    fun <T> applyChanges(win: Window<T>, page: Page<T>, ops: Ops<T>): Window<T> {
        if (page.reset) return applyNewest(win, page, ops)
        val merged = merge(win, page.messages, ops)
        val cursor = advanceCursor(win.cursor, page.latestTimestamp)
        return if (cursor == merged.cursor) merged else merged.copy(cursor = cursor)
    }

    /** The page before message [beforeId]; ignored when that is no longer the oldest one held. */
    fun <T> applyOlder(win: Window<T>, page: Page<T>, beforeId: String, ops: Ops<T>): Window<T> {
        val oldest = win.messages.firstOrNull() ?: return win
        if (ops.id(oldest) != beforeId) return win
        val older = page.messages.filter { compare(it, oldest, ops) < 0 }
        val ids = older.mapTo(HashSet()) { ops.id(it) }
        return win.copy(
            messages = merge(older, win.messages, ops),
            pinned = win.pinned.filter { ops.id(it) !in ids },
            hasOlder = page.hasOlder && older.isNotEmpty(),
        )
    }

    /** The newest [limit] messages, for the copy on the phone. */
    fun <T> trim(win: Window<T>, ops: Ops<T>, limit: Int = CACHE_LIMIT): Window<T> {
        if (win.messages.size <= limit) return win
        val cut = win.messages.size - limit
        return win.copy(
            messages = win.messages.subList(cut, win.messages.size).toList(),
            pinned = win.pinned + win.messages.subList(0, cut).filter { isPinned(it, ops) },
            hasOlder = true,
        )
    }

    /** Every pinned message, newest pin first (the pinned bar shows the first). */
    fun <T> pinned(win: Window<T>, ops: Ops<T>): List<T> =
        (win.pinned + win.messages.filter { isPinned(it, ops) }).sortedByDescending { ops.pinnedAt(it).orEmpty() }

    /** `?since=` for a cursor: a little behind it. */
    fun catchUpSince(cursor: String): String =
        runCatching { Js.toIsoString(Js.parseDate(cursor) - CATCH_UP_OVERLAP_MS) }.getOrDefault(cursor)

    /**
     * The divider can't be placed until the messages back to [marker] are here. No marker = this chat was
     * never opened: everything in it is new, so there is no divider and nothing to fetch for one.
     */
    fun <T> dividerNeedsOlder(win: Window<T>, marker: String?, ops: Ops<T>): Boolean {
        val oldest = win.messages.firstOrNull() ?: return false
        return !marker.isNullOrEmpty() && win.hasOlder && ops.createdAt(oldest) > marker
    }

    /** How many older messages to fetch quietly after a chat opened, so [limit] of them read offline. */
    fun <T> backfillCount(win: Window<T>, limit: Int = CACHE_LIMIT): Int = if (win.hasOlder) maxOf(0, limit - win.messages.size) else 0
}
