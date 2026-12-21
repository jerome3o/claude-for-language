package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.Js
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/**
 * Port of shared/calls/boardItems.ts — 🖼 pictures and 🔗 link cards on a board page (docs/VIDEO_CALLS.md
 * "Pictures and link cards on the board"). The room (worker) is the authority: it checks every op and
 * fetches each card's preview once. Here: reading the room's list, the unfurl rule (which links get a
 * card, the gap of blank lines a card opens and closes), the layout (fit, a new picture's size, corner
 * resize with the aspect kept) and my own optimistic changes. Parity-tested against the TypeScript
 * (parity/fixtures/calls-board-items.ts → CallsBoardItemsParityTest).
 *
 * Z-order (both apps): paper → items (later on top) → the writing. Coordinates are board px (the text's
 * own dp); an item hangs under the line of its [BoardPageItem.anchor] character (y from that line's
 * bottom), or from the paper's top without one.
 */
object BoardItems {
    const val MAX_PAGE_ITEMS = 60
    const val MAX_PAGE_IMAGES = 40
    const val MAX_PAGE_LINKS = 20
    const val BOARD_IMAGE_MAX_SIDE = 1600
    const val BOARD_IMAGE_MAX_BYTES = 5 * 1024 * 1024
    const val BOARD_ITEM_MIN_SIZE = 32.0
    const val BOARD_ITEM_MAX_W = 2400.0
    const val BOARD_ITEM_MAX_H = 4000.0
    const val BOARD_ITEM_MAX_X = 2400.0
    const val BOARD_ITEM_MAX_Y = 40000.0
    const val BOARD_ITEM_MIN_ANCHORED_Y = -4000.0
    const val CARD_GAP_LINES = 3
    const val LINK_CARD_W = 320.0
    const val LINK_CARD_H = 92.0
    const val NEW_IMAGE_MAX_W = 420.0
    const val NEW_IMAGE_MAX_H = 320.0
    const val MAX_UNFURL_URL = 2048
    const val LINK_TITLE_MAX = 200
    const val LINK_DESCRIPTION_MAX = 300
    const val LINK_SITE_MAX = 80

    private val ID_RE = Regex("^[A-Za-z0-9_-]{1,64}$")
    private val KEY_RE = Regex("^board-images/([A-Za-z0-9_-]{1,80})/([A-Za-z0-9_-]{8,64})\\.(jpg|png|webp)$")

    private fun clamp(n: Double, lo: Double, hi: Double) = minOf(hi, maxOf(lo, n))
    private fun round1(n: Double) = Js.round(n * 10) / 10

    fun isBoardImageKey(key: String?): Boolean = key != null && KEY_RE.matches(key)
    fun sanitizeItemId(raw: String?): String? = raw?.takeIf { ID_RE.matches(it) }

    private fun clampY(y: Double, anchored: Boolean) = round1(clamp(y, if (anchored) BOARD_ITEM_MIN_ANCHORED_Y else 0.0, BOARD_ITEM_MAX_Y))

    // ---------------------------------------------------------------- reading the room's list

    private fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
    private fun JsonObject.num(k: String): Double? {
        val p = this[k] as? JsonPrimitive ?: return null
        if (p is JsonNull) return null
        val d = if (p.isString) p.content.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull() else p.doubleOrNull
        return d?.takeIf { it.isFinite() }
    }

