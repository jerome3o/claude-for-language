package dev.jeromeswannack.chineselearning.lab.core.admin

import dev.jeromeswannack.chineselearning.lab.core.Js

/**
 * The admin's audio settings (/admin/audio; docs/AUDIO.md "Providers") — port of the parts of
 * shared/tts/config.ts + voicePool.ts and frontend/src/utils/ttsOrder.ts the settings page runs on
 * the device: the catalogues, the live validation that enables Save ([problems] = mergeTtsConfig(DEFAULT,
 * draft).problems for a full draft), the speed mapping, the effective voice pool and the order / pool
 * moves. Parity-tested against the TypeScript (parity/fixtures/tts-admin.ts → TtsAdminParityTest).
 * The server validates the same way again on PUT /api/admin/audio/settings.
 */
object TtsSettings {
    val PROVIDERS = listOf("minimax", "azure", "google")
    val PROVIDER_NAMES = mapOf("minimax" to "MiniMax", "azure" to "Azure Speech", "google" to "Google")
    val ROLES = listOf("default", "female", "male")
    val ROLE_LABELS = mapOf("default" to "Default", "female" to "Female", "male" to "Male")

    data class Voice(val id: String, val name: String, val gender: String, val note: String? = null, val fixedRate: Boolean = false)

    data class Removed(val id: String, val name: String, val gender: String, val reason: String)

    val REMOVED_MINIMAX_VOICES = listOf(
        Removed("Chinese (Mandarin)_News_Anchor", "News Anchor", "female", "removed by ear (Dec 2026): sounds Cantonese"),
        Removed("Chinese (Mandarin)_Mature_Woman", "Mature Woman", "female", "removed by ear (Dec 2026): sounds weird"),
    )

    fun removedVoiceReason(id: String): String? = REMOVED_MINIMAX_VOICES.firstOrNull { it.id == id }?.reason

    const val HOUSE_MINIMAX_VOICE = "Chinese (Mandarin)_Radio_Host"
    const val DEFAULT_MINIMAX_FEMALE_VOICE = "Chinese (Mandarin)_Kind-hearted_Antie"

    val MINIMAX_VOICES = listOf(
        Voice(HOUSE_MINIMAX_VOICE, "Radio Host", "male", "The app’s voice since Oct 2026"),
        Voice(DEFAULT_MINIMAX_FEMALE_VOICE, "Kind-hearted Auntie", "female", "The female voice since Dec 2026"),
        Voice("presenter_female", "Presenter (female)", "female"),
        Voice("audiobook_female_1", "Audiobook narrator (female)", "female"),
        Voice("Chinese (Mandarin)_Male_Announcer", "Male Announcer", "male"),
        Voice("presenter_male", "Presenter (male)", "male"),
        Voice("audiobook_male_1", "Audiobook narrator (male)", "male"),
    )

    val MINIMAX_POOL_VOICES = listOf(
        Voice(HOUSE_MINIMAX_VOICE, "Radio Host", "male", "The house voice: every clip until now"),
        Voice("Chinese (Mandarin)_Male_Announcer", "Male Announcer", "male", "Announcer, crisp and neutral"),
        Voice("Chinese (Mandarin)_Gentleman", "Gentleman", "male", "Formal, clear adult man"),
        Voice("Chinese (Mandarin)_Sincere_Adult", "Sincere Adult", "male", "Plain, friendly adult man"),
        Voice("Chinese (Mandarin)_Reliable_Executive", "Reliable Executive", "male", "Steady, businesslike man"),
        Voice("Chinese (Mandarin)_Gentle_Youth", "Gentle Youth", "male", "Calm young adult man"),
        Voice(DEFAULT_MINIMAX_FEMALE_VOICE, "Kind-hearted Auntie", "female", "Friendly middle-aged woman"),
        Voice("Chinese (Mandarin)_Warm-HeartedAunt", "Warm-hearted Aunt", "female", "Friendly middle-aged woman"),
    )

    const val VOICE_POOL_MAX = 12
    const val POOL_SPEED_FACTOR_MIN = 0.8
    const val POOL_SPEED_FACTOR_MAX = 1.2

