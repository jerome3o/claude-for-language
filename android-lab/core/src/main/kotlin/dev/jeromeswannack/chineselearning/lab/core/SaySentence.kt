package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson

/**
 * Port of shared/study/saySentence.ts — 🎤 Say it in a sentence on the listening card's ANSWER side (audio → 汉字;
 * docs/STUDY_SESSION.md "Say it in a sentence (the listening card)"). Parity-tested by
 * android-lab/parity/fixtures/say-sentence.ts → SaySentenceParityTest.
 *
 * - [applies]: the listening card of a WORD (answer side only — the question's characters stay his to pick).
 * - [take]: sentence (the word inside + ≥ 2 more Chinese characters) | word (the word itself, or barely more — its
 *   pronunciation checked against the card, right or not) | no_word (a longer take without it).
 * - [outcome]: clean | flagged | unsure (the read's route — a ROUTER, never a grade; an example said = clean) |
 *   word_right | word_close | word_wrong | no_word | failed; null while the read is on its way. Analytics
 *   `study.sentence_practice`.
 * - Practice only: never a review event, never a rating, never study time.
 * - [practisedNaturally]: a clean sentence on this card this session — what a later "lock Easy" would ask (not built).
 */
object SaySentence {
    const val CARD_TYPE = "audio_to_hanzi"
    const val LABEL = "Say it — the word or a sentence"
    const val AGAIN = "Say it again"
    const val STOP = "Stop"
    const val CHECKING = "Checking…"
    const val OFFLINE = "Needs a connection"
    const val EMPTY = "Didn’t catch anything — tap to try again."
    const val NOTE = "Practice — the card isn’t rated."
    fun listening(word: String) = "Listening… say ${JsJson.trim(word)}, or a sentence with it"
    fun noWord(word: String) = "Doesn’t use ${JsJson.trim(word)} yet"

    const val SENTENCE = "sentence"
    const val WORD = "word"
    const val NO_WORD = "no_word"

    val OUTCOMES = listOf("clean", "flagged", "unsure", "word_right", "word_close", "word_wrong", "no_word", "failed")

    /** Port of saySentenceApplies(). */
    fun applies(cardType: String, hanzi: String): Boolean = cardType == CARD_TYPE && Known.noteKind(hanzi) == NoteKind.Word

    data class Take(val kind: String, val verdict: AnswerKey.Verdict)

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

    /** Port of saySentenceTake(). */
    fun take(word: String, alternatives: List<String>, pinyin: String?, transcript: String): Take {
        val verdict = AnswerKey.checkSpoken(transcript, word, alternatives, pinyin ?: "")
        if (JsJson.trim(transcript).isEmpty()) return Take(NO_WORD, verdict)
        val extra = hanCount(transcript) - hanCount(word)
        if (verdict == AnswerKey.Verdict.CONTAINS && extra >= InstantFeedback.SENTENCE_ATTEMPT_EXTRA_CHARS) return Take(SENTENCE, verdict)
        // The word itself (or barely more): said right or not, its pronunciation is checked against the card.
        if (AnswerKey.isAccepted(verdict) || extra < InstantFeedback.SENTENCE_ATTEMPT_EXTRA_CHARS) return Take(WORD, verdict)
        return Take(NO_WORD, verdict)
    }

    /** Port of saySentenceHint(): the quiet line for a take that is neither the word nor a sentence with it. */
    fun hint(kind: String, word: String): String? = if (kind == NO_WORD) noWord(word) else null

    /** Where the read stands: idle / loading / done (route or null) / none. */
    sealed interface Read {
        data object Idle : Read
        data object Loading : Read
        data class Done(val route: String?) : Read
        data object None : Read
    }

    /** Port of saySentenceOutcome(). */
    fun outcome(kind: String, verdict: AnswerKey.Verdict, exampleMatch: Boolean, read: Read): String? {
        if (kind == NO_WORD) return "no_word"
        if (kind == WORD) return when {
            AnswerKey.isAccepted(verdict) -> "word_right"
            verdict == AnswerKey.Verdict.CLOSE -> "word_close"
            else -> "word_wrong"
        }
        if (exampleMatch) return "clean"
        return when (read) {
            Read.Idle, Read.Loading -> null
            Read.None -> "failed"
            is Read.Done -> read.route ?: "failed"
        }
    }

    data class Try(val cardId: String, val outcome: String)

    /** Port of practisedNaturally(). */
    fun practisedNaturally(tries: List<Try>, cardId: String): Boolean = tries.any { it.cardId == cardId && it.outcome == "clean" }

    /** Port of saySentenceAttempts(). */
    fun attempts(tries: List<Try>, cardId: String): Int = tries.count { it.cardId == cardId }
}
