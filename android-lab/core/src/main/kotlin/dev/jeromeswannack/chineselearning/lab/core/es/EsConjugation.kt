package dev.jeromeswannack.chineselearning.lab.core.es

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Port of shared/es/conjugation.ts — 动词变位's conjugation engine: the six persons (vosotros included) of the
 * presente, the pretérito indefinido, the pretérito imperfecto and the presente de subjuntivo, for regular verbs and
 * the irregular / stem-changing / spelling-changing ones of [verbs] (generated from the TS: EsConjugationData). A
 * verb outside the table is regular. Parity-tested (parity/fixtures/es-conjugation.ts → EsConjugationParityTest):
 * change both together.
 */
object EsConjugation {
    enum class Tense(val wire: String, val zh: String, val es: String) {
        PRESENTE("presente", "现在时", "presente"),
        INDEFINIDO("indefinido", "简单过去时", "pretérito indefinido"),
        IMPERFECTO("imperfecto", "过去未完成时", "pretérito imperfecto"),
        SUBJUNTIVO("subjuntivo", "虚拟式现在时", "presente de subjuntivo");

        companion object {
            fun of(wire: String): Tense? = entries.firstOrNull { it.wire == wire }
        }
    }

    /** `ES_PERSONS` / `ES_PERSONS_ZH` (person 0–5). */
    val PERSONS: List<String> = listOf("yo", "tú", "él / ella / usted", "nosotros", "vosotros", "ellos / ellas / ustedes")
    val PERSONS_ZH: List<String> = listOf("我", "你", "他 / 她 / 您", "我们", "你们", "他们 / 她们 / 您们")

    /** `EsVerbSpec`. */
    @Serializable
    data class VerbSpec(
        val zh: String,
        val stem: String? = null,
        val yo: String? = null,
        val strong: String? = null,
        val presente: List<String>? = null,
        val indefinido: List<String>? = null,
        val imperfecto: List<String>? = null,
        val subjuntivo: List<String>? = null,
    ) {
        fun own(t: Tense): List<String>? = when (t) {
            Tense.PRESENTE -> presente
            Tense.INDEFINIDO -> indefinido
            Tense.IMPERFECTO -> imperfecto
            Tense.SUBJUNTIVO -> subjuntivo
        }
    }

    @Serializable
    internal data class Data(val verbs: Map<String, VerbSpec>, val sets: List<EsDrills.DrillSet>)

    internal val data: Data by lazy { Json { ignoreUnknownKeys = true }.decodeFromString(Data.serializer(), EsConjugationData.JSON) }

    /** `ES_VERBS`. */
    val verbs: Map<String, VerbSpec> get() = data.verbs

    private enum class Cls { AR, ER, IR }

    private val ENDINGS: Map<Tense, Map<Cls, List<String>>> = mapOf(
        Tense.PRESENTE to mapOf(
            Cls.AR to listOf("o", "as", "a", "amos", "áis", "an"),
            Cls.ER to listOf("o", "es", "e", "emos", "éis", "en"),
            Cls.IR to listOf("o", "es", "e", "imos", "ís", "en"),
        ),
        Tense.INDEFINIDO to mapOf(
            Cls.AR to listOf("é", "aste", "ó", "amos", "asteis", "aron"),
            Cls.ER to listOf("í", "iste", "ió", "imos", "isteis", "ieron"),
            Cls.IR to listOf("í", "iste", "ió", "imos", "isteis", "ieron"),
        ),
        Tense.IMPERFECTO to mapOf(
            Cls.AR to listOf("aba", "abas", "aba", "ábamos", "abais", "aban"),
            Cls.ER to listOf("ía", "ías", "ía", "íamos", "íais", "ían"),
            Cls.IR to listOf("ía", "ías", "ía", "íamos", "íais", "ían"),
        ),
        Tense.SUBJUNTIVO to mapOf(
            Cls.AR to listOf("e", "es", "e", "emos", "éis", "en"),
            Cls.ER to listOf("a", "as", "a", "amos", "áis", "an"),
            Cls.IR to listOf("a", "as", "a", "amos", "áis", "an"),
        ),
    )
    private val STRONG_ENDINGS = listOf("e", "iste", "o", "imos", "isteis", "ieron")
    private val BOOT = listOf(true, true, true, false, false, true)
    private val REFLEXIVE = listOf("me", "te", "se", "nos", "os", "se")
    private const val VOWELS = "aeiouáéíóú"
    private val PLAIN = mapOf('á' to 'a', 'é' to 'e', 'í' to 'i', 'ó' to 'o', 'ú' to 'u')
    private val LETTERS = Regex("^[a-zñáéíóúü]+$")
    private val REFLEXIVE_END = Regex("(ar|er|ir|ír)se$")