    fun parseAnchor(el: JsonElement?): CharId? {
        val a = el as? JsonArray ?: return null
        if (a.size != 2) return null
        val c = (a[0] as? JsonPrimitive)?.takeIf { !it.isString }?.let { it.longOrNull ?: it.doubleOrNull?.takeIf { d -> d == Math.floor(d) }?.toLong() } ?: return null
        val s = (a[1] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        if (c <= 0 || c > 9007199254740991L || s.isEmpty() || s.length > 64) return null
        return CharId(c, s)
    }

    /** One-line plain text for a card field (controls and bidi / zero-width marks dropped), ≤ [max] characters. */
    fun cleanCardText(raw: String?, max: Int): String? {
        if (raw == null) return null
        val t = raw.replace(Regex("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]+"), " ")
            .replace(JS_SPACE_RUN, " ").trim(*JS_SPACES)
        if (t.isEmpty()) return null
        val cps = t.codePoints().toArray()
        return if (cps.size > max) String(cps, 0, max - 1).trimEnd(*JS_SPACES) + "…" else t
    }

    /** JS `\s` (ECMAScript WhiteSpace + LineTerminator), spelled out (Java's `\s` is ASCII only). */
    private const val JS_WS = " \\t\\n\\u000b\\f\\r\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff"
    private val JS_SPACE_RUN = Regex("[$JS_WS]+")
    private val JS_SPACES = charArrayOf(' ', '\t', '\n', '\u000b', '\u000c', '\r', '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff')

    /**
     * A link a card may open: http(s), no credentials, ≤ MAX_UNFURL_URL, a host. (The web parses it with URL;
     * here the same answer for anything a link on the board can be — the room has checked it already.)
     */
    fun safeCardUrl(raw: String?): String? {
        if (raw == null || raw.length > MAX_UNFURL_URL) return null
        val m = Regex("^(https?)://([^/?#]*)", RegexOption.IGNORE_CASE).find(raw) ?: return null
        val authority = m.groupValues[2]
        if (authority.isEmpty() || authority.contains('@') || raw.any { it == ' ' || it == '\n' || it == '\t' || it == '\r' }) return null
        return raw
    }

    fun safeCardImage(raw: String?): String? = safeCardUrl(raw)?.takeIf { it.startsWith("https://") }

    /** Port of sanitizePageItems(): the room's list re-checked. */
    fun parseItems(el: JsonElement?): List<BoardPageItem> {
        val arr = el as? JsonArray ?: return emptyList()
        val out = mutableListOf<BoardPageItem>()
        val seen = HashSet<String>()
        for (r in arr) {
            if (out.size >= MAX_PAGE_ITEMS) break
            val o = r as? JsonObject ?: continue
            val id = sanitizeItemId(o.str("id")) ?: continue
            if (id in seen) continue
            val by = o.str("by")?.take(128).orEmpty()
            val anchor = parseAnchor(o["anchor"])
            when (o.str("kind")) {
                "image" -> {
                    val key = o.str("key")?.takeIf { isBoardImageKey(it) } ?: continue
                    val x = o.num("x"); val y = o.num("y"); val w = o.num("w"); val h = o.num("h")
                    if (x == null || y == null || w == null || h == null) continue
                    out += BoardPageItem.Image(
                        id, by, key, anchor,
                        round1(clamp(x, 0.0, BOARD_ITEM_MAX_X)), clampY(y, anchor != null),
                        round1(clamp(w, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_W)), round1(clamp(h, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_H)),
                    )
                    seen += id
                }
                "link" -> {
                    val url = safeCardUrl(o.str("url")) ?: continue
                    val x = o.num("x") ?: continue
                    val y = o.num("y") ?: continue
                    val status = when (o.str("status")) { "ready" -> LinkStatus.READY; "none" -> LinkStatus.NONE; "dismissed" -> LinkStatus.DISMISSED; else -> LinkStatus.LOADING }
                    out += BoardPageItem.Link(
                        id, by, url, anchor,
                        round1(clamp(x, 0.0, BOARD_ITEM_MAX_X)), clampY(y, anchor != null), round1(clamp(o.num("w") ?: LINK_CARD_W, 160.0, 640.0)),
                        status,
                        cleanCardText(o.str("title"), LINK_TITLE_MAX), cleanCardText(o.str("description"), LINK_DESCRIPTION_MAX),
                        safeCardImage(o.str("image")), cleanCardText(o.str("site"), LINK_SITE_MAX),
                    )
                    seen += id
                }
            }
        }
        return out
    }

    // ---------------------------------------------------------------- my changes (the room's list replaces them)

    fun upsertImage(items: List<BoardPageItem>, item: BoardPageItem.Image): List<BoardPageItem> {
        val i = items.indexOfFirst { it.id == item.id }
        if (i < 0) {
            if (items.size >= MAX_PAGE_ITEMS || items.count { it is BoardPageItem.Image } >= MAX_PAGE_IMAGES) return items
            return items + item
        }
        val cur = items[i] as? BoardPageItem.Image ?: return items
        return items.toMutableList().also { it[i] = cur.copy(anchor = item.anchor, x = item.x, y = item.y, w = item.w, h = item.h) }
    }

    fun moveItem(items: List<BoardPageItem>, id: String, x: Double, y: Double): List<BoardPageItem> {
        val i = items.indexOfFirst { it.id == id }
        if (i < 0) return items
        val nx = round1(clamp(x, 0.0, BOARD_ITEM_MAX_X))
        return items.toMutableList().also {
            it[i] = when (val cur = items[i]) {
                is BoardPageItem.Image -> cur.copy(x = nx, y = clampY(y, cur.anchor != null))
                is BoardPageItem.Link -> cur.copy(x = nx, y = clampY(y, cur.anchor != null))
            }
        }
    }

    /** Delete a picture; a card is dismissed instead. */
    fun deleteItem(items: List<BoardPageItem>, id: String): List<BoardPageItem> =
        if (items.firstOrNull { it.id == id } is BoardPageItem.Link) dismissLink(items, id) else items.filterNot { it.id == id }

    fun dismissLink(items: List<BoardPageItem>, id: String): List<BoardPageItem> = items.map {
        if (it.id == id && it is BoardPageItem.Link) it.copy(status = LinkStatus.DISMISSED, title = null, description = null, image = null, site = null) else it
    }

    /** Items that are drawn (a dismissed / empty card is not). */
    fun shownItems(items: List<BoardPageItem>): List<BoardPageItem> =
        items.filter { it is BoardPageItem.Image || (it is BoardPageItem.Link && (it.status == LinkStatus.LOADING || it.status == LinkStatus.READY)) }

    /** Port of itemsBottom(): [top] = where an item's y is measured from. */
    fun itemsBottom(items: List<BoardPageItem>, top: (BoardPageItem) -> Double = { 0.0 }): Double {
        var b = 0.0
        for (it in items) {
            if (it is BoardPageItem.Link && (it.status == LinkStatus.DISMISSED || it.status == LinkStatus.NONE)) continue
            b = maxOf(b, top(it) + it.y + (if (it is BoardPageItem.Image) it.h else LINK_CARD_H))
        }
        return b
    }

    // ---------------------------------------------------------------- the unfurl rule

    private val URL_RE = Regex(
        "https?://[^ \\t\\n\\r\\f\\u000b\\u00a0\\u2028\\u2029<>\"'`\\u3000-\\u303f\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef]+",
        RegexOption.IGNORE_CASE,
    )
    private val TRAILING = Regex("[.,;:!?'\"*_~]+$")
    private val HOST_RE = Regex("^https?://[^/?#]+\\.[^/?#]", RegexOption.IGNORE_CASE)

    fun trimLinkEnd(url: String): String {
        var u = url
        for (k in 0 until 8) {
            val before = u
            u = u.replace(TRAILING, "")
            if (u.endsWith(")") && u.count { it == '(' } < u.count { it == ')' }) u = u.dropLast(1)
            if (u.endsWith("]") && u.count { it == '[' } < u.count { it == ']' }) u = u.dropLast(1)
            if (u == before) break
        }
        return u
    }

    data class FoundLink(val url: String, val start: Int, val end: Int, val finished: Boolean)
    /** [start] / [end]: code-unit indexes (Kotlin and JS strings are both UTF-16). */
    data class UnfurlLink(val url: String, val start: Int, val end: Int, val line: Int)

    fun linksIn(text: String): List<FoundLink> {
        val out = mutableListOf<FoundLink>()
        for (m in URL_RE.findAll(text)) {
            val raw = m.value
            val url = trimLinkEnd(raw)
            val start = m.range.first
            val rawEnd = start + raw.length
            val finished = rawEnd < text.length || url.length < raw.length
            if (url.length > "https://".length && HOST_RE.containsMatchIn(url)) out += FoundLink(url, start, start + url.length, finished)
        }
        return out
    }

    private val SECRET_KEY_PARTS = setOf("token", "code", "key", "sig", "signature", "auth", "otp", "magic", "invite", "reset", "confirm", "unsubscribe")
    private val TOKEN_CHARS = Regex("^[A-Za-z0-9_-]+$")
    private val SLUG_WORD = Regex("^[a-z]+$")
    private val SHORT_NUM = Regex("^[0-9]{1,4}$")

    private fun randomLooking(v: String): Boolean {
        if (v.length < 24 || !TOKEN_CHARS.matches(v)) return false
        val words = v.split(Regex("[-_]"))
        if (words.size >= 3 && words.all { SLUG_WORD.matches(it) || SHORT_NUM.matches(it) }) return false
        val digits = v.count { it in '0'..'9' }
        val letters = v.count { it in 'a'..'z' || it in 'A'..'Z' }
        return digits >= 4 && letters >= 4
    }

    /** JS decodeURIComponent: the raw string when it isn't valid percent-encoded UTF-8. */
    private fun safeDecode(s: String): String {
        if (!s.contains('%')) return s
        val out = java.io.ByteArrayOutputStream()
        var i = 0
        while (i < s.length) {
            val ch = s[i]
            if (ch == '%') {
                if (i + 2 >= s.length) return s
                val b = s.substring(i + 1, i + 3).toIntOrNull(16) ?: return s
                out.write(b)
                i += 3
            } else {
                out.write(ch.toString().toByteArray(Charsets.UTF_8))
                i++
            }
        }
        val dec = Charsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
        return runCatching { dec.decode(java.nio.ByteBuffer.wrap(out.toByteArray())).toString() }.getOrDefault(s)
    }

    private val SPLIT_URL = Regex("^https?://[^/?#]*([^?#]*)(?:\\?([^#]*))?", RegexOption.IGNORE_CASE)

    /** Port of looksSecretLink(): a one-time / secret link is never unfurled automatically. */
    fun looksSecretLink(url: String): Boolean {
        val m = SPLIT_URL.find(url) ?: return false
        val path = m.groupValues[1]
        val query = m.groupValues[2]
        for (seg in path.split("/")) if (randomLooking(safeDecode(seg))) return true
        for (pair in query.split("&")) {
            if (pair.isEmpty()) continue
            val eq = pair.indexOf('=')
            val k = safeDecode(if (eq < 0) pair else pair.substring(0, eq)).lowercase()
            val v = if (eq < 0) "" else safeDecode(pair.substring(eq + 1))
            if (k.split(Regex("[^a-z0-9]+")).any { it in SECRET_KEY_PARTS }) return true
            if (randomLooking(v)) return true
        }
        return false
    }

    fun findUnfurlLinks(text: String, pasted: Set<String> = emptySet(), caret: Int? = null): List<UnfurlLink> {
        val out = mutableListOf<UnfurlLink>()
        val all = linksIn(text)
        if (all.isEmpty()) return out
        var lineStart = 0
        var k = 0
        for ((line, l) in text.split("\n").withIndex()) {
            val lineEnd = lineStart + l.length
            val onLine = mutableListOf<FoundLink>()
            while (k < all.size && all[k].start < lineEnd + 1) {
                if (all[k].start >= lineStart) onLine += all[k]
                k++
            }
            if (onLine.size == 1) {
                val only = onLine[0]
                val onCaretLine = caret != null && caret >= lineStart && caret <= lineEnd
                val ok = !onCaretLine && (only.url in pasted || only.finished) && !looksSecretLink(only.url)
                if (ok && only.url.length <= MAX_UNFURL_URL) out += UnfurlLink(only.url, only.start, only.end, line)
            }
            lineStart = lineEnd + 1
        }
        return out
    }

    fun freshUnfurlLinks(before: String, after: String, pasted: Set<String> = emptySet(), caret: Int? = null): List<UnfurlLink> {
        val had = findUnfurlLinks(before).map { it.url }.toSet()
        val seen = HashSet<String>()
        return findUnfurlLinks(after, pasted, caret).filter { it.url !in had && seen.add(it.url) }
    }

    fun linkAt(text: String, index: Int): String? = linksIn(text).firstOrNull { index >= it.start && index <= it.end }?.url

    fun cardGapAt(text: String, linkEnd: Int): Int {
        val nl = text.indexOf('\n', linkEnd)
        return if (nl < 0) text.length else nl
    }

    /** The blank lines under a card's link still blank (at most CARD_GAP_LINES): the range to delete, or null. */
    fun cardGapToClose(text: String, linkEnd: Int): IntRange? {
        val nl = text.indexOf('\n', linkEnd)
        if (nl < 0) return null
        var i = nl
        var n = 0
        while (n < CARD_GAP_LINES && i < text.length && text[i] == '\n' && i + 1 < text.length && text[i + 1] == '\n') { i++; n++ }
        return if (n > 0) nl until nl + n else null
    }

    /**
     * Open a card's gap under each of [linkEnds] (UTF-16 ends of links in [text]): CARD_GAP_LINES newlines at the
     * end of each link's line, last first; my [caret] (UTF-16) moves down with the text after it.
     */
    fun openGaps(text: String, linkEnds: List<Int>, caret: Int?): Pair<String, Int?> {
        var next = text
        var c = caret
        for (end in linkEnds.sortedDescending()) {
            val at = cardGapAt(next, end)
            next = next.substring(0, at) + "\n".repeat(CARD_GAP_LINES) + next.substring(at)
            if (c != null && c > at) c += CARD_GAP_LINES
        }
        return next to c
    }

    /** Close a dismissed card's gap (the lines under its link still blank): the new text and caret, or null when nothing to close. */
    fun closeGap(text: String, linkEnd: Int, caret: Int?): Pair<String, Int?>? {
        val r = cardGapToClose(text, linkEnd) ?: return null
        val n = r.last + 1 - r.first
        val c = caret?.let { if (it > r.first) maxOf(r.first, it - n) else it }
        return text.substring(0, r.first) + text.substring(r.last + 1) to c
    }

    // ---------------------------------------------------------------- layout

    data class Rect(val x: Double, val y: Double, val w: Double, val h: Double, val scale: Double = 1.0)

    fun fitItemRect(x: Double, y: Double, w: Double, h: Double, paperWidth: Double, pad: Double = 8.0): Rect {
        val room = maxOf(BOARD_ITEM_MIN_SIZE, paperWidth - 2 * pad)
        val scale = if (w > room) room / w else 1.0
        val fw = w * scale
        val fh = h * scale
        val fx = maxOf(0.0, minOf(x, paperWidth - pad - fw))
        return Rect(fx, y, fw, fh, scale)
    }

    fun placedImageSize(naturalW: Double, naturalH: Double, paperWidth: Double, pad: Double = 16.0): Pair<Double, Double> {
        val nw = if (naturalW > 0) naturalW else 400.0
        val nh = if (naturalH > 0) naturalH else 300.0
        val maxW = maxOf(BOARD_ITEM_MIN_SIZE, minOf(NEW_IMAGE_MAX_W, paperWidth - 2 * pad))
        val s = minOf(1.0, maxW / nw, NEW_IMAGE_MAX_H / nh)
        var w = nw * s
        var h = nh * s
        if (w < BOARD_ITEM_MIN_SIZE || h < BOARD_ITEM_MIN_SIZE) {
            val up = BOARD_ITEM_MIN_SIZE / minOf(w, h)
            w *= up
            h *= up
        }
        return round1(minOf(w, BOARD_ITEM_MAX_W)) to round1(minOf(h, BOARD_ITEM_MAX_H))
    }

    enum class Corner(val wire: String) { NW("nw"), NE("ne"), SW("sw"), SE("se") }

    fun resizeFromCorner(start: Rect, corner: Corner, dx: Double, dy: Double, free: Boolean = false): Rect {
        val sx = if (corner == Corner.NE || corner == Corner.SE) 1 else -1
        val sy = if (corner == Corner.SW || corner == Corner.SE) 1 else -1
        var w = start.w + sx * dx
        var h = start.h + sy * dy
        if (!free && start.w > 0 && start.h > 0) {
            val ratio = start.w / start.h
            if (Math.abs(w / start.w - 1) >= Math.abs(h / start.h - 1)) h = w / ratio else w = h * ratio
            val minScale = maxOf(BOARD_ITEM_MIN_SIZE / start.w, BOARD_ITEM_MIN_SIZE / start.h)
            val maxScale = minOf(BOARD_ITEM_MAX_W / start.w, BOARD_ITEM_MAX_H / start.h)
            val s = clamp(w / start.w, minScale, maxScale)
            w = start.w * s
            h = start.h * s
        } else {
            w = clamp(w, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_W)
            h = clamp(h, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_H)
        }
        val x = if (sx == 1) start.x else start.x + start.w - w
        val y = if (sy == 1) start.y else start.y + start.h - h
        return Rect(round1(clamp(x, 0.0, BOARD_ITEM_MAX_X)), round1(clamp(y, 0.0, BOARD_ITEM_MAX_Y)), round1(w), round1(h))
    }

    // ---------------------------------------------------------------- messages (shared/calls/protocol.ts)

    private fun anchorJson(a: CharId?): JsonElement = a?.toJson() ?: JsonNull

    fun putImageMessage(page: String, item: BoardPageItem.Image): String = buildJsonObject {
        put("type", "page_item"); put("page", page)
        put("item", buildJsonObject {
            put("kind", "image"); put("id", item.id); put("key", item.key); put("anchor", anchorJson(item.anchor))
            put("x", item.x); put("y", item.y); put("w", item.w); put("h", item.h)
        })
    }.toString()

    fun moveMessage(page: String, id: String, x: Double, y: Double): String = buildJsonObject {
        put("type", "page_item"); put("page", page)
        put("item", buildJsonObject { put("id", id); put("x", x); put("y", y) })
    }.toString()

    fun deleteMessage(page: String, id: String): String = buildJsonObject { put("type", "page_item_delete"); put("page", page); put("id", id) }.toString()
    fun dismissMessage(page: String, id: String): String = buildJsonObject { put("type", "board_link_dismiss"); put("page", page); put("id", id) }.toString()
    fun linkMessage(page: String, url: String, x: Double, y: Double, anchor: CharId?): String = buildJsonObject {
        put("type", "board_link"); put("page", page); put("url", url); put("x", x); put("y", y); put("anchor", anchorJson(anchor))
    }.toString()
}

enum class LinkStatus { LOADING, READY, NONE, DISMISSED }

sealed interface BoardPageItem {
    val id: String
    val by: String
    val anchor: CharId?
    val x: Double
    val y: Double

    data class Image(
        override val id: String,
        override val by: String,
        val key: String,
        override val anchor: CharId?,
        override val x: Double,
        override val y: Double,
        val w: Double,
        val h: Double,
    ) : BoardPageItem

    data class Link(
        override val id: String,
        override val by: String,
        val url: String,
        override val anchor: CharId?,
        override val x: Double,
        override val y: Double,
        val w: Double,
        val status: LinkStatus,
        val title: String?,
        val description: String?,
        val image: String?,
        val site: String?,
    ) : BoardPageItem
}
