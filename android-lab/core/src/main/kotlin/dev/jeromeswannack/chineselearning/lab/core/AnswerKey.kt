package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/text/numberHanzi.ts and the typed-answer comparison in
 * StudyPage's AnswerDiff. JavaScript regex classes are ASCII (`\b`, `\d`, `\w`)
 * while Android's ICU regex treats 个 as a word character, so the boundaries
 * are spelled out explicitly here — "7个" must still become 七个.
 */
object AnswerKey {
    /** JS `\s` / String.prototype.trim whitespace (WhiteSpace + LineTerminator). */
    const val JS_WS = "\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
    private val TRIM = Regex("^[$JS_WS]+|[$JS_WS]+$")
    private const val W = "A-Za-z0-9_"
    private const val B_START = "(?<![$W])"
    private const val B_END = "(?![$W])"

    /** Port of ANSWER_PUNCTUATION: every Unicode punctuation mark + the tildes and < >, never a percent sign. */
    private val ANSWER_PUNCTUATION = Regex("(?![%％])[$JS_WS\\p{P}～~〜⋯<>]")

    private val ENGLISH = mapOf(
        "zero" to "零", "one" to "一", "two" to "二", "three" to "三", "four" to "四", "five" to "五",
        "six" to "六", "seven" to "七", "eight" to "八", "nine" to "九", "ten" to "十",
        "eleven" to "十一", "twelve" to "十二", "thirteen" to "十三", "fourteen" to "十四", "fifteen" to "十五",
        "sixteen" to "十六", "seventeen" to "十七", "eighteen" to "十八", "nineteen" to "十九",
        "twenty" to "二十", "thirty" to "三十", "forty" to "四十", "fifty" to "五十",
        "sixty" to "六十", "seventy" to "七十", "eighty" to "八十", "ninety" to "九十",
        "hundred" to "百", "thousand" to "千",
    )
    private val ROMAN = mapOf(
        "I" to "一", "II" to "二", "III" to "三", "IV" to "四", "V" to "五",
        "VI" to "六", "VII" to "七", "VIII" to "八", "IX" to "九", "X" to "十",
        "XI" to "十一", "XII" to "十二", "XIII" to "十三", "XIV" to "十四", "XV" to "十五",
        "XVI" to "十六", "XVII" to "十七", "XVIII" to "十八", "XIX" to "十九",
        "XX" to "二十", "XXX" to "三十", "XL" to "四十", "L" to "五十",
        "LX" to "六十", "LXX" to "七十", "LXXX" to "八十", "XC" to "九十", "C" to "百",
    )

    private val THOUSANDS = Regex("([0-9]),(?=[0-9]{3})")
    private val ENGLISH_WORDS = Regex(
        B_START + "(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)" + B_END,
        RegexOption.IGNORE_CASE,
    )
    private val ROMAN_WORDS = Regex(B_START + "[IVXLC]+" + B_END)
    private val PERCENT = Regex("([0-9]+)(?:\\.([0-9]+))?%")
    private val DECIMAL = Regex(B_START + "([0-9]+)\\.([0-9]+)" + B_END)
    private val DIGITS = Regex(B_START + "[0-9]+" + B_END)
    private val LIANG = Regex("两")

    fun jsTrim(s: String): String = TRIM.replace(s, "")

    /** JS toLowerCase is locale-independent. */
    private fun lower(s: String) = s.lowercase(java.util.Locale.ROOT)

    fun intToHanzi(n: Long): String {
        if (n == 0L) return "零"
        val ones = arrayOf("", "一", "二", "三", "四", "五", "六", "七", "八", "九")
        if (n < 10) return ones[n.toInt()]
        if (n == 10L) return "十"
        if (n < 20) return "十" + ones[(n - 10).toInt()]
        if (n < 100) {
            val one = (n % 10).toInt()
            return ones[(n / 10).toInt()] + "十" + (if (one > 0) ones[one] else "")
        }
        if (n < 1000) {
            val h = (n / 100).toInt()
            val rem = n % 100
            if (rem == 0L) return ones[h] + "百"
            if (rem < 10) return ones[h] + "百零" + ones[rem.toInt()]
            return ones[h] + "百" + intToHanzi(rem)
        }
        if (n < 10000) {
            val t = (n / 1000).toInt()
            val rem = n % 1000
            if (rem == 0L) return ones[t] + "千"
            if (rem < 100) return ones[t] + "千零" + intToHanzi(rem)
            return ones[t] + "千" + intToHanzi(rem)
        }
        if (n < 100000000) {
            val w = n / 10000
            val rem = n % 10000
            if (rem == 0L) return intToHanzi(w) + "万"
            if (rem < 1000) return intToHanzi(w) + "万零" + intToHanzi(rem)
            return intToHanzi(w) + "万" + intToHanzi(rem)
        }
        return Js.numberToString(n.toDouble())
    }