    private data class Parsed(val base: String, val reflexive: Boolean, val cls: Cls, val stem: String)

    private fun parse(infinitive: String): Parsed? {
        val inf = infinitive.trim().lowercase()
        if (!LETTERS.matches(inf)) return null
        val reflexive = inf.length >= 4 && inf.endsWith("se") && REFLEXIVE_END.containsMatchIn(inf)
        val base = if (reflexive) inf.dropLast(2) else inf
        val cls = when (base.takeLast(2)) {
            "ar" -> Cls.AR
            "er" -> Cls.ER
            "ir", "ír" -> Cls.IR
            else -> return null
        }
        if (base.length < 3 && base != "ir") return null
        return Parsed(base, reflexive, cls, base.dropLast(2))
    }

    private fun strongStem(stem: String, change: String): String {
        if (change == "ue") {
            val o = stem.lastIndexOf('o')
            if (o >= 0) return stem.substring(0, o) + "ue" + stem.substring(o + 1)
            val u = stem.lastIndexOf('u')
            return if (u >= 0) stem.substring(0, u) + "ue" + stem.substring(u + 1) else stem
        }
        val e = stem.lastIndexOf('e')
        return if (e >= 0) stem.substring(0, e) + change + stem.substring(e + 1) else stem
    }

    private fun weakStem(stem: String, change: String): String {
        val v = if (change == "ue") 'o' else 'e'
        val at = stem.lastIndexOf(v)
        return if (at >= 0) stem.substring(0, at) + (if (v == 'o') "u" else "i") + stem.substring(at + 1) else stem
    }

    private fun isUir(p: Parsed) = p.cls == Cls.IR && p.base.endsWith("uir") && !p.base.endsWith("guir") && !p.base.endsWith("quir")

    private fun join(p: Parsed, stem: String, ending: String, tense: Tense): String {
        val first = PLAIN[ending[0]] ?: ending[0]
        var s = stem
        var e = ending
        if (p.cls == Cls.AR) {
            if (first == 'e') {
                if (s.endsWith("c")) s = s.dropLast(1) + "qu"
                else if (s.endsWith("g")) s = s.dropLast(1) + "gu"
                else if (s.endsWith("z")) s = s.dropLast(1) + "c"
            }
            return s + e
        }
        if (first == 'a' || first == 'o') {
            if (s.endsWith("gu") && p.base.endsWith("guir")) s = s.dropLast(1)
            else if (s.endsWith("g")) s = s.dropLast(1) + "j"
            else if (s.endsWith("c") && (p.base.endsWith("cer") || p.base.endsWith("cir"))) {
                val before = if (s.length >= 2) s[s.length - 2] else ' '
                s = s.dropLast(1) + (if (before in VOWELS) "zc" else "z")
            }
        }
        if (isUir(p) && (first == 'a' || first == 'o' || first == 'e')) s += "y"
        if (tense == Tense.INDEFINIDO && s.isNotEmpty()) {
            val last = s.last()
            val vowelStem = last in VOWELS && !s.endsWith("gu") && !s.endsWith("qu")
            if (vowelStem) {
                if (e == "ió") e = "yó"
                else if (e == "ieron") e = "yeron"
                else if (last != 'u' && (e == "iste" || e == "imos" || e == "isteis")) e = "í" + e.substring(1)
            }
        }
        return s + e
    }

