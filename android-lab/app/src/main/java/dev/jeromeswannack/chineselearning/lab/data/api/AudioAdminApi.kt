package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive

/*
 * /admin/audio's endpoints — the web's api/audioAdmin.ts (worker routes/audio-settings.ts, routes/audio-backfill.ts;
 * docs/AUDIO.md "Providers"). Admin only on the server. The settings travel as the server's own TtsConfig JSON; the
 * draft the screen edits is core TtsSettings.Config.
 */

@Serializable data class AccountProblemDto(val code: JsonElement? = null, val message: String = "", val paused_until: String? = null, val probing: Boolean = false)
@Serializable data class LastErrorDto(val at: String? = null, val reason: String = "")
@Serializable data class LastHourDto(val ok: Int = 0, val failed: Int = 0, val rate_limited: Int = 0, val denied: Int = 0)

@Serializable
data class TtsProviderStatusDto(
    val id: String,
    val configured: Boolean = false,
    val missing: List<String> = emptyList(),
    val enabled: Boolean = true,
    val available: Boolean = false,
    val account_problem: AccountProblemDto? = null,
    val learned_rpm: Double? = null,
    val rpm_cap: Double? = null,
    val last_success_at: String? = null,
    val last_error: LastErrorDto? = null,
    val last_hour: LastHourDto? = null,
    val region: String? = null,
)

@Serializable data class VoiceOptionDto(val id: String, val name: String = "", val gender: String = "male", val note: String? = null)

@Serializable
data class EffectiveDto(
    val stored_order: List<String> = emptyList(),
    val live_order: List<String> = emptyList(),
    val primary_unavailable: Boolean = false,
)

@Serializable data class VoicePoolViewDto(val catalogue: List<VoiceOptionDto> = emptyList(), val sample_text: String? = null)

@Serializable data class AzureVoiceDto(val name: String, val gender: String = "", val local: String = "")
@Serializable data class AzureRegionVoicesDto(val ok: Boolean = false, val voices: List<AzureVoiceDto> = emptyList(), val error: String? = null)

@Serializable
data class AudioSettingsViewDto(
    val settings: JsonObject,
    val catalogue: Map<String, List<VoiceOptionDto>> = emptyMap(),
    val providers: List<TtsProviderStatusDto> = emptyList(),
    val effective: EffectiveDto = EffectiveDto(),
    val voice_pool: VoicePoolViewDto? = null,
    val updated_at: String? = null,
    val azure_region_voices: AzureRegionVoicesDto? = null,
) {
    val config: TtsSettings.Config get() = TtsJson.decode(settings)
}

@Serializable data class AudioSampleDto(val audio_base64: String, val content_type: String = "audio/mpeg")

@Serializable
data class MiniMaxVoiceRowDto(val voice_id: String, val voice_name: String = "", val description: List<String> = emptyList(), val curated: Boolean = false, val excluded: String? = null)

@Serializable data class MiniMaxVoiceListDto(val voices: List<MiniMaxVoiceRowDto> = emptyList(), val missing_from_minimax: List<String> = emptyList())

@Serializable data class ClipKindCountsDto(val missing: Int = 0, val google: Int = 0, val old_voice: Int = 0, val waiting_retry: Int = 0)

@Serializable
data class UpgradeWindowStatusDto(val days: Int = 0, val providers: List<String> = emptyList(), val clips: Int = 0, val kept_backup_clips: Int = 0, val eta_minutes: Double? = null)

@Serializable
data class AudioBackfillDto(
    val backlog: Int = 0,
    val kinds: Map<String, ClipKindCountsDto> = emptyMap(),
    val eta_minutes: Double? = null,
    val eta_at: String? = null,
    val clips_waiting_on_account_errors: Int? = null,
    val upgrade_window: UpgradeWindowStatusDto? = null,
)

@Serializable data class BackfillRunDto(val pump_started: Boolean = false, val queued: Int = 0)
@Serializable data class RetryFailedDto(val reset: Int = 0, val account_probe_now: Boolean = false, val pump_started: Boolean = false)

@Serializable private data class SampleBody(val provider: String, val voice: String, val role: String)
@Serializable private data class PoolSampleBody(val voice: String, val speed_factor: Double)
@Serializable private data class BackfillLimitBody(val limit: Int)
@Serializable private class RetryFailedBody

suspend fun Api.audioSettings(azureVoices: Boolean = false): AudioSettingsViewDto = get("/api/admin/audio/settings" + if (azureVoices) "?azure_voices=1" else "")

/** PUT the whole draft (a 400 carries `problems`: [HttpException.problems]). */
suspend fun Api.saveAudioSettings(c: TtsSettings.Config): AudioSettingsViewDto =
    exchange("PUT", "/api/admin/audio/settings", TtsJson.encode(c).toString(), AudioSettingsViewDto.serializer())

suspend fun Api.resetAudioSettings(): AudioSettingsViewDto =
    exchange("PUT", "/api/admin/audio/settings", """{"reset":true}""", AudioSettingsViewDto.serializer())

