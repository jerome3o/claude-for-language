package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.Js
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/**
 * 🇬🇧 Port of shared/call-activities/englishCheck.ts — the game English check's one rule: which English, heard on
 * my own mic while an in-call game runs with Chinese only on, counts (docs/VIDEO_CALLS.md "🇨🇳 Chinese only: the
 * English check"). A STRETCH of consecutive final tokens Soniox labels `en` (or unlabelled Latin text) counts when it
 * has [EnglishRule.minWords] counted words (fillers / loanwords, single letters, ALL-CAPS acronyms and a Capitalised
 * name inside a stretch don't count), its words are confident enough and it has [EnglishRule.minLetters] letters.
 * Parity-tested by `GameEnglishParityTest` (vectors from `parity/fixtures/game-english.ts`).
 */
object GameEnglish {
    data class Rule(val minWords: Int, val minConfidence: Double, val minLetters: Int)

    /** `ENGLISH_RULE_CALL`. */
    val RULE_CALL = Rule(2, 0.5, 5)
    /** `ENGLISH_RULE_IN_PERSON` (the in-person host phone: one mic in a room). */
    val RULE_IN_PERSON = Rule(3, 0.7, 9)

    /** `MAX_ENGLISH_TEXT`. */
    const val MAX_TEXT = 120

    /** `ENGLISH_IGNORE_WORDS`. */
    val IGNORE_WORDS: List<String> = listOf(
        "ok", "okay", "yeah", "yep", "yes", "no", "nope", "um", "umm", "uh", "uhh", "er", "erm", "hmm", "mm", "mhm", "ah", "oh", "wow",
        "haha", "hahaha", "hi", "hello", "hey", "bye", "byebye", "sorry", "pardon",
        "wechat", "iphone", "ipad", "app", "apps", "wifi", "ktv", "vip", "kfc", "didi", "taobao", "alipay", "email", "ppt", "pdf",
    )
    private val IGNORE = IGNORE_WORDS.toSet()

    data class Stretch(val text: String, val words: Int, val startMs: Long, val endMs: Long)
    data class Word(val text: String, val conf: Double, val startMs: Long, val endMs: Long)
    data class State(val words: List<Word> = emptyList(), val cur: Word? = null)

    /** A Soniox token: [text] null = not a string (skipped). */
    data class Token(val text: String?, val isFinal: Boolean, val language: String? = null, val confidence: Double? = null, val startMs: Double? = null, val endMs: Double? = null)

    val EMPTY = State()

    private val HAN = Regex("[\\u3400-\\u9fff\\uf900-\\ufaff]")
    private val LETTER = Regex("[A-Za-z\\u00C0-\\u024F]")
    private fun isLetter(cp: String) = LETTER.matches(cp)
    private fun isWordChar(cp: String) = isLetter(cp) || cp == "'" || cp == "’"
    private fun codePoints(s: String): List<String> {
        val out = ArrayList<String>()
        var i = 0
        while (i < s.length) {
            val n = Character.charCount(s.codePointAt(i))
            out += s.substring(i, i + n)
            i += n
        }
        return out
    }
    private fun num(v: Double?): Long = if (v == null || !v.isFinite()) -1 else Js.round(v).toLong()

    /** `tokenKind`. */
    fun tokenKind(text: String, language: String?): String {
        if (HAN.containsMatchIn(text)) return "other"
        if (!LETTER.containsMatchIn(text)) return "neutral"
        val lang = language?.trim()?.lowercase() ?: ""
        return if (lang == "" || lang == "en") "en" else "other"
    }

    /** `countedWords`. */
    fun countedWords(words: List<String>): List<String> {
        val out = ArrayList<String>()
        words.forEachIndexed { i, w ->
            val bare = w.replace(Regex("^['’]+|['’]+$"), "")
            val letters = codePoints(bare).filter { isLetter(it) }
            if (letters.size < 2) return@forEachIndexed
            if (bare.lowercase().replace("’", "'") in IGNORE) return@forEachIndexed
            if (letters.size > 1 && letters.all { it == it.uppercase() && it != it.lowercase() }) return@forEachIndexed
            if (i > 0 && letters[0] == letters[0].uppercase() && letters[0] != letters[0].lowercase()) return@forEachIndexed
            out += bare
        }
        return out
    }

