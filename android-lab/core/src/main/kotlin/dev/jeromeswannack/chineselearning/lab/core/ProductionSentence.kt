package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson

/**
 * Port of shared/study/productionSentence.ts — "Or say a sentence" on the English → 汉字 card (meaning_to_hanzi;
 * docs/STUDY_SESSION.md "Say the answer" → "Or say a sentence"). Parity-tested by
 * android-lab/parity/fixtures/production-sentence.ts → ProductionSentenceParityTest.
 *
 * - [examples]: ≤ [EXAMPLES_MAX] of the note's example sentences offered IN ENGLISH on the question (the card's own
 *   first, then the set in its order): an English line, the word (or an alternative) inside a longer Chinese sentence,
 *   not hidden, not contrived, the same English / Chinese once.
 * - [shownKeys] / [shownExamples]: the list holds still for a showing — frozen once the rows and his history are read;
 *   a sentence arriving meanwhile waits for the next showing (resume point `production_shown`); [pickKey] = by key.
 * - [topUpWant]: fewer than [EXAMPLES_TARGET] usable examples (a row whose English isn't on the phone yet counts) →
 *   ask the sentence top-up for more (reason [TOPUP_REASON]).
 * - [isAttempt]: the spoken answer is the word used in a sentence (`contains` + ≥ 2 more characters) → right.
 * - [request]: the instant read — a picked example → `translate`, else his own sentence → `read_sentence`.
 */
object ProductionSentence {
    const val EXAMPLES_MAX = 5
    const val EXAMPLES_TARGET = 4
    const val TOPUP_REASON = "production"
    const val EXAMPLE_MAX_CHARS = 100
    const val PROMPT = "Or say a sentence:"
    const val CHOSEN = "Say this in Chinese:"
    const val EXAMPLE_LABEL = "The example"

    /** One of the note's sentences as the question reads it (the web's `ProductionSentenceRow`). */
    data class Row(
        val key: String,
        val hanzi: String,
        val translation: String?,
        val pinyin: String? = null,
        val focus: String? = null,
        val fromCard: Boolean = false,
    )

    /** An offered example (the web's `ProductionExample`). */
    data class Example(val key: String, val english: String, val hanzi: String, val pinyin: String?, val fromCard: Boolean)

    /** The instant request's fields (the web's `InstantRequestShape` subset this card sends). */
    data class Request(
        val surface: String,
        val answer: String,
        val input: String,
        val words: List<String>,
        val task: String? = null,
        val promptEn: String? = null,
        val modelAnswer: String? = null,
        val modelPinyin: String? = null,
        val exerciseType: String? = null,
        val focus: String? = null,
    )

    private val NOT_LETTER_OR_DIGIT = Regex("[^\\p{L}\\p{N}]")

    private fun bare(text: String): String = text.replace(NOT_LETTER_OR_DIGIT, "")

