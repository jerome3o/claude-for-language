package dev.jeromeswannack.chineselearning.lab.core.geography

/** Port of shared/geography/clips.ts: every word and sentence the China map says, in the order to fetch them (docs/GEOGRAPHY.md "Audio"). */
object GeographyClips {
    private fun ofRegion(id: String): List<String> {
        val r = ChinaMapData.map.regions.firstOrNull { it.id == id } ?: return emptyList()
        return listOf(r.hanzi) + GeographyFacts.of(id).map { it.zh } + r.cities.map { it.hanzi } +
            r.cities.flatMap { c -> GeographyFacts.cities[c.id].orEmpty().map { it.zh } }
    }

    /** Port of geoClipTexts(). */
    fun texts(region: String? = null): List<String> {
        val regions = ChinaMapData.map.regions
        return (
            (region?.let(::ofRegion).orEmpty()) + regions.map { it.hanzi } +
                regions.flatMap { r -> GeographyFacts.of(r.id).map { it.zh } } + regions.flatMap { ofRegion(it.id) }
            ).distinct()
    }
}
