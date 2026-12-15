package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** /admin/audio (shared/tts/config.ts, voicePool.ts, frontend/src/utils/ttsOrder.ts) — parity/fixtures/tts-admin.ts. */
class TtsAdminParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "tts-admin.json").readText()).jsonObject
    }

    private fun num(e: JsonElement?): Double = e!!.jsonPrimitive.content.let { if (it == "NaN") Double.NaN else it.toDouble() }
    private fun strs(e: JsonElement?): List<String> = e!!.jsonArray.map { it.jsonPrimitive.content }

    private fun config(o: JsonObject): TtsSettings.Config = TtsSettings.Config(
        storedOrder = strs(o["stored_order"]),
        liveOrder = strs(o["live_order"]),
        upgradeBackupClips = o["upgrade_backup_clips"]!!.jsonPrimitive.boolean,
        upgradeBackupWindowDays = o["upgrade_backup_window_days"].let { if (it == null || it is JsonNull) null else num(it) },
        voicePool = o["voice_pool"]!!.jsonArray.map { v -> v.jsonObject.let { TtsSettings.PoolVoice(it["id"]!!.jsonPrimitive.content, num(it["speed_factor"])) } },
        cardSpeed = num(o["card_speed"]),
        acceptedCardSpeeds = o["accepted_card_speeds"]!!.jsonArray.map(::num),
        providers = o["providers"]!!.jsonObject.mapValues { (_, p) ->
            val po = p.jsonObject
            TtsSettings.ProviderConfig(
                enabled = po["enabled"]!!.jsonPrimitive.boolean,
                maxRpm = num(po["max_rpm"]),
                voices = po["voices"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content },
                speedFactor = num(po["speed_factor"]),
                conversationRate = num(po["conversation_rate"]),
            )
        }.let { LinkedHashMap(it) },
    )

    private fun pool(e: JsonElement?) = e!!.jsonArray.map { v -> v.jsonObject.let { TtsSettings.PoolVoice(it["id"]!!.jsonPrimitive.content, num(it["speed_factor"])) } }

    @Test fun theDefaultsMatch() {
        val d = config(fixture["catalogue"]!!.jsonObject["defaults"]!!.jsonObject)
        assertEquals(d, TtsSettings.DEFAULT)
    }

    @Test fun cataloguesMatch() {
        val cat = fixture["catalogue"]!!.jsonObject
        fun voices(key: String) = cat[key]!!.jsonArray.map { v ->
            val o = v.jsonObject
            TtsSettings.Voice(o["id"]!!.jsonPrimitive.content, o["name"]!!.jsonPrimitive.content, o["gender"]!!.jsonPrimitive.content, o["note"]?.jsonPrimitive?.contentOrNull, o["fixed_rate"]?.jsonPrimitive?.booleanOrNull ?: false)
        }
        assertEquals(voices("minimax"), TtsSettings.MINIMAX_VOICES)
        assertEquals(voices("azure"), TtsSettings.AZURE_VOICES)
        assertEquals(voices("google"), TtsSettings.GOOGLE_VOICES)
        assertEquals(voices("pool"), TtsSettings.MINIMAX_POOL_VOICES)
        assertEquals(cat["removed"]!!.jsonArray.map { it.jsonObject["id"]!!.jsonPrimitive.content to it.jsonObject["reason"]!!.jsonPrimitive.content }, TtsSettings.REMOVED_MINIMAX_VOICES.map { it.id to it.reason })
        assertEquals(cat["names"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }, TtsSettings.PROVIDER_NAMES)
        for ((id, r) in cat["rate_range"]!!.jsonObject) {
            val o = r.jsonObject
            assertEquals(TtsSettings.RateRange(num(o["min"]), num(o["max"]), num(o["good_min"]), num(o["good_max"])), TtsSettings.PROVIDER_RATE_RANGE[id])
        }
    }

    @Test fun draftsValidateRateAndPoolLikeTheWeb() {
        val drafts = fixture["drafts"]!!.jsonArray.map { it.jsonObject }
        assertTrue(drafts.size >= 500)
        var withProblems = 0
        for ((i, d) in drafts.withIndex()) {
            val c = config(d["draft"]!!.jsonObject)
            val expected = strs(d["problems"])
            if (expected.isNotEmpty()) withProblems++
            assertEquals(expected, TtsSettings.problems(c), "draft $i")
            val rates = d["rates"]!!.jsonArray.map { r -> r.jsonArray.map(::num) }
            TtsSettings.PROVIDERS.forEachIndexed { pi, id ->
                assertEquals(rates[pi], listOf(0.6, 0.8, 0.9).map { TtsSettings.providerRate(c.provider(id), it) }, "draft $i rate $id")
            }
            assertEquals(pool(d["pool"]), TtsSettings.effectiveVoicePool(c), "draft $i pool")
            assertEquals(d["same"]!!.jsonPrimitive.boolean, TtsSettings.same(TtsSettings.DEFAULT, c), "draft $i same")
        }
        assertTrue(withProblems in 100 until drafts.size, "both valid and invalid drafts")
    }

    @Test fun orderMovesMatch() {
        for (o in fixture["orders"]!!.jsonArray.map { it.jsonObject }) {
            val order = strs(o["order"])
            val id = o["id"]!!.jsonPrimitive.content
            assertEquals(strs(o["up"]), TtsSettings.moveProvider(order, id, -1))
            assertEquals(strs(o["down"]), TtsSettings.moveProvider(order, id, 1))
            assertEquals(strs(o["include"]), TtsSettings.toggleProvider(order, id, true))
            assertEquals(strs(o["exclude"]), TtsSettings.toggleProvider(order, id, false))
            val rows = o["rows"]!!.jsonArray.map { r -> r.jsonObject.let { TtsSettings.OrderRow(it["id"]!!.jsonPrimitive.content, it["included"]!!.jsonPrimitive.boolean, it["position"]!!.jsonPrimitive.intOrNull) } }
            assertEquals(rows, TtsSettings.orderRows(order))
        }
    }

    @Test fun poolTogglesAndVoiceNamesMatch() {
        val catalogueOrder = TtsSettings.MINIMAX_POOL_VOICES.map { it.id }
        for (p in fixture["pool"]!!.jsonArray.map { it.jsonObject }) {
            val start = pool(p["start"])
            val id = p["id"]!!.jsonPrimitive.content
            val house = p["house"]!!.jsonPrimitive.content
            assertEquals(pool(p["toggled"]), TtsSettings.togglePoolVoice(start, id, p["on"]!!.jsonPrimitive.boolean, house, catalogueOrder))
            assertEquals(pool(p["speed"]), TtsSettings.setPoolSpeed(start, id, 1.15))
        }
        for (v in fixture["voices"]!!.jsonArray.map { it.jsonObject }) {
            val id = v["id"]!!.jsonPrimitive.content
            assertEquals(v["gender"]!!.jsonPrimitive.content, TtsSettings.poolVoiceGender(id), id)
            assertEquals(v["name"]!!.jsonPrimitive.content, TtsSettings.poolVoiceName(id), id)
        }
    }
}
