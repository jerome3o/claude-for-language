package dev.jeromeswannack.chineselearning.lab.core

/**
 * "Tone check" — port of shared/pronunciation/toneCheck.ts (parity-tested, ToneCheckParityTest): what Azure
 * Pronunciation Assessment's per-character scores mean for a spoken answer (docs/STUDY_SESSION.md "Tone check").
 *
 *   Fussy (THE DEFAULT) — a character marked tone under [FUSSY_TONE_SCORE] (90), or any under the Normal rule,
 *                         makes the spoken answer ✗ even when the transcript matched.
 *   Normal              — the "Needs your ear" queue's rule: under [NORMAL_CHAR_SCORE] (80), Mispronunciation, or
 *                         left out.
 *   Off                 — the transcript decides alone (no call is made).
 */
object ToneCheck {
    const val FUSSY = "fussy"
    const val NORMAL = "normal"
    const val OFF = "off"

    /** Port of TONE_CHECK_MODES. */
    val MODES: List<String> = listOf(FUSSY, NORMAL, OFF)

    /** Port of DEFAULT_TONE_CHECK. */
    const val DEFAULT: String = FUSSY

    const val FUSSY_TONE_SCORE = 90.0
    /** = WEAK_CHAR_SCORE in shared/recordings/queue.ts. */
    const val NORMAL_CHAR_SCORE = 80.0
    const val TIMEOUT_MS = 4000L
    const val MAX_REFERENCE = 60
    const val LABEL_MAX = 3

    const val CHECKING = "Checking tones…"
    const val NOT_CHECKED = "Tones not checked"
    const val TONES_LABEL = "Tones"
    const val NOTE = "Needs a connection — offline, or when the check is slow, what was heard decides."

    fun isMode(value: String?): Boolean = value != null && value in MODES

    /** Port of toneCheckModeOf(). */
    fun modeOf(value: String?): String = if (isMode(value)) value!! else DEFAULT

    /** Port of TONE_CHECK_COPY[mode].label. */
    fun label(mode: String): String = when (modeOf(mode)) {
        NORMAL -> "Normal"
        OFF -> "Off"
        else -> "Fussy"
    }

    /** Port of TONE_CHECK_COPY[mode].description. */
    fun description(mode: String): String = when (modeOf(mode)) {
        NORMAL -> "Only a clearly wrong tone or sound makes a spoken answer wrong."
        OFF -> "Spoken answers are checked from what was heard only."
        else -> "A tone that doesn’t sound native makes a spoken answer wrong — even when the words came through right."
    }

    /** One character as Azure scored it (shared/recordings/queue.ts CharScore). */
    data class CharScore(val char: String, val score: Double?, val error: String = "None", val toneSuspect: Boolean = false)

    /** issue: "tone" | "sound" | "missing" | null. */
    data class Char(val char: String, val score: Double?, val issue: String?)

    data class Result(val pass: Boolean, val chars: List<Char>)

    /** Port of toneCheckCharIssue(). */
    fun charIssue(s: CharScore, mode: String): String? {
        if (mode == OFF || s.error == "Insertion") return null
        if (s.error == "Omission") return "missing"
        val kind = if (s.toneSuspect) "tone" else "sound"
        if (s.error == "Mispronunciation") return kind
        if (s.score != null && s.score < NORMAL_CHAR_SCORE) return kind
        if (mode == FUSSY && s.toneSuspect && s.score != null && s.score < FUSSY_TONE_SCORE) return "tone"
        return null
    }

    /** Port of judgeToneCheck(): null = nothing to judge ("not checked"). */
    fun judge(status: String?, charScores: List<CharScore>, mode: String): Result? {
        if (mode == OFF || status != "Success") return null
        val chars = charScores.filter { it.error != "Insertion" }.map { Char(it.char, it.score, charIssue(it, mode)) }
        if (chars.isEmpty()) return null
        return Result(chars.all { it.issue == null }, chars)
    }

