package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/lesson/selfAssess.ts: the self-assessment buttons under a checked lesson answer. Clearly wrong (Claude
 * `wrong`, or no verdict and the device's "Quite different from the answer") → ✗ Missed it alone, primary, + a quiet
 * "I think I was right" link that asks first; otherwise the SUGGESTED one is the filled one; while Claude checks, neither.
 * Parity-tested (parity/fixtures/self-assess.ts → SelfAssessParityTest).
 */
object SelfAssessRule {
    /** [primary] = "got_it" | "missed_it" | null. */
    data class View(val gotIt: Boolean, val primary: String?, val dispute: Boolean)

    const val DISPUTE = "I think I was right"
    const val DISPUTE_ASK = "Count it as right? Only if the check got it wrong."
    const val DISPUTE_YES = "Yes, count it as right"

    private val HAN = Regex("\\p{IsHan}")

    /** Port of answerFarOff(). */
    fun farOff(answer: String?, model: String?, written: Boolean = false): Boolean {
        val a = AnswerKey.jsTrim(answer ?: "")
        val m = AnswerKey.jsTrim(model ?: "")
        if (a.isEmpty() || m.isEmpty() || !HAN.containsMatchIn(a) || !HAN.containsMatchIn(m)) return false
        return AnswerDiff.summary(AnswerDiff.of(a, m, written)) == AnswerDiff.FAR
    }

    /** Port of selfAssessView(). [suggested] = "got_it" | "missed_it" | null; [verdict] = correct | acceptable | almost | wrong | null. */
    fun view(suggested: String?, verdict: String?, checking: Boolean, far: Boolean): View {
        val clearlyWrong = verdict == "wrong" || (verdict == null && !checking && far)
        if (clearlyWrong) return View(gotIt = false, primary = "missed_it", dispute = true)
        if (checking) return View(gotIt = true, primary = null, dispute = false)
        return View(gotIt = true, primary = suggested ?: "got_it", dispute = false)
    }
}