    private fun hanCount(text: String): Int {
        var n = 0
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            if (Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN) n++
            i += Character.charCount(cp)
        }
        return n
    }

    /** Port of productionSentenceApplies(). */
    fun applies(cardType: String, hanzi: String): Boolean = cardType == "meaning_to_hanzi" && Known.noteKind(hanzi) == NoteKind.Word

    /** Port of exampleOf(): one row as an example, or null when it can't be one. */
    private fun exampleOf(r: Row, targets: List<String>, wordHan: Int): Example? {
        val english = JsJson.trim(r.translation ?: "")
        if (english.isEmpty() || english.length > EXAMPLE_MAX_CHARS) return null
        if (SentenceFocus.isContrived(r.focus)) return null
        val hanzi = JsJson.trim(r.hanzi)
        val h = bare(hanzi)
        if (hanCount(hanzi) <= wordHan || targets.none { h.contains(it) }) return null
        val pinyin = JsJson.trim(r.pinyin ?: "")
        return Example(r.key, english, hanzi, pinyin.ifEmpty { null }, r.fromCard)
    }

    private fun targets(word: String, alternatives: List<String>): List<String> = (listOf(word) + alternatives).map(::bare).filter { it.isNotEmpty() }

    /** Port of productionExamples(). */
    fun examples(cardType: String, word: String, alternatives: List<String>, rows: List<Row>, hiddenKeys: Collection<String> = emptyList()): List<Example> {
        if (!applies(cardType, word)) return emptyList()
        val targets = targets(word, alternatives)
        val wordHan = hanCount(word)
        val hidden = hiddenKeys.toSet()
        val ordered = rows.filter { it.fromCard } + rows.filter { !it.fromCard }
        val out = mutableListOf<Example>()
        val seenEnglish = mutableSetOf<String>()
        val seenHanzi = mutableSetOf<String>()
        for (r in ordered) {
            if (out.size >= EXAMPLES_MAX) break
            if (r.key in hidden) continue
            val e = exampleOf(r, targets, wordHan) ?: continue
            val ek = e.english.lowercase(java.util.Locale.ROOT)
            val h = bare(e.hanzi)
            if (ek in seenEnglish || h in seenHanzi) continue
            seenEnglish += ek
            seenHanzi += h
            out += e
        }
        return out
    }

    /**
     * Port of productionShownKeys(): the keys this showing's list is frozen to. [shown] already frozen (or restored
     * from the resume point) → kept; else the pick as it stands ([offered]) once [ready] (the rows and his history
     * read) and it offers something; null = not frozen yet. Jerome (Dec 2026): "Sometimes when I click the first one
     * to select it, another one pops up on top of it."
     */
    fun shownKeys(shown: List<String>?, offered: List<Example>, ready: Boolean): List<String>? {
        if (!shown.isNullOrEmpty()) return shown.toList()
        if (!ready || offered.isEmpty()) return null
        return offered.map { it.key }
    }

    /**
     * Port of productionShownExamples(): not frozen ([shown] empty) → [examples]; frozen → exactly those rows in that
     * order, read from the rows as they are now (hidden / outranked meanwhile stays, a new one never comes in; a key
     * whose row is gone or can't be an example is left out, never replaced).
     */
    fun shownExamples(cardType: String, word: String, alternatives: List<String>, rows: List<Row>, hiddenKeys: Collection<String>, shown: List<String>?): List<Example> {
        if (shown.isNullOrEmpty()) return examples(cardType, word, alternatives, rows, hiddenKeys)
        if (!applies(cardType, word)) return emptyList()
        val targets = targets(word, alternatives)
        val wordHan = hanCount(word)
        val byKey = LinkedHashMap<String, Row>()
        for (r in rows) if (r.key !in byKey) byKey[r.key] = r
        val out = mutableListOf<Example>()
        val seen = mutableSetOf<String>()
        for (key in shown) {
            if (out.size >= EXAMPLES_MAX) break
            if (!seen.add(key)) continue
            val e = byKey[key]?.let { exampleOf(it, targets, wordHan) } ?: continue
            out += e
        }
        return out
    }

    /** Port of productionPickKey(): a tap on the row [tapped] picks it, or clears it when it was the picked one. */
    fun pickKey(chosen: String?, tapped: String): String? = if (chosen == tapped) null else tapped

    /** Port of productionChosenExample(): the picked example, by key, never by position. */
    fun chosen(examples: List<Example>, chosen: String?): Example? = if (chosen.isNullOrEmpty()) null else examples.firstOrNull { it.key == chosen }

    /** An ask for more sentences (the web's `ProductionTopUpWant`). */
    data class TopUpWant(val reason: String, val count: Int)

    /** Port of productionTopUpWant(): fewer than [EXAMPLES_TARGET] examples → how many more to ask for; null = enough. */
    fun topUpWant(cardType: String, word: String, alternatives: List<String>, rows: List<Row>, hiddenKeys: Collection<String> = emptyList()): TopUpWant? {
        if (!applies(cardType, word)) return null
        val filled = rows.map { if (JsJson.trim(it.translation ?: "").isNotEmpty()) it else it.copy(translation = "\u0000" + it.key) }
        val offered = examples(cardType, word, alternatives, filled, hiddenKeys).size
        if (offered >= EXAMPLES_TARGET) return null
        val count = minOf(SentenceHistory.TOPUP_MAX, maxOf(SentenceHistory.TOPUP_MIN, EXAMPLES_MAX - offered + 2))
        return TopUpWant(TOPUP_REASON, count)
    }

    /** Port of isProductionSentenceAttempt(): the spoken check said `contains` and it has ≥ 2 more characters than the word. */
    fun isAttempt(cardType: String, hanzi: String, transcript: String, verdict: AnswerKey.Verdict?): Boolean {
        if (verdict != AnswerKey.Verdict.CONTAINS || !applies(cardType, hanzi)) return false
        return hanCount(transcript) >= hanCount(hanzi) + InstantFeedback.SENTENCE_ATTEMPT_EXTRA_CHARS
    }

    /** Port of productionSentenceOutcome(): sentence | word | missed (analytics). */
    fun outcome(attempt: Boolean, verdict: AnswerKey.Verdict): String = when {
        attempt -> "sentence"
        AnswerKey.isAccepted(verdict) -> "word"
        else -> "missed"
    }

    /** Port of productionSentenceFixTask(). */
    fun fixTask(word: String, english: String?, example: Example?): String =
        if (example != null) "Say “${JsJson.trim(example.english)}” in Chinese, using ${JsJson.trim(word)}."
        else InstantFeedback.readSentenceTask(word, english)

    /** Port of productionSentenceRequest(). */
    fun request(word: String, english: String?, answer: String, example: Example?): Request {
        val w = JsJson.trim(word)
        val a = JsJson.trim(answer)
        if (example != null) {
            val meaning = JsJson.trim(english ?: "")
            val focus = (if (meaning.isNotEmpty()) "$w ($meaning)" else w).take(120)
            val py = JsJson.trim(example.pinyin ?: "")
            return Request(
                surface = "translate", answer = a, input = "spoken", words = listOf(w),
                promptEn = JsJson.trim(example.english), modelAnswer = JsJson.trim(example.hanzi), modelPinyin = py.ifEmpty { null },
                exerciseType = "translate", focus = focus,
            )
        }
        return Request(surface = "read_sentence", answer = a, input = "spoken", words = listOf(w), task = InstantFeedback.readSentenceTask(word, english))
    }
}
