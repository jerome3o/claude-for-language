package dev.jeromeswannack.chineselearning.lab.data

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.ToneCheckBody
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/**
 * "Tone check" on this phone (core ToneCheck, port of shared/pronunciation/toneCheck.ts; web services/toneCheck.ts):
 * how a spoken answer's tones are judged (`users.tone_check`, NULL = fussy), from /api/auth/me and /api/sync/changes
 * into Prefs ([Prefs.toneCheck] keeps [mode] in step), so study reads it offline. docs/STUDY_SESSION.md "Tone check".
 */
object ToneCheckStore {
    /** The mode in effect. Prefs sets it at start-up and on every change. */
    val mode = MutableStateFlow(ToneCheck.DEFAULT)

    /**
     * Settings → Cards & answers → "Tone check": Prefs at once (offline too), then the idempotent `PUT /api/profile/tone-check`
     * through the Outbox. The default (fussy) is stored as NULL.
     */
    fun save(app: LabApp, next: String) {
        val before = mode.value
        val chosen = ToneCheck.modeOf(next)
        if (chosen == before) return
        app.prefs.toneCheck = chosen
        Analytics.track("settings.tone_check", mapOf("mode" to chosen, "from" to before))
        app.scope.launch {
            runCatching {
                val body = ToneCheckBody(if (chosen == ToneCheck.DEFAULT) null else chosen)
                app.outbox.enqueueJson("settings", "PUT", "/api/profile/tone-check", body, id = "tone-check-${System.currentTimeMillis()}")
                if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload()
            }
        }
    }
}
