package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/cards/erhua.ts — the erhua 儿 is optional in a SPOKEN answer (有点儿 ≡ 有点, 一会儿, 哪儿 ≡ 哪, 小孩儿;
 * never 女儿 ≡ 女, 儿子 ≡ 子). A 儿 with no Chinese character before it is required; else the answer's own pinyin
 * decides when it accounts for every 儿 (an r on a syllable = optional, a toned ér = required); else the longest
 * listed word covering it (shared/data/erhua/erhua-words.txt, a core classpath resource — CC-CEDICT's readings;
 * a tie goes to the full syllable); else optional. Parity-tested (parity/fixtures/spoken-answer.ts).
 */
object Erhua {
    data class Words(val syllable: List<String>, val erhua: List<String>)

    /** Port of `parseErhuaWords`: `#syllable` then `#erhua` sections, one word per line. */
    fun parseWords(text: String): Words {
        val syllable = ArrayList<String>()
        val erhua = ArrayList<String>()
        var section: MutableList<String>? = null
        for (raw in text.split("\n")) {
            val line = raw.trim()
            if (line.isEmpty()) continue
            if (line.startsWith("#syllable")) { section = syllable; continue }
            if (line.startsWith("#erhua")) { section = erhua; continue }
            if (line.startsWith("#")) continue
            section?.add(line)
        }
        return Words(syllable, erhua)
    }

    private class Entry(val chars: List<String>, val at: Int, val required: Boolean)

    private val ENTRIES: List<Entry> by lazy {
        val text = Erhua::class.java.getResourceAsStream("/erhua/erhua-words.txt")
            ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        val words = parseWords(text)
        val out = ArrayList<Entry>()
        fun add(w: String, required: Boolean) {
            val chars = codePoints(w)
            chars.forEachIndexed { at, c -> if (c == "儿") out.add(Entry(chars, at, required)) }
        }
        words.syllable.forEach { add(it, true) }
        words.erhua.forEach { add(it, false) }
        out
    }

    private fun codePoints(s: String): List<String> = s.codePoints().toArray().map { String(Character.toChars(it)) }

    private fun isHan(c: String): Boolean =
        c.isNotEmpty() && Character.UnicodeScript.of(c.codePointAt(0)) == Character.UnicodeScript.HAN

    private fun simp(c: String): String = if (c == "兒") "儿" else PictureHuntMatch.toSimplified(c)

    private const val TONED_E = "ēéěè"
    private val TONE_MARKED = Regex("[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]")
    private const val TONES = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ"
    private const val BARE = "aaaaeeeeiiiioooouuuuüüüü"
    private fun bareOf(s: String): String = buildString { for (c in s) { val i = TONES.indexOf(c); append(if (i >= 0) BARE[i] else c) } }
    private val PINYIN_WORD = Regex("[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+")

    /** Port of `ErhuaSignal`: what the pinyin says about one 儿 (null = can't tell). */
    enum class Signal { ERHUA, SYLLABLE }

    /** Port of `erhuaPinyinSignals`. */
    fun pinyinSignals(pinyin: String): List<Signal?> {
        val out = ArrayList<Signal?>()
        val p = java.text.Normalizer.normalize(pinyin, java.text.Normalizer.Form.NFC).lowercase(java.util.Locale.ROOT)
        for (m in PINYIN_WORD.findAll(p)) {
            val w = m.value
            val bare = bareOf(w)
            if (bare == "er") { out.add(if (TONE_MARKED.containsMatchIn(w)) Signal.SYLLABLE else null); continue }
            if (bare.startsWith("er")) out.add(Signal.SYLLABLE)
            if (bare.length > 2 && bare.endsWith("r")) {
                if (bare.endsWith("er")) {
                    val e = w[w.length - 2].toString()
                    val before = w.substring(0, w.length - 2)
                    if (TONE_MARKED.containsMatchIn(before)) out.add(if (TONED_E.contains(e)) Signal.SYLLABLE else null)
                    else out.add(if (TONE_MARKED.containsMatchIn(e)) Signal.ERHUA else null)
                } else {
                    out.add(Signal.ERHUA)
                }
            }
        }
        return out
    }

