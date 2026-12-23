package dev.jeromeswannack.chineselearning.lab.data

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.buildJsonObject

/**
 * "Listening speed" on this phone (core ListeningSpeed, port of shared/study/listeningSpeed.ts; web
 * services/listeningSpeed.ts): `users.listening_speed`, from /api/auth/me and /api/sync/changes into Prefs
 * ([Prefs.listeningSpeed] keeps [setting] in step), so every stored card clip follows it offline: [WordAudio] plays a
 * clip at [rateFor] (target / the clip's own rate from its key, pitch kept). docs/AUDIO.md "Listening speed".
 */
object ListeningSpeedStore {
    /** The setting in effect. Prefs sets it at start-up and on every change. */
    val setting = MutableStateFlow(ListeningSpeed.DEFAULT)

    /** The target fraction of natural speech today (null = "As made"). */
    fun targetToday(): Double? = ListeningSpeed.effectiveTarget(setting.value, StudyDayClock.todayKey())

    /** The playback rate for this clip now (1 for anything that is not a stored card clip, or "As made"). */
    fun rateFor(key: String?): Double = ListeningSpeed.playbackRate(key, targetToday())

    /**
     * Settings → Listening & voices → "Listening speed": Prefs at once (offline too), then the idempotent
     * `PUT /api/profile/listening-speed` through the Outbox. The default is stored as NULL.
     */
    fun save(app: LabApp, change: ListeningSpeed.Change, field: String) {
        val next = ListeningSpeed.change(setting.value, StudyDayClock.todayKey(), change)
        if (next == setting.value) return
        app.prefs.listeningSpeed = next
        app.prefs.listeningSpeedSeen = ListeningSpeed.effectiveTarget(next, StudyDayClock.todayKey())
        Analytics.track(
            "settings.listening_speed",
            mapOf(
                "field" to field,
                "target_pct" to next.target?.let { Math.round(it * 100) },
                "ramp" to next.ramp,
                "ramp_max_pct" to Math.round(next.rampMax * 100),
            ),
        )
        app.scope.launch {
            runCatching {
                val body = buildJsonObject {
                    put("listening_speed", if (next.target == null && !next.ramp) JsonNull else next.toJson())
                }
                app.outbox.enqueueJson("settings", "PUT", "/api/profile/listening-speed", body, id = "listening-speed-${System.currentTimeMillis()}")
                if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload()
            }
        }
    }

    /**
     * The session end screen's line when "Speed up slowly" moved the target since he last saw it (web
     * `claimListeningStepNote`): once per step; the first time with a target just remembers it.
     */
    fun claimStepNote(app: LabApp): String? {
        val target = targetToday() ?: return null
        val seen = app.prefs.listeningSpeedSeen
        if (seen == null) {
            app.prefs.listeningSpeedSeen = target
            return null
        }
        val note = ListeningSpeed.stepNote(target, seen)
        if (target != seen) app.prefs.listeningSpeedSeen = target
        if (note != null) Analytics.track("study.listening_speed_step", mapOf("target_pct" to Math.round(target * 100)))
        return note
    }
}
