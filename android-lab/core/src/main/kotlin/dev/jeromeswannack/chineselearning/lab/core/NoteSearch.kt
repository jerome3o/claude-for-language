package dev.jeromeswannack.chineselearning.lab.core

import java.text.Normalizer

/** Port of shared/decks/search.ts — the Decks tab's local card search (parity-tested). */
object NoteSearch {
    private val COMBINING = Regex("[̀-ͯ]")

    /** `stripTones`: lower-case and drop tone marks, so "yinhang" finds "yínháng". */
    fun stripTones(s: String): String = jsLower(COMBINING.replace(Normalizer.normalize(s, Normalizer.Form.NFD), ""))

    /** JS `toLowerCase()` (locale-independent, full Unicode mapping). */
    fun jsLower(s: String): String = s.lowercase(java.util.Locale.ROOT)

    /** The query as the web prepares it: trimmed, lower-cased. */
    fun prepare(raw: String): String = jsLower(jsTrim(raw))

    /**
     * `noteMatches(note, q, qStripped)`: hanzi, English and the card sentence by substring;
     * pinyin with or without tone marks. [q] is the prepared query.
     */
    fun matches(hanzi: String?, pinyin: String?, english: String?, sentenceClue: String?, q: String, qStripped: String = stripTones(q)): Boolean {
        if (q.isEmpty()) return false
        if (jsLower(hanzi.orEmpty()).contains(q)) return true
        if (jsLower(english.orEmpty()).contains(q)) return true
        val p = jsLower(pinyin.orEmpty())
        if (p.contains(q)) return true
        if (qStripped.isNotEmpty() && stripTones(p).contains(qStripped)) return true
        val qBare = barePinyin(qStripped)
        if (qBare.isNotEmpty() && barePinyin(stripTones(p)).contains(qBare)) return true
        if (!sentenceClue.isNullOrEmpty() && jsLower(sentenceClue).contains(q)) return true
        return false
    }

    /** `barePinyin`: no spaces (JS `\s`), apostrophes, middle dots or hyphens — "zouyibu" finds "zǒu yí bù". */
    fun barePinyin(s: String): String = s.filterNot { isJsWhitespace(it) || it == '\'' || it == '’' || it == '·' || it == '-' }

    private val SENSE_SPLIT = Regex("[;,/()]")

    /**
     * `noteMatchRank`: lower = better, -1 = no match (0 the hanzi is the query · 1 starts with it ·
     * 2 the pinyin / an English sense is it · 3 the hanzi contains it · 4 pinyin / English start with it · 5 other).
     */
    fun rank(hanzi: String?, pinyin: String?, english: String?, sentenceClue: String?, q: String, qStripped: String = stripTones(q)): Int {
        if (!matches(hanzi, pinyin, english, sentenceClue, q, qStripped)) return -1
        val h = jsLower(hanzi.orEmpty())
        if (h == q) return 0
        if (h.startsWith(q)) return 1
        val p = stripTones(jsLower(pinyin.orEmpty()))
        val e = jsLower(english.orEmpty())
        val senses = e.split(SENSE_SPLIT).map { jsTrim(it).removePrefix("to ") }.filter { it.isNotEmpty() }
        val qBare = barePinyin(qStripped)
        if ((qBare.isNotEmpty() && barePinyin(p) == qBare) || e == q || q.removePrefix("to ") in senses) return 2
        if (h.contains(q)) return 3
        if ((qStripped.isNotEmpty() && p.startsWith(qStripped)) || e.startsWith(q)) return 4
        return 5
    }

    /** `searchNotes`: the matches best first (ties keep the input order), the first [max], and how many matched. */
    fun <T> search(notes: List<T>, raw: String, max: Int = Int.MAX_VALUE, fields: (T) -> List<String?>): Pair<List<T>, Int> {
        val q = prepare(raw)
        if (q.isEmpty()) return emptyList<T>() to 0
        val qs = stripTones(q)
        val ranked = notes.mapIndexedNotNull { i, n ->
            val f = fields(n)
            val r = rank(f[0], f[1], f[2], f.getOrNull(3), q, qs)
            if (r >= 0) Triple(n, r, i) else null
        }.sortedWith(compareBy({ it.second }, { it.third }))
        return ranked.take(max).map { it.first } to ranked.size
    }

    /** `String.prototype.trim` (JS whitespace + line terminators, incl. U+FEFF and U+3000). */
    fun jsTrim(s: String): String = s.trim { isJsWhitespace(it) }

    fun isJsWhitespace(c: Char): Boolean =
        c == '\t' || c == '\n' || c == '\u000B' || c == '\u000C' || c == '\r' || c == ' ' || c == ' ' ||
            c == ' ' || c in ' '..' ' || c == ' ' || c == ' ' || c == ' ' ||
            c == ' ' || c == '　' || c == '﻿'
}
