package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Port of shared/study/listeningSpeed.ts — "Listening speed" (Settings → Listening & voices; docs/AUDIO.md "Listening speed"): how
 * fast every STORED card clip plays, as a FRACTION OF NATURAL SPEECH. Each clip plays at `target / its own rate`
 * (clamped 0.5–2), pitch kept (MediaPlayer `PlaybackParams.setSpeed(x).setPitch(1f)`); a clip's rate is in its R2 key
 * (`generated/<id>_<rand>-r80.mp3`; none = an older clip at 0.6). Default "As made" (target null). "Speed up slowly":
 * +3 points every 14 study days, never past the max. Parity-tested (parity/fixtures/listening-speed.ts).
 */
object ListeningSpeed {
    const val TARGET_MIN = 0.5
    const val TARGET_MAX = 1.0
    const val TARGET_STEP = 0.05
    const val LEGACY_CLIP_RATE = 0.6
    const val AS_MADE_START_TARGET = 0.6
    const val PLAYBACK_RATE_MIN = 0.5
    const val PLAYBACK_RATE_MAX = 2.0
    const val RAMP_STEP = 0.03
    const val RAMP_EVERY_DAYS = 14
    const val DEFAULT_RAMP_MAX = 0.85

    data class Setting(
        /** Fraction of natural speech; null = "As made". */
        val target: Double? = null,
        val ramp: Boolean = false,
        val rampMax: Double = DEFAULT_RAMP_MAX,
        /** The study day (YYYY-MM-DD) the ramp counts from. */
        val rampFrom: String? = null,
    ) {
        /** The JSON the API takes / sends (`{ target, ramp, ramp_max, ramp_from }`). */
        fun toJson(): JsonObject = buildJsonObject {
            put("target", target?.let { JsonPrimitive(it) } ?: JsonNull)
            put("ramp", ramp)
            put("ramp_max", rampMax)
            put("ramp_from", rampFrom?.let { JsonPrimitive(it) } ?: JsonNull)
        }
    }

    val DEFAULT = Setting()

    private val DAY_KEY = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$")
    private val RATE_IN_KEY = Regex("-r(\\d{2,3})\\.[a-z0-9]+$")
    private val NUMBER = Regex("^[+-]?([0-9]+\\.?[0-9]*|\\.[0-9]+)([eE][+-]?[0-9]+)?$")

    private fun num(x: Any?): Double = when (x) {
        is Number -> x.toDouble()
        is String -> x.trim().let { if (it.isNotEmpty() && NUMBER.matches(it)) it.toDouble() else Double.NaN }
        is JsonPrimitive -> if (x.isString) num(x.content) else x.content.toDoubleOrNull() ?: Double.NaN
        else -> Double.NaN
    }

    private fun twoDecimals(x: Double): Double = Js.toFixed(Js.round(x * 100) / 100, 2).toDouble()

    /** Port of snapListeningTarget: the 1-point grid inside 50 % – 100 %; not a number → null. */
    fun snapTarget(x: Any?): Double? {
        val n = num(x)
        if (!n.isFinite()) return null
        return twoDecimals(minOf(TARGET_MAX, maxOf(TARGET_MIN, n)))
    }

    /** JS `Date.parse(key + "T00:00:00Z")` as whole days since the epoch (V8 rolls a day past the month's end over). */
    private fun epochDay(key: String): Long? {
        val m = DAY_KEY.matchEntire(key) ?: return null
        val (y, mo, d) = m.destructured
        val month = mo.toInt()
        val day = d.toInt()
        if (month !in 1..12 || day !in 1..31) return null
        return java.time.LocalDate.of(y.toInt(), month, 1).toEpochDay() + (day - 1)
    }

    private fun isDayKey(v: String?): Boolean = v != null && epochDay(v) != null

