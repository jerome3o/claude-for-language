package dev.jeromeswannack.chineselearning.lab.core.es

import kotlinx.serialization.Serializable

/**
 * Port of shared/es/drills.ts — 动词变位's drill sets (generated from the TS: EsConjugationData) and the drill check:
 * her words against the item's sentence (the Spanish answer check), the VERB FORM deciding; another form of the
 * same verb is named. Parity-tested (parity/fixtures/es-conjugation.ts → EsConjugationParityTest).
 */
object EsDrills {
    @Serializable
    data class DrillItem(val id: String, val zh: String, val verb: String, val tense: String, val person: Int, val es: String) {
        val tenseOf: EsConjugation.Tense get() = EsConjugation.Tense.of(tense) ?: EsConjugation.Tense.PRESENTE
    }

    @Serializable
    data class DrillSet(val id: String, val emoji: String, val title: String, val desc: String, val advanced: Boolean = false, val items: List<DrillItem>)

    /** `ES_DRILL_SETS`: the past-tense contrast first, the subjuntivo last. */
    val SETS: List<DrillSet> get() = EsConjugation.data.sets

    fun set(id: String): DrillSet? = SETS.firstOrNull { it.id == id }

    /** `esDrillForm`. */
    fun form(item: DrillItem): String = EsConjugation.form(item.verb, item.tenseOf, item.person) ?: ""

    private val LETTER = Regex("\\p{L}")

    /** `esDrillSentence`: the answer, capitalised when it starts with the form. */
    fun sentence(item: DrillItem): String {
        val at = item.es.indexOf("{v}")
        var f = form(item)
        val before = if (at >= 0) item.es.substring(0, at) else item.es
        if (at >= 0 && !LETTER.containsMatchIn(before)) f = f.take(1).uppercase() + f.drop(1)
        return item.es.replaceFirst("{v}", f)
    }

    enum class Verdict(val wire: String) { RIGHT("right"), VERB_OK("verb_ok"), OTHER_FORM("other_form"), WRONG("wrong"), EMPTY("empty") }

    data class Check(
        val verdict: Verdict,
        val ok: Boolean,
        val form: String,
        val said: String?,
        val saidAs: List<EsConjugation.FormMatch>,
        val sentence: EsAnswer.Check,
    )

    /** `checkEsDrill`. */
    fun check(said: String, item: DrillItem): Check {
        val sentence = EsAnswer.check(said, sentence(item))
        val f = EsConjugation.verbWord(form(item))
        if (sentence.verdict == EsAnswer.Verdict.EMPTY) return Check(Verdict.EMPTY, false, f, null, emptyList(), sentence)
        val hers = EsAnswer.words(said)
        if (hers.any { EsAnswer.wordMatch(it, f) != null }) {
            val v = if (sentence.verdict == EsAnswer.Verdict.RIGHT || sentence.verdict == EsAnswer.Verdict.ACCENT) Verdict.RIGHT else Verdict.VERB_OK
            return Check(v, true, f, f, emptyList(), sentence)
        }
        val placed = sentence.words.firstOrNull { it.expected != null && it.said != null && EsAnswer.wordMatch(it.expected, f) != null }?.said
        val candidates = if (placed != null) listOf(placed) + hers else hers
        for (w in candidates) {
            val asForm = EsConjugation.identify(item.verb, w)
            if (asForm.isNotEmpty()) return Check(Verdict.OTHER_FORM, false, f, w, asForm, sentence)
        }
        return Check(Verdict.WRONG, false, f, placed, emptyList(), sentence)
    }
}
