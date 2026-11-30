package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import kotlinx.serialization.Serializable

/**
 * Port of shared/coach/quick.ts (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)"):
 * - Full mode: the line ✏️ Check's pending card shows from Jev's read while Claude checks ([checkingLine]);
 * - ⚡ Quick check: Jev only — the main pill (✓ Natural / Not quite yet amber · red), the issue pills, the chain of
 *   attempts with 💡 hints on demand (where → what kind → the fix → the answer), the finish ("✓ Natural — on try 3").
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

    @Serializable
    data class Hint(val level: Int, val text: String, val attempt: Int)

    @Serializable
    data class Answer(val text: String, val pinyin: String, val attempt: Int)

    @Serializable
    data class Chain(val attempts: List<Attempt> = emptyList(), val hints: List<Hint> = emptyList(), val answer: Answer? = null)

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

    fun addHint(chain: Chain, level: Int, text: String): Chain {
        val next = nextHelp(chain)
        val t = JsJson.trim(text)
        if (next == null || next.kind != "hint" || next.level != level || t.isEmpty()) return chain
        return chain.copy(hints = chain.hints + Hint(level, t, chain.attempts.size))
    }

    fun showAnswer(chain: Chain, text: String, pinyin: String = ""): Chain {
        val t = JsJson.trim(text)
        if (nextHelp(chain)?.kind != "answer" || t.isEmpty()) return chain
        return chain.copy(answer = Answer(t, JsJson.trim(pinyin), chain.attempts.size))
    }

    /** Port of QuickHelp (`POST /api/coach/quick-help`). */
    @Serializable
    data class Help(val explanation: String = "", val hints: List<String> = emptyList(), val corrected: String = "", val corrected_pinyin: String = "", val ok: Boolean = false)

    fun hintText(help: Help?, level: Int): String = help?.hints?.getOrNull(level - 1)?.let { JsJson.trim(it) } ?: ""
}
