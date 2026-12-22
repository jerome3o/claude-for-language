package dev.jeromeswannack.chineselearning.lab.core.geography

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/*
 * 🗺️ China map — the national-dots stages (docs/GEOGRAPHY.md "Stages"): port of shared/geography/stages.ts. The lists
 * are the SAME file the web reads, shared/data/geography/china-stages.json (a core classpath resource): 第一财经·新一线
 * 城市研究所's 2025 ranking — the major cities (4 一线 + 15 新一线), the 30 二线 split north / south of the Huai, and the
 * provincial capitals in neither list. Parity-tested (parity/fixtures/geography.ts → GeographyParityTest).
 */

@Serializable
data class GeoStagePlace(val id: String, val tier: String, val rank: Int? = null)

@Serializable
data class GeoNationalStage(val id: String, val hanzi: String, val title: String, val noun: String, val places: List<GeoStagePlace>)

@Serializable
data class GeoStagesData(val version: Int, val source: String, val year: Int, val stages: List<GeoNationalStage>)

/** A stage's dot: a city's point, or a municipality's centre. */
@Serializable
data class GeoDot(val id: String, val x: Double, val y: Double)

object GeographyStages {
    private val json = Json { ignoreUnknownKeys = true }

    /** Port of GEO_STAGES: the bundled lists, read once. */
    val data: GeoStagesData by lazy {
        val text = GeographyStages::class.java.getResourceAsStream("/geography/china-stages.json")!!
            .bufferedReader(Charsets.UTF_8).use { it.readText() }
        json.decodeFromString(GeoStagesData.serializer(), text)
    }

    /** Port of GEO_NATIONAL_STAGE_IDS. */
    val IDS: List<String> = listOf("major", "tier2_north", "tier2_south", "capitals")

    fun isStage(id: String?): Boolean = id != null && id in IDS

    /** Port of geoNationalStage(). */
    fun stage(id: String): GeoNationalStage? = data.stages.firstOrNull { it.id == id }

    /** Port of geoStageOfPlace(). */
    fun stageOfPlace(placeId: String): GeoNationalStage? = data.stages.firstOrNull { s -> s.places.any { it.id == placeId } }

    /** Port of geoStagePoint(): a city's point; a municipality's best-known district. */
    fun point(id: String, map: ChinaMap = ChinaMapData.map): Pair<Double, Double>? {
        for (r in map.regions) {
            if (r.id == id) {
                val c = r.cities.filter { !it.bonus }.minByOrNull { it.rank }
                return if (c != null) c.x to c.y else r.label[0] to r.label[1]
            }
            val c = r.cities.firstOrNull { it.id == id }
            if (c != null) return c.x to c.y
        }
        return null
    }

    /** Port of geoStageDots(). */
    fun dots(stageId: String, map: ChinaMap = ChinaMapData.map): List<GeoDot> {
        val s = stage(stageId) ?: return emptyList()
        return s.places.mapNotNull { p -> point(p.id, map)?.let { GeoDot(p.id, it.first, it.second) } }
    }

    /** Port of geoStageFrame(): the dots' box, padded; at least 24% of the map wide. */
    fun frame(stageId: String, map: ChinaMap = ChinaMapData.map): List<Double> {
        val dots = dots(stageId, map)
        if (dots.isEmpty()) return listOf(0.0, 0.0, map.width, map.height)
        var x0 = dots.minOf { it.x }
        var y0 = dots.minOf { it.y }
        var x1 = dots.maxOf { it.x }
        var y1 = dots.maxOf { it.y }
        val pad = maxOf(x1 - x0, y1 - y0) * 0.08 + 24
        x0 = maxOf(0.0, x0 - pad); y0 = maxOf(0.0, y0 - pad)
        x1 = minOf(map.width, x1 + pad); y1 = minOf(map.height, y1 + pad)
        val minW = map.width * 0.24
        if (x1 - x0 < minW) {
            val cx = (x0 + x1) / 2
            x0 = maxOf(0.0, cx - minW / 2); x1 = minOf(map.width, cx + minW / 2)
        }
        return listOf(round1(x0), round1(y0), round1(x1), round1(y1))
    }

    /** JS Math.round(n * 10) / 10. */
    private fun round1(n: Double): Double = Math.floor(n * 10 + 0.5) / 10
}