    private fun forms(p: Parsed, spec: VerbSpec, tense: Tense): List<String> {
        spec.own(tense)?.let { return it.toList() }
        val endings = ENDINGS.getValue(tense).getValue(p.cls)
        val change = spec.stem
        return when (tense) {
            Tense.PRESENTE -> {
                val out = endings.mapIndexed { i, e -> join(p, if (BOOT[i] && change != null) strongStem(p.stem, change) else p.stem, e, tense) }.toMutableList()
                spec.yo?.let { out[0] = it }
                out
            }
            Tense.INDEFINIDO -> {
                val s = spec.strong
                if (s != null) {
                    val out = STRONG_ENDINGS.mapIndexed { i, e -> s + (if (i == 5 && s.endsWith("j")) "eron" else e) }.toMutableList()
                    if (s.endsWith("c")) out[2] = s.dropLast(1) + "zo"
                    out
                } else {
                    endings.mapIndexed { i, e ->
                        join(p, if (change != null && p.cls == Cls.IR && (i == 2 || i == 5)) weakStem(p.stem, change) else p.stem, e, tense)
                    }
                }
            }
            Tense.IMPERFECTO -> endings.map { join(p, p.stem, it, tense) }
            Tense.SUBJUNTIVO -> {
                val yo = spec.yo ?: spec.presente?.getOrNull(0)
                if (yo != null && yo.endsWith("o")) {
                    endings.map { yo.dropLast(1) + it }
                } else {
                    endings.mapIndexed { i, e ->
                        val stem = when {
                            change != null && BOOT[i] -> strongStem(p.stem, change)
                            change != null && p.cls == Cls.IR -> weakStem(p.stem, change)
                            else -> p.stem
                        }
                        join(p, stem, e, tense)
                    }
                }
            }
        }
    }

    /** `esVerbSpec`: the table's spec, else regular; null when not an infinitive. */
    fun spec(infinitive: String): VerbSpec? {
        val inf = infinitive.trim().lowercase()
        if (parse(inf) == null) return null
        return verbs[inf] ?: VerbSpec(zh = "")
    }

    /** `esConjugate`: the six forms (a reflexive's with its pronoun); null when not an infinitive. */
    fun conjugate(infinitive: String, tense: Tense): List<String>? {
        val inf = infinitive.trim().lowercase()
        val p = parse(inf) ?: return null
        val spec = verbs[inf] ?: verbs[p.base] ?: VerbSpec(zh = "")
        val out = forms(p, spec, tense)
        return if (p.reflexive) out.mapIndexed { i, f -> "${REFLEXIVE[i]} $f" } else out
    }

    /** `esConjugateForm`. */
    fun form(infinitive: String, tense: Tense, person: Int): String? = conjugate(infinitive, tense)?.getOrNull(person)

    /** `esVerbWord`: a form's verb word ("me levanté" → "levanté"). */
    fun verbWord(form: String): String = EsAnswer.words(form).lastOrNull() ?: ""

    data class FormMatch(val tense: Tense, val person: Int)

    /** `esIdentifyForm`: which tense / person of [infinitive] [word] is (tense then person order); every accent counts. */
    fun identify(infinitive: String, word: String): List<FormMatch> {
        val out = ArrayList<FormMatch>()
        if (word.isBlank()) return out
        for (tense in Tense.entries) {
            val all = conjugate(infinitive, tense) ?: return out
            all.forEachIndexed { i, f -> if (EsAnswer.fold(word) == EsAnswer.fold(verbWord(f))) out += FormMatch(tense, i) }
        }
        return out
    }
}
