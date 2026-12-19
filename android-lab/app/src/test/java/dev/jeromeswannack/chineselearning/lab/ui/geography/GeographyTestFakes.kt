package dev.jeromeswannack.chineselearning.lab.ui.geography

import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography

/** A [GeographyHost] with no device: results in memory, everything it was asked recorded. */
class FakeGeographyHost(
    var stored: List<GeoRoundResult> = emptyList(),
    var remote: List<GeoRoundResult>? = null,
    var online: Boolean = true,
    var clock: () -> Long = { 1_766_000_000_000L },
    var day: String = "2026-12-19",
) : GeographyHost {
    val recorded = mutableListOf<GeoRoundResult>()
    val tracked = mutableListOf<Pair<String, Map<String, Any?>>>()
    var uploads = 0
    var rights = 0
    var dones = 0
    private var ids = 0

    override fun online() = online
    override fun now() = clock()
    override fun studyDay() = day
    override fun newId() = "round-${++ids}-test"
    override suspend fun loadResults() = stored
    override suspend fun pullResults(): List<GeoRoundResult>? = remote?.let { Geography.merge(stored, it) }
    override suspend fun record(result: GeoRoundResult) { recorded += result; stored = Geography.merge(stored, listOf(result)) }
    override fun uploadResults() { uploads++ }
    override fun track(event: String, props: Map<String, Any?>) { tracked += event to props }
    override fun feelRight() { rights++ }
    override fun feelDone() { dones++ }
}

object GeographySamples {
    /** Every province named, no hints, on 3 different days (the provinces mastered). */
    fun provincesMastered(): List<GeoRoundResult> = listOf("2026-12-01", "2026-12-02", "2026-12-03").mapIndexed { i, d ->
        var r = Geography.start("provinces", "china", 1_765_000_000_000L + i)
        r = Geography.answer(r, r.required.joinToString(" ") { Geography.place(it)!!.hanzi }, 1_765_000_060_000L + i).round
        Geography.result(r, "seed-$i-xxxx", d, client = "web")
    }
}
