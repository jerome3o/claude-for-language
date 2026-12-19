package dev.jeromeswannack.chineselearning.lab.ui.geography

import dev.jeromeswannack.chineselearning.lab.core.geography.GeoClaim
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactCheck
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactsResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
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

    var facts: List<GeoFactsResult> = emptyList()
    val factsRecorded = mutableListOf<GeoFactsResult>()
    /** What the check answers (null = fails with [checkError]). */
    var check: GeoFactCheck? = null
    var checkError = "The check needs a connection — try again when you’re online."
    val checked = mutableListOf<Pair<String, String>>()
    override suspend fun loadFacts() = facts
    override suspend fun recordFacts(result: GeoFactsResult) { factsRecorded += result; facts = GeographyFacts.merge(facts, listOf(result)) }
    override suspend fun checkFacts(region: String, text: String): Result<GeoFactCheck> {
        checked += region to text
        return check?.let { Result.success(it) } ?: Result.failure(IllegalStateException(checkError))
    }
}

object GeographySamples {
    /** A recall check about 四川: three accurate (two listed facts ticked off), one wrong, one unsure. */
    val sichuanCheck = GeoFactCheck(
        listOf(
            GeoClaim("The capital of Sichuan is Chengdu.", "四川的省会是成都", "accurate", null, "sichuan.capital"),
            GeoClaim("Sichuan food is numbing and spicy.", "川菜很麻辣", "accurate", null, "sichuan.food"),
            GeoClaim("Sichuan is on the coast.", "四川在海边", "inaccurate", "Sichuan is inland, in southwest China.", null),
            GeoClaim("Chengdu has many teahouses.", "成都有很多茶馆", "accurate", null, null),
            GeoClaim("People there are friendly.", "四川人很热情", "unsure", null, null),
        ),
    )

    /** Every province named, no hints, on 3 different days (the provinces mastered). */
    fun provincesMastered(): List<GeoRoundResult> = listOf("2026-12-01", "2026-12-02", "2026-12-03").mapIndexed { i, d ->
        var r = Geography.start("provinces", "china", 1_765_000_000_000L + i)
        r = Geography.answer(r, r.required.joinToString(" ") { Geography.place(it)!!.hanzi }, 1_765_000_060_000L + i).round
        Geography.result(r, "seed-$i-xxxx", d, client = "web")
    }
}
