package dev.jeromeswannack.chineselearning.lab.data.homework

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable
data class StackRevisionsBody(val stack_revisions_a_day: Int)

/**
 * "Revisions in the homework stack a day" on this phone (core HomeworkStack; web services/stackRevisions.ts):
 * `users.stack_revisions_a_day`, cached in Prefs ([state] follows it) so the 📚 Homework stack fills its green
 * revision cards offline. 0 = Off … 50; 5 by default. Saving writes Prefs at once and queues the idempotent
 * `PUT /api/profile/stack-revisions` through the Outbox (offline-first).
 */
object StackRevisions {
    /** The count as the stack sees it (Prefs keeps it). */
    val state = MutableStateFlow(HomeworkStack.REVISIONS_DEFAULT)

    /** Settings → Lessons & homework → "Revisions in the homework stack a day". */
    fun save(app: LabApp, perDay: Int) {
        if (!HomeworkStack.isRevisionsChoice(perDay)) return
        app.prefs.stackRevisionsADay = perDay
        Analytics.track("settings.stack_revisions", mapOf("per_day" to perDay))
        app.scope.launch {
            runCatching {
                app.outbox.enqueueJson("settings", "PUT", "/api/profile/stack-revisions", StackRevisionsBody(perDay), id = "stack-revisions-${System.currentTimeMillis()}")
                if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload()
            }
        }
    }
}