    /** Port of `optionalErhuaMask`: per code point, true where a 儿 / 兒 may be left out when spoken. */
    fun optionalMask(text: String, pinyin: String = ""): List<Boolean> {
        val cps = codePoints(text)
        val mask = BooleanArray(cps.size)
        val at = cps.indices.filter { simp(cps[it]) == "儿" }
        if (at.isEmpty()) return mask.toList()
        val s = cps.map(::simp)
        val signals = if (pinyin.isNotEmpty()) pinyinSignals(pinyin) else emptyList()
        val bySignal = signals.size == at.size
        at.forEachIndexed { n, i ->
            if (i == 0 || !isHan(cps[i - 1])) return@forEachIndexed
            val signal = if (bySignal) signals[n] else null
            if (signal == Signal.ERHUA) { mask[i] = true; return@forEachIndexed }
            if (signal == Signal.SYLLABLE) return@forEachIndexed
            var best: Entry? = null
            for (e in ENTRIES) {
                val start = i - e.at
                if (start < 0 || start + e.chars.size > s.size) continue
                var hit = true
                for (k in e.chars.indices) if (s[start + k] != e.chars[k]) { hit = false; break }
                if (!hit) continue
                val b = best
                if (b == null || e.chars.size > b.chars.size || (e.chars.size == b.chars.size && e.required && !b.required)) best = e
            }
            mask[i] = best?.required != true
        }
        return mask.toList()
    }

    /** Port of `withoutOptionalErhua`. */
    fun withoutOptional(text: String, pinyin: String = ""): String {
        val cps = codePoints(text)
        val mask = optionalMask(text, pinyin)
        return cps.filterIndexed { i, _ -> !mask[i] }.joinToString("")
    }

    /** Port of `hasOptionalErhua`. */
    fun hasOptional(text: String, pinyin: String = ""): Boolean = optionalMask(text, pinyin).any { it }

    private val WS_RUN = Regex("[${AnswerKey.JS_WS}]+")

    /** Port of `withoutOptionalErhuaPinyin`: null when the pinyin can't be lined up with the text's 儿s. */
    fun withoutOptionalPinyin(text: String, pinyin: String): String? {
        val p = java.text.Normalizer.normalize(pinyin, java.text.Normalizer.Form.NFC)
        val mask = optionalMask(text, pinyin)
        val cps = codePoints(text)
        val ers = cps.indices.filter { simp(cps[it]) == "儿" }
        if (ers.none { mask[it] }) return pinyin
        val lower = p.lowercase(java.util.Locale.ROOT)
        if (lower.length != p.length) return null
        val cuts = ArrayList<Pair<Int, Int>>()
        var n = 0
        for (m in PINYIN_WORD.findAll(lower)) {
            val w = m.value
            val start = m.range.first
            val bare = bareOf(w)
            fun take(from: Int, to: Int) {
                val idx = ers.getOrNull(n++)
                if (idx != null && mask[idx]) cuts.add(from to to)
            }
            if (bare == "er") { take(start, start + w.length); continue }
            if (bare.startsWith("er")) take(start, start + 2)
            if (bare.length > 2 && bare.endsWith("r")) {
                if (bare.endsWith("er") && TONE_MARKED.containsMatchIn(w.substring(0, w.length - 2))) take(start + w.length - 2, start + w.length)
                else take(start + w.length - 1, start + w.length)
            }
        }
        if (n != ers.size) return null
        val out = StringBuilder()
        var pos = 0
        for ((a, b) in cuts) { out.append(p, pos, a); pos = b }
        out.append(p, pos, p.length)
        return AnswerKey.jsTrim(WS_RUN.replace(out.toString(), " "))
    }
}
