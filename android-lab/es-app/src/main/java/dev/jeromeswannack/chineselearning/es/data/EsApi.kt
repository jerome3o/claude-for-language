package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.get
import dev.jeromeswannack.chineselearning.lab.data.api.post
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import okhttp3.Request

/*
 * The Spanish app's own endpoints (worker routes/es/, docs/SPANISH_APP.md), on the shared API client
 * (:app-common data/Api.kt). Everything else it needs — /api/auth/…, /api/decks, /api/reviews — is the
 * same sync API the Lab app uses.
 */

/** GET /api/es/me — the Spanish account and its languages. Unknown fields are ignored. */
@Serializable
data class EsMeDto(
    val id: String? = null,
    val email: String? = null,
    val name: String? = null,
    /** 'es' — this account belongs to the Spanish app. */
    val app: String? = null,
    /** The language studied ('es') and the language of the interface and explanations ('zh'). */
    val study_lang: String? = null,
    val support_lang: String? = null,
)

suspend fun Api.esMe(): EsMeDto = get("/api/es/me")

/**
 * GET /api/es/me with a session that isn't stored yet (a sign-in checking it got the SPANISH account):
 * the account, or null when the server refuses it for the Spanish app (a 403 for a Chinese account's
 * session; 404 from a server without the Spanish routes). Throws on no connection.
 */
suspend fun Api.esMeWith(token: String): EsMeDto? = withContext(Dispatchers.IO) {
    val req = Request.Builder().url("$baseUrl/api/es/me").header("Authorization", "Bearer $token").build()
    http.newCall(req).execute().use { res ->
        if (!res.isSuccessful) return@use null
        val me = json.decodeFromString(EsMeDto.serializer(), res.body?.string().orEmpty().ifBlank { "{}" })
        me.takeIf { it.app == null || it.app == "es" }
    }
}

/**
 * POST /api/es/notes — a Spanish note through the server's content service (the Spanish card standard;
 * missing fields may be filled by the server). [es] = the Spanish text, [zh] = the meaning in Chinese.
 */
@Serializable
data class NewEsNote(
    val deck_id: String? = null,
    val es: String,
    val zh: String? = null,
    val explanation: String? = null,
    val sentence: String? = null,
)

suspend fun Api.createEsNote(note: NewEsNote): JsonObject = post("/api/es/notes", note)
