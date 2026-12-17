package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import kotlinx.serialization.Serializable

/**
 * Port of shared/coach/quick.ts (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)"):
 * - Full mode: the line ✏️ Check's pending card shows from Jev's read while Claude checks ([checkingLine]);
 * - ⚡ Quick check: Jev only — the main pill (✓ Natural / Not quite yet amber · red), the issue pills, the chain of
 *   attempts with 💡 hints on demand (where → what kind → the fix → the answer), the finish ("✓ Natural — on try 3");
 * - what he said, in English: the quiet line under ✓ Natural ([translationLine]) and, on a not-quite attempt whose
 *   mistake changes the meaning, "What you wrote reads as: ‘…’" + why on that attempt's first hint ([literalReading]).
 * Parity-tested (parity/fixtures/coach-quick.ts → CoachQuickParityTest).
 */
object CoachQuick {
    const val CLAUDE_CHECKING = "Claude is checking…"
    const val LOOKS_NATURAL = "Looks natural"
    const val MEANING_MAX = 200
    const val QUICK_BETA = "beta"
    const val QUICK_CHECK_LABEL = "⚡ Quick check"
    const val TITLE = "Quick check"
    val MODES = listOf("full", "quick")
    val MODE_LABEL: Map<String, String> = linkedMapOf("full" to "Full", "quick" to "⚡ Quick")
    /** The ⚡ Quick toggle's accessibility label (on the Chats box under the box, only while ✏️ Check is offered). */
    const val TOGGLE_A11Y = "Quick check mode (beta)"
    /** The short note shown in place of the hint for a few seconds after a switch. */
    val MODE_NOTE: Map<String, String> = linkedMapOf(
        "full" to "✏️ Full check on — Claude checks every sentence",
        "quick" to "⚡ Quick check on — instant feedback, Claude on demand",
    )
    const val MODE_NOTE_MS = 3000L

    const val NATURAL = "✓ Natural"
    const val NOT_YET = "Not quite yet"
    const val HINT_LABEL = "💡 Hint"
    const val NEXT_HINT_LABEL = "💡 Another hint"
    const val SHOW_ANSWER_LABEL = "Show the answer"
    const val TRY_AGAIN_LABEL = "↻ Try again"
    const val EXPLAIN_LABEL = "Explain"
    const val EXPLAIN_ANYWAY_LABEL = "Explain anyway"
    const val GO_FURTHER_LABEL = "Go further"
    const val NEXT_SENTENCE_LABEL = "Next sentence"
    const val OFFLINE = "Quick check needs a connection — your sentence is kept."
    const val FAILED = "Couldn’t read that one just now — try again."
    const val PLACEHOLDER = "Write or say a sentence in Chinese…"
    const val MEANING_PLACEHOLDER = "What you meant, in English (optional)"
    const val HELP_FAILED = "Claude couldn’t help with this one — try again."
    const val HELP_OFFLINE = "Hints need a connection."
    const val HINT_LEVELS = 3
    val HINT_LEVEL_NAME: Map<Int, String> = linkedMapOf(1 to "Where", 2 to "What kind", 3 to "The fix")

    /** Port of CoachInstantRequest. */
    data class Request(val surface: String = "coach_check", val answer: String, val input: String? = null, val prompt_en: String? = null)

