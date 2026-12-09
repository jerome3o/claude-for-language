package dev.jeromeswannack.chineselearning.lab.core.es

import kotlinx.serialization.Serializable

/**
 * Port of shared/es/drills.ts — 动词变位's drill sets (generated from the TS: EsConjugationData) and the drill check:
 * her words against the item's sentence (the Spanish answer check), the VERB FORM deciding; another form of the
 * same verb is named. Parity-tested (parity/fixtures/es-conjugation.ts → EsConjugationParityTest).
 */
object EsDrills {
    @Serializable
    data class DrillItem(
        val id: String,
        val zh: String,
        val verb: String,
        val tense: String,
        val person: Int,
        val es: String,
        /** Other verb phrases just as right in `{v}`'s place ("estaba durmiendo" for "dormía"). */
        val alt: List<String> = emptyList(),
    ) {
        val tenseOf: EsConjugation.Tense get() = EsConjugation.Tense.of(tense) ?: EsConjugation.Tense.PRESENTE
    }

    @Serializable
    data class DrillSet(
        val id: String,
        val emoji: String,
        val title: String,
        val desc: String,
        val advanced: Boolean = false,
        /** The prompt shows the verb, not the tense (choosing the tense is the exercise). */
        val hideTense: Boolean = false,
        val items: List<DrillItem>,
    )

    /** `ES_DRILL_SETS`: the past-tense contrast first, the subjuntivo last. */
    val SETS: List<DrillSet> get() = EsConjugation.data.sets

    fun set(id: String): DrillSet? = SETS.firstOrNull { it.id == id }

    /** `esDrillForm`. */
    fun form(item: DrillItem): String = EsConjugation.form(item.verb, item.tenseOf, item.person) ?: ""

    private val LETTER = Regex("\\p{L}")

    private fun fill(item: DrillItem, formText: String): String {
        val at = item.es.indexOf("{v}")
        var f = formText
        val before = if (at >= 0) item.es.substring(0, at) else item.es
        if (at >= 0 && !LETTER.containsMatchIn(before)) f = f.take(1).uppercase() + f.drop(1)
        return item.es.replaceFirst("{v}", f)
    }

    /** `esDrillSentence`: the answer, capitalised when it starts with the form. */
    fun sentence(item: DrillItem): String = fill(item, form(item))

    enum class Verdict(val wire: String) {
        RIGHT("right"), VERB_OK("verb_ok"), NO_PRONOUN("no_pronoun"), OTHER_FORM("other_form"), WRONG("wrong"), EMPTY("empty")
    }

    data class Check(
        val verdict: Verdict,
        val ok: Boolean,
        val form: String,
        val said: String?,
        val saidAs: List<EsConjugation.FormMatch>,
        /** The reflexive pronoun she left out (NO_PRONOUN only). */
        val missing: String?,
        val sentence: EsAnswer.Check,
    )

    private fun hasRun(words: List<String>, run: List<String>): Boolean {
        if (run.isEmpty()) return false
        for (i in 0..words.size - run.size) {
            if (run.indices.all { k -> words[i + k] == run[k] }) return true
        }
        return false
    }

    /** `checkEsDrill`. */
    fun check(said: String, item: DrillItem): Check {
        val full = form(item)
        val f = EsConjugation.verbWord(full)
        var sentence = EsAnswer.check(said, sentence(item))
        if (sentence.verdict == EsAnswer.Verdict.EMPTY) return Check(Verdict.EMPTY, false, f, null, emptyList(), null, sentence)
        val hers = EsAnswer.words(said)
        val folded = hers.map { EsAnswer.fold(it) }
        val placed = sentence.words.firstOrNull { it.expected != null && it.said != null && EsAnswer.fold(it.expected) == EsAnswer.fold(f) }?.said
        val verbSaid = EsAnswer.fold(f) in folded || (placed != null && EsAnswer.wordMatch(placed, f) != null)
        fun whole(s: EsAnswer.Check) = if (s.verdict == EsAnswer.Verdict.RIGHT || s.verdict == EsAnswer.Verdict.ACCENT) Verdict.RIGHT else Verdict.VERB_OK
        if (verbSaid) {
            val formWords = EsAnswer.words(full)
            val pronoun = if (formWords.size > 1) formWords[0] else null
            if (pronoun != null && EsAnswer.fold(pronoun) !in folded) return Check(Verdict.NO_PRONOUN, false, f, f, emptyList(), pronoun, sentence)
            return Check(whole(sentence), true, f, f, emptyList(), null, sentence)
        }
        for (alt in item.alt) {
            if (hasRun(folded, EsAnswer.words(alt).map { EsAnswer.fold(it) })) {
                sentence = EsAnswer.check(said, fill(item, alt))
                return Check(whole(sentence), true, f, alt, emptyList(), null, sentence)
            }
        }
        val candidates = if (placed != null) listOf(placed) + hers else hers
        for (w in candidates) {
            val asForm = EsConjugation.identify(item.verb, w)
            if (asForm.isNotEmpty()) return Check(Verdict.OTHER_FORM, false, f, w, asForm, null, sentence)
        }
        return Check(Verdict.WRONG, false, f, placed, emptyList(), null, sentence)
    }
}