    /** parseInt of a digit run, as a JS number (so huge runs lose precision the same way). */
    private fun parseDigits(s: String): Long? {
        val d = s.toBigInteger().toDouble()
        return if (d <= Long.MAX_VALUE.toDouble()) d.toLong() else null
    }

    private fun intPartToHanzi(s: String): String {
        val n = parseDigits(s)
        return if (n != null) intToHanzi(n) else Js.numberToString(s.toBigInteger().toDouble())
    }

    private fun decimalToHanzi(intPart: String, fracPart: String): String {
        val digits = arrayOf("零", "一", "二", "三", "四", "五", "六", "七", "八", "九")
        return intPartToHanzi(intPart) + "点" + fracPart.map { digits[it - '0'] }.joinToString("")
    }

    fun normalizeNumbersToHanzi(text: String): String {
        var result = THOUSANDS.replace(text, "$1")
        result = ENGLISH_WORDS.replace(result) { m -> ENGLISH[lower(m.value)] ?: m.value }
        result = ROMAN_WORDS.replace(result) { m -> ROMAN[m.value.uppercase(java.util.Locale.ROOT)] ?: m.value }
        result = PERCENT.replace(result) { m ->
            val intPart = m.groupValues[1]
            val frac = m.groups[2]?.value
            "百分之" + (if (!frac.isNullOrEmpty()) decimalToHanzi(intPart, frac) else intPartToHanzi(intPart))
        }
        result = DECIMAL.replace(result) { m -> decimalToHanzi(m.groupValues[1], m.groupValues[2]) }
        result = DIGITS.replace(result) { m -> intPartToHanzi(m.value) }
        return result
    }

    /** Port of DIGIT_RUN (shared/text/numberHanzi.ts): one run of digits + a decimal part + %. */
    val DIGIT_RUN = Regex("([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.([0-9]+))?(%)?")
    private val DIGIT_RUN_WHOLE = Regex("^([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.([0-9]+))?(%)?$")
    private val YEAR_DIGITS = arrayOf("〇", "一", "二", "三", "四", "五", "六", "七", "八", "九")
    private val DECIMAL_DIGITS = arrayOf("零", "一", "二", "三", "四", "五", "六", "七", "八", "九")

    /** Port of digitRunToHanzi(): one digit run as Chinese numerals; runs over 8 digits stay as they are. */
    fun digitRunToHanzi(run: String, next: String = ""): String {
        val m = DIGIT_RUN_WHOLE.find(run) ?: return run
        val intPart = m.groupValues[1].replace(",", "")
        val frac = m.groups[2]?.value.orEmpty()
        val pct = m.groups[3]?.value.orEmpty()
        if (intPart.length > 8) return run
        val num = if (frac.isNotEmpty()) intToHanzi(intPart.toLong()) + "点" + frac.map { DECIMAL_DIGITS[it - '0'] }.joinToString("")
        else intToHanzi(intPart.toLong())
        if (pct.isNotEmpty()) return "百分之$num"
        // A year is read digit by digit: 2026年 → 二〇二六年.
        if (frac.isEmpty() && intPart.length == 4 && next == "年") return intPart.map { YEAR_DIGITS[it - '0'] }.joinToString("")
        return num
    }

    /** Port of digitsToHanzi(): Arabic digits → Chinese numerals, nothing else (3块 → 三块, 2026年 → 二〇二六年). */
    fun digitsToHanzi(text: String): String = DIGIT_RUN.replace(text) { m ->
        val end = m.range.last + 1
        digitRunToHanzi(m.value, if (end < text.length) text[end].toString() else "")
    }

