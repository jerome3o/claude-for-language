package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import kotlinx.serialization.Serializable

/**
 * Port of shared/instant-feedback/instant.ts (docs/INSTANT_FEEDBACK.md): Jev's instant read of what he said — the
 * signals, the ROUTE (clean / flagged / unsure) and its flags, the line a surface shows, the fix's problem line, and the
 * read card's "used the word in a sentence" rule + tip. A router, never a grade. Parity-tested
 * (parity/fixtures/instant-feedback.ts → InstantFeedbackParityTest).
 */
object InstantFeedback {
    /** Port of InstantSignals (1 = worst, 4 = best on the scales). */
    @Serializable
    data class Signals(
        val meaning: String,
        val p_meaning_yes: Double,
        val understandable: Int,
        val natural: Int,
        val errors: String,
        val p_better: Double,
        /** sentence_making only: the worst per-target-word answer — correct | misused | missing (null elsewhere). */
        val target: String? = null,
    )

    /** Port of InstantResult. */
    @Serializable
    data class Result(val route: String, val flags: List<String>, val signals: Signals)

    data class Chip(val id: String, val label: String, val tone: String)

    /**
     * Port of InstantView. coach = "link" | null (the small "Open in Coach ›" link inside the expanded better version).
     * [better] = make the better version AUTOMATICALLY (no tap; Dec 2026). [quiet] = nothing to say (a clean read, or an
     * unsure one that is fully clear with no error): the surface shows nothing (docs/INSTANT_FEEDBACK.md "Quiet when clear").
     */
    data class View(val quiet: Boolean, val chips: List<Chip>, val better: Boolean, val coach: String?, val final: Boolean, val label: String)

    const val CLEAN_MAX_P_BETTER = 0.2
    const val BETTER_FLAG_P = 0.5
    const val MAX_CHIPS = 2
    const val SENTENCE_ATTEMPT_EXTRA_CHARS = 2

    val CHIP_LABEL: Map<String, String> = linkedMapOf(
        "natural" to "Natural",
        "clear" to "Clear",
        "mostly_clear" to "Mostly clear",
        "meaning_off" to "Doesn’t quite make sense",
        "word_missing" to "A target word is missing",
        "hard_to_follow" to "Hard to follow",
        "something_off" to "Something’s off",
        "word_misused" to "Check the target word",
        "more_natural" to "Could be more natural",
    )
    const val CHECKING_SUFFIX = " · checking…"
    /** Port of INSTANT_COACH_LABEL: a small text link, never a big button (Dec 2026). */
    const val COACH_LABEL = "Open in Coach ›"
    /** Port of INSTANT_BETTER_LABEL: the expanded better version's label. */
    const val BETTER_LABEL = "A better way to say it"
    /** Port of INSTANT_BETTER_READY_GLYPH: the first chip's glyph once the better version is ready. */
    const val BETTER_READY_GLYPH = "✨"
    const val USED_IN_SENTENCE = "Used in a sentence"

    /** Port of instantFlags(): most important first. */
    fun flags(s: Signals): List<String> {
        val out = mutableListOf<String>()
        if (s.meaning == "no") out += "meaning_off"
        if (s.target == "missing") out += "word_missing"
        if (s.understandable <= 2) out += "hard_to_follow"
        if (s.errors == "serious") out += "something_off"
        if (s.target == "misused") out += "word_misused"
        if (s.p_better >= BETTER_FLAG_P || s.natural <= 2) out += "more_natural"
        return out
    }

    /** Port of instantRoute(). */
    fun route(s: Signals): Result {
        val f = flags(s)
        val route = when {
            f.isNotEmpty() -> "flagged"
            s.meaning == "yes" && s.p_better < CLEAN_MAX_P_BETTER -> "clean"
            else -> "unsure"
        }
        return Result(route, f, s)
    }

    /** Port of parseInstantResult(): a received result checked field by field, the route re-derived (null = not one). */
    fun parse(signals: Signals?): Result? {
        val s = signals ?: return null
        if (s.meaning !in setOf("yes", "partly", "no") || s.errors !in setOf("none", "minor", "serious")) return null
        if (s.understandable !in 1..4 || s.natural !in 1..4) return null
        if (!s.p_meaning_yes.isFinite() || !s.p_better.isFinite()) return null
        val target = s.target?.takeIf { it in setOf("correct", "misused", "missing") }
        return route(s.copy(p_meaning_yes = s.p_meaning_yes.coerceIn(0.0, 1.0), p_better = s.p_better.coerceIn(0.0, 1.0), target = target))
    }

    /** Port of isQuietInstant(): clean, or unsure with meaning yes + understandable 4 + errors none. */
    fun isQuiet(result: Result?): Boolean {
        if (result == null || result.route == "flagged") return false
        if (result.route == "clean") return true
        val s = result.signals
        return s.meaning == "yes" && s.understandable == 4 && s.errors == "none"
    }

    /** Port of instantView(). */
    fun view(result: Result?, claudeChecking: Boolean = false, allowFinal: Boolean = false): View? {
        if (result == null) return null
        val suffix = if (claudeChecking) CHECKING_SUFFIX else ""
        fun chip(id: String, tone: String, withSuffix: Boolean = false) = Chip(id, CHIP_LABEL.getValue(id) + if (withSuffix) suffix else "", tone)
        val chips: List<Chip>
        val better: Boolean
        val coach: String?
        val quiet = isQuiet(result)
        when {
            result.route == "flagged" -> {
                chips = result.flags.take(MAX_CHIPS).map { chip(it, "flag") }
                better = !claudeChecking
                coach = if (claudeChecking) null else "link"
            }
            quiet -> {
                // Silence means it's fine: the green "You said" box alone (the card's ⋯ → Sentence coach is still there).
                chips = emptyList()
                better = false
                coach = null
            }
            else -> {
                // Unsure with something small (a minor error, understandable 3, meaning "partly").
                chips = listOf(chip("mostly_clear", "neutral", claudeChecking))
                better = !claudeChecking
                coach = if (claudeChecking) null else "link"
            }
        }
        val final = result.route == "clean" && !claudeChecking && allowFinal
        return View(quiet, chips, better, coach, final, chips.joinToString(", ") { it.label })
    }

