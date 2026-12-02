package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/instant-feedback/sentenceMaking.ts (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"): a
 * lesson's "Make a sentence" shows "✓ Looks natural" + Continue at once when Jev's read is clean on every question and
 * its per-word question says "correct" for every target word; Claude's check runs on underneath and is applied late
 * when he continues first ([LessonRun.applyLateVerdict]). Parity-tested (parity/fixtures/sentence-instant.ts →
 * SentenceInstantParityTest).
 */
object SentenceInstant {
    /** Jev is asked about the first 6 target words only: more → never an instant ✓. */
    const val MAX_WORDS = 6
    const val OK_LABEL = "Looks natural"
    const val DETAILS = "Checking the details…"
    const val END_WAITING = "Claude is still checking a sentence…"
    const val SKIP_WAIT = "Don’t wait — check it myself"

    /** Port of sentenceInstantOk(). */
    fun ok(result: InstantFeedback.Result?, words: Int): Boolean {
        if (result == null || result.route != "clean" || result.flags.isNotEmpty()) return false
        if (words < 1 || words > MAX_WORDS) return false
        val s = result.signals
        return s.target == "correct" && s.meaning == "yes" && s.understandable == 4 && s.natural == 4 && s.errors == "none"
    }

    /** Port of SENTENCE_SOFT_BETTER_P / SENTENCE_SOFT_LABEL: an unsure read's soft line while Claude checks. */
    const val SOFT_BETTER_P = 0.35
    const val SOFT_LABEL = "A teacher might phrase it differently"

    /** Port of sentenceSoftLine(): null = none. */
    fun softLine(result: InstantFeedback.Result?, words: Int): String? {
        if (result == null || !InstantFeedback.isQuiet(result) || ok(result, words)) return null
        val s = result.signals
        if (s.p_better < SOFT_BETTER_P && s.natural >= 4) return null
        return SOFT_LABEL + InstantFeedback.CHECKING_SUFFIX
    }

    /** Port of instantBetterBand(): lt20 | 20_35 | 35_50 | ge50 (analytics `feedback.instant_shown { better }`). */
    fun betterBand(pBetter: Double): String = when {
        pBetter < 0.2 -> "lt20"
        pBetter < SOFT_BETTER_P -> "20_35"
        pBetter < 0.5 -> "35_50"
        else -> "ge50"
    }

    /** Port of sentenceMakingScreen(): claude = none | checking | done | unavailable → claude | instant_ok | self_check. */
    fun screen(claude: String, instantOk: Boolean): String = when {
        claude == "done" -> "claude"
        claude == "checking" && instantOk -> "instant_ok"
        else -> "self_check"
    }

    /** Port of sentenceInstantVerdict(): agreed | overturned | unchecked (null = no verdict). */
    fun verdict(claudeRight: Boolean?): String = when (claudeRight) {
        null -> "unchecked"
        true -> "agreed"
        false -> "overturned"
    }

    /** Port of sentenceInstantWhen(): on_screen | after_continue | after_finish. */
    fun whenLanded(continued: Boolean, finished: Boolean): String = when {
        !continued -> "on_screen"
        finished -> "after_finish"
        else -> "after_continue"
    }
}
