package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/instant-feedback/issues.ts (docs/INSTANT_FEEDBACK.md "Issue types"): the issue-type pills Jev's
 * `coach_check` read raises — one yes / no per KIND of mistake, a pill when P(yes) clears its threshold, worded
 * tentatively ("Word order?"); "Meaning off" / "Doesn't quite make sense" from the rubric's meaning = no; the rubric's
 * flags when no issue question fired. Hints, never verdicts. Parity-tested (parity/fixtures/coach-quick.ts →
 * CoachQuickParityTest).
 */
object InstantIssues {
    /** The asked issue types, most useful first (the tie-break order). */
    val IDS: List<String> = listOf(
        "word_order", "wrong_word", "missing_word", "extra_word", "aspect", "measure_word", "de", "negation", "question_form", "unnatural",
    )

    val LABEL: Map<String, String> = linkedMapOf(
        "word_order" to "Word order?",
        "wrong_word" to "Word choice?",
        "missing_word" to "Something missing?",
        "extra_word" to "Extra word?",
        "aspect" to "了 / 过 / 着?",
        "measure_word" to "Measure word?",
        "de" to "的 / 得 / 地?",
        "negation" to "不 / 没?",
        "question_form" to "Question form?",
        "unnatural" to "Unnatural phrasing?",
    )

    val THRESHOLD: Map<String, Double> = linkedMapOf(
        "word_order" to 0.7,
        "wrong_word" to 0.75,
        "missing_word" to 0.75,
        "extra_word" to 0.75,
        "aspect" to 0.7,
        "measure_word" to 0.7,
        "de" to 0.7,
        "negation" to 0.7,
        "question_form" to 0.7,
        "unnatural" to 0.8,
    )

    const val MAX_PILLS = 3
    const val MEANING_OFF_LABEL = "Meaning off"
    const val MEANING_UNCLEAR_LABEL = "Doesn’t quite make sense"

    data class Pill(val id: String, val label: String)

    private val FALLBACK: Map<String, Pill> = linkedMapOf(
        "hard_to_follow" to Pill("hard_to_follow", "Hard to follow"),
        "something_off" to Pill("something_off", "Something’s off"),
        "more_natural" to Pill("more_natural", "Could be more natural"),
    )

    /** Port of parseIssueProbs(): known ids with finite numbers, clamped to 0–1. */
    fun parse(raw: Map<String, Double?>?): Map<String, Double> {
        if (raw == null) return emptyMap()
        val out = linkedMapOf<String, Double>()
        for (id in IDS) {
            val p = raw[id] ?: continue
            if (p.isFinite()) out[id] = p.coerceIn(0.0, 1.0)
        }
        return out
    }

    /** Port of firedIssues(): over the threshold, most confident first, ties in IDS order. */
    fun fired(probs: Map<String, Double>?): List<String> {
        if (probs == null) return emptyList()
        return IDS.withIndex()
            .filter { (_, id) -> probs[id]?.let { it >= THRESHOLD.getValue(id) } == true }
            .sortedWith(compareByDescending<IndexedValue<String>> { probs.getValue(it.value) }.thenBy { it.index })
            .map { it.value }
    }

    /** Port of issuePills(). */
    fun pills(result: InstantFeedback.Result?, probs: Map<String, Double>?, meaningGiven: Boolean): List<Pill> {
        if (result == null) return emptyList()
        val out = mutableListOf<Pill>()
        if (result.signals.meaning == "no") out += Pill("meaning", if (meaningGiven) MEANING_OFF_LABEL else MEANING_UNCLEAR_LABEL)
        val fired = fired(probs)
        for (id in fired) out += Pill(id, LABEL.getValue(id))
        if (fired.isEmpty()) {
            for (f in result.flags) {
                val fb = FALLBACK[f] ?: continue
                if (out.none { it.id == fb.id }) out += fb
            }
        }
        return out.take(MAX_PILLS)
    }
}
