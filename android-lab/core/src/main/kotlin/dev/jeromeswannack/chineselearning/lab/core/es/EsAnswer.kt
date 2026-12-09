package dev.jeromeswannack.chineselearning.lab.core.es

import java.text.Normalizer

/**
 * Port of shared/es/answer.ts — the Spanish app's answer check: what she said against the card's Spanish, word by
 * word (口语卡片 "你说的"). Tolerant of capitals, punctuation (¿ ¡ « » …), filler sounds and digits for a number
 * word; an accent / ñ that differs is reported on its own ([Status.ACCENT]). Parity-tested
 * (parity/fixtures/es-answer.ts → EsAnswerParityTest): change both together.
 */
object EsAnswer {
    enum class Status(val wire: String) { OK("ok"), ACCENT("accent"), WRONG("wrong"), MISSING("missing"), EXTRA("extra") }

    enum class Verdict(val wire: String) { RIGHT("right"), ACCENT("accent"), CLOSE("close"), WRONG("wrong"), EMPTY("empty") }

    /** One word of the line: [said] null for a missing word, [expected] null for an extra one. */
    data class Word(val status: Status, val said: String?, val expected: String?)

    data class Accent(val said: String, val expected: String)

    data class Check(
        val verdict: Verdict,
        val words: List<Word>,
        val accents: List<Accent>,
        val errors: Int,
        val matched: Int,
        val expectedWords: Int,
    )

    val FILLERS: List<String> = listOf("eh", "ehm", "em", "eeh", "mm", "mmm", "hmm", "mhm", "um", "uh", "ah")

    private val NUMBER_WORDS: Map<String, Int> = mapOf(
        "cero" to 0, "un" to 1, "uno" to 1, "una" to 1, "dos" to 2, "tres" to 3, "cuatro" to 4, "cinco" to 5, "seis" to 6,
        "siete" to 7, "ocho" to 8, "nueve" to 9, "diez" to 10, "once" to 11, "doce" to 12, "trece" to 13, "catorce" to 14,
        "quince" to 15, "dieciseis" to 16, "diecisiete" to 17, "dieciocho" to 18, "diecinueve" to 19, "veinte" to 20,
        "veintiun" to 21, "veintiuno" to 21, "veintiuna" to 21, "veintidos" to 22, "veintitres" to 23, "veinticuatro" to 24,
        "veinticinco" to 25, "veintiseis" to 26, "veintisiete" to 27, "veintiocho" to 28, "veintinueve" to 29,
        "treinta" to 30, "cuarenta" to 40, "cincuenta" to 50, "sesenta" to 60, "setenta" to 70, "ochenta" to 80,
        "noventa" to 90, "cien" to 100, "mil" to 1000,
    )

    private val NOT_A_WORD = Regex("[^\\p{L}\\p{N}]+")
    private val MARKS = Regex("\\p{M}+")
    private val DIGITS = Regex("^[0-9]{1,6}$")

    private fun nfc(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC)

    /** `esWords`. */
    fun words(text: String): List<String> = nfc(text).split(NOT_A_WORD).filter { it.isNotEmpty() }

    /** `esFold`: lower case. */
    fun fold(word: String): String = nfc(word).lowercase()

    /** `esBase`: without accents / tilde / diaeresis. */
    fun base(word: String): String = nfc(MARKS.replace(Normalizer.normalize(fold(word), Normalizer.Form.NFD), ""))

    /** `esNumberValue`. */
    fun numberValue(word: String): Int? = if (DIGITS.matches(word)) word.toInt() else NUMBER_WORDS[base(word)]

    /** `esWordMatch`: OK, ACCENT or null. */
    fun wordMatch(said: String, expected: String): Status? {
        if (fold(said) == fold(expected)) return Status.OK
        if (DIGITS.matches(said) != DIGITS.matches(expected)) {
            val a = numberValue(said)
            if (a != null && a == numberValue(expected)) return Status.OK
        }
        if (base(said) == base(expected)) return Status.ACCENT
        return null
    }

    private fun levenshtein(a: String, b: String): Int {
        if (a == b) return 0
        var prev = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            val cur = IntArray(b.length + 1)
            cur[0] = i
            for (j in 1..b.length) {
                cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
            }
            prev = cur
        }
        return prev[b.length]
    }

    /** `esSimilar`. */
    fun similar(said: String, expected: String): Boolean {
        val a = base(said)
        val b = base(expected)
        return levenshtein(a, b) <= maxOf(1, maxOf(a.length, b.length) / 3)
    }

    private const val COST_GAP = 2
    private const val COST_SIMILAR = 2
    private const val COST_OTHER = 3

    /** `esAlign`. */
    fun align(said: List<String>, expected: List<String>): List<Word> {
        val n = expected.size
        val m = said.size
        fun diag(i: Int, j: Int) = if (wordMatch(said[j - 1], expected[i - 1]) != null) 0 else if (similar(said[j - 1], expected[i - 1])) COST_SIMILAR else COST_OTHER
        val cost = Array(n + 1) { IntArray(m + 1) }
        for (i in 0..n) for (j in 0..m) {
            cost[i][j] = when {
                i == 0 -> j * COST_GAP
                j == 0 -> i * COST_GAP
                else -> minOf(cost[i - 1][j - 1] + diag(i, j), cost[i - 1][j] + COST_GAP, cost[i][j - 1] + COST_GAP)
            }
        }
        val out = ArrayList<Word>()
        var i = n
        var j = m
        while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && cost[i][j] == cost[i - 1][j - 1] + diag(i, j)) {
                out += Word(wordMatch(said[j - 1], expected[i - 1]) ?: Status.WRONG, said[j - 1], expected[i - 1])
                i--
                j--
            } else if (i > 0 && cost[i][j] == cost[i - 1][j] + COST_GAP) {
                out += Word(Status.MISSING, null, expected[i - 1])
                i--
            } else {
                out += Word(Status.EXTRA, said[j - 1], null)
                j--
            }
        }
        return out.reversed()
    }

    /** `checkEsAnswer`. */
    fun check(said: String, expected: String): Check {
        val exp = words(expected)
        val expBases = exp.mapTo(HashSet()) { base(it) }
        val her = words(said).filter { !(fold(it) in FILLERS && base(it) !in expBases) }
        val words = align(her, exp)
        fun count(s: Status) = words.count { it.status == s }
        val errors = count(Status.WRONG) + count(Status.MISSING) + count(Status.EXTRA)
        val matched = count(Status.OK) + count(Status.ACCENT)
        val accents = words.filter { it.status == Status.ACCENT }.map { Accent(it.said!!, it.expected!!) }
        val n = exp.size
        val verdict = when {
            her.isEmpty() -> Verdict.EMPTY
            n == 0 -> Verdict.WRONG
            errors == 0 -> if (accents.isNotEmpty()) Verdict.ACCENT else Verdict.RIGHT
            errors <= maxOf(1, n / 4) && matched * 2 >= n -> Verdict.CLOSE
            else -> Verdict.WRONG
        }
        return Check(verdict, words, accents, errors, matched, n)
    }

    /** `esAnswerMatches`: every word, accents aside. */
    fun matches(said: String, expected: String): Boolean = check(said, expected).verdict.let { it == Verdict.RIGHT || it == Verdict.ACCENT }
}
