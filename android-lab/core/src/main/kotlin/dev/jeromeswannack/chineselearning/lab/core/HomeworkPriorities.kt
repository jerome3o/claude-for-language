package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/homework/priorities.ts: how much each exercise of a homework lesson matters in the 📚 stack
 * (docs/HOMEWORK.md "What matters first"). The levels come with the assignment (`exercise_priorities`).
 * Parity-tested through the stack's fixture.
 */
object HomeworkPriorities {
    const val HIGH = "high"
    const val MEDIUM = "medium"
    const val LOW = "low"
    /** Set aside: out of the stack until brought back. */
    const val LATER = "later"
    private val LEVELS = setOf(HIGH, MEDIUM, LOW, LATER)

    /** Port of priorityOf: "s1e2" before "s1" before "all"; null when nothing covers it. */
    fun of(p: Map<String, String>?, section: Int, index: Int): String? =
        (p?.get("s${section}e$index") ?: p?.get("s$section") ?: p?.get("all"))?.takeIf { it in LEVELS }

    /** Port of priorityRank. */
    fun rank(level: String?): Int = when (level) { HIGH -> 0; LOW -> 2; LATER -> 3; else -> 1 }
}