    /** `stretchOf`. */
    fun stretchOf(words: List<Word>, rule: Rule): Stretch? {
        if (words.isEmpty()) return null
        val counted = countedWords(words.map { it.text })
        val letters = counted.sumOf { w -> codePoints(w).count { isLetter(it) } }
        if (counted.size < rule.minWords || letters < rule.minLetters) return null
        var text = words.joinToString(" ") { it.text }
        val cps = codePoints(text)
        if (cps.size > MAX_TEXT) text = cps.take(MAX_TEXT).joinToString("")
        return Stretch(text, counted.size, words.first().startMs, words.last().endMs)
    }

    private fun closeWord(st: State, rule: Rule): State {
        val cur = st.cur ?: return st
        val keep = cur.conf >= rule.minConfidence && cur.text.replace(Regex("['’]"), "") != ""
        return State(if (keep) st.words + cur else st.words, null)
    }

    private fun closeRun(st: State, rule: Rule, out: MutableList<Stretch>): State {
        val w = closeWord(st, rule)
        stretchOf(w.words, rule)?.let { out += it }
        return EMPTY
    }

    /** `foldEnglishTokens`. */
    fun foldTokens(state: State, tokens: List<Token>, rule: Rule = RULE_CALL): Pair<State, List<Stretch>> {
        var st = state
        val out = ArrayList<Stretch>()
        for (tok in tokens) {
            val text = tok.text ?: continue
            if (!tok.isFinal) continue
            if (text == "<end>" || text == "<fin>") {
                st = closeRun(st, rule, out)
                continue
            }
            when (tokenKind(text, tok.language)) {
                "other" -> { st = closeRun(st, rule, out); continue }
                "neutral" -> { st = closeWord(st, rule); continue }
            }
            val conf = tok.confidence?.takeIf { it.isFinite() } ?: 1.0
            val ts = num(tok.startMs)
            val te = num(tok.endMs)
            for (ch in codePoints(text)) {
                if (isWordChar(ch)) {
                    val cur = st.cur ?: Word("", conf, ts, te)
                    st = State(st.words, Word(cur.text + ch, Math.min(cur.conf, conf), cur.startMs, if (te >= 0) te else cur.endMs))
                } else {
                    st = closeWord(st, rule)
                }
            }
        }
        return st to out
    }

    /** `flushEnglish`. */
    fun flush(state: State, rule: Rule = RULE_CALL): Pair<State, List<Stretch>> {
        val out = ArrayList<Stretch>()
        val st = closeRun(state, rule, out)
        return st to out
    }

    private val json = Json { ignoreUnknownKeys = true }

    /** The tokens of a raw Soniox message (null = not a JSON object). */
    fun tokensOf(raw: String): Pair<List<Token>, Boolean>? {
        val el = try { json.parseToJsonElement(raw) } catch (e: Exception) { return null }
        val o = el as? JsonObject ?: return null
        val arr = o["tokens"] as? JsonArray
        val tokens = arr?.map { t ->
            val to = t as? JsonObject
            if (to == null) Token(null, false) else {
                fun str(k: String) = (to[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
                fun dbl(k: String) = (to[k] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
                Token(
                    text = str("text"),
                    isFinal = (to["is_final"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true,
                    language = str("language"),
                    confidence = dbl("confidence"),
                    startMs = dbl("start_ms"),
                    endMs = dbl("end_ms"),
                )
            }
        } ?: emptyList()
        val finished = (o["finished"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
        return tokens to finished
    }

    /** `foldEnglishMessage`. */
    fun foldMessage(state: State, raw: String, rule: Rule = RULE_CALL): Pair<State, List<Stretch>> {
        val (tokens, finished) = tokensOf(raw) ?: return state to emptyList()
        val (st, out) = foldTokens(state, tokens, rule)
        if (!finished) return st to out
        val (st2, out2) = flush(st, rule)
        return st2 to (out + out2)
    }

    /** `englishStretchesIn`. */
    fun stretchesIn(tokens: List<Token>, rule: Rule = RULE_CALL): List<Stretch> {
        val (st, a) = foldTokens(EMPTY, tokens, rule)
        return a + flush(st, rule).second
    }
}