    private fun hasHan(s: String): Boolean {
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            if (Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN) return true
            i += Character.charCount(cp)
        }
        return false
    }

    private fun takeCodePoints(s: String, n: Int): String {
        val cps = s.codePoints().toArray()
        return if (cps.size <= n) s else String(cps, 0, n)
    }

    /** Port of coachInstantRequest(). [spoken] null = not said either way. */
    fun request(text: String, spoken: Boolean? = null, meaning: String? = null): Request? {
        val answer = JsJson.trim(text)
        if (!hasHan(answer)) return null
        val m = takeCodePoints(JsJson.trim(meaning ?: ""), MEANING_MAX)
        return Request(answer = answer, input = spoken?.let { if (it) "spoken" else "typed" }, prompt_en = m.ifEmpty { null })
    }

    /** Port of CoachCheckingLine: kind clean (label) or flagged (chips + note). */
    data class CheckingLine(val kind: String, val label: String? = null, val chips: List<InstantFeedback.Chip> = emptyList(), val note: String? = null)

    /** Port of coachCheckingLine(). */
    fun checkingLine(result: InstantFeedback.Result?, claudeDone: Boolean = false): CheckingLine? {
        if (result == null || claudeDone) return null
        if (InstantFeedback.isQuiet(result)) return CheckingLine("clean", label = "$LOOKS_NATURAL · $CLAUDE_CHECKING")
        return when (result.route) {
            "flagged" -> CheckingLine(
                "flagged",
                chips = result.flags.take(InstantFeedback.MAX_CHIPS).map { InstantFeedback.Chip(it, InstantFeedback.CHIP_LABEL.getValue(it), "flag") },
                note = CLAUDE_CHECKING,
            )
            else -> null
        }
    }

    fun parseMode(v: String?): String = if (v == "quick") "quick" else "full"

    /** Port of quickPassed(). */
    fun passed(result: InstantFeedback.Result?): Boolean = InstantFeedback.isQuiet(result)

    /** Port of QuickMainPill (tone good | amber | red). */
    data class MainPill(val label: String, val tone: String)

    fun mainPill(result: InstantFeedback.Result?): MainPill? {
        if (result == null) return null
        if (passed(result)) return MainPill(NATURAL, "good")
        val red = "meaning_off" in result.flags || "hard_to_follow" in result.flags
        return MainPill(NOT_YET, if (red) "red" else "amber")
    }

    /** Port of quickIssuePills(). */
    fun issuePills(result: InstantFeedback.Result?, issues: Map<String, Double>?, meaningGiven: Boolean): List<InstantIssues.Pill> =
        if (result == null || passed(result)) emptyList() else InstantIssues.pills(result, issues, meaningGiven)

    @Serializable
    data class Attempt(val text: String, val result: InstantFeedback.Result? = null, val issues: Map<String, Double>? = null)

    /** Port of QuickLiteral: what his sentence literally reads as + one line why. */
    @Serializable
    data class Literal(val reading: String, val why: String)

    /** Port of QuickHint ([literal] only on the first hint revealed for its attempt). */
    @Serializable
    data class Hint(val level: Int, val text: String, val attempt: Int, val literal: Literal? = null)

    @Serializable
    data class Answer(val text: String, val pinyin: String, val attempt: Int)

    @Serializable
    data class Chain(
        val attempts: List<Attempt> = emptyList(),
        val hints: List<Hint> = emptyList(),
        val answer: Answer? = null,
        /** Last activity (epoch ms; stamped on every save — [touch]). null = an older chain. */
        val at: Long? = null,
    )

    /** quickNextHelp(): kind hint (level) | answer, or null. */
    data class NextHelp(val kind: String, val level: Int? = null)

    fun finished(chain: Chain): Boolean = chain.attempts.lastOrNull()?.let { passed(it.result) } == true

    fun nextHelp(chain: Chain): NextHelp? {
        val last = chain.attempts.lastOrNull() ?: return null
        if (last.result == null || passed(last.result)) return null
        val shown = minOf(chain.hints.size, HINT_LEVELS)
        if (shown < HINT_LEVELS) return NextHelp("hint", shown + 1)
        return if (chain.answer != null) null else NextHelp("answer")
    }

    fun helpLabel(chain: Chain): String? {
        val next = nextHelp(chain) ?: return null
        if (next.kind == "answer") return "💡 $SHOW_ANSWER_LABEL"
        return if (next.level == 1) HINT_LABEL else NEXT_HINT_LABEL
    }

    fun finishLabel(attempts: Int): String = if (attempts <= 1) "$NATURAL — first try" else "$NATURAL — on try $attempts"

    fun addAttempt(chain: Chain, attempt: Attempt): Chain {
        val base = if (finished(chain)) Chain() else chain
        return base.copy(attempts = base.attempts + attempt)
    }

    /** Port of quickAddHint(): [literal] rides on the first hint revealed for the current attempt only. */
    fun addHint(chain: Chain, level: Int, text: String, literal: Literal? = null): Chain {
        val next = nextHelp(chain)
        val t = JsJson.trim(text)
        if (next == null || next.kind != "hint" || next.level != level || t.isEmpty()) return chain
        val attempt = chain.attempts.size
        val reading = literal?.reading?.let { JsJson.trim(it) }.orEmpty()
        val why = literal?.why?.let { JsJson.trim(it) }.orEmpty()
        val lit = if (reading.isNotEmpty() && why.isNotEmpty() && chain.hints.none { it.attempt == attempt }) Literal(reading, why) else null
        return chain.copy(hints = chain.hints + Hint(level, t, attempt, lit))
    }

    fun showAnswer(chain: Chain, text: String, pinyin: String = ""): Chain {
        val t = JsJson.trim(text)
        if (nextHelp(chain)?.kind != "answer" || t.isEmpty()) return chain
        return chain.copy(answer = Answer(t, JsJson.trim(pinyin), chain.attempts.size))
    }

    // ---------------- A new sentence, a new page (Dec 2026) ----------------

    /** Port of QUICK_STALE_MS: a chain left this long is stale. */
    const val STALE_MS = 60L * 60 * 1000
    /** Port of QUICK_SAME_SENTENCE_MIN: a box sentence continues the chain at this overlap with the last try or more. */
    const val SAME_SENTENCE_MIN = 0.4
    const val NEW_SENTENCE_LABEL = "New sentence"

    /** Port of quickTouch(). */
    fun touch(chain: Chain, now: Long): Chain = chain.copy(at = now)

    /** Port of quickStale(): tries and nothing for over [STALE_MS] (no stamp = stale). */
    fun stale(chain: Chain, now: Long): Boolean {
        if (chain.attempts.isEmpty()) return false
        val at = chain.at ?: return true
        return now - at > STALE_MS
    }

    private fun sentenceChars(s: String): List<String> = codePoints(s.lowercase()).filter { LETTER.matches(it) }

    /** Port of quickSentenceOverlap(): the Dice coefficient over the two sentences' characters (multisets). */
    fun sentenceOverlap(a: String, b: String): Double {
        val ca = sentenceChars(a)
        val cb = sentenceChars(b)
        if (ca.size + cb.size == 0) return 1.0
        val counts = HashMap<String, Int>()
        for (c in ca) counts[c] = (counts[c] ?: 0) + 1
        var shared = 0
        for (c in cb) {
            val n = counts[c] ?: 0
            if (n > 0) { shared++; counts[c] = n - 1 }
        }
        return (2.0 * shared) / (ca.size + cb.size)
    }

    /** Port of quickFreshReason(): handed_in | finished | stale | different, or null (another try of the sentence). */
    fun freshReason(chain: Chain, text: String, handedIn: Boolean = false, now: Long): String? {
        if (handedIn) return "handed_in"
        val last = chain.attempts.lastOrNull() ?: return null
        if (passed(last.result)) return "finished"
        if (stale(chain, now)) return "stale"
        return if (sentenceOverlap(last.text, text) < SAME_SENTENCE_MIN) "different" else null
    }

    /** Port of QuickHelp (`POST /api/coach/quick-help`). */
    @Serializable
    data class Help(
        val explanation: String = "",
        val hints: List<String> = emptyList(),
        val corrected: String = "",
        val corrected_pinyin: String = "",
        val ok: Boolean = false,
        val translation: String? = null,
        val literal_reading: String? = null,
        val literal_why: String? = null,
    )

    fun hintText(help: Help?, level: Int): String = help?.hints?.getOrNull(level - 1)?.let { JsJson.trim(it) } ?: ""

    // ---------------- What he said, in English (Dec 2026) ----------------

    const val LITERAL_LEAD = "What you wrote reads as:"

    /** Pill kinds that are a small grammar-word slip: no literal reading when these are ALL the pills he saw. */
    val LITERAL_SKIP_PILLS = listOf("aspect", "de", "measure_word", "question_form")

    private val QUOTE_CHARS = setOf("\"", "'", "“", "”", "‘", "’", "「", "」", "『", "』", "«", "»")
    private val LETTER = Regex("[\\p{L}\\p{N}]")

    private fun codePoints(s: String): List<String> {
        val out = ArrayList<String>()
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            out += String(Character.toChars(cp))
            i += Character.charCount(cp)
        }
        return out
    }

    /** A line with its spaces collapsed and the quotes around it taken off (shared `bare`). */
    private fun bare(v: String?): String {
        if (v == null) return ""
        val cs = codePoints(JsJson.trim(JsJson.replaceSpaceRuns(v, " ")))
        var a = 0
        var b = cs.size
        while (a < b && (cs[a] in QUOTE_CHARS || cs[a] == " ")) a++
        while (b > a && (cs[b - 1] in QUOTE_CHARS || cs[b - 1] == " ")) b--
        return cs.subList(a, b).joinToString("")
    }

    private fun lettersOnly(s: String): String = codePoints(s).filter { LETTER.matches(it) }.joinToString("")

    /** Port of quickTranslationLine(): “…” under ✓ Natural, or null. */
    fun translationLine(help: Help?): String? {
        val t = bare(help?.translation)
        return if (t.isEmpty()) null else "“$t”"
    }

    /** Port of quickLiteralReading(). */
    fun literalReading(help: Help?, pillIds: List<String>): Literal? {
        if (help == null || help.ok) return null
        val reading = bare(help.literal_reading)
        val why = help.literal_why?.let { JsJson.trim(JsJson.replaceSpaceRuns(it, " ")) }.orEmpty()
        if (reading.isEmpty() || why.isEmpty()) return null
        if (pillIds.isNotEmpty() && pillIds.all { it in LITERAL_SKIP_PILLS }) return null
        val answer = lettersOnly(help.corrected)
        if (answer.length >= 4 && (lettersOnly(reading).contains(answer) || lettersOnly(why).contains(answer))) return null
        return Literal(reading, why)
    }

    /** Port of quickLiteralLine(). */
    fun literalLine(literal: Literal): String = "$LITERAL_LEAD ‘${bare(literal.reading)}’"
}
