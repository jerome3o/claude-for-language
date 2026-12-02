package dev.jeromeswannack.chineselearning.lab.core.conversation

import dev.jeromeswannack.chineselearning.lab.core.Known
import dev.jeromeswannack.chineselearning.lab.core.Mastery
import dev.jeromeswannack.chineselearning.lab.core.MasteryLevel
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import java.time.Instant

/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md) — the pure rules, ported from shared/conversation
 * (speech.ts, popups.ts, struggle.ts, sessions.ts) and parity-tested by parity/fixtures/conversation.ts.
 */

private fun cps(s: String): List<String> {
    val out = ArrayList<String>(s.length)
    var i = 0
    while (i < s.length) {
        val cp = s.codePointAt(i)
        out += String(Character.toChars(cp))
        i += Character.charCount(cp)
    }
    return out
}

private fun isHanStr(ch: String): Boolean = ch.isNotEmpty() && Known.isHan(ch.codePointAt(0))

/** JS `String.prototype.trim` (ASCII + Unicode spaces; good enough for transcripts). */
private fun jsTrim(s: String): String = s.trim { it.isWhitespace() || it == '﻿' }

enum class SpeakerRole(val wire: String) {
    ME("me"), THEM("them"), UNKNOWN("unknown");

    companion object {
        fun of(s: String?): SpeakerRole = entries.firstOrNull { it.wire == s } ?: UNKNOWN
    }
}

// ------------------------------------------------------------------ speech.ts

object ConversationSpeech {
    const val UTTERANCE_MAX = 80
    private const val SENTENCE_END = "。！？!?；;"
    private const val COMMAS = "，,、"

    data class Utterance(val speaker: String?, val text: String, val startMs: Long, val endMs: Long)

    data class State(
        val speaker: String? = null,
        val pending: String = "",
        val startMs: Long = -1,
        val endMs: Long = -1,
        val partial: String = "",
        val partialSpeaker: String? = null,
    )

    val EMPTY = State()

