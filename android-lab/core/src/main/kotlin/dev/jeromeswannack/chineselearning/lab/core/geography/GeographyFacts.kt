package dev.jeromeswannack.chineselearning.lab.core.geography

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/*
 * 🗺️ China map — Round 3, the basics (docs/GEOGRAPHY.md "Round 3"): port of shared/geography/facts.ts — the facts
 * (the SAME shared/data/geography/china-facts.json, a core resource), the check's shape and summary, progress and the
 * merge rule. Parity-tested (parity/fixtures/geography.ts `facts` → GeographyParityTest). The check itself runs on the
 * server (POST /api/geography/fact-check).
 */

@Serializable
data class GeoFact(val id: String, val topic: String, val zh: String, val pinyin: String, val en: String)

@Serializable
private data class FactsFile(val version: Int, val facts: Map<String, List<GeoFact>>, val cities: Map<String, List<GeoFact>> = emptyMap())

/** Port of GeoClaim. */
@Serializable
data class GeoClaim(
    val claim: String,
    val quote: String = "",
    val verdict: String,
    val correction: String? = null,
    val fact_id: String? = null,
)

@Serializable
data class GeoFactCheck(val claims: List<GeoClaim>)

@Serializable
data class GeoFactCheckSummary(val claims: Int, val accurate: Int, val inaccurate: Int, val unsure: Int, val facts: List<String>)

/** Port of GeoFactsResult — the wire shape (POST /api/me/geography/results; GET's `facts`). */
@Serializable
data class GeoFactsResult(
    val id: String,
    val kind: String,
    val scope: String,
    val study_day: String,
    val started_at: Long,
    val finished_at: Long,
    val facts: List<String>,
    val claims: Int = 0,
    val accurate: Int = 0,
    val inaccurate: Int = 0,
    val via: String = "solo",
    val client: String = "lab",
)

@Serializable
data class GeoFactsProgress(
    val total: Int,
    val said: List<String>,
    val recalled: List<String>,
    val goodDays: List<String>,
    val mastered: Boolean,
    val recallRounds: Int,
)

object GeographyFacts {
    const val RECALL_TARGET = 3
    const val MASTERY_DAYS = 3

    val TOPIC_LABEL = mapOf(
        "capital" to "Capital", "abbr" to "简称", "language" to "Language", "people" to "People", "economy" to "Economy",
        "history" to "History", "food" to "Food", "geography" to "Geography", "culture" to "Culture",
    )

    private val json = Json { ignoreUnknownKeys = true }

    private val file: FactsFile by lazy {
        val text = GeographyFacts::class.java.getResourceAsStream("/geography/china-facts.json")!!
            .bufferedReader(Charsets.UTF_8).use { it.readText() }
        json.decodeFromString(FactsFile.serializer(), text)
    }

    /** Port of GEO_FACTS: the bundled facts, read once. */
    val facts: Map<String, List<GeoFact>> get() = file.facts

    /** Port of GEO_CITY_FACTS: the big cities' own facts, for their place cards. */
    val cities: Map<String, List<GeoFact>> get() = file.cities

    /** Port of geoFactsOf(). */
    fun of(region: String): List<GeoFact> = facts[region].orEmpty()

    /** Port of geoFactRegions(). */
    fun regions(map: ChinaMap = ChinaMapData.map): List<GeoRegion> = map.regions.sortedBy { it.fame }.filter { of(it.id).isNotEmpty() }

    /** Port of isFactSaidRight(). */
    fun isSaidRight(outcome: String): Boolean = outcome == "match" || outcome == "sound" || outcome == "contains"

    /** Port of geoFactCheckSummary(). */
    fun summary(checks: List<GeoFactCheck>): GeoFactCheckSummary {
        val all = checks.flatMap { it.claims }
        val ids = mutableListOf<String>()
        for (c in all) c.fact_id?.let { if (it !in ids) ids += it }
        return GeoFactCheckSummary(
            all.size, all.count { it.verdict == "accurate" }, all.count { it.verdict == "inaccurate" }, all.count { it.verdict == "unsure" }, ids,
        )
    }

    /** Port of isGoodRecall(). */
    fun isGoodRecall(r: GeoFactsResult): Boolean = r.kind == "facts_recall" && r.accurate >= RECALL_TARGET

    /** Port of geoFactsProgress(). */
    fun progress(results: List<GeoFactsResult>, region: String): GeoFactsProgress {
        val list = of(region)
        val mine = results.filter { it.scope == region }
        val said = mine.filter { it.kind == "facts_learn" }.flatMap { it.facts }.toSet()
        val recalled = mine.filter { it.kind == "facts_recall" }.flatMap { it.facts }.toSet()
        val goodDays = mine.filter(::isGoodRecall).map { it.study_day }.toSortedSet().toList()
        return GeoFactsProgress(
            total = list.size,
            said = list.filter { it.id in said }.map { it.id },
            recalled = list.filter { it.id in recalled }.map { it.id },
            goodDays = goodDays,
            mastered = goodDays.size >= MASTERY_DAYS,
            recallRounds = mine.count { it.kind == "facts_recall" },
        )
    }

    /** Port of mergeGeoFactsResults(): a later version of the same id replaces the earlier; newest first. */
    fun merge(vararg lists: List<GeoFactsResult>): List<GeoFactsResult> {
        val byId = LinkedHashMap<String, GeoFactsResult>()
        for (list in lists) for (r in list) {
            val had = byId[r.id]
            if (had == null || r.finished_at > had.finished_at || (r.finished_at == had.finished_at && r.facts.size > had.facts.size)) byId[r.id] = r
        }
        return byId.values.sortedWith(compareByDescending<GeoFactsResult> { it.finished_at }.thenBy { it.id })
    }
}