suspend fun Api.audioSample(provider: String, voice: String, role: String): AudioSampleDto = post("/api/admin/audio/sample", SampleBody(provider, voice, role))

suspend fun Api.poolSample(voice: String, speedFactor: Double): AudioSampleDto = post("/api/admin/audio/pool-sample", PoolSampleBody(voice, speedFactor))

suspend fun Api.miniMaxVoices(): MiniMaxVoiceListDto = get("/api/admin/audio/minimax-voices")

suspend fun Api.audioBackfill(): AudioBackfillDto = get("/api/admin/audio/backfill")

/** Costs money: queues up to [limit] clips for the TTS providers. */
suspend fun Api.runAudioBackfill(limit: Int = 100): BackfillRunDto = post("/api/admin/audio/backfill/run", BackfillLimitBody(limit))

/** Costs money: failed clips due again now (and a probe of a paused account). */
suspend fun Api.retryFailedAudio(): RetryFailedDto = post("/api/admin/audio/retry-failed", RetryFailedBody())

/** The server's TtsConfig JSON ↔ the core draft (unknown / missing parts fall back to the defaults, like cloneTtsConfig of a view). */
object TtsJson {
    private fun d(e: JsonElement?, fallback: Double): Double = (e as? JsonPrimitive)?.doubleOrNull ?: fallback

    fun decode(o: JsonObject): TtsSettings.Config {
        val def = TtsSettings.DEFAULT
        fun list(key: String, fallback: List<String>) = (o[key] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull } ?: fallback
        val providers = o["providers"] as? JsonObject
        return TtsSettings.Config(
            storedOrder = list("stored_order", def.storedOrder),
            liveOrder = list("live_order", def.liveOrder),
            upgradeBackupClips = (o["upgrade_backup_clips"] as? JsonPrimitive)?.booleanOrNull ?: def.upgradeBackupClips,
            upgradeBackupWindowDays = (o["upgrade_backup_window_days"] as? JsonPrimitive)?.doubleOrNull,
            voicePool = (o["voice_pool"] as? JsonArray)?.mapNotNull { e ->
                val v = e as? JsonObject ?: return@mapNotNull null
                TtsSettings.PoolVoice(v["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null, d(v["speed_factor"], 1.0))
            } ?: def.voicePool,
            cardSpeed = d(o["card_speed"], def.cardSpeed),
            acceptedCardSpeeds = (o["accepted_card_speeds"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.doubleOrNull } ?: def.acceptedCardSpeeds,
            providers = LinkedHashMap(TtsSettings.PROVIDERS.associateWith { id ->
                val base = def.provider(id)
                val p = providers?.get(id) as? JsonObject ?: return@associateWith base
                TtsSettings.ProviderConfig(
                    enabled = (p["enabled"] as? JsonPrimitive)?.booleanOrNull ?: base.enabled,
                    maxRpm = d(p["max_rpm"], base.maxRpm),
                    voices = LinkedHashMap(TtsSettings.ROLES.associateWith { r -> (p["voices"] as? JsonObject)?.get(r)?.jsonPrimitive?.contentOrNull ?: base.voices.getValue(r) }),
                    speedFactor = d(p["speed_factor"], base.speedFactor),
                    conversationRate = d(p["conversation_rate"], base.conversationRate),
                )
            }),
        )
    }

    /** A whole number goes as `55`, not `55.0` (the server checks Number.isInteger either way); NaN (an empty field) never leaves: Save is off then. */
    private fun num(x: Double): JsonElement {
        if (!x.isFinite()) return JsonNull
        val v: Number = if (x == Math.floor(x) && kotlin.math.abs(x) < 1e15) x.toLong() else x
        return JsonPrimitive(v)
    }

    fun encode(c: TtsSettings.Config): JsonObject = JsonObject(
        linkedMapOf(
            "stored_order" to JsonArray(c.storedOrder.map(::JsonPrimitive)),
            "live_order" to JsonArray(c.liveOrder.map(::JsonPrimitive)),
            "upgrade_backup_clips" to JsonPrimitive(c.upgradeBackupClips),
            "upgrade_backup_window_days" to (c.upgradeBackupWindowDays?.let(::num) ?: JsonNull),
            "voice_pool" to JsonArray(c.voicePool.map { JsonObject(mapOf("id" to JsonPrimitive(it.id), "speed_factor" to num(it.speedFactor))) }),
            "card_speed" to num(c.cardSpeed),
            "accepted_card_speeds" to JsonArray(c.acceptedCardSpeeds.map(::num)),
            "providers" to JsonObject(c.providers.mapValues { (_, p) ->
                JsonObject(
                    linkedMapOf(
                        "enabled" to JsonPrimitive(p.enabled),
                        "max_rpm" to num(p.maxRpm),
                        "voices" to JsonObject(p.voices.mapValues { JsonPrimitive(it.value) }),
                        "speed_factor" to num(p.speedFactor),
                        "conversation_rate" to num(p.conversationRate),
                    ),
                )
            }),
        ),
    )
}
