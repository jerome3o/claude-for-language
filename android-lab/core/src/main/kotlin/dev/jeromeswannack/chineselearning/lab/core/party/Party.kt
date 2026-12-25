package dev.jeromeswannack.chineselearning.lab.core.party

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — his phone's half of shared/party: the link, the animals, the messages, the
 * points ticking down, his live transcript cut into lines. Parity-tested (android-lab/parity/fixtures/party.ts). The
 * game itself (turns, votes, scores, subtitles, the commands' Chinese) runs only in the PartyRoom.
 */
object Party {
    private val json = Json { ignoreUnknownKeys = true }

    // ------------------------------------------------------------------ names.ts

    data class Avatar(val id: String, val emoji: String, val en: String, val zh: String, val py: String, val color: Long)

    val AVATARS = listOf(
        Avatar("panda", "🐼", "Panda", "熊猫", "xióngmāo", 0xFF334155),
        Avatar("fox", "🦊", "Fox", "狐狸", "húli", 0xFFEA580C),
        Avatar("rabbit", "🐰", "Rabbit", "兔子", "tùzi", 0xFFDB2777),
        Avatar("frog", "🐸", "Frog", "青蛙", "qīngwā", 0xFF16A34A),
        Avatar("monkey", "🐵", "Monkey", "猴子", "hóuzi", 0xFF92400E),
        Avatar("tiger", "🐯", "Tiger", "老虎", "lǎohǔ", 0xFFCA8A04),
        Avatar("lion", "🦁", "Lion", "狮子", "shīzi", 0xFFB45309),
        Avatar("owl", "🦉", "Owl", "猫头鹰", "māotóuyīng", 0xFF7C3AED),
    )

    fun avatar(id: String?): Avatar = AVATARS.firstOrNull { it.id == id } ?: AVATARS[0]

    // ------------------------------------------------------------------ protocol.ts

    const val GUEST_PATH = "/party"
    val REACTIONS = listOf("😂", "👏", "🔥", "😱", "❤️")

    /** Port of `partyLink`. */
    fun link(origin: String, token: String): String = "${origin.trimEnd('/')}$GUEST_PATH#$token"

    sealed interface ServerMessage {
        data class View(val serverTime: Long, val view: PartyView) : ServerMessage
        data class Sub(val line: PartySubtitle) : ServerMessage
        data class React(val i: Int, val from: String) : ServerMessage
        data class Refused(val reason: String) : ServerMessage
    }

    /** A room message, or null (a pong, something newer than this app, not JSON). */
    fun parseServer(raw: String): ServerMessage? = runCatching {
        val o = json.parseToJsonElement(raw).jsonObject
        when (o.str("type")) {
            "view" -> ServerMessage.View((o["server_time"] as JsonPrimitive).longOrNull ?: 0L, json.decodeFromJsonElement(PartyView.serializer(), o["view"]!!))
            "sub" -> ServerMessage.Sub(json.decodeFromJsonElement(PartySubtitle.serializer(), o["line"]!!))
            "react" -> ServerMessage.React((o["i"] as JsonPrimitive).intOrNull ?: 0, o.str("from").orEmpty())
            "refused" -> ServerMessage.Refused(o.str("reason").orEmpty())
            else -> null
        }
    }.getOrNull()

    private fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.contentOrNull

    fun ping(t: Long): String = buildJsonObject { put("type", "ping"); put("t", t) }.toString()

    /** `{ type: 'act', a: { t, … } }` — one of `HostAction`. */
    fun act(t: String, more: JsonObjectBuilder.() -> Unit = {}): String = buildJsonObject {
        put("type", "act")
        put("a", buildJsonObject { put("t", t); more() })
    }.toString()

    fun start(game: String, level: String) = act("start") { put("game", game); put("level", level) }
    fun hint(kind: String) = act("hint") { put("kind", kind) }
    fun clipReady(round: Int) = act("clip_ready") { put("round", round) }
    fun kick(id: String) = act("kick") { put("id", id) }
    fun line(l: PartyListen.Line) = act("line") { put("id", l.id); put("text", l.text); put("final", l.final) }

    // ------------------------------------------------------------------ PartyParts.tsx

    data class Row(val id: String, val name: String, val score: Int, val player: PartyPlayer?)

    /** Everyone's points, best first (ties in the order they are listed: him, then as they joined). */
    fun scoreRows(v: PartyView): List<Row> =
        (listOf(Row("host", v.host.name, v.host.score, null)) + v.players.map { Row(it.id, it.name, it.score, it) }).sortedByDescending { it.score }

    fun winnerLine(v: PartyView): String {
        val all = scoreRows(v)
        val top = all.first()
        return when {
            top.score == 0 -> "What a mess!"
            all.size > 1 && all[1].score == top.score -> "It’s a draw!"
            top.id == v.you -> "You win!"
            else -> "${top.name} wins!"
        }
    }

    /** The finished lines and the one he is saying now. */
    fun linesWith(lines: List<PartySubtitle>, live: PartySubtitle?): List<PartySubtitle> =
        if (live == null) lines else lines.filter { it.id < live.id } + live

    internal fun parse(raw: String): JsonElement? = runCatching { json.parseToJsonElement(raw) }.getOrNull()
}

/** Port of shared/party/score.ts — what his phone shows of it. */
object PartyScore {
    data class Hint(val kind: String, val emoji: String, val label: String, val cost: Int)

    val HINTS = listOf(
        Hint("slow", "🐢", "Slower", 10),
        Hint("hanzi", "汉", "汉字", 25),
        Hint("pinyin", "ā", "Pinyin", 25),
        Hint("english", "🆘", "English", 60),
    )
    const val ACT_MS = 45_000L
    const val CUE_MS = 3_000L
    const val TALK_MS = 75_000L

    private fun speedBonus(elapsed: Long, limit: Long, max: Int): Int {
        val left = max(0.0, min(1.0, 1 - elapsed.toDouble() / limit))
        return floor(max * left + 0.5).toInt()
    }

    /** What doing it right is worth after [elapsed] ms with these hints (never under 20). */
    fun remotePoints(elapsed: Long, hints: List<String>): Int =
        max(20, 100 + speedBonus(elapsed, ACT_MS, 50) - HINTS.filter { it.kind in hints }.sumOf { it.cost })

    /** Seconds left on a countdown (the room's clock), rounded up. */
    fun secondsLeft(deadline: Long?, now: Long): Int = if (deadline == null) 0 else max(0L, Math.floorDiv(deadline - now + 999, 1000L)).toInt()
}

/** Port of shared/party/listen.ts: Soniox messages → the lines sent to the room; only Chinese is his. */
object PartyListen {
    data class Line(val id: Int, val text: String, val final: Boolean)
    /** `last` = the number of the last line sent from here (0 = none yet). */
    data class State(val id: Int = 1, val pending: String = "", val sent: String = "", val last: Int = 0)

    const val LINE_SOFT_MAX = 10
    const val LINE_HARD_MAX = 40
    const val MAX_LINE_CHARS = 60
    private const val ENDS = "。！？!?；;"
    private const val COMMAS = "，,、"

    private fun codePoints(s: String): List<String> {
        val out = ArrayList<String>(s.length)
        var i = 0
        while (i < s.length) {
            val n = Character.charCount(s.codePointAt(i))
            out += s.substring(i, i + n)
            i += n
        }
        return out
    }

    private fun isHan(ch: String): Boolean = ch.codePointAt(0) in 0x4e00..0x9fff || ch.codePointAt(0) in 0x3400..0x4dbf

    fun chineseOnly(text: String): String = codePoints(text).filter { isHan(it) || it in ENDS || it in COMMAS }.joinToString("")

    private fun hanCount(s: String) = codePoints(s).count(::isHan)
    private fun trimStart(s: String) = codePoints(s).dropWhile { !isHan(it) }.joinToString("")

    /** Port of `lastLineId`: the last line the room has, the one being said now included. */
    fun lastLineId(lines: List<PartySubtitle>, live: PartySubtitle?): Int = maxOf(0, lines.lastOrNull()?.id ?: 0, live?.id ?: 0)

    /** Fold one Soniox message (raw JSON); [flush] = his turn is over; [after] = the room's last line ([lastLineId]). */
    fun fold(state: State, raw: String, flush: Boolean = false, after: Int = 0): Pair<State, List<Line>> {
        val tokens = ((if (raw.isEmpty()) null else Party.parse(raw)) as? JsonObject)?.get("tokens") as? JsonArray
        var id = state.id
        var pending = state.pending
        var sent = state.sent
        var last = state.last
        // The room's last line is a later one, or not this state's own: go on after it. (Its own, revised to nothing, is taken again.)
        if (after > id || (after == id && last != id)) {
            if (sent.isNotEmpty()) pending = ""
            sent = ""
            id = after + 1
        }
        val send = ArrayList<Line>()
        fun close() {
            val text = trimStart(pending)
            if (hanCount(text) > 0) {
                send += Line(id, codePoints(text).take(MAX_LINE_CHARS).joinToString(""), true)
                last = id
                id += 1
            }
            pending = ""
            sent = ""
        }
        var tail = ""
        for (tok in tokens.orEmpty()) {
            val o = tok as? JsonObject ?: continue
            val text = (o["text"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: continue
            val final = (o["is_final"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
            if (text == "<end>" || text == "<fin>") {
                if (final) close()
                continue
            }
            if ((o["language"] as? JsonPrimitive)?.contentOrNull == "en") continue
            val zh = chineseOnly(text)
            if (!final) {
                tail += zh
                continue
            }
            for (ch in codePoints(zh)) {
                pending += ch
                val n = hanCount(pending)
                if (ch in ENDS || (ch in COMMAS && n >= LINE_SOFT_MAX) || n >= LINE_HARD_MAX) close()
            }
        }
        if (flush) {
            pending += tail
            tail = ""
            close()
        }
        val live = codePoints(trimStart(pending + tail)).take(MAX_LINE_CHARS).joinToString("")
        if (hanCount(live) > 0 && live != sent) {
            send += Line(id, live, false)
            sent = live
            last = id
        }
        return State(id, pending, sent, last) to send
    }
}