    /** `normalizeHanzi`: trim + lowercase. */
    fun normalize(s: String): String = lower(jsTrim(s))

    fun stripPunctuation(s: String): String = ANSWER_PUNCTUATION.replace(lower(jsTrim(s)), "")

    fun hanziAnswerKey(s: String): String =
        ANSWER_PUNCTUATION.replace(LIANG.replace(normalizeNumbersToHanzi(lower(jsTrim(s))), "二"), "")

    /**
     * Port of `AnswerVerdict` (shared/cards/answer.ts). [SOUND] and [CLOSE] only come from
     * [checkSpoken]: other characters with the answer's pinyin (tones included) / the same
     * syllables with other tones. [DROPPED] only from [CoachPractise.practise] (saying a sentence aloud:
     * one swallowed 是 / 的 / 了 is the recogniser's — [droppedFunctionChar]).
     */
    enum class Verdict { EXACT, PUNCTUATION_ONLY, ALTERNATIVE, EQUIVALENT, SOUND, CONTAINS, DROPPED, CLOSE, WRONG }

    /**
     * The AnswerDiff decision: exact → punctuation-only → accepted equivalent
     * (numbers / 两 / listed alternatives) → wrong (positional character diff).
     */
    fun check(userAnswer: String, correct: String, alternatives: List<String>): Verdict {
        val user = jsTrim(userAnswer)
        if (normalize(user) == normalize(correct)) return Verdict.EXACT
        if (stripPunctuation(user) == stripPunctuation(correct)) return Verdict.PUNCTUATION_ONLY
        val userKey = hanziAnswerKey(user)
        if (userKey == hanziAnswerKey(correct)) return Verdict.EQUIVALENT
        val normalizedUser = normalize(user)
        if (alternatives.any { normalize(it) == normalizedUser || hanziAnswerKey(it) == userKey }) return Verdict.ALTERNATIVE
        return Verdict.WRONG
    }

    /** Port of `isAcceptedVerdict`: [Verdict.CLOSE] is still wrong. */
    fun isAccepted(verdict: Verdict) = verdict != Verdict.WRONG && verdict != Verdict.CLOSE

    // ---- spoken answers (shared/cards/answer.ts) ----

    private const val TONED = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ"
    private const val BASE = "aaaaeeeeiiiioooouuuuüüüü"
    private val NOT_PINYIN = Regex("[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]")

    /** Port of `normalizeSpokenPinyin`: NFC, lower case, letters and tone-marked vowels only. */
    fun normalizeSpokenPinyin(py: String): String =
        NOT_PINYIN.replace(lower(java.text.Normalizer.normalize(py, java.text.Normalizer.Form.NFC)), "")

    /** Port of `tonelessPinyin` (ǚ → ü). */
    fun tonelessPinyin(key: String): String {
        val out = StringBuilder(key.length)
        for (ch in key) {
            val i = TONED.indexOf(ch)
            out.append(if (i >= 0) BASE[i] else ch)
        }
        return out.toString()
    }

    /** Port of `spokenPinyinKey`: the answer key, then the app's automatic pinyin (pinyin-pro + 一 / 不). */
    fun spokenPinyinKey(hanzi: String): String {
        val key = hanziAnswerKey(hanzi)
        if (key.isEmpty()) return ""
        return normalizeSpokenPinyin(ToneChange.applyYiBuToneChanges(key, Pinyin.toPinyin(key)))
    }