    val AZURE_VOICES = listOf(
        Voice("zh-CN-XiaoxiaoNeural", "Xiaoxiao 晓晓", "female", "Clear, warm — the usual default"),
        Voice("zh-CN-XiaochenNeural", "Xiaochen 晓辰", "female", "Casual, relaxed"),
        Voice("zh-CN-XiaoyiNeural", "Xiaoyi 晓伊", "female", "Young, lively"),
        Voice("zh-CN-YunxiNeural", "Yunxi 云希", "male", "Young man, clear"),
        Voice("zh-CN-YunjianNeural", "Yunjian 云健", "male", "Adult man, energetic"),
        Voice("zh-CN-YunyangNeural", "Yunyang 云扬", "male", "Newsreader"),
        Voice("zh-CN-Xiaoxiao:DragonHDFlashLatestNeural", "Xiaoxiao HD Flash", "female", "HD — some regions only; own pace", fixedRate = true),
        Voice("zh-CN-Xiaochen:DragonHDFlashLatestNeural", "Xiaochen HD Flash", "female", "HD — some regions only; own pace", fixedRate = true),
        Voice("zh-CN-Yunxi:DragonHDFlashLatestNeural", "Yunxi HD Flash", "male", "HD — some regions only; own pace", fixedRate = true),
        Voice("zh-cn-Xiaochen:DragonHDLatestNeural", "Xiaochen Dragon HD", "female", "HD — some regions only; own pace", fixedRate = true),
        Voice("zh-cn-Yunfan:DragonHDLatestNeural", "Yunfan Dragon HD", "male", "HD — some regions only; own pace", fixedRate = true),
    )

    val GOOGLE_VOICES = listOf(
        Voice("cmn-CN-Wavenet-C", "Wavenet C", "female", "The old fallback voice"),
        Voice("cmn-CN-Wavenet-A", "Wavenet A", "female"),
        Voice("cmn-CN-Wavenet-B", "Wavenet B", "male"),
        Voice("cmn-CN-Wavenet-D", "Wavenet D", "male"),
    )

    val CATALOGUE: Map<String, List<Voice>> = mapOf("minimax" to MINIMAX_VOICES, "azure" to AZURE_VOICES, "google" to GOOGLE_VOICES)

    /** A voice outside the catalogue is allowed when it looks like the provider's own ids (JS regexes; ASCII classes only). */
    private val VOICE_PATTERN = mapOf(
        "minimax" to Regex("^[A-Za-z0-9 ()_\\-.]{2,80}$"),
        "azure" to Regex("^[a-z]{2,3}-[A-Za-z]{2,4}-[A-Za-z0-9]+(:[A-Za-z0-9]+)?Neural$"),
        "google" to Regex("^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9-]+$"),
    )

    data class RateRange(val min: Double, val max: Double, val goodMin: Double, val goodMax: Double)

    val PROVIDER_RATE_RANGE = mapOf(
        "minimax" to RateRange(0.5, 2.0, 0.5, 1.2),
        "azure" to RateRange(0.5, 2.0, 0.6, 1.2),
        "google" to RateRange(0.25, 4.0, 0.6, 1.2),
    )

    const val RPM_LIMIT = 600
    const val CARD_SPEED_MIN = 0.5
    const val CARD_SPEED_MAX = 1.0
    const val ACCEPTED_CARD_SPEEDS_MAX = 4
    const val UPGRADE_WINDOW_MIN_DAYS = 1
    const val UPGRADE_WINDOW_MAX_DAYS = 60

    // ---------------------------------------------------------------- the config

    data class ProviderConfig(
        val enabled: Boolean,
        /** NaN = the field is empty (a problem, Save disabled). */
        val maxRpm: Double,
        val voices: Map<String, String>,
        val speedFactor: Double,
        val conversationRate: Double,
    )

    data class PoolVoice(val id: String, val speedFactor: Double)

    data class Config(
        val storedOrder: List<String>,
        val liveOrder: List<String>,
        val upgradeBackupClips: Boolean,
        /** null = no limit; may hold a bad value while editing (a problem). */
        val upgradeBackupWindowDays: Double?,
        val voicePool: List<PoolVoice>,
        val cardSpeed: Double,
        val acceptedCardSpeeds: List<Double>,
        val providers: Map<String, ProviderConfig>,
    ) {
        fun provider(id: String): ProviderConfig = providers.getValue(id)
        fun withProvider(id: String, f: (ProviderConfig) -> ProviderConfig) = copy(providers = providers + (id to f(provider(id))))
    }

