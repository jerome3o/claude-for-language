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

    // --- "You said" against what he was trying to say (Dec 2026; `spokenTargetResult`) ----------------------------------

    /** The target line's small label for the card's word (`SPOKEN_TARGET_ANSWER_LABEL`; [EXAMPLE_LABEL] for an example). */
    const val TARGET_ANSWER_LABEL = "Answer"

    fun targetToneChip(word: String) = "Tone off on $word"
    fun targetReplacedChip(said: String, word: String) = "Used $said instead of $word"
    fun targetMissedChip(word: String) = "Left out $word"

    /** What the take is held against (`SpokenTarget`): kind word | example; the word's place in [hanzi] in code points. */
    data class Target(val kind: String, val hanzi: String, val pinyin: String?, val wordStart: Int, val wordEnd: Int, val exampleKey: String?)

    /** One character of the row (`SpokenTargetChar`): its mark, and whether it stands at the word's place in the example. */
    data class TargetCell(val char: String, val mark: SpokenAnswerResult.Mark, val word: Boolean)

    /** `SpokenTargetResult`: use = matches | used | tone | replaced | missed, null for the word target. */
    data class TargetResult(
        val target: Target,
        val state: SpokenAnswerResult.State,
        val accepted: Boolean,
        val chip: String,
        val icon: String,
        val coach: Boolean,
        val chars: List<TargetCell>,
        val showTarget: Boolean,
        val use: String?,
        val instead: String,
    ) {
        /** As the spoken row's own result (for its label and the shared drawing code). */
        fun asSpoken(): SpokenAnswerResult.Result = SpokenAnswerResult.Result(state, accepted, chip, icon, coach, chars.map { SpokenAnswerResult.Cell(it.char, it.mark) })
    }

    /** An example as the target reads it (the picked one's key, hanzi and pinyin). */
    data class TargetExample(val key: String, val hanzi: String, val pinyin: String?)

    private fun cpLen(s: String): Int = s.codePointCount(0, s.length)
    private fun cps(s: String): List<String> = s.codePoints().toArray().map { String(Character.toChars(it)) }

    private fun locateWord(text: String, words: List<String>): Pair<Int, Int> {
        for (raw in words) {
            val w = JsJson.trim(raw)
            if (w.isEmpty()) continue
            val at = text.indexOf(w)
            if (at >= 0) {
                val start = text.codePointCount(0, at)
                return start to start + cpLen(w)
            }
        }
        return -1 to -1
    }

    private fun wordParts(parts: List<AnswerDiff.Part>, start: Int, end: Int): List<Boolean> {
        var at = 0
        val spans = parts.map { p ->
            val len = if (p.kind == "extra") 0 else cpLen(if (p.kind == "plain") p.text else p.expected)
            val span = at to at + len
            at += len
            span
        }
        val inWord = parts.mapIndexed { i, p -> p.kind != "extra" && spans[i].second > spans[i].first && spans[i].first < end && spans[i].second > start }
        val first = inWord.indexOf(true)
        val last = inWord.lastIndexOf(true)
        return parts.mapIndexed { i, p -> inWord[i] || (p.kind == "extra" && first >= 0 && i > first && i < last) }
    }

    private fun diffMark(kind: String): SpokenAnswerResult.Mark = when (kind) {
        "ok" -> SpokenAnswerResult.Mark.RIGHT
        "sound" -> SpokenAnswerResult.Mark.DIFFERS
        "tone" -> SpokenAnswerResult.Mark.TONE
        "wrong" -> SpokenAnswerResult.Mark.WRONG
        "extra" -> SpokenAnswerResult.Mark.EXTRA
        "missing" -> SpokenAnswerResult.Mark.MISSING
        else -> SpokenAnswerResult.Mark.PLAIN
    }

    /**
     * Port of spokenTargetResult(): the take held against what he was trying to say — "Or say a sentence"'s pick
     * ([example]) unless the take is simply the word, else the card's word. See the TS file comment.
     */
    fun spokenTarget(
        cardType: String,
        word: String,
        wordPinyin: String?,
        alternatives: List<String>,
        transcript: String,
        verdict: AnswerKey.Verdict,
        example: TargetExample?,
    ): TargetResult {
        val w = JsJson.trim(word)
        val exampleHanzi = JsJson.trim(example?.hanzi ?: "")
        val saidTheWord = AnswerKey.isAccepted(verdict) && verdict != AnswerKey.Verdict.CONTAINS
        if (example == null || exampleHanzi.isEmpty() || saidTheWord || !applies(cardType, w)) {
            val r = SpokenAnswerResult.of(transcript, w, verdict)
            val len = cpLen(w)
            return TargetResult(
                Target("word", w, JsJson.trim(wordPinyin ?: "").ifEmpty { null }, if (len > 0) 0 else -1, if (len > 0) len else -1, null),
                r.state, r.accepted, r.chip, r.icon, r.coach, r.chars.map { TargetCell(it.char, it.mark, false) },
                showTarget = r.state == SpokenAnswerResult.State.CLOSE || r.state == SpokenAnswerResult.State.WRONG,
                use = null, instead = "",
            )
        }
        val (wordStart, wordEnd) = locateWord(exampleHanzi, listOf(w) + alternatives)
        val diff = AnswerDiff.of(transcript, exampleHanzi)
        val at = if (wordStart >= 0) wordParts(diff.parts, wordStart, wordEnd) else diff.parts.map { false }
        val state = SpokenAnswerResult.state(verdict)
        val accepted = AnswerKey.isAccepted(verdict)
        val use: String
        var instead = ""
        if (accepted) {
            use = if (InstantFeedback.matchesExample(transcript, listOf(exampleHanzi))) "matches" else "used"
        } else {
            val here = diff.parts.filterIndexed { i, p -> at[i] && p.kind != "extra" }
            val kinds = here.map { it.kind }.toSet()
            val extraInside = diff.parts.withIndex().any { (i, p) -> at[i] && p.kind == "extra" }
            if (here.isNotEmpty() && "wrong" !in kinds && "missing" !in kinds && !extraInside) {
                use = if ("tone" in kinds) "tone" else "used"
            } else {
                instead = diff.parts.filterIndexed { i, p -> at[i] && p.kind != "missing" && p.kind != "plain" }.joinToString("") { it.text }
                if (instead.isEmpty() && here.isNotEmpty()) {
                    // Nothing said at the word's place: what he said right next to it, in its stead.
                    val before = diff.parts.getOrNull(at.indexOf(true) - 1)
                    val after = diff.parts.getOrNull(at.lastIndexOf(true) + 1)
                    instead = (if (before?.kind == "extra") before.text else "") + (if (after?.kind == "extra") after.text else "")
                }
                use = if (instead.isNotEmpty()) "replaced" else "missed"
            }
        }
        val chip = when (use) {
            "matches" -> InstantFeedback.SENTENCE_TONE_EXAMPLE_CHIP
            "used" -> InstantFeedback.USED_IN_SENTENCE
            "tone" -> targetToneChip(w)
            "replaced" -> targetReplacedChip(instead, w)
            else -> targetMissedChip(w)
        }
        val chars = if (diff.empty) emptyList() else diff.parts.flatMapIndexed { i, p ->
            cps(p.text).map { TargetCell(it, diffMark(p.kind), at[i] && p.kind != "plain") }
        }
        return TargetResult(
            Target("example", exampleHanzi, JsJson.trim(example.pinyin ?: "").ifEmpty { null }, wordStart, wordEnd, example.key),
            state, accepted, chip, if (accepted) "check" else SpokenAnswerResult.icon(state), state != SpokenAnswerResult.State.MATCH,
            chars, showTarget = true, use = use, instead = instead,
        )
    }

    /** Port of spokenTargetLabel(): the whole row as one sentence for a screen reader. */
    fun spokenTargetLabel(r: TargetResult, pinyin: String = ""): String {
        val answer = if (r.showTarget) " ${if (r.target.kind == "example") EXAMPLE_LABEL else TARGET_ANSWER_LABEL}: ${r.target.hanzi}." else ""
        if (r.target.kind == "word") return SpokenAnswerResult.label(r.asSpoken(), r.target.hanzi, pinyin) + answer
        val said = r.chars.filter { it.mark != SpokenAnswerResult.Mark.MISSING }.joinToString("") { it.char }.ifEmpty { "…" }
        val py = JsJson.trim(pinyin)
        fun marked(m: SpokenAnswerResult.Mark) = r.chars.filter { it.mark == m }.joinToString("") { it.char }
        val named = if (r.accepted) "" else listOf(
            SpokenAnswerResult.Mark.WRONG to "Wrong", SpokenAnswerResult.Mark.TONE to "Tone off",
            SpokenAnswerResult.Mark.EXTRA to "Extra", SpokenAnswerResult.Mark.MISSING to "Missing",
        ).mapNotNull { (m, name) -> marked(m).takeIf { it.isNotEmpty() }?.let { " $name: $it." } }.joinToString("")
        return "You said $said${if (py.isNotEmpty()) " ($py)" else ""}. ${r.chip}.$named$answer"
    }
}