    /**
     * Port of instantChipLead(): the glyph in front of a chip. Only the FIRST chip carries the automatic better version
     * ([better] = none | loading | ready | same | failed): "spinner" while it is made, ✨ once ready; otherwise the tone's
     * own glyph — ≈ a flag, ✓ good, "" a neutral chip.
     */
    fun chipLead(tone: String, better: String, first: Boolean): String = when {
        first && better == "loading" -> "spinner"
        first && better == "ready" -> BETTER_READY_GLYPH
        tone == "good" -> "✓"
        tone == "flag" -> "≈"
        else -> ""
    }

    // ---- The sentence's tone (port of sentenceTone & co.): the word ✓, the sentence ✓ / ≈ / ✗ ----

    /** Port of SENTENCE_WRONG_FLAGS: the flags that make the sentence ✗; every other flag is ≈. */
    val SENTENCE_WRONG_FLAGS = listOf("meaning_off", "word_missing", "hard_to_follow")

    /** Port of sentenceTone(): right | close | wrong | checking | unknown. */
    fun sentenceTone(exampleMatch: Boolean, result: Result?, reading: Boolean): String {
        if (exampleMatch) return "right"
        if (result == null) return if (reading) "checking" else "unknown"
        if (result.flags.any { it in SENTENCE_WRONG_FLAGS }) return "wrong"
        return if (isQuiet(result)) "right" else "close"
    }

    /** Port of SENTENCE_TONE_CHIP. */
    val SENTENCE_TONE_CHIP: Map<String, String> = linkedMapOf(
        "right" to "Good sentence",
        "close" to "Sentence could be better",
        "wrong" to "Sentence unclear",
        "checking" to "Checking the sentence…",
        "unknown" to "Used in a sentence",
    )
    const val SENTENCE_TONE_EXAMPLE_CHIP = "Matches the example"

    /** Port of SENTENCE_TONE_ICON: check | approx | close | checking | none. */
    val SENTENCE_TONE_ICON: Map<String, String> = linkedMapOf(
        "right" to "check", "close" to "approx", "wrong" to "close", "checking" to "checking", "unknown" to "none",
    )

    /** Port of sentenceToneChip(). */
    fun sentenceToneChip(tone: String, exampleMatch: Boolean): String =
        if (tone == "right" && exampleMatch) SENTENCE_TONE_EXAMPLE_CHIP else SENTENCE_TONE_CHIP.getValue(tone)

    /** Port of sentenceWordPill(): "✓ 方面". */
    fun sentenceWordPill(word: String): String = "✓ ${JsJson.trim(word)}"

    private fun hasHan(text: String): Boolean {
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            if (Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN) return true
            i += Character.charCount(cp)
        }
        return false
    }

    /**
     * Port of matchedExampleSentence() (shared/instant-feedback/exampleMatch.ts): the note example [transcript] says —
     * the Coach's practise rule ([CoachPractise.practise]: punctuation, numbers, homophones by sound, an optional 儿, one
     * swallowed 是 / 的 / 了), accepted and not "contains". null = none.
     */
    fun matchedExample(transcript: String, examples: List<String?>): String? {
        val said = JsJson.trim(transcript)
        if (said.isEmpty() || !hasHan(said)) return null
        for (raw in examples) {
            val example = JsJson.trim(raw ?: "")
            if (example.isEmpty() || !hasHan(example)) continue
            val v = CoachPractise.practise(said, example).verdict
            if (AnswerKey.isAccepted(v) && v != AnswerKey.Verdict.CONTAINS) return example
        }
        return null
    }

    fun matchesExample(transcript: String, examples: List<String?>): Boolean = matchedExample(transcript, examples) != null

    /** Port of instantFixProblem(). */
    fun fixProblem(result: Result?): String {
        if (result == null) return ""
        val parts = result.flags.map {
            when (it) {
                "meaning_off" -> "it does not quite make sense as a whole"
                "word_missing" -> "a target word is missing"
                "word_misused" -> "a target word is not used the way a native speaker would use it here"
                "hard_to_follow" -> "a native speaker would find it hard to follow"
                "something_off" -> "it has a grammar or word-choice error"
                else -> "a native speaker would say it more naturally"
            }
        }
        return if (parts.isEmpty()) "make it sound the way a native speaker would say it" else parts.joinToString("; ")
    }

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

    /** Port of isSentenceAttempt(): a read card's WORD said inside a sentence of his own (≥ 2 more characters). */
    fun isSentenceAttempt(cardType: String, hanzi: String, transcript: String, isMatch: Boolean?, containsExpected: Boolean?): Boolean {
        if (cardType != "hanzi_to_meaning" || isMatch == null || containsExpected == null || isMatch || !containsExpected) return false
        if (Known.noteKind(hanzi) != NoteKind.Word) return false
        return hanCount(transcript) >= hanCount(hanzi) + SENTENCE_ATTEMPT_EXTRA_CHARS
    }

    /** Port of readSentenceTask(). */
    fun readSentenceTask(hanzi: String, english: String?): String {
        val meaning = JsJson.trim(english ?: "")
        return if (meaning.isNotEmpty()) "Use ${JsJson.trim(hanzi)} ($meaning) in a sentence of your own." else "Use ${JsJson.trim(hanzi)} in a sentence of your own."
    }
}
