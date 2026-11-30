package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/study/sentenceLevel.ts — how hard an example sentence is to follow by ear, derived from what
 * every row already has: COMPLEX when it isn't a simple sentence ([SentenceSimplicity.isSimple]: > 16 Han
 * characters or the word's own + 8, or more than one clause break); SIMPLE with one clause, at most [SIMPLE_MAX_HAN]
 * Han characters (or the word's own + [SIMPLE_WORD_ROOM]) and not tagged `complex`; MEDIUM otherwise.
 * Parity-tested in parity/fixtures/listen-context.ts.
 */
object SentenceLevel {
    const val SIMPLE = "simple"
    const val MEDIUM = "medium"
    const val COMPLEX = "complex"

    /** SENTENCE_LEVELS: easiest first. */
    val LEVELS = listOf(SIMPLE, MEDIUM, COMPLEX)

    /** SIMPLE_LEVEL_MAX_HAN. */
    const val SIMPLE_MAX_HAN = 10
    /** SIMPLE_LEVEL_WORD_ROOM. */
    const val SIMPLE_WORD_ROOM = 5

    /** SENTENCE_LEVEL_LABELS. */
    val LABELS = mapOf(SIMPLE to "Simple", MEDIUM to "Medium", COMPLEX to "Complex")

    /** Port of simpleLevelMaxHan. */
    fun simpleMaxHan(word: String?): Int = maxOf(SIMPLE_MAX_HAN, SentenceSimplicity.hanCount(word) + SIMPLE_WORD_ROOM)

    /** Port of sentenceLevel. */
    fun of(hanzi: String, focus: String? = null, word: String? = null): String = when {
        !SentenceSimplicity.isSimple(hanzi, word) -> COMPLEX
        SentenceSimplicity.clauseBreaks(hanzi) == 0 && SentenceSimplicity.hanCount(hanzi) <= simpleMaxHan(word) && focus != "complex" -> SIMPLE
        else -> MEDIUM
    }

    /** Port of sentenceLevelRank: 0 simple · 1 medium · 2 complex. */
    fun rank(level: String): Int = LEVELS.indexOf(level)

    /** Port of sentenceLevelLabel. */
    fun label(hanzi: String, focus: String? = null, word: String? = null): String = LABELS.getValue(of(hanzi, focus, word))
}