    private fun num(e: kotlinx.serialization.json.JsonElement?): Long {
        val d = (e as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return -1
        return if (d.isFinite()) Math.round(d) else -1
    }

    private fun speakerOf(e: kotlinx.serialization.json.JsonElement?): String? {
        val p = e as? JsonPrimitive ?: return null
        if (p is JsonNull) return null
        if (p.isString) return p.content.ifEmpty { null }
        return if (p.doubleOrNull != null) p.content else null
    }

    /** Port of foldConversationSpeech(). */
    fun fold(state: State, raw: String, fixedSpeaker: String? = null): Pair<State, List<Utterance>> {
        val msg = runCatching { Json.parseToJsonElement(raw) }.getOrNull() as? JsonObject ?: return state to emptyList()
        var speaker = state.speaker
        var pending = state.pending
        var start = state.startMs
        var end = state.endMs
        val out = ArrayList<Utterance>()
        fun close() {
            val t = jsTrim(pending)
            if (t.isNotEmpty()) out += Utterance(speaker, t, start, end)
            pending = ""
            start = -1
            end = -1
        }
        var partial = ""
        var partialSpeaker: String? = null
        val tokens = (msg["tokens"] as? JsonArray) ?: JsonArray(emptyList())
        for (el in tokens) {
            val tok = el as? JsonObject ?: continue
            val text = (tok["text"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: continue
            val who = fixedSpeaker ?: speakerOf(tok["speaker"])
            val final = (tok["is_final"] as? JsonPrimitive)?.booleanOrNull == true
            if (!final) {
                if (text == "<end>" || text == "<fin>") continue
                partial += text
                partialSpeaker = who
                continue
            }
            if (text == "<end>" || text == "<fin>") {
                close()
                continue
            }
            if (who != null && who != speaker) {
                close()
                speaker = who
            } else if (speaker == null && who != null) speaker = who
            val ts = num(tok["start_ms"])
            val te = num(tok["end_ms"])
            for (ch in cps(text)) {
                if (pending.isEmpty() && jsTrim(ch).isEmpty()) continue
                if (pending.isEmpty() && start < 0) start = ts
                pending += ch
                if (te >= 0) end = te
                if (SENTENCE_END.contains(ch)) close()
            }
            if (cps(pending).size > UTTERANCE_MAX) {
                val chars = cps(pending)
                var cut = -1
                for (i in chars.size - 1 downTo 1) if (COMMAS.contains(chars[i])) { cut = i + 1; break }
                if (cut <= 0) close() else {
                    val head = jsTrim(chars.subList(0, cut).joinToString(""))
                    if (head.isNotEmpty()) out += Utterance(speaker, head, start, end)
                    pending = chars.subList(cut, chars.size).joinToString("")
                    start = end
                }
            }
        }
        if ((msg["finished"] as? JsonPrimitive)?.booleanOrNull == true) close()
        return State(speaker, pending, start, end, partial, partialSpeaker) to out
    }

    /** Port of flushConversationSpeech(). */
    fun flush(state: State): Pair<State, List<Utterance>> {
        val t = jsTrim(state.pending)
        return State(speaker = state.speaker) to (if (t.isNotEmpty()) listOf(Utterance(state.speaker, t, state.startMs, state.endMs)) else emptyList())
    }

    /** Port of speakerRole(). `me` null = not known (the fallback: everyone is "unknown"). */
    fun role(speaker: String?, me: String?): SpeakerRole = when {
        me == null || speaker == null -> SpeakerRole.UNKNOWN
        speaker == me -> SpeakerRole.ME
        else -> SpeakerRole.THEM
    }

    private fun spokenLength(text: String): Int = cps(text).count {
        val cp = it.codePointAt(0)
        cp in 0x4e00..0x9fff || cp in 0x3400..0x4dbf || cp in 0x41..0x5a || cp in 0x61..0x7a
    }

    /** Port of pickMeSpeaker(). */
    fun pickMe(utterances: List<Utterance>): String? {
        val totals = LinkedHashMap<String, Int>()
        for (u in utterances) {
            val s = u.speaker ?: continue
            totals[s] = (totals[s] ?: 0) + spokenLength(u.text)
        }
        var best: String? = null
        var bestN = 0
        for ((s, n) in totals) if (n > bestN) { best = s; bestN = n }
        return best
    }

    /** Port of markSpeakerAsMe(). */
    fun markAsMe(me: String?, speaker: String?): String? = speaker ?: me

    /** Port of markSpeakerAsThem(). */
    fun markAsThem(me: String?, speaker: String?, seen: List<String>): String? {
        if (speaker == null || me != speaker) return me
        val others = seen.distinct().filter { it != speaker }
        return if (others.size == 1) others[0] else null
    }
}

// ------------------------------------------------------------------ popups.ts

enum class WordStatus(val wire: String) { KNOWN("known"), IN_DECKS("in_decks"), NONE("none") }

enum class PopupReason(val wire: String) {
    UNKNOWN("unknown"), ASKED("asked"), ENGLISH_WORD("english_word");

    companion object {
        fun of(s: String?): PopupReason = entries.firstOrNull { it.wire == s } ?: UNKNOWN
    }
}

data class WordFacts(val status: WordStatus, val rank: Int?, val inDictionary: Boolean, val hsk: Int?)

data class PopupCandidate(
    val hanzi: String,
    val sentence: String,
    val reason: PopupReason,
    val status: WordStatus,
    val role: SpeakerRole,
    val heardAt: Long,
    val repeats: Int,
    val priority: Boolean,
    val pinyin: String,
    val english: String,
)

data class PopupState(
    val popped: List<String> = emptyList(),
    val mine: List<String> = emptyList(),
    val queue: List<PopupCandidate> = emptyList(),
    val heard: List<Pair<String, Long>> = emptyList(),
    val lastShownAt: Long? = null,
    val missed: List<PopupCandidate> = emptyList(),
)

object ConversationPopups {
    const val POPUP_MIN_GAP_MS = 6_000L
    const val POPUP_SHOW_MS = 7_000L
    const val REPEAT_WINDOW_MS = 30_000L
    const val QUEUE_TTL_MS = 25_000L
    const val QUEUE_MAX = 6
    const val COMMON_RANK = 1000
    const val BASIC_HSK = 2
    const val MAX_POPUP_CHARS = 6

    val FUNCTION_WORDS: List<String> = listOf(
        "的", "了", "是", "在", "和", "吗", "呢", "吧", "啊", "也", "就", "都", "很", "还", "又", "才", "把", "被", "给", "跟",
        "对", "从", "向", "往", "让", "比", "而", "但", "但是", "因为", "所以", "如果", "虽然", "可是", "然后", "还是", "或者",
        "而且", "就是", "不是", "没有", "这个", "那个", "这样", "那样", "什么", "怎么", "为什么", "哪", "哪里", "哪儿", "这儿",
        "那儿", "这里", "那里", "一个", "一些", "一下", "一点", "一点儿", "我们", "你们", "他们", "她们", "它们", "自己", "大家",
        "嗯", "哦", "哈", "哈哈", "哎", "呀", "啦", "嘛", "喔", "噢", "唉", "嘿", "喂", "哇", "欸", "呃", "额", "嗯嗯", "对对",
        "好的", "是的", "那么", "这么", "其实", "反正", "可能", "应该", "已经", "正在", "可以", "不要", "的话", "着", "过",
        "地", "得", "之", "与", "及", "或", "个", "些", "每", "各", "某", "其", "此", "该",
        "你好", "您好", "谢谢", "再见", "不客气", "没关系", "对不起", "不好意思", "没事", "拜拜",
    )
    private val FUNCTION_SET = FUNCTION_WORDS.toHashSet()

    val EMPTY = PopupState()

    private fun allHan(word: String): Boolean = word.isNotEmpty() && cps(word).all(::isHanStr)

    /** Port of isNumberWord(). */
    fun isNumberWord(word: String): Boolean {
        val chars = cps(word)
        var i = 0
        if (chars.firstOrNull() == "第") i = 1
        var digits = 0
        while (i < chars.size && (Segmenter.NUMERALS.contains(chars[i]) || chars[i] == "几")) { i++; digits++ }
        if (digits == 0) return false
        if (i < chars.size && Segmenter.MEASURE_WORDS.contains(chars[i])) i++
        return i == chars.size
    }

    /** Port of popupSkipReason(): the rule that rejects the word, null = a candidate. */
    fun skipReason(word: String, facts: WordFacts, role: SpeakerRole, state: PopupState): String? = when {
        !allHan(word) -> "not_chinese"
        cps(word).size > MAX_POPUP_CHARS -> "too_long"
        word in FUNCTION_SET -> "function_word"
        isNumberWord(word) -> "number"
        !facts.inDictionary -> "not_in_dictionary"
        (facts.rank != null && facts.rank <= COMMON_RANK) || (facts.hsk != null && facts.hsk <= BASIC_HSK) -> "common"
        facts.status == WordStatus.KNOWN -> "known"
        role == SpeakerRole.ME || word in state.mine -> "mine"
        word in state.popped -> "popped"
        else -> null
    }

    private val byPriority = Comparator<PopupCandidate> { a, b ->
        when {
            a.priority != b.priority -> if (a.priority) -1 else 1
            a.repeats != b.repeats -> b.repeats - a.repeats
            else -> b.heardAt.compareTo(a.heardAt)
        }
    }

    private fun addMissed(missed: List<PopupCandidate>, gone: List<PopupCandidate>): List<PopupCandidate> {
        val out = missed.toMutableList()
        for (c in gone) if (out.none { it.hanzi == c.hanzi }) out += c
        return out
    }

    /** Port of popupLeftovers(). */
    fun leftovers(state: PopupState): List<PopupCandidate> =
        addMissed(state.missed, state.queue).filter { it.hanzi !in state.popped && it.hanzi !in state.mine }.sortedBy { it.heardAt }

    /** Port of hearUtterance(). */
    fun hear(state: PopupState, text: String, role: SpeakerRole, at: Long, words: List<String>, facts: (String) -> WordFacts): PopupState {
        var mine = state.mine
        var queue = state.queue
        var heard = state.heard.filter { at - it.second <= REPEAT_WINDOW_MS }
        if (role == SpeakerRole.ME) {
            val said = words.filter(::allHan)
            val add = said.filterIndexed { i, w -> w !in mine && said.indexOf(w) == i }
            mine = mine + add
            queue = queue.filter { it.hanzi !in said || it.priority }
            return state.copy(mine = mine, queue = queue, heard = heard, missed = state.missed.filter { it.hanzi !in said })
        }
        val seen = HashSet<String>()
        for (word in words) {
            if (!seen.add(word)) continue
            val f = facts(word)
            if (skipReason(word, f, role, state.copy(mine = mine, queue = queue)) != null) continue
            val repeated = heard.any { it.first == word }
            heard = heard + (word to at)
            val existing = queue.indexOfFirst { it.hanzi == word }
            if (existing >= 0) {
                val c = queue[existing]
                queue = queue.mapIndexed { i, q -> if (i == existing) c.copy(heardAt = at, sentence = text, repeats = c.repeats + 1) else q }
                continue
            }
            queue = queue + PopupCandidate(word, text, PopupReason.UNKNOWN, f.status, role, at, if (repeated) 2 else 1, false, "", "")
        }
        queue = queue.sortedWith(byPriority)
        var missed = state.missed
        if (queue.size > QUEUE_MAX) {
            val priority = queue.filter { it.priority }
            val rest = queue.filter { !it.priority }
            val keep = maxOf(0, QUEUE_MAX - priority.size)
            missed = addMissed(missed, rest.drop(keep))
            queue = priority + rest.take(keep)
        }
        return state.copy(mine = mine, queue = queue, heard = heard, missed = missed)
    }

    /** Port of addStrugglePopup(). */
    fun addStruggle(state: PopupState, popup: PopupCandidate): PopupState {
        if (popup.hanzi in state.popped) return state
        return state.copy(queue = listOf(popup.copy(priority = true, repeats = 1)) + state.queue.filter { it.hanzi != popup.hanzi })
    }

    /** Port of nextPopup(). */
    fun next(state: PopupState, now: Long): Pair<PopupState, PopupCandidate?> {
        val fresh = { c: PopupCandidate -> c.priority || now - c.heardAt <= QUEUE_TTL_MS }
        val queue = state.queue.filter(fresh)
        val missed = if (queue.size == state.queue.size) state.missed else addMissed(state.missed, state.queue.filter { !fresh(it) })
        val head = queue.firstOrNull()
        val gapOk = state.lastShownAt == null || now - state.lastShownAt >= POPUP_MIN_GAP_MS
        if (head == null || (!head.priority && !gapOk)) return state.copy(queue = queue, missed = missed) to null
        return state.copy(queue = queue.drop(1), popped = state.popped + head.hanzi, lastShownAt = now, missed = missed.filter { it.hanzi != head.hanzi }) to head
    }

    /** Port of wordStatusIndex(): notes (id, hanzi) + cards (note id, queue, stability) → spelling → status. */
    fun statusIndex(notes: List<Pair<String, String>>, cards: List<Triple<String, Int, Double>>): Map<String, WordStatus> {
        val keyOf = HashMap<String, String>()
        val out = LinkedHashMap<String, WordStatus>()
        for ((id, hanzi) in notes) {
            val k = Known.noteKey(hanzi)
            if (k.isEmpty()) continue
            keyOf[id] = k
            if (k !in out) out[k] = WordStatus.IN_DECKS
        }
        for ((noteId, queue, stability) in cards) {
            val k = keyOf[noteId] ?: continue
            if (Mastery.level(queue, stability) == MasteryLevel.Mastered) out[k] = WordStatus.KNOWN
        }
        return out
    }

    /** Port of wordFacts(). */
    fun facts(word: String, statuses: Map<String, WordStatus>, ranks: Map<String, Int>, inDictionary: (String) -> Boolean, hsk: (String) -> Int? = { null }): WordFacts {
        val level = hsk(word)
        return WordFacts(statuses[Known.noteKey(word)] ?: WordStatus.NONE, ranks[word], ranks.containsKey(word) || level != null || inDictionary(word), level)
    }

    /** Port of popupSummaryLine(). */
    fun summaryLine(reasons: List<PopupReason>): String {
        val n = reasons.size
        if (n == 0) return "No new words this time"
        val asked = reasons.count { it != PopupReason.UNKNOWN }
        val head = "$n new word${if (n == 1) "" else "s"}"
        return if (asked > 0) "$head · $asked you asked about" else head
    }

    /** Port of popupReasonLabel(). */
    fun reasonLabel(reason: PopupReason): String = when (reason) {
        PopupReason.ASKED -> "You asked about this"
        PopupReason.ENGLISH_WORD -> "In Chinese"
        PopupReason.UNKNOWN -> "New word"
    }
}

// ------------------------------------------------------------------ struggle.ts

data class Ask(val kind: String, val target: String?)
data class StruggleAsk(val key: String, val kind: String, val target: String?, val at: Long, val themAfter: Boolean)
data class StruggleState(val asks: List<StruggleAsk> = emptyList(), val fired: List<Pair<String, Long>> = emptyList(), val lastFiredAt: Long? = null)
data class StruggleFire(val kind: String, val target: String?, val asks: Int)

object ConversationStruggle {
    const val ASK_WINDOW_MS = 120_000L
    const val REFIRE_MS = 180_000L
    const val STRUGGLE_COOLDOWN_MS = 10_000L
    const val STRUGGLE_CONTEXT_MS = 30_000L
    const val STRUGGLE_CONTEXT_LINES = 12

    val ENGLISH_FILLERS = listOf(
        "ok", "okay", "yeah", "yes", "yep", "no", "nope", "um", "umm", "uh", "uhh", "er", "erm", "hmm", "mm", "oh", "ah",
        "so", "like", "sorry", "haha", "wow", "hi", "hello", "bye", "thanks", "thank", "you", "the", "a", "an", "and", "or",
        "i", "is", "it", "what", "well", "right", "sure", "cool", "nice", "wait", "oops", "huh", "hey", "please",
    )
    private val FILLERS = ENGLISH_FILLERS.toHashSet()
    private const val NOT_A_TARGET_START = "这那你我他她它谁哪"
    private val LANGUAGE_WORDS = listOf("用中文", "用汉语", "用普通话", "中文", "汉语", "普通话", "的话")
    val EMPTY = StruggleState()

    private fun isAsciiLetter(ch: String): Boolean {
        if (ch.length != 1) return false
        val c = ch[0].code
        return c in 0x41..0x5a || c in 0x61..0x7a
    }

    private fun hanBefore(chars: List<String>, end: Int, max: Int): String {
        var i = end
        while (i > 0 && isHanStr(chars[i - 1]) && end - (i - 1) <= max) i--
        return chars.subList(i, end).joinToString("")
    }

    private fun stripLanguageWords(s: String): String {
        var t = s
        for (w in LANGUAGE_WORDS) if (t.endsWith(w)) t = t.substring(0, t.length - w.length)
        for (w in LANGUAGE_WORDS) if (t.startsWith(w)) t = t.substring(w.length)
        return t
    }

    private fun indexOfCp(chars: List<String>, needle: String): Int {
        val n = cps(needle)
        outer@ for (i in 0..(chars.size - n.size)) {
            for (j in n.indices) if (chars[i + j] != n[j]) continue@outer
            return i
        }
        return -1
    }

    private fun longestHanRun(chars: List<String>): String {
        var best = ""
        var cur = ""
        for (ch in chars) {
            if (isHanStr(ch)) cur += ch else {
                if (cps(cur).size > cps(best).size) best = cur
                cur = ""
            }
        }
        return if (cps(cur).size > cps(best).size) cur else best
    }

    /** Port of englishWords(). */
    fun englishWords(text: String): List<String> {
        val out = ArrayList<String>()
        var cur = ""
        val chars = cps(text)
        for (i in chars.indices) {
            val ch = chars[i]
            val inner = (ch == "'" || ch == "-") && cur.isNotEmpty() && i + 1 < chars.size && isAsciiLetter(chars[i + 1])
            if (isAsciiLetter(ch) || inner) cur += ch else {
                if (cur.isNotEmpty()) out += cur.lowercase()
                cur = ""
            }
        }
        if (cur.isNotEmpty()) out += cur.lowercase()
        return out
    }

    private fun englishAfter(lower: String, lead: String, max: Int): String? {
        val at = lower.indexOf(lead)
        if (at < 0) return null
        val words = englishWords(lower.substring(at + lead.length)).take(max)
        val stop = listOf("mean", "means", "in", "chinese", "mandarin", "again")
        val cut = words.indexOfFirst { it in stop }
        val kept = (if (cut >= 0) words.take(cut) else words).filter { it !in FILLERS && it != "that" && it != "this" }
        return if (kept.isEmpty()) null else kept.joinToString(" ")
    }

    private fun containsPhrase(chars: List<String>, lower: String, p: String): Boolean =
        if (isHanStr(cps(p)[0])) indexOfCp(chars, p) >= 0 else lower.contains(p)

    /** Port of detectAsks(). */
    fun detectAsks(text: String): List<Ask> {
        val out = ArrayList<Ask>()
        val chars = cps(text)
        val lower = text.lowercase()

        val meaning = indexOfCp(chars, "什么意思")
        if (meaning >= 0) {
            var end = meaning
            if (end > 0 && chars[end - 1] == "是") end--
            val x = hanBefore(chars, end, 6)
            val target = if (x.isNotEmpty() && !NOT_A_TARGET_START.contains(cps(x)[0])) x else null
            out += Ask("what_means", target)
        } else {
            val shi = indexOfCp(chars, "是什么")
            val hanCount = chars.count(::isHanStr)
            if (shi > 0 && hanCount <= 10) {
                val x = hanBefore(chars, shi, 4)
                if (cps(x).size >= 2 && !NOT_A_TARGET_START.contains(cps(x)[0])) out += Ask("what_means", x)
            }
        }
        if (out.none { it.kind == "what_means" } && (lower.contains("what does ") || lower.contains("what do you mean by "))) {
            val han = longestHanRun(chars)
            val t = han.ifEmpty { null } ?: englishAfter(lower, "what does ", 3) ?: englishAfter(lower, "what do you mean by ", 3)
            out += Ask("what_means", t?.ifEmpty { null })
        }

        val how = indexOfCp(chars, "怎么说")
        if (how >= 0) {
            val eng = englishWords(chars.subList(0, how).joinToString("")).filter { it !in FILLERS }
            var target: String? = if (eng.isNotEmpty()) eng.takeLast(3).joinToString(" ") else null
            if (target == null) {
                val x = stripLanguageWords(hanBefore(chars, how, 8))
                target = if (x.isNotEmpty() && !NOT_A_TARGET_START.contains(cps(x)[0]) && x != "这个") x else null
            }
            if (target == null) {
                val after = englishWords(chars.subList(how + 3, chars.size).joinToString("")).filter { it !in FILLERS }
                if (after.isNotEmpty()) target = after.take(3).joinToString(" ")
            }
            out += Ask("how_say", target)
        } else {
            val t = englishAfter(lower, "how do you say ", 3)
                ?: englishAfter(lower, "how do i say ", 3)
                ?: englishAfter(lower, "how would you say ", 3)
                ?: englishAfter(lower, "what's the chinese for ", 3)
                ?: englishAfter(lower, "what is the chinese for ", 3)
                ?: englishAfter(lower, "the word for ", 3)
            if (t != null) out += Ask("how_say", t)
        }

        val again = listOf("再说一遍", "再说一次", "再说一下", "请再说", "你说什么", "say that again", "say it again", "repeat that", "pardon")
        if (again.any { containsPhrase(chars, lower, it) }) out += Ask("repeat", null)
        val lost = listOf("听不懂", "没听懂", "不明白", "没明白", "不太懂", "我不懂", "没懂", "don't understand", "do not understand", "didn't understand", "didn't get that")
        if (lost.any { containsPhrase(chars, lower, it) }) out += Ask("not_understood", null)

        if (chars.any(::isHanStr) && out.isEmpty()) {
            val words = englishWords(text).filter { it.length >= 2 && it !in FILLERS }
            if (words.isNotEmpty() && words.size <= 3) out += Ask("english_word", words.joinToString(" "))
        }
        return out
    }

    /** Port of noteThemSpoke(). */
    fun themSpoke(state: StruggleState, at: Long): StruggleState =
        state.copy(asks = state.asks.filter { at - it.at <= ASK_WINDOW_MS }.map { if (it.themAfter) it else it.copy(themAfter = true) })

    private fun keyOf(ask: Ask): String =
        if (ask.target == null) "*" else "${if (ask.kind == "english_word" || ask.kind == "how_say") "say" else "mean"}:${ask.target}"

    /** Port of noteAsk(). */
    fun ask(state: StruggleState, ask: Ask, at: Long): Pair<StruggleState, StruggleFire?> {
        val asks = state.asks.filter { at - it.at <= ASK_WINDOW_MS }
        val fired = state.fired.filter { at - it.second <= REFIRE_MS }
        var key = keyOf(ask)
        var target = ask.target
        var kind = ask.kind
        val prior: List<StruggleAsk>
        if (ask.target != null) prior = asks.filter { it.key == key } else {
            prior = asks.filter { it.themAfter }
            val named = prior.lastOrNull { it.target != null }
            if (named != null) {
                key = named.key
                target = named.target
                kind = named.kind
            }
        }
        val record = StruggleAsk(key, kind, target, at, false)
        val next = StruggleState(asks + record, fired, state.lastFiredAt)
        val cooling = state.lastFiredAt != null && at - state.lastFiredAt < STRUGGLE_COOLDOWN_MS
        if (prior.isEmpty() || cooling || fired.any { it.first == key }) return next to null
        return StruggleState(next.asks.filter { it.key != key }, fired + (key to at), at) to StruggleFire(kind, target, prior.size + 1)
    }

    data class Line(val role: SpeakerRole, val text: String, val at: Long)

    /** Port of struggleContext(). */
    fun context(lines: List<Line>, now: Long): List<Line> = lines.filter { now - it.at <= STRUGGLE_CONTEXT_MS }.takeLast(STRUGGLE_CONTEXT_LINES)
}

// ------------------------------------------------------------------ sessions.ts

object ConversationSessions {
    const val KEEP_TRANSCRIPT_KEY = "conversation-keep-transcript-v1"
    const val DING_KEY = "conversation-ding-v1"
    const val CALL_POPUPS_KEY = "call-word-popups-v1"
    const val CONSENT_NOTE = "Tell the people you’re talking with that the app is listening."
    /** "🎙 Keep the audio" (per device, off by default) and its stronger note. */
    const val KEEP_AUDIO_KEY = "conversation-keep-audio-v1"
    const val KEEP_AUDIO_NOTE = "Ask before recording — the audio is kept privately in your account."
    const val MAX_CONVERSATION_AUDIO_BYTES = 60L * 1024 * 1024

    data class Tone(val freq: Double, val at: Int, val ms: Int, val gain: Double)

    val DING_TONES = listOf(Tone(1046.5, 0, 260, 0.07), Tone(1318.51, 90, 420, 0.06))

    /** Port of callPopupsLabel(). */
    fun callPopupsLabel(on: Boolean): String = if (on) "🔔 Word pop-ups: on" else "🔕 Word pop-ups: off"

    /** Port of storedSwitch(). */
    fun storedSwitch(stored: String?, fallback: Boolean): Boolean = when (stored) {
        "on" -> true
        "off" -> false
        else -> fallback
    }

    /** Port of sessionMinutes(). */
    fun minutes(startedAt: String, endedAt: String?): Int {
        val a = runCatching { Instant.parse(startedAt).toEpochMilli() }.getOrNull() ?: return 0
        val b = endedAt?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() } ?: return 0
        if (b <= a) return 0
        return maxOf(1, Math.ceil((b - a) / 60_000.0).toInt())
    }
}
