package dev.jeromeswannack.chineselearning.es.data

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import dev.jeromeswannack.chineselearning.es.EsApp
import java.util.concurrent.TimeUnit

/**
 * Uploads ratings made offline once there is a network, even after the app was closed (the Lab's SyncWorker) —
 * and 「我没说出口的话」's outbox (new captures, ✓ 用上了, deletions).
 */
class EsUploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as? EsApp ?: return Result.success()
        // Signed out (ratings kept for the same account's next sign-in) or the session ended (401): nothing
        // can go up now — stop, the next sign-in's sync uploads them. Never retry forever.
        if (!app.repo.isSignedIn) return Result.success()
        app.repo.pushEvents()
        if (app.repo.status.value.signedOut) return Result.success()
        val captures = app.repo.captures
        if (captures.waitingUploads() > 0) {
            try {
                captures.sync(app.repo.api)
            } catch (_: dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException) {
                return Result.success()
            }
        }
        return when {
            app.repo.dao.unsyncedCount() == 0 && captures.waitingUploads() == 0 -> Result.success()
            runAttemptCount + 1 < MAX_RUNS -> Result.retry()
            else -> Result.failure()
        }
    }

    companion object {
        /** Then the next app start / sync uploads them. */
        const val MAX_RUNS = 10

        fun enqueue(context: Context) {
            val request = OneTimeWorkRequestBuilder<EsUploadWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("es-upload", ExistingWorkPolicy.REPLACE, request)
        }
    }
}
