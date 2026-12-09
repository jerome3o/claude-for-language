package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.analytics.AnalyticsEvents
import dev.jeromeswannack.chineselearning.lab.core.analytics.AnalyticsPrivacy
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.send
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.util.UUID

/**
 * The Spanish app's usage events (docs/ANALYTICS.md): the `es.*` lines of the shared catalogue (core
 * AnalyticsEvents, parity-tested with shared/analytics/events.ts), platform `es-android`. Props go through
 * core AnalyticsPrivacy.sanitizeProps (ids, enums, counts only) BEFORE they are queued; the queue is a file
 * (offline-first) uploaded to POST /api/me/usage-events after a sync. Off when the account doesn't share
 * usage data (MeDto.share_usage). Never throws.
 */
class EsAnalytics(dir: File, private val appVersion: String, private val enabled: () -> Boolean) {
    private val file = File(dir, "es-usage-events.jsonl")
    private val lock = Any()
    private val upload = Mutex()
    private val session = "s-" + UUID.randomUUID().toString().take(12)

    fun track(event: String, props: Map<String, Any?> = emptyMap(), nowMs: Long = System.currentTimeMillis()) {
        try {
            if (!enabled() || !AnalyticsEvents.isClientEvent(event)) return
            val clean = AnalyticsPrivacy.sanitizeProps(event, props)
            val row = buildJsonObject {
                put("id", "es-" + UUID.randomUUID().toString())
                put("ts", Js.toIsoString(nowMs))
                put("event", event)
                put("props", JsonObject(clean.mapValues { (_, v) -> json(v) }))
                put("session_id", session)
                put("platform", PLATFORM)
                put("app_version", appVersion)
            }
            synchronized(lock) {
                if (file.length() < MAX_BYTES) file.appendText(row.toString() + "\n")
            }
        } catch (_: Throwable) {
        }
    }

    /** What waits to go up (tests, the debug view). */
    fun queued(): List<JsonObject> = synchronized(lock) {
        if (!file.exists()) return emptyList()
        file.readLines().mapNotNull { runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull() }
    }

    /** Uploads the queue (500 at a time); forgets what the server answered 2xx to. Never throws. */
    suspend fun flush(api: Api) = withContext(Dispatchers.IO) {
        upload.withLock {
            try {
                val rows = queued()
                if (rows.isEmpty()) return@withLock
                for (chunk in rows.chunked(500)) {
                    val res = api.send("POST", "/api/me/usage-events", buildJsonObject { put("events", JsonArray(chunk)) }.toString())
                    if (!res.ok) return@withLock
                }
                synchronized(lock) {
                    // Keep anything tracked while uploading.
                    val sent = rows.size
                    val now = queued()
                    file.writeText(now.drop(sent).joinToString("") { it.toString() + "\n" })
                }
            } catch (_: Throwable) {
            }
        }
    }

    fun clear() = synchronized(lock) { runCatching { file.delete() } }

    private fun json(v: Any?): JsonElement = when (v) {
        null -> JsonNull
        is Boolean -> JsonPrimitive(v)
        is Number -> JsonPrimitive(v)
        else -> JsonPrimitive(v.toString())
    }

    companion object {
        const val PLATFORM = "es-android"
        private const val MAX_BYTES = 2_000_000L
    }
}