    /** Port of toneCheckedVerdict(). */
    fun checkedVerdict(verdict: AnswerKey.Verdict, result: Result?): AnswerKey.Verdict {
        if (result == null || result.pass || !AnswerKey.isAccepted(verdict)) return verdict
        return if (result.chars.all { it.issue == null || it.issue == "tone" }) AnswerKey.Verdict.CLOSE else AnswerKey.Verdict.WRONG
    }

    /** Port of toneCheckReference(). */
    fun reference(word: String, exampleHanzi: String?): String {
        val ex = exampleHanzi?.trim().orEmpty()
        return ex.ifEmpty { word.trim() }
    }

    /** Port of toneCheckFits(). */
    fun fits(reference: String, word: String, exampleHanzi: String?, verdict: AnswerKey.Verdict, sentenceAttempt: Boolean): Boolean {
        val ex = exampleHanzi?.trim().orEmpty()
        if (ex.isNotEmpty() && reference == ex) return !(AnswerKey.isAccepted(verdict) && verdict != AnswerKey.Verdict.CONTAINS)
        if (reference != word.trim()) return false
        return !sentenceAttempt
    }

    /** Port of toneCheckSyllables(). */
    fun syllables(reference: String, pinyin: String?, auto: ((String) -> String)?): List<String?> {
        val chars = WordSyllables.hanChars(reference)
        val written = if (!pinyin.isNullOrEmpty()) ToneChange.pinyinSyllables(ToneChange.applyYiBuToneChanges(reference, pinyin)) else null
        if (written != null && written.size == chars.size) return written.map { it.lowercase(java.util.Locale.ROOT) }
        val device = WordSyllables.deviceSyllables(chars, auto)
        if (device != null && device.size == chars.size) {
            val changed = ToneChange.pinyinSyllables(ToneChange.applyYiBuToneChanges(chars.joinToString(""), device.joinToString(" ")))
            return if (changed != null && changed.size == chars.size) changed else device
        }
        return chars.map { null }
    }

    /** Port of toneName(). */
    fun toneName(syllable: String): String = when (ToneChange.syllableTone(syllable)) {
        1 -> "1st"
        2 -> "2nd"
        3 -> "3rd"
        4 -> "4th"
        else -> "neutral"
    }

    /** Port of toneCheckLabel(). */
    fun label(result: Result?, syllables: List<String?>): String {
        if (result == null || result.pass) return ""
        val flagged = result.chars.mapIndexed { i, c -> c to syllables.getOrNull(i) }.filter { it.first.issue != null }
        val shown = flagged.take(LABEL_MAX)
        val groups = mutableListOf<String>()
        fun of(kind: String) = shown.filter { it.first.issue == kind }
        val tones = of("tone")
        if (tones.isNotEmpty()) groups += "Tones: " + tones.joinToString(", ") { (c, syl) -> if (syl != null) "${c.char} should be $syl (${toneName(syl)})" else "${c.char} was off" }
        val sounds = of("sound")
        if (sounds.isNotEmpty()) groups += "Sound: " + sounds.joinToString(", ") { (c, syl) -> if (syl != null) "${c.char} should be $syl" else "${c.char} was off" }
        val missing = of("missing")
        if (missing.isNotEmpty()) groups += "Missed: " + missing.joinToString(", ") { (c, syl) -> if (syl != null) "${c.char} ($syl)" else c.char }
        val more = flagged.size - shown.size
        return groups.joinToString(" · ") + if (more > 0) " +$more more" else ""
    }

    /** Port of toneIssueLabel(). */
    fun issueLabel(issue: String): String = when (issue) {
        "tone" -> "tone"
        "sound" -> "sound"
        else -> "missed"
    }

    /** Port of toneCheckOutcome(): pass | tone | sound | unchecked. */
    fun outcome(result: Result?): String = when {
        result == null -> "unchecked"
        result.pass -> "pass"
        result.chars.all { it.issue == null || it.issue == "tone" } -> "tone"
        else -> "sound"
    }
}
