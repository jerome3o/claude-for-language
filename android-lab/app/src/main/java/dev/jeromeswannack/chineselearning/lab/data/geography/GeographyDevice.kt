package dev.jeromeswannack.chineselearning.lab.data.geography

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.data.api.GeoResultsBody
import dev.jeromeswannack.chineselearning.lab.data.api.geographyResults
import dev.jeromeswannack.chineselearning.lab.data.platform.FeatureSync
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import dev.jeromeswannack.chineselearning.lab.data.platform.SyncContext
import dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore
import dev.jeromeswannack.chineselearning.lab.fx.AppStudyFeel
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.ui.geography.GeographyHost
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer

/**
 * 🗺️ China map on the phone (docs/GEOGRAPHY.md "Progress"; web services/geography.ts): his finished rounds live in
 * the JsonCache ("geography/results") so the game, mastery and the unlocks work offline; each new round also goes in
 * the outbox (`POST /api/me/geography/results`, idempotent by id), drained after the round or by the sync. Opening the
 * game online (and every sync, hourly) pulls `GET /api/me/geography/results` and merges it in, so rounds played on the
 * web count here too. The round itself (core Geography) never calls the network.
 */
class GeographyAppHost(private val app: LabApp) : GeographyHost {
    override fun online(): Boolean = app.online.value && !SettingsStore.forcedOffline(app)
    override fun now(): Long = System.currentTimeMillis()
    override fun studyDay(): String = StudyDayClock.todayKey()

    override suspend fun loadResults(): List<GeoRoundResult> = GeographyStore.load(app.cache)

    override suspend fun pullResults(): List<GeoRoundResult>? {
        if (!online()) return null
        val remote = runCatching { app.repo.api.geographyResults().results }.getOrNull() ?: return null
        return GeographyStore.merge(app.cache, remote)
    }

    override suspend fun record(result: GeoRoundResult) {
        runCatching { GeographyStore.merge(app.cache, listOf(result)) }
        runCatching { app.outbox.enqueueJson(OUTBOX_KIND, "POST", RESULTS_PATH, GeoResultsBody(listOf(result)), id = result.id) }
    }

    override fun uploadResults() {
        if (online()) app.scope.launch { runCatching { app.outbox.drain() } } else app.scheduleBackgroundUpload()
    }

    override fun track(event: String, props: Map<String, Any?>) = app.analytics.track(event, props)
    override fun feelRight() = AppStudyFeel(app).play(HardMode.FEEL_ROUND_RIGHT)
    override fun feelDone() {
        app.haptics.celebrate()
        app.sounds.play(Sounds.Sfx.MILESTONE, 0.8f)
    }

    companion object {
        const val OUTBOX_KIND = "geography-result"
        const val RESULTS_PATH = "/api/me/geography/results"
    }
}

/** The rounds kept on the phone (JsonCache "geography/results"), newest first. */
object GeographyStore {
    const val KEY = "geography/results"
    private val ser = ListSerializer(GeoRoundResult.serializer())

    suspend fun load(cache: JsonCache): List<GeoRoundResult> = runCatching { cache.get(KEY, ser) }.getOrNull().orEmpty()

    /** Merges [incoming] (by id; what is already kept wins) and returns everything. */
    suspend fun merge(cache: JsonCache, incoming: List<GeoRoundResult>): List<GeoRoundResult> {
        val all = Geography.merge(load(cache), incoming)
        cache.put(KEY, "geography", all, ser)
        return all
    }

    /** Pulls the account's rounds after a sync (hourly), so the web's rounds count offline here. */
    val Sync = FeatureSync { ctx: SyncContext ->
        if (!ctx.full && ctx.cache.isFresh(KEY, 3_600_000L)) return@FeatureSync
        val remote = ctx.api.geographyResults().results
        merge(ctx.cache, remote)
    }
}
