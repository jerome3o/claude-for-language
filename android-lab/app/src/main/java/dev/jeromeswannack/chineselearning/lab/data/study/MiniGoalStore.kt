package dev.jeromeswannack.chineselearning.lab.data.study

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.MiniGoal
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable
data class MiniGoalBody(val mini_goal: Int)

/**
 * 🎯 "Mini goal" on this phone (core MiniGoal; web services/miniGoal.ts; docs/STUDY_SESSION.md "Mini goals"):
 * `users.mini_goal`, cached in Prefs ([state] follows it) so the session counts offline. 0 = Off, 10 / 20 / 30; 20 by
 * default. Saving writes Prefs at once and queues the idempotent `PUT /api/profile/mini-goal` through the Outbox.
 */
object MiniGoalStore {
    /** The chunk as the session sees it (Prefs keeps it). */
    val state = MutableStateFlow(MiniGoal.DEFAULT)

    /** Settings → Study → "🎯 Mini goal". */
    fun save(app: LabApp, chunk: Int) {
        if (!MiniGoal.isChoice(chunk)) return
        app.prefs.miniGoal = chunk
        Analytics.track("settings.mini_goal", mapOf("chunk" to chunk))
        app.scope.launch {
            runCatching {
                app.outbox.enqueueJson("settings", "PUT", "/api/profile/mini-goal", MiniGoalBody(chunk), id = "mini-goal-${System.currentTimeMillis()}")
                if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload()
            }
        }
    }
}
