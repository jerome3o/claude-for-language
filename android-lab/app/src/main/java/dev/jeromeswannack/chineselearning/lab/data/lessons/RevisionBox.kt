package dev.jeromeswannack.chineselearning.lab.data.lessons

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable
data class RevisionBoxBody(val revision_box_minutes: Int)

/**
 * "Revision a day" on this phone (core RevisionPool; web services/revisionBox.ts): `users.revision_box_minutes`,
 * cached in Prefs ([state] follows it) so Home fills Today's revision offline. 10 / 20 / 30 minutes, 0 = Off (a row
 * per lesson's revision); about 20 by default. Saving writes Prefs at once and queues the idempotent
 * `PUT /api/profile/revision-box` through the Outbox (offline-first).
 */
object RevisionBox {
    /** The minutes as Home and the pool see them (Prefs keeps them). */
    val state = MutableStateFlow(RevisionPool.DEFAULT_MINUTES)

    /** Settings → Lessons & homework → "Revision a day". */
    fun save(app: LabApp, minutes: Int) {
        if (!RevisionPool.isChoice(minutes)) return
        app.prefs.revisionBoxMinutes = minutes
        Analytics.track("settings.revision_box", mapOf("minutes" to minutes))
        app.scope.launch {
            runCatching {
                app.outbox.enqueueJson("settings", "PUT", "/api/profile/revision-box", RevisionBoxBody(minutes), id = "revision-box-${System.currentTimeMillis()}")
                if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload()
            }
        }
    }
}