    val DEFAULT = Config(
        storedOrder = listOf("minimax"),
        liveOrder = listOf("minimax", "google"),
        upgradeBackupClips = true,
        upgradeBackupWindowDays = null,
        voicePool = listOf(PoolVoice(HOUSE_MINIMAX_VOICE, 1.0)),
        cardSpeed = 0.8,
        acceptedCardSpeeds = listOf(0.6),
        providers = linkedMapOf(
            "minimax" to ProviderConfig(true, 55.0, linkedMapOf("default" to HOUSE_MINIMAX_VOICE, "female" to DEFAULT_MINIMAX_FEMALE_VOICE, "male" to "Chinese (Mandarin)_Male_Announcer"), 1.0, 0.85),
            "azure" to ProviderConfig(true, 15.0, linkedMapOf("default" to "zh-CN-XiaoxiaoNeural", "female" to "zh-CN-XiaoxiaoNeural", "male" to "zh-CN-YunxiNeural"), 0.75, 0.75),
            "google" to ProviderConfig(true, 60.0, linkedMapOf("default" to "cmn-CN-Wavenet-C", "female" to "cmn-CN-Wavenet-C", "male" to "cmn-CN-Wavenet-B"), 1.0, 0.8),
        ),
    )

    private fun n(x: Double): String = Js.numberToString(x)
    private fun isInteger(x: Double) = x.isFinite() && x == Math.floor(x)
    private fun round2(x: Double) = Js.round(x * 100) / 100

    /** The app's speed → this provider's rate (clamped 0.5–2, rounded to 0.01). Port of providerRate. */
    fun providerRate(p: ProviderConfig, speed: Double): Double {
        val factor = if (p.speedFactor.isFinite()) p.speedFactor else 1.0
        val rate = 1 + (speed - 1) * factor
        return round2(minOf(2.0, maxOf(0.5, rate)))
    }

    private fun pickOrder(v: List<String>, label: String, problems: MutableList<String>): List<String>? {
        val out = mutableListOf<String>()
        val before = problems.size
        for (p in v) {
            if (p !in PROVIDERS) problems += "$label: unknown provider \"$p\""
            else if (p in out) problems += "$label: $p is listed twice"
            else out += p
        }
        if (out.isEmpty()) problems += "$label needs at least one provider"
        return if (problems.size == before) out else null
    }

    /**
     * Port of `mergeTtsConfig(DEFAULT_TTS_CONFIG, draft).problems` for a whole draft (what the page shows
     * above Save, in the same order and words). Empty = valid.
     */
    fun problems(c: Config): List<String> {
        val problems = mutableListOf<String>()
        pickOrder(c.storedOrder, "stored_order", problems)
        pickOrder(c.liveOrder, "live_order", problems)
        c.upgradeBackupWindowDays?.let { d ->
            if (!isInteger(d) || d < UPGRADE_WINDOW_MIN_DAYS || d > UPGRADE_WINDOW_MAX_DAYS) {
                problems += "upgrade_backup_window_days must be a whole number of days $UPGRADE_WINDOW_MIN_DAYS–$UPGRADE_WINDOW_MAX_DAYS, or null for no limit"
            }
        }
        // The pool's house voice is MiniMax's merged default: the draft's when valid, else the default's.
        var house = DEFAULT.provider("minimax").voices.getValue("default")
        for ((id, p) in c.providers) {
            if (!isInteger(p.maxRpm) || p.maxRpm < 1 || p.maxRpm > RPM_LIMIT) problems += "providers.$id.max_rpm must be a whole number 1–$RPM_LIMIT"
            if (!p.speedFactor.isFinite() || p.speedFactor < 0 || p.speedFactor > 2) problems += "providers.$id.speed_factor must be between 0 and 2"
            val r = PROVIDER_RATE_RANGE.getValue(id)
            if (!p.conversationRate.isFinite() || p.conversationRate < r.goodMin || p.conversationRate > r.goodMax) {
                problems += "providers.$id.conversation_rate must be between ${n(r.goodMin)} and ${n(r.goodMax)}"
            }
            for ((role, voice) in p.voices) {
                if (role !in ROLES) {
                    problems += "providers.$id.voices: unknown role \"$role\""
                    continue
                }
                val v = voice.trim()
                val known = CATALOGUE.getValue(id).any { it.id == v }
                val removed = removedVoiceReason(v)
                if (removed != null) problems += "providers.$id.voices.$role: \"$v\" was $removed"
                else if (v.isEmpty() || (!known && !VOICE_PATTERN.getValue(id).matches(v))) problems += "providers.$id.voices.$role: \"$voice\" is not a ${PROVIDER_NAMES.getValue(id)} voice"
                else if (id == "minimax" && role == "default") house = v
            }
        }
        pickVoicePool(c.voicePool, house, problems)
        if (!c.cardSpeed.isFinite() || c.cardSpeed < CARD_SPEED_MIN || c.cardSpeed > CARD_SPEED_MAX) {
            problems += "card_speed must be between ${n(CARD_SPEED_MIN)} and ${n(CARD_SPEED_MAX)} (MiniMax's scale)"
        }
        if (c.acceptedCardSpeeds.size > ACCEPTED_CARD_SPEEDS_MAX || c.acceptedCardSpeeds.any { !it.isFinite() || it < 0.5 || it > 2 }) {
            problems += "accepted_card_speeds must be a list of at most $ACCEPTED_CARD_SPEEDS_MAX speeds, each 0.5–2"
        }
        return problems
    }

