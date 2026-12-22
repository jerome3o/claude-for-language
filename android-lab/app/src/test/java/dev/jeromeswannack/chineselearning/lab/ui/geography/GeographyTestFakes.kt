package dev.jeromeswannack.chineselearning.lab.ui.geography

import dev.jeromeswannack.chineselearning.lab.core.geography.GeoClaim
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactCheck
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactsResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A [GeographyHost] with no device: results in memory, everything it was asked recorded. */
class FakeGeographyHost(
    var stored: List<GeoRoundResult> = emptyList(),
    var remote: List<GeoRoundResult>? = null,
    var online: Boolean = true,
    var clock: () -> Long = { 1_766_000_000_000L },
    var day: String = "2026-12-19",
    /** Keeping a round takes this long on a real thread (the JsonCache / the outbox on Dispatchers.IO). */
    var recordDelayMs: Long = 0,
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
    override suspend fun record(result: GeoRoundResult) {
        if (recordDelayMs > 0) withContext(Dispatchers.IO) { Thread.sleep(recordDelayMs) }
        recorded += result
        stored = Geography.merge(stored, listOf(result))
    }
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

    /** A round of [kind] / [scope] on [day]: every place named (perfect) or the first [named] then given up. */
    fun played(kind: String, scope: String, day: String, perfect: Boolean = true, named: Int = 3, n: Int = 0): GeoRoundResult {
        var r = Geography.start(kind, scope, 1_765_000_000_000L + n)
        val names = r.required.map { Geography.place(it)!!.hanzi }
        r = Geography.answer(r, (if (perfect) names else names.take(named)).joinToString(" "), 1_765_000_060_000L + n).round
        if (!perfect) r = Geography.end(r, 1_765_000_070_000L + n, gaveUp = true)
        return Geography.result(r, "seed-$kind-$scope-$day-$n", day, client = "web")
    }

    /** Every province named, no hints, on 5 different days (the provinces known on 2026-12-05). */
    fun provincesKnown(): List<GeoRoundResult> =
        listOf("2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05").mapIndexed { i, d -> played("provinces", "china", d, n = i) }

    /**
     * The hub at "2026-12-19" with every kind of stage: the provinces known (reviewed on the 12th → due the 26th: review in
     * 7 days), the major cities 3 of 5 (one today), the second tier north new (Today's pick), 北京 known (review in 24 days),
     * 四川 due, 上海 2 of 5.
     */
    fun mixedHub(): List<GeoRoundResult> = buildList {
        addAll(provincesKnown())
        add(played("provinces", "china", "2026-12-12", n = 9))
        for ((i, d) in listOf("2026-12-15", "2026-12-17", "2026-12-19").withIndex()) add(played("national", "major", d, n = 20 + i))
        add(played("national", "major", "2026-12-18", perfect = false, named = 12, n = 30))
        for ((i, d) in listOf("2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24").withIndex()) add(played("cities", "beijing", d, n = 40 + i))
        add(played("cities", "beijing", "2026-12-01", n = 50))
        add(played("cities", "beijing", "2026-12-15", n = 51))
        for ((i, d) in listOf("2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05").withIndex()) add(played("cities", "sichuan", d, n = 60 + i))
        for ((i, d) in listOf("2026-12-10", "2026-12-11").withIndex()) add(played("cities", "shanghai", d, n = 70 + i))
    }
}
