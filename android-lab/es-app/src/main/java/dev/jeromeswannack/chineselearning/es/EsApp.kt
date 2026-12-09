package dev.jeromeswannack.chineselearning.es

import android.app.Application
import dev.jeromeswannack.chineselearning.es.data.EsDatabase
import dev.jeromeswannack.chineselearning.es.data.EsDebugReporter
import dev.jeromeswannack.chineselearning.es.data.EsPrefs
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import dev.jeromeswannack.chineselearning.es.data.EsUploadWorker
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.CrashLog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * The Spanish app's singletons. Crash reporting comes first and is the Lab's own (CrashLog, :app-common) with
 * client "es" and this app's token file; background work runs in [scope] and non-critical work through
 * [safely], so a failure is reported, never a crash (as in the Lab app).
 */
class EsApp : Application(), androidx.work.Configuration.Provider {
    override val workManagerConfiguration: androidx.work.Configuration
        get() = androidx.work.Configuration.Builder().build()

    lateinit var prefs: EsPrefs
    lateinit var repo: EsRepository
    lateinit var debugReports: EsDebugReporter
    /** Usage events (`es.*`, platform es-android): `app.analytics.track("es.card_rated", mapOf(…))`. */
    lateinit var analytics: dev.jeromeswannack.chineselearning.es.data.EsAnalytics

    val version: String by lazy { runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull() ?: "unknown" }

    /** App-wide background work: a failure is recorded (CrashLog) and logged — never a crash. */
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default + kotlinx.coroutines.CoroutineExceptionHandler { _, e ->
        android.util.Log.e("EsApp", "background job failed", e)
        CrashLog.recordNonFatal(this, version, e)
    })

    override fun onCreate() {
        super.onCreate()
        // Unit tests (Robolectric starts this app): never reach the production API (ProductionApiGuard).
        dev.jeromeswannack.chineselearning.lab.data.ProductionApiGuard.installIfTesting()
        CrashLog.client = EsConfig.REPORT_CLIENT
        CrashLog.sessionPrefsName = EsConfig.PREFS
        runCatching { CrashLog.install(this, version) }
        runCatching { CrashLog.uploadInBackground(this, version) }
        runCatching { CrashLog.startFreezeWatchdog(this, version) }
        prefs = EsPrefs(this)
        repo = EsRepository(EsDatabase.open(this), Api(EsConfig.API_BASE, EsConfig.API_FALLBACK) { prefs.sessionToken }, prefs, filesDir)
        // The run's API host for code without the repository (crash uploads follow it to the fallback).
        dev.jeromeswannack.chineselearning.lab.data.ApiHosts.app = repo.api.hosts
        debugReports = EsDebugReporter(this, repo, version)
        analytics = dev.jeromeswannack.chineselearning.es.data.EsAnalytics(filesDir, version) { prefs.shareUsage }
        repo.afterSync = {
            analytics.flush(repo.api)
            // Offline-first: every clip the cards use comes down after a sync (in the background).
            scope.launch { safely("audio prefetch") { repo.prefetchAudio() } }
        }
    }

    /**
     * Runs non-critical work (sync from the UI, loads) so that a failure — any Throwable — is logged and
     * reported instead of crashing the app. Returns null when [block] failed. Cancellation still propagates.
     */
    suspend fun <T> safely(what: String, block: suspend () -> T): T? = try {
        block()
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: Throwable) {
        android.util.Log.e("EsApp", "$what failed", e)
        CrashLog.recordNonFatal(this, version, e)
        null
    }

    /** Ratings made offline still reach the server after the app is closed. */
    fun scheduleBackgroundUpload() = runCatching { EsUploadWorker.enqueue(this) }
}