    /** Port of normalizeListeningSpeed: whatever is stored → a valid setting (never throws). */
    fun normalize(raw: String?): Setting {
        if (raw == null) return DEFAULT
        val el = runCatching { Json.parseToJsonElement(raw) }.getOrNull() ?: return DEFAULT
        return normalize(el)
    }

    fun normalize(el: JsonElement?): Setting {
        val o = el as? JsonObject ?: return DEFAULT
        val t = o["target"]
        val target = if (t == null || t is JsonNull) null else snapTarget(t)
        val rampMax = snapTarget(o["ramp_max"]) ?: DEFAULT_RAMP_MAX
        val ramp = (o["ramp"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true && target != null
        val from = (o["ramp_from"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        return Setting(target, ramp, rampMax, if (ramp && isDayKey(from)) from else null)
    }

    /** Port of isDefaultListeningSpeed. */
    fun isDefault(s: Setting): Boolean = s.target == null && !s.ramp && s.rampMax == DEFAULT_RAMP_MAX

    /** Port of dayKeysBetween (NaN for a bad key). */
    fun dayKeysBetween(from: String, to: String): Double {
        val a = epochDay(from) ?: return Double.NaN
        val b = epochDay(to) ?: return Double.NaN
        return (b - a).toDouble()
    }

    /** Port of effectiveListeningTarget: the target in effect today (null = "As made"). */
    fun effectiveTarget(s: Setting, todayKey: String): Double? {
        val t = s.target ?: return null
        val base = snapTarget(t)!!
        if (!s.ramp || s.rampFrom == null) return base
        val days = dayKeysBetween(s.rampFrom, todayKey)
        if (!days.isFinite() || days <= 0) return base
        val steps = Math.floor(days / RAMP_EVERY_DAYS)
        val cap = maxOf(base, snapTarget(s.rampMax) ?: DEFAULT_RAMP_MAX)
        return snapTarget(minOf(cap, base + steps * RAMP_STEP))
    }

    data class Step(val target: Double, val inDays: Int)

    /** Port of nextListeningStep. */
    fun nextStep(s: Setting, todayKey: String): Step? {
        if (!s.ramp || s.rampFrom == null || s.target == null) return null
        val now = effectiveTarget(s, todayKey)!!
        val cap = maxOf(snapTarget(s.target)!!, snapTarget(s.rampMax) ?: DEFAULT_RAMP_MAX)
        if (now >= cap) return null
        val days = dayKeysBetween(s.rampFrom, todayKey)
        if (!days.isFinite()) return null
        val inDays = RAMP_EVERY_DAYS - (maxOf(0.0, days).toLong() % RAMP_EVERY_DAYS).toInt()
        return Step(snapTarget(minOf(cap, now + RAMP_STEP))!!, inDays)
    }

    /**
     * Port of changeListeningSpeed. [target]: absent = keep today's effective target, `Change.AS_MADE` = back to
     * "As made".
     */
    data class Change(val target: Double? = null, val asMade: Boolean = false, val ramp: Boolean? = null, val rampMax: Double? = null)

    fun change(s: Setting, todayKey: String, c: Change): Setting {
        val rampMax = c.rampMax?.let { snapTarget(it) ?: s.rampMax } ?: s.rampMax
        if (c.asMade) return Setting(null, false, rampMax, null)
        var target = if (c.target != null) snapTarget(c.target) else effectiveTarget(s, todayKey)
        val ramp = c.ramp ?: s.ramp
        if (target == null && ramp) target = AS_MADE_START_TARGET
        val on = ramp && target != null
        return Setting(target, on, rampMax, if (on && isDayKey(todayKey)) todayKey else null)
    }

    /** Port of listeningPercent: "65%". */
    fun percent(target: Double): String = "${Js.roundToLong(target * 100)}%"

    /** Port of listeningSpeedWords. */
    fun words(target: Double?): String = when {
        target == null -> "As made — each clip at the speed it was made"
        target >= 1 -> "Natural speech (100%)"
        else -> "${percent(target)} of natural speech"
    }

    /** Port of listeningSpeedStepNote. */
    fun stepNote(effective: Double?, lastSeen: Double?): String? {
        if (effective == null || lastSeen == null || !lastSeen.isFinite()) return null
        if (effective <= lastSeen + 1e-9) return null
        return "Audio is now ${percent(effective)} of natural speech — change in Settings"
    }

    private fun bareKey(key: String): String =
        key.substringBefore('?').replace(Regex("^https?://[^/]+"), "").replace(Regex("^/?api/audio/"), "").removePrefix("/")

    /** Port of clipRateFromKey: a stored card clip's own rate (older: 0.6); null = not a stored card clip. */
    fun clipRateFromKey(key: String?): Double? {
        if (key.isNullOrEmpty()) return null
        val k = bareKey(key)
        if (!k.startsWith("generated/")) return null
        val m = RATE_IN_KEY.find(k) ?: return LEGACY_CLIP_RATE
        val r = m.groupValues[1].toDouble() / 100
        return if (r >= 0.5 && r <= 2) r else LEGACY_CLIP_RATE
    }

    /** Port of playbackRateForClip: target / the clip's rate, clamped 0.5–2, two decimals; 1 otherwise. */
    fun playbackRate(key: String?, target: Double?): Double {
        if (target == null) return 1.0
        val clipRate = clipRateFromKey(key) ?: return 1.0
        return twoDecimals(minOf(PLAYBACK_RATE_MAX, maxOf(PLAYBACK_RATE_MIN, target / clipRate)))
    }
}

/**
 * Port of shared/tts/clipChoice.ts — 🔁 New audio → pick a voice + a speed for one sentence (docs/AUDIO.md "Pick the
 * voice and speed"): the generation-speed slider and the panel's words. The voices come from the server
 * (`GET /api/sentences/:id/audio-choices`). Parity-tested (parity/fixtures/listening-speed.ts).
 */
object ClipChoice {
    const val SPEED_MIN = 0.5
    const val SPEED_MAX = 1.0
    const val SPEED_STEP = 0.05
    const val DEFAULT_SPEED = 0.8

    const val TITLE = "🔁 New audio for this sentence"
    const val HINT = "Pick a voice and a speed, listen, then use it."
    const val VOICE = "Voice"
    const val SPEED = "Speed"
    const val NOW = "now"
    const val PREVIEW = "▶ Preview"
    const val PLAY = "▶ Play it again"
    const val RETRY = "↻ Try again"
    const val USE = "✓ Use this"
    const val MAKING = "Making a take…"
    const val SAVING = "Saving…"
    const val LOADING = "Loading voices…"
    const val STALE = "Changed — ▶ Preview to hear it."
    const val READY = "Like it? ✓ Use this — or ↻ Try again for another take."
    const val GONE = "That take is gone — make a new one."
    const val CHANGED = "The sentence changed — make a new take."

    /** Port of snapClipSpeed. */
    fun snapSpeed(x: Double?): Double {
        if (x == null || !x.isFinite()) return DEFAULT_SPEED
        val c = minOf(SPEED_MAX, maxOf(SPEED_MIN, x))
        return Js.toFixed(Js.round(c * 20) / 20, 2).toDouble()
    }

    /** Port of clipSpeedWords. */
    fun speedWords(speed: Double): String {
        val s = snapSpeed(speed)
        return when {
            s >= 1 -> "Natural speed"
            s >= 0.85 -> "Nearly natural"
            s >= 0.7 -> "A little slow"
            s >= 0.6 -> "Slow"
            else -> "Very slow"
        }
    }

    /** Port of clipSpeedLabel: "80% · A little slow". */
    fun speedLabel(speed: Double): String = "${Js.roundToLong(snapSpeed(speed) * 100)}% · ${speedWords(speed)}"

    /** Port of clipPickListeningNote. */
    fun listeningNote(targetPct: Long?): String? =
        targetPct?.let { "You hear it at your listening speed ($it% of natural speech)." }
}
