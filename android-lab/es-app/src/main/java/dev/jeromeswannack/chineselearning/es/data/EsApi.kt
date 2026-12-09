package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.StudyBumpDto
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
 * the account, or null when the server says it is NOT one — 403 (`wrong_app`: a Chinese account's session),
 * 404 (a server without the Spanish routes) or an account of another app. Anything else (5xx, 429, 408…)
 * throws [HttpException], and no connection an IOException: the sign-in then says "check your connection"
 * and never revokes a good session.
 */
suspend fun Api.esMeWith(token: String): EsMeDto? = withContext(Dispatchers.IO) {
    val req = Request.Builder().url("$baseUrl/api/es/me").header("Authorization", "Bearer $token").build()
    http.newCall(req).execute().use { res ->
        val body = res.body?.string().orEmpty()
        when {
            res.code == 403 || res.code == 404 -> null
            !res.isSuccessful -> throw HttpException(res.code, body.take(200), body)
            else -> json.decodeFromString(EsMeDto.serializer(), body.ifBlank { "{}" }).takeIf { it.app == null || it.app == "es" }
        }
    }
}

/**
 * POST /api/es/notes — a Spanish note through the server's content service (the Spanish card standard;
 * empty fields are written by Claude). [spanish] = the Spanish text, [meaning] = its meaning in Chinese,
 * [explanation] in Chinese, [sentence] a short Spanish sentence + [sentence_translation] in Chinese.
 * No [deck_id] = the account's first deck. Not used by a screen yet (wave 2: 「我没说出口的话」).
 */
@Serializable
data class NewEsNote(
    val spanish: String,
    val meaning: String? = null,
    val explanation: String? = null,
    val sentence: String? = null,
    val sentence_translation: String? = null,
    /** An optional English gloss (server notes.english_gloss), shown small under the Chinese meaning. */
    val english: String? = null,
    val deck_id: String? = null,
)

/** 201 `{ note, deck: { id, name }, filled }` — the note in the sync's shape, with its 3 cards. */
@Serializable
data class EsNoteCreatedDto(
    val note: dev.jeromeswannack.chineselearning.lab.data.NoteDto,
    val deck: JsonObject? = null,
    val filled: Boolean = false,
)

suspend fun Api.createEsNote(note: NewEsNote): EsNoteCreatedDto = post("/api/es/notes", note)

/** GET /api/me/bumps — "⚡ first today": the account's active bumps (her own Claude's es_study_today, docs/SPANISH_APP.md). */
@Serializable
data class EsBumpsDto(val bumps: List<StudyBumpDto> = emptyList())

suspend fun Api.esStudyBumps(): List<StudyBumpDto> = get<EsBumpsDto>("/api/me/bumps").bumps
