package dev.jeromeswannack.chineselearning.lab.core

/**
 * "Tone check" — port of shared/pronunciation/toneCheck.ts (parity-tested, ToneCheckParityTest): what Azure
 * Pronunciation Assessment's per-character scores mean for a spoken answer (docs/STUDY_SESSION.md "Tone check").
 *
 *   Fussy (THE DEFAULT) — a character whose TONE may be off ([fussyToneIssue]: a real tone, not neutral; the final
 *                         is the weakest phoneme; the syllable under its line [fussyToneLine]; the final itself under
 *                         [FUSSY_FINAL_SCORE]), or any under the Normal rule, makes the spoken answer ✗ even when the
 *                         transcript matched. The lines are calibrated (Dec 2026) from native MiniMax clips scored by
 *                         `tone_check_calibrate` (see the TS file for where the numbers come from).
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

    /** = WEAK_CHAR_SCORE in shared/recordings/queue.ts. */
    const val NORMAL_CHAR_SCORE = 80.0

    /**
     * Port of FUSSY_TONE_LINES — CALIBRATED (Dec 2026): the 5th percentile of native (MiniMax) syllable scores per
     * tone × what follows, floored, never under Normal (`tone_check_stats` → `native.suggested`; 200 clips, 1,705
     * syllables). Keyed by context ("default" | "before_4th" | "before_neutral"), one line per tone 1–4.
     */
    val FUSSY_TONE_LINES: Map<String, List<Int>> = linkedMapOf(
        "default" to listOf(80, 80, 82, 80),
        "before_4th" to listOf(80, 87, 82, 80),
        "before_neutral" to listOf(80, 80, 85, 80),
    )
    /** Port of FUSSY_TONE_SCORE: the line when the expected tone isn't known (not calibrated). */
    const val FUSSY_TONE_SCORE = 85.0
    /** Port of FUSSY_FINAL_SCORE: the final's own score must also be under this for a tone flag (native p5). */
    const val FUSSY_FINAL_SCORE = 76.0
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
    data class CharScore(
        val char: String,
        val score: Double?,
        val error: String = "None",
        val toneSuspect: Boolean = false,
        val initialScore: Double? = null,
        val finalScore: Double? = null,
        val finalTone: Int? = null,
    )

    /** issue: "tone" | "sound" | "missing" | null; line = the pass mark; tone = expected (1–5, null unknown). */
    data class Char(
        val char: String,
        val score: Double?,
        val issue: String?,
        val line: Int? = null,
        val tone: Int? = null,
        val initialScore: Double? = null,
        val finalScore: Double? = null,
    )

    data class Result(val pass: Boolean, val chars: List<Char>)

    /** Port of toneContextOf(). */
    fun toneContextOf(nextTone: Int?): String = when (nextTone) {
        4 -> "before_4th"
        5 -> "before_neutral"
        else -> "default"
    }

    /** Port of fussyToneLine(). */
    fun fussyToneLine(tone: Int?, nextTone: Int?): Int {
        if (tone == null || tone < 1 || tone > 4) return FUSSY_TONE_SCORE.toInt()
        return FUSSY_TONE_LINES.getValue(toneContextOf(nextTone))[tone - 1]
    }

    /** Port of toneCheckPassMark(). */
    fun passMark(mode: String, tone: Int?, nextTone: Int?): Int =
        if (mode == FUSSY && tone != 5) fussyToneLine(tone, nextTone) else NORMAL_CHAR_SCORE.toInt()

    private fun expectedTone(s: CharScore, tone: Int?): Int? {
        val t = tone ?: s.finalTone
        return if (t != null && t in 1..5) t else null
    }

    /** Port of fussyToneIssue(). */
    fun fussyToneIssue(s: CharScore, tone: Int? = null, nextTone: Int? = null): Boolean {
        val t = expectedTone(s, tone)
        if (t == 5 || !s.toneSuspect || s.score == null) return false
        if (s.score >= fussyToneLine(t, nextTone)) return false
        return s.finalScore == null || s.finalScore < FUSSY_FINAL_SCORE
    }

    /** Port of toneCheckCharIssue(). */
    fun charIssue(s: CharScore, mode: String, tone: Int? = null, nextTone: Int? = null): String? {
        if (mode == OFF || s.error == "Insertion") return null
        if (s.error == "Omission") return "missing"
        val kind = if (s.toneSuspect && expectedTone(s, tone) != 5) "tone" else "sound"
        if (s.error == "Mispronunciation") return kind
        if (s.score != null && s.score < NORMAL_CHAR_SCORE) return kind
        if (mode == FUSSY && fussyToneIssue(s, tone, nextTone)) return "tone"
        return null
    }

    /**
     * Port of judgeToneCheck(): null = nothing to judge ("not checked"). `syllables` (one per Han character of the
     * reference) or `tones` (1–5, 0 = unknown) give each character's expected tone; else Azure's lexicon.
     */
    fun judge(status: String?, charScores: List<CharScore>, mode: String, syllables: List<String?>? = null, tones: List<Int>? = null): Result? {
        if (mode == OFF || status != "Success") return null
        val kept = charScores.filter { it.error != "Insertion" }
        if (kept.isEmpty()) return null
        val given: List<Int?>? = when {
            tones != null && tones.size == kept.size -> tones.map { if (it == 0) null else it }
            syllables != null && syllables.size == kept.size -> syllables.map { if (it.isNullOrEmpty()) null else ToneChange.syllableTone(it) }
            else -> null
        }
        val expected = kept.mapIndexed { i, s -> expectedTone(s, given?.get(i)) }
        val chars = kept.mapIndexed { i, s ->
            val next = expected.getOrNull(i + 1)
            Char(s.char, s.score, charIssue(s, mode, expected[i], next), passMark(mode, expected[i], next), expected[i], s.initialScore, s.finalScore)
        }
        return Result(chars.all { it.issue == null }, chars)
    }

    /** Port of toneCheckTonesWire(): "4 4 5" (0 = unknown), "" when none known. */
    fun tonesWire(syllables: List<String?>): String {
        if (syllables.none { !it.isNullOrEmpty() }) return ""
        return syllables.joinToString(" ") { if (it.isNullOrEmpty()) "0" else ToneChange.syllableTone(it).toString() }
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

    /** Port of toneCheckLabel(): honest that a tone flag is a guess ("Tones: 是 may be off — should be shì (4th)"). */
    fun label(result: Result?, syllables: List<String?>): String {
        if (result == null || result.pass) return ""
        val flagged = result.chars.mapIndexed { i, c -> c to syllables.getOrNull(i) }.filter { it.first.issue != null }
        val shown = flagged.take(LABEL_MAX)
        val groups = mutableListOf<String>()
        fun of(kind: String) = shown.filter { it.first.issue == kind }
        val tones = of("tone")
        if (tones.size == 1) {
            val (c, syl) = tones[0]
            groups += "Tones: ${c.char} may be off" + if (syl != null) " — should be $syl (${toneName(syl)})" else ""
        } else if (tones.size > 1) {
            groups += "Tones may be off: " + tones.joinToString(", ") { (c, syl) -> if (syl != null) "${c.char} $syl (${toneName(syl)})" else c.char }
        }
        val sounds = of("sound")
        if (sounds.isNotEmpty()) groups += "Sound: " + sounds.joinToString(", ") { (c, syl) -> if (syl != null) "${c.char} should be $syl" else "${c.char} was off" }
        val missing = of("missing")
        if (missing.isNotEmpty()) groups += "Missed: " + missing.joinToString(", ") { (c, syl) -> if (syl != null) "${c.char} ($syl)" else c.char }
        val more = flagged.size - shown.size
        return groups.joinToString(" · ") + if (more > 0) " +$more more" else ""
    }

    /** Port of toneIssueLabel(). */
    fun issueLabel(issue: String): String = when (issue) {
        "tone" -> "tone?"
        "sound" -> "sound"
        else -> "missed"
    }

    private fun jsRound(x: Double): Long = Math.floor(x + 0.5).toLong()

    /** Port of toneCheckBarFill(): 0–100, a missed one empty. */
    fun barFill(c: Char): Int {
        if (c.issue == "missing" || c.score == null) return 0
        return jsRound(c.score).coerceIn(0, 100).toInt()
    }

    private fun verdictWords(issue: String?): String = when (issue) {
        "tone" -> "the tone may be off"
        "sound" -> "the sound was off"
        "missing" -> "not heard"
        else -> "sounded fine"
    }

    /** Port of toneCheckCharA11y(): "是 82 of 100, needs 85 — the tone may be off". */
    fun charA11y(c: Char): String {
        if (c.issue == "missing" || c.score == null) return "${c.char} not heard"
        return "${c.char} ${jsRound(c.score)} of 100, needs ${c.line ?: NORMAL_CHAR_SCORE.toInt()} — ${verdictWords(c.issue)}"
    }

    /** Port of ToneCheckPart. part: "initial" | "final". */
    data class Part(val part: String, val label: String, val score: Long, val weakest: Boolean)

    /** Port of ToneCheckCharDetail. */
    data class Detail(val char: String, val score: String, val needs: String, val verdict: String, val parts: List<Part>, val expected: String?)

    /** Port of toneCheckCharDetail(). */
    fun charDetail(c: Char, syllable: String?): Detail {
        val missed = c.issue == "missing" || c.score == null
        var parts = mutableListOf<Part>()
        if (!missed) {
            if (c.initialScore != null) parts += Part("initial", "the consonant", jsRound(c.initialScore), false)
            if (c.finalScore != null) parts += Part("final", "the vowel / tone part", jsRound(c.finalScore), false)
            if (parts.isNotEmpty()) {
                var low = 0
                for (i in parts.indices) if (parts[i].score < parts[low].score) low = i
                parts[low] = parts[low].copy(weakest = true)
            }
        }
        val v = verdictWords(c.issue)
        return Detail(
            char = c.char,
            score = if (missed) "Not heard" else "${jsRound(c.score!!)} of 100",
            needs = "Needs ${c.line ?: NORMAL_CHAR_SCORE.toInt()}",
            verdict = v.replaceFirstChar { it.uppercase() },
            parts = parts,
            expected = if (!syllable.isNullOrEmpty()) "Should be $syllable (${toneName(syllable)})" else null,
        )
    }

    /** Port of toneCheckOutcome(): pass | tone | sound | unchecked. */
    fun outcome(result: Result?): String = when {
        result == null -> "unchecked"
        result.pass -> "pass"
        result.chars.all { it.issue == null || it.issue == "tone" } -> "tone"
        else -> "sound"
    }
}
