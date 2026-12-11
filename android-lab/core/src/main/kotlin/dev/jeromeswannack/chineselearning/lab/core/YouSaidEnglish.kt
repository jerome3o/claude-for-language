package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson

/**
 * "You said" in English — port of shared/study/youSaidEnglish.ts (docs/STUDY_SESSION.md "You said in English"),
 * parity-tested by parity/fixtures/you-said-english.ts → YouSaidEnglishParityTest. Jerome (Dec 2026): after a spoken
 * sentence, tap to see the English of what he actually said — "so I know I got across the meaning I thought I was
 * getting across". The EN chip shows on a SENTENCE take; the translation is asked for as soon as the take shows.
 */
object YouSaidEnglish {
    const val LABEL = "EN"
    const val SHOW = "Show what you said in English"
    const val HIDE = "Hide the English"
    const val LOADING = "Translating…"
    const val OFFLINE = "Translation needs a connection"
    const val FAILED = "Couldn’t translate — tap to try again"
    const val ALSO = "Could also mean"

    /** Port of YOU_SAID_EN_MIN_HAN. */
    const val MIN_HAN = 3
    /** Port of YOU_SAID_EN_MAX_CHARS (code points). */
    const val MAX_CHARS = 200
    /** Port of YOU_SAID_EN_PREF_KEY. */
    const val PREF_KEY = "you_said_english"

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

    /** Port of youSaidIsSentence(): the take is more than the card's word (the EN chip shows only then). */
    fun isSentence(said: String, word: String?): Boolean =
        hanCount(said) >= maxOf(hanCount(word ?: "") + InstantFeedback.SENTENCE_ATTEMPT_EXTRA_CHARS, MIN_HAN)

    /** Port of youSaidEnglishText(): trimmed, one space per run, at most [MAX_CHARS] code points. */
    fun text(said: String): String {
        val t = JsJson.trim(JsJson.replaceSpaceRuns(said, " "))
        val n = t.codePointCount(0, t.length)
        return if (n > MAX_CHARS) JsJson.trim(t.substring(0, t.offsetByCodePoints(0, MAX_CHARS))) else t
    }

    data class Reply(val translation: String, val alternative: String?)

    private val TRAILING_STOP = Regex("[.。!！?？]+\\z")

    private fun sameMeaning(a: String, b: String): Boolean {
        fun k(s: String) = JsJson.trim(TRAILING_STOP.replace(JsJson.replaceSpaceRuns(s.lowercase(), " "), ""))
        return k(a) == k(b)
    }

    /** Port of parseYouSaidEnglish(): the reply → the line (null = unusable); an alternative equal to it is dropped. */
    fun parse(translation: String?, alternative: String?): Reply? {
        val t = JsJson.trim(JsJson.replaceSpaceRuns(translation ?: "", " "))
        if (t.isEmpty()) return null
        val alt = JsJson.trim(JsJson.replaceSpaceRuns(alternative ?: "", " "))
        return Reply(t, if (alt.isNotEmpty() && !sameMeaning(alt, t)) alt else null)
    }

    /** Port of youSaidEnglishAlso(). */
    fun also(alternative: String): String = "$ALSO: $alternative"
}