    private fun pickVoicePool(pool: List<PoolVoice>, house: String, problems: MutableList<String>) {
        val out = mutableListOf<String>()
        for (entry in pool) {
            val id = entry.id.trim()
            if (id.isEmpty()) {
                problems += "voice_pool: every entry needs a voice id"
                continue
            }
            val removed = removedVoiceReason(id)
            if (removed != null) {
                problems += "voice_pool: \"$id\" was $removed"
                continue
            }
            if (id != house && MINIMAX_POOL_VOICES.none { it.id == id }) {
                problems += "voice_pool: \"$id\" is not one of the curated Mandarin voices"
                continue
            }
            if (id in out) {
                problems += "voice_pool: \"$id\" is listed twice"
                continue
            }
            val f = entry.speedFactor
            if (!f.isFinite() || f < POOL_SPEED_FACTOR_MIN || f > POOL_SPEED_FACTOR_MAX) {
                problems += "voice_pool: \"$id\" speed_factor must be between ${n(POOL_SPEED_FACTOR_MIN)} and ${n(POOL_SPEED_FACTOR_MAX)}"
                continue
            }
            out += id
        }
        if (out.size > VOICE_POOL_MAX) problems += "voice_pool: at most $VOICE_POOL_MAX voices"
    }

    // ---------------------------------------------------------------- the voice pool

    /** Port of poolVoiceGender: the curated catalogue, else the role catalogue, else removed, else the id's words. */
    fun poolVoiceGender(id: String): String {
        (MINIMAX_POOL_VOICES.firstOrNull { it.id == id } ?: MINIMAX_VOICES.firstOrNull { it.id == id })?.let { return it.gender }
        REMOVED_MINIMAX_VOICES.firstOrNull { it.id == id }?.let { return it.gender }
        return if (Regex("female|woman|women|lady|aunt|antie|girl", RegexOption.IGNORE_CASE).containsMatchIn(id)) "female" else "male"
    }

    fun poolVoiceName(id: String): String =
        MINIMAX_POOL_VOICES.firstOrNull { it.id == id }?.name
            ?: MINIMAX_VOICES.firstOrNull { it.id == id }?.name
            ?: REMOVED_MINIMAX_VOICES.firstOrNull { it.id == id }?.name
            ?: id.replace(Regex("^Chinese \\(Mandarin\\)_"), "").replace("_", " ")

    /** Port of effectiveVoicePool: the house voice first (always in), then the stored voices once each, factors clamped. */
    fun effectiveVoicePool(c: Config): List<PoolVoice> {
        val house = c.provider("minimax").voices["default"]?.takeIf { it.isNotEmpty() } ?: HOUSE_MINIMAX_VOICE
        fun clamp(x: Double) = if (x.isFinite()) minOf(POOL_SPEED_FACTOR_MAX, maxOf(POOL_SPEED_FACTOR_MIN, round2(x))) else 1.0
        val out = mutableListOf(PoolVoice(house, clamp(c.voicePool.firstOrNull { it.id == house }?.speedFactor ?: 1.0)))
        for (v in c.voicePool) if (out.none { it.id == v.id }) out += PoolVoice(v.id, clamp(v.speedFactor))
        return out
    }