    private fun hasHan(s: String): Boolean {
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            if (Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN) return true
            i += Character.charCount(cp)
        }
        return false
    }

    private fun codePoints(s: String): List<String> = s.codePoints().toArray().map { String(Character.toChars(it)) }

    /**
     * Port of `spokenSyllables`: each character of the answer key with its syllable (automatic
     * pinyin + 一 / 不, normalised); null for a non-Han character.
     */
    fun spokenSyllables(hanzi: String): List<String?> {
        val key = hanziAnswerKey(hanzi)
        if (key.isEmpty()) return emptyList()
        val chars = codePoints(key)
        val tokens = ToneChange.applyYiBuToneChanges(key, Pinyin.toPinyin(key)).split(" ")
        if (tokens.size != chars.size) return chars.map { null }
        return chars.mapIndexed { i, c -> if (hasHan(c)) normalizeSpokenPinyin(tokens[i]).ifEmpty { null } else null }
    }

    private fun allSyllables(xs: List<String?>): Boolean = xs.isNotEmpty() && xs.all { it != null }

    private fun hasToneMark(py: String) = tonelessPinyin(py) != py

    /** Port of `syllablesMatch`: equal, or a neutral syllable of an answer with at least one toned syllable. */
    private fun syllablesMatch(heard: List<String>, target: List<String>): Boolean {
        if (heard.size != target.size) return false
        val neutralOk = target.any(::hasToneMark)
        return heard.indices.all { i -> heard[i] == target[i] || (neutralOk && !hasToneMark(target[i]) && tonelessPinyin(heard[i]) == target[i]) }
    }

    /** Port of `runMatches`: heard syllables against the note's written pinyin run (no boundaries). */
    private fun runMatches(heard: List<String>, run: String): Boolean {
        val toned = hasToneMark(run)
        var pos = 0
        for (h in heard) {
            if (run.startsWith(h, pos)) { pos += h.length; continue }
            val bare = tonelessPinyin(h)
            if (toned && run.startsWith(bare, pos)) { pos += bare.length; continue }
            return false
        }
        return pos == run.length
    }

    private class SpokenTargets(val syllables: List<List<String>>, val runs: List<String>)

    private fun spokenTargets(correct: String, alternatives: List<String>, notePinyin: String): SpokenTargets {
        val syllables = (listOf(correct) + alternatives).map(::spokenSyllables).filter(::allSyllables).map { s -> s.map { it!! } }
        val run = normalizeSpokenPinyin(notePinyin)
        return SpokenTargets(syllables, if (run.isNotEmpty()) listOf(run) else emptyList())
    }

    private fun soundsLike(heard: List<String>, targets: SpokenTargets): Boolean =
        targets.syllables.any { syllablesMatch(heard, it) } || targets.runs.any { runMatches(heard, it) }

    /** How [answerWithin] found the answer inside the transcript. */
    enum class Within { HANZI, SOUND }

    /**
     * Port of `spokenAnswerWithin`: the answer's (or an alternative's) hanzi as one stretch of the
     * transcript's answer key (traditional → simplified for the common characters), else a
     * syllable window that sounds like it. null = not found. Used by [checkSpoken] (CONTAINS) and
     * the read card's "Contains the answer" (ui/study Transcription.compare).
     */
    fun answerWithin(transcript: String, correct: String, alternatives: List<String> = emptyList(), notePinyin: String = ""): Within? {
        answerWithinAsIs(transcript, correct, alternatives, notePinyin)?.let { return it }
        val e = erhuaFree(transcript, correct, alternatives, notePinyin) ?: return null
        return if (e.within) answerWithinAsIs(e.transcript, e.correct, e.alternatives, e.notePinyin) else null
    }

    private fun answerWithinAsIs(transcript: String, correct: String, alternatives: List<String>, notePinyin: String): Within? {
        if (!hasHan(transcript)) return null
        val heardKey = PictureHuntMatch.toSimplified(hanziAnswerKey(transcript))
        for (t in listOf(correct) + alternatives) {
            val k = PictureHuntMatch.toSimplified(hanziAnswerKey(t))
            if (k.isNotEmpty() && hasHan(k) && heardKey.contains(k)) return Within.HANZI
        }
        val heard = spokenSyllables(transcript)
        val targets = spokenTargets(correct, alternatives, notePinyin)
        if (targets.syllables.isEmpty() && targets.runs.isEmpty()) return null
        for (i in heard.indices) {
            for (j in i + 1..heard.size) {
                val w = heard.subList(i, j)
                if (!allSyllables(w)) break
                if (soundsLike(w.map { it!! }, targets)) return Within.SOUND
            }
        }
        return null
    }

    /**
     * Port of `checkSpokenAnswer`: the typed check first; then by sound — [Verdict.SOUND] when the
     * transcript's toned pinyin is the answer's (an alternative's, or the note's written pinyin; a
     * neutral syllable of the answer matches any tone), [Verdict.CONTAINS] when the answer is said
     * inside a longer sentence ([answerWithin]), [Verdict.CLOSE] when only the toneless syllables of
     * the whole match. Nothing Chinese heard is wrong. An optional erhua 儿 ([Erhua]) apart is still the answer:
     * the check runs again without them ([Verdict.EQUIVALENT] when only 儿 differs).
     */
    fun checkSpoken(transcript: String, correct: String, alternatives: List<String> = emptyList(), notePinyin: String = ""): Verdict {
        val v = spokenVerdictAsIs(transcript, correct, alternatives, notePinyin)
        if (isAccepted(v) && v != Verdict.CONTAINS) return v
        val e = erhuaFree(transcript, correct, alternatives, notePinyin) ?: return v
        val w = spokenVerdictAsIs(e.transcript, e.correct, e.alternatives, e.notePinyin, e.within)
        // Only an optional 儿 apart: the same answer (EQUIVALENT); a homophone / the answer inside a sentence keeps its verdict.
        if (isAccepted(w) && w != Verdict.CONTAINS) return if (w == Verdict.EXACT || w == Verdict.PUNCTUATION_ONLY) Verdict.EQUIVALENT else w
        if (isAccepted(v)) return v
        if (isAccepted(w)) return w
        return if (w == Verdict.CLOSE) Verdict.CLOSE else v
    }

    private fun hanCount(s: String): Int = codePoints(hanziAnswerKey(s)).count(::hasHan)

    /** Port of `erhuaFree`: both sides (+ alternatives, the card's pinyin) without the optional erhua 儿; null = none. */
    private class ErhuaFree(val transcript: String, val correct: String, val alternatives: List<String>, val notePinyin: String, val within: Boolean)

    private fun erhuaFree(transcript: String, correct: String, alternatives: List<String>, notePinyin: String): ErhuaFree? {
        val t = Erhua.withoutOptional(transcript)
        val c = Erhua.withoutOptional(correct, notePinyin)
        val alts = alternatives.map { Erhua.withoutOptional(it) }
        if (t == transcript && c == correct && alts == alternatives) return null
        val py = if (notePinyin.isNotEmpty()) Erhua.withoutOptionalPinyin(correct, notePinyin) ?: "" else ""
        return ErhuaFree(t, c, alts, py, c == correct || hanCount(c) >= 2)
    }

    private fun spokenVerdictAsIs(transcript: String, correct: String, alternatives: List<String>, notePinyin: String, within: Boolean = true): Verdict {
        val typed = check(transcript, correct, alternatives)
        if (typed != Verdict.WRONG) return typed
        if (!hasHan(transcript)) return Verdict.WRONG
        val heard = spokenPinyinKey(transcript)
        if (heard.isEmpty()) return Verdict.WRONG
        val keys = (listOf(correct) + alternatives).map(::spokenPinyinKey) + normalizeSpokenPinyin(notePinyin)
        val live = keys.filter { it.isNotEmpty() }
        if (heard in live) return Verdict.SOUND
        val syllables = spokenSyllables(transcript)
        if (allSyllables(syllables) && soundsLike(syllables.map { it!! }, spokenTargets(correct, alternatives, notePinyin))) return Verdict.SOUND
        if (within && answerWithinAsIs(transcript, correct, alternatives, notePinyin) != null) return Verdict.CONTAINS
        val bare = tonelessPinyin(heard)
        if (live.any { tonelessPinyin(it) == bare }) return Verdict.CLOSE
        return Verdict.WRONG
    }

    /** Port of `DROPPABLE_FUNCTION_CHARS`: the short unstressed words a recogniser drops when the learner pauses. */
    const val DROPPABLE_FUNCTION_CHARS = "是的了一个地得着吧呢啊"
    /** Port of `DROPPED_MIN_CHARS`: a dropped word is forgiven only in a sentence. */
    const val DROPPED_MIN_CHARS = 4

    /**
     * Port of `droppedFunctionChar`: the one short function word the transcript leaves out of the answer,
     * everything else said — by hanzi (traditional → simplified, the answer key) or by sound. null = not that.
     */
    fun droppedFunctionChar(transcript: String, correct: String): String? {
        droppedAsIs(transcript, correct)?.let { return it }
        val e = erhuaFree(transcript, correct, emptyList(), "") ?: return null
        return droppedAsIs(e.transcript, e.correct)
    }

    private fun droppedAsIs(transcript: String, correct: String): String? {
        val heardKey = PictureHuntMatch.toSimplified(hanziAnswerKey(transcript))
        val t = codePoints(PictureHuntMatch.toSimplified(hanziAnswerKey(correct)))
        val h = codePoints(heardKey)
        if (t.size < DROPPED_MIN_CHARS || h.size != t.size - 1) return null
        if (!t.all(::hasHan) || !h.all(::hasHan)) return null
        val heardSyllables = spokenSyllables(transcript)
        val targetSyllables = spokenSyllables(correct)
        val bySound = allSyllables(heardSyllables) && allSyllables(targetSyllables) && targetSyllables.size == t.size
        for (i in t.indices) {
            if (!DROPPABLE_FUNCTION_CHARS.contains(t[i])) continue
            if ((t.subList(0, i) + t.subList(i + 1, t.size)).joinToString("") == heardKey) return t[i]
            if (bySound) {
                val target = (targetSyllables.subList(0, i) + targetSyllables.subList(i + 1, targetSyllables.size)).map { it!! }
                if (syllablesMatch(heardSyllables.map { it!! }, target)) return t[i]
            }
        }
        return null
    }

    /** Port of `spokenVerdictNote`: the line under a spoken answer on the back. */
    fun spokenVerdictNote(verdict: Verdict, correct: String): String? = when (verdict) {
        Verdict.SOUND -> "Sounded right ✓ — written ${jsTrim(correct)}"
        Verdict.DROPPED -> "Right ✓ — one small word wasn’t caught: ${jsTrim(correct)}"
        Verdict.CLOSE -> "Close — the tones are off"
        else -> null
    }

    /** Sentence punctuation (and JS whitespace) a recogniser leaves at the end of what it heard. */
    private val TRAILING_SENTENCE_PUNCTUATION = Regex("[$JS_WS" + "。．.！!？?，,、；;：:…~～]+$")
    /** The marks a recogniser writes where the learner paused. */
    private val PAUSE_MARKS = Regex("[。．.！!？?，,、；;：:…~～]")
    /** A pause between two Chinese characters (JS `/(\p{Script=Han})[\s…]+(?=\p{Script=Han})/gu`). */
    private val PAUSE_BETWEEN_HAN = Regex("(\\p{IsHan})[$JS_WS" + "。．.！!？?，,、；;：:…~～]+(?=\\p{IsHan})")

    /** Port of DOUBLE_QUOTES / APOSTROPHES: quote marks of any kind (apostrophes kept inside a Latin word). */
    private const val DOUBLE_QUOTES = "\"“”„‟«»‹›「」『』《》〈〉〝〞＂＇"
    private const val APOSTROPHES = "'’‘`´"
    private val QUOTE_MARKS_ANY = Regex("[$DOUBLE_QUOTES$APOSTROPHES]")
    private val QUOTE_BETWEEN_LATIN = Regex("(?<=\\p{IsLatin})[$JS_WS]*[$DOUBLE_QUOTES]+[$JS_WS]*(?=\\p{IsLatin})")
    private val DOUBLE_QUOTES_ALL = Regex("[$DOUBLE_QUOTES]")
    private val LOOSE_APOSTROPHE = Regex("(?<!\\p{IsLatin})[$APOSTROPHES]|[$APOSTROPHES](?!\\p{IsLatin})")
    private val DOUBLE_SPACES = Regex(" {2,}")

    /** Port of `stripSpokenQuotes`: the recogniser's quote marks out of a transcript (or its pinyin line); spaces collapsed. */
    fun stripSpokenQuotes(text: String): String {
        var t = QUOTE_BETWEEN_LATIN.replace(text, " ")
        t = DOUBLE_QUOTES_ALL.replace(t, "")
        t = LOOSE_APOSTROPHE.replace(t, "")
        return jsTrim(DOUBLE_SPACES.replace(t, " "))
    }

    private val SCRUB_CJK_MARKS = Regex("[。．！？，、；：…⋯～〜·・—–―﹐﹑﹒﹔﹕﹖﹗]+")
    private val SCRUB_ASCII_MARKS = Regex("(?<![0-9])[.!?,;:~]+|[.!?,;:~]+(?![0-9])")
    private val SCRUB_SPACE_HAN = Regex("(?<=\\p{IsHan})[$JS_WS]+(?=[\\p{IsHan}0-9])|(?<=[0-9])[$JS_WS]+(?=\\p{IsHan})")
    private val SCRUB_WS = Regex("[$JS_WS]+")
    private val HAS_HAN = Regex("\\p{IsHan}")

    /**
     * Port of `scrubSpokenTranscript`: a SPOKEN answer as every check reads it — the recogniser's pause marks
     * (。，、！？；：… and their ASCII forms; a dot between two digits kept), quote marks and the spaces between Chinese
     * characters go (我不知道。 我妹妹有，不有新电脑。 → 我不知道我妹妹有不有新电脑); other spaces collapse. No Chinese →
     * only trimmed. What a model is sent, its cache key and the lessons' "You said".
     */
    fun scrubSpokenTranscript(transcript: String): String {
        val text = jsTrim(transcript)
        if (!HAS_HAN.containsMatchIn(text)) return text
        var t = stripSpokenQuotes(text)
        t = SCRUB_CJK_MARKS.replace(t, " ")
        t = SCRUB_ASCII_MARKS.replace(t, " ")
        t = SCRUB_SPACE_HAN.replace(t, "")
        return jsTrim(SCRUB_WS.replace(t, " "))
    }

    /** Port of `spokenCheckAnswer`: spoken / edited → [scrubSpokenTranscript], typed → trimmed. */
    fun spokenCheckAnswer(text: String, input: String?): String =
        if (input == "spoken" || input == "edited") scrubSpokenTranscript(text) else jsTrim(text)

    /**
     * Port of `tidySpokenTranscript`: what was said, as shown and used as the answer — the
     * recogniser's trailing 。 (撤销。 / chè xiāo。) is dropped when the card's answer doesn't end in
     * punctuation (a word card); a sentence card keeps it. A pause is never a sentence break: when the
     * answer has no punctuation inside, the 。 / ， / spaces between two Chinese characters go
     * (虾饺我最喜欢的。 点心。 → 虾饺我最喜欢的点心。). Works on the pinyin line too. The
     * recogniser's quote marks go (unless the card has quotes).
     */
    fun tidySpokenTranscript(transcript: String, correct: String): String {
        var text = jsTrim(transcript)
        val target = jsTrim(correct)
        // The recogniser's quote marks (英语很"繁琐") are never shown — unless the card quotes something itself.
        if (!QUOTE_MARKS_ANY.containsMatchIn(target)) text = stripSpokenQuotes(text)
        if (!PAUSE_MARKS.containsMatchIn(TRAILING_SENTENCE_PUNCTUATION.replace(target, ""))) text = PAUSE_BETWEEN_HAN.replace(text, "$1")
        if (TRAILING_SENTENCE_PUNCTUATION.containsMatchIn(target)) return text
        return TRAILING_SENTENCE_PUNCTUATION.replace(text, "")
    }

    /** The verdict's name in shared/cards/answer.ts (`AnswerVerdict`), for parity tests and analytics. */
    fun verdictName(v: Verdict): String = v.name.lowercase(java.util.Locale.ROOT)

    // ---- Transcription slips: put the card's word back (docs/INSTANT_FEEDBACK.md "Transcription slips") ----

    /** Port of `RestoredSwap`: the word's code-point index in the RESTORED text, the word, what the recogniser wrote. */
    data class RestoredSwap(val at: Int, val word: String, val heard: String)

    /** Port of `RestoredTranscript`: the transcript with the word put back (as is when nothing was restored). */
    data class RestoredTranscript(val text: String, val swap: RestoredSwap?)

    private fun isHanCodePoint(cp: String): Boolean =
        Character.UnicodeScript.of(cp.codePointAt(0)) == Character.UnicodeScript.HAN

    /** Port of `transcriptSyllables`: [spokenSyllables] over each run of Chinese characters; null elsewhere. */
    private fun transcriptSyllables(chars: List<String>): List<String?> {
        val out = MutableList<String?>(chars.size) { null }
        var i = 0
        while (i < chars.size) {
            if (!isHanCodePoint(chars[i])) { i++; continue }
            var j = i
            while (j < chars.size && isHanCodePoint(chars[j])) j++
            val s = spokenSyllables(chars.subList(i, j).joinToString(""))
            if (s.size == j - i) for (k in s.indices) out[i + k] = s[k]
            i = j
        }
        return out
    }

    /**
     * Port of `restoreTargetWord`: when the transcript doesn't hold the card's word (or an accepted alternative) as
     * written, the FIRST stretch of Chinese characters whose toned syllables sound like it (the by-sound rule of
     * [checkSpoken] / [answerWithin]; the note's written pinyin accepted too) is replaced by it — 先你需要编饭 for 煸 biān →
     * 先你需要煸饭. Another tone is never restored. One swap at most.
     */
    fun restoreTargetWord(transcript: String, word: String, alternatives: List<String> = emptyList(), notePinyin: String = ""): RestoredTranscript {
        val asIs = RestoredTranscript(transcript, null)
        val target = jsTrim(word)
        if (transcript.isEmpty() || !hasHan(target) || !hasHan(transcript)) return asIs
        val forms = listOf(target) + alternatives.map { jsTrim(it) }.filter { hasHan(it) }
        val heardKey = PictureHuntMatch.toSimplified(hanziAnswerKey(transcript))
        for (f in forms) {
            val k = PictureHuntMatch.toSimplified(hanziAnswerKey(f))
            if (k.isNotEmpty() && heardKey.contains(k)) return asIs
        }
        val targets = forms.map(::spokenSyllables)
        val run = normalizeSpokenPinyin(notePinyin)
        if (targets.none(::allSyllables) && run.isEmpty()) return asIs
        val chars = codePoints(transcript)
        val syl = transcriptSyllables(chars)
        for (i in chars.indices) {
            for (j in i + 1..chars.size) {
                val w = syl.subList(i, j)
                if (!allSyllables(w)) break
                val heard = w.map { it!! }
                var put: String? = null
                for (f in forms.indices) {
                    val t = targets[f]
                    if (allSyllables(t) && syllablesMatch(heard, t.map { it!! })) { put = forms[f]; break }
                }
                if (put == null && run.isNotEmpty() && runMatches(heard, run)) put = target
                if (put == null) continue
                val text = chars.subList(0, i).joinToString("") + put + chars.subList(j, chars.size).joinToString("")
                return RestoredTranscript(text, RestoredSwap(i, put, chars.subList(i, j).joinToString("")))
            }
        }
        return asIs
    }

    /** Port of `restoredHint`: the subtle hint under a restored word ("heard as 编"). */
    fun restoredHint(swap: RestoredSwap): String = "heard as ${swap.heard}"

    /** Port of `SpokenWordUse`: used, and — found by sound only — the characters the recogniser wrote for it. */
    data class SpokenWordUse(val used: Boolean, val heard: String? = null)

    /**
     * Port of `spokenWordUse`: a target word in a SPOKEN sentence, as written or as characters whose syllables equal the
     * word's without tones (住的里 for 住得 + 离) — sentence_making's word chips (✓ + "heard as 住的").
     */
    fun spokenWordUse(sentence: String, word: String): SpokenWordUse {
        val none = SpokenWordUse(false, null)
        val target = jsTrim(word)
        if (sentence.isEmpty() || !hasHan(target) || !hasHan(sentence)) return none
        val wk = PictureHuntMatch.toSimplified(hanziAnswerKey(target))
        if (wk.isNotEmpty() && PictureHuntMatch.toSimplified(hanziAnswerKey(sentence)).contains(wk)) return SpokenWordUse(true, null)
        val t = spokenSyllables(target)
        if (!allSyllables(t)) return none
        val bare = t.map { tonelessPinyin(it!!) }
        val chars = codePoints(sentence)
        val syl = transcriptSyllables(chars)
        var i = 0
        while (i + bare.size <= chars.size) {
            val w = syl.subList(i, i + bare.size)
            if (allSyllables(w) && w.indices.all { k -> tonelessPinyin(w[k]!!) == bare[k] }) {
                return SpokenWordUse(true, chars.subList(i, i + bare.size).joinToString(""))
            }
            i++
        }
        return none
    }
}