    /** Port of togglePoolVoice: the house voice can't leave; the pool keeps the catalogue's order; a voice keeps its factor. */
    fun togglePoolVoice(pool: List<PoolVoice>, id: String, on: Boolean, house: String, catalogueOrder: List<String>): List<PoolVoice> {
        if (!on && id == house) return pool.toList()
        val has = pool.any { it.id == id }
        val next = (if (on) (if (has) pool.toList() else pool + PoolVoice(id, 1.0)) else pool.filter { it.id != id }).toMutableList()
        if (next.none { it.id == house }) next.add(0, PoolVoice(house, 1.0))
        fun rank(vid: String) = if (vid == house) -1 else if (vid in catalogueOrder) catalogueOrder.indexOf(vid) else catalogueOrder.size
        return next.sortedBy { rank(it.id) }
    }

    fun setPoolSpeed(pool: List<PoolVoice>, id: String, factor: Double): List<PoolVoice> = pool.map { if (it.id == id) it.copy(speedFactor = factor) else it }

    // ---------------------------------------------------------------- the order lists

    fun moveProvider(order: List<String>, id: String, dir: Int): List<String> {
        val out = order.toMutableList()
        val i = out.indexOf(id)
        val j = i + dir
        if (i < 0 || j < 0 || j >= out.size) return out
        out[i] = out[j].also { out[j] = out[i] }
        return out
    }

    /** Include (at the end) or exclude; excluding the last one is refused. */
    fun toggleProvider(order: List<String>, id: String, include: Boolean): List<String> {
        if (include) return if (id in order) order.toList() else order + id
        if (id !in order || order.size <= 1) return order.toList()
        return order.filter { it != id }
    }

    data class OrderRow(val id: String, val included: Boolean, val position: Int?)

    fun orderRows(order: List<String>): List<OrderRow> =
        order.mapIndexed { i, id -> OrderRow(id, true, i + 1) } + PROVIDERS.filter { it !in order }.map { OrderRow(it, false, null) }

    /** Port of sameTtsConfig (NaN and NaN are the same, as JSON writes both as null). */
    fun same(a: Config, b: Config): Boolean {
        fun eq(x: Double?, y: Double?) = if (x == null || y == null) (x == null || x.isNaN()) && (y == null || y.isNaN()) else if (x.isNaN() || y.isNaN()) x.isNaN() && y.isNaN() else x == y
        if (a.storedOrder != b.storedOrder || a.liveOrder != b.liveOrder || a.upgradeBackupClips != b.upgradeBackupClips) return false
        if (!eq(a.upgradeBackupWindowDays, b.upgradeBackupWindowDays)) return false
        if (a.voicePool.size != b.voicePool.size || a.voicePool.zip(b.voicePool).any { (x, y) -> x.id != y.id || !eq(x.speedFactor, y.speedFactor) }) return false
        if (!eq(a.cardSpeed, b.cardSpeed)) return false
        if (a.acceptedCardSpeeds.size != b.acceptedCardSpeeds.size || a.acceptedCardSpeeds.zip(b.acceptedCardSpeeds).any { (x, y) -> !eq(x, y) }) return false
        return PROVIDERS.all { id ->
            val x = a.provider(id)
            val y = b.provider(id)
            x.enabled == y.enabled && eq(x.maxRpm, y.maxRpm) && eq(x.speedFactor, y.speedFactor) && eq(x.conversationRate, y.conversationRate) &&
                ROLES.all { x.voices[it] == y.voices[it] }
        }
    }

    /** Why a provider in an order is skipped at run time (null = it is tried) — the page's skipReason. */
    fun skipReason(configured: Boolean?, accountProblem: Boolean, c: Config, id: String): String? = when {
        configured == false -> "skipped — not configured"
        !c.provider(id).enabled -> "skipped — disabled"
        accountProblem -> "paused — account problem"
        else -> null
    }
}
