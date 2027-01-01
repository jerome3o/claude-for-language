package dev.jeromeswannack.chineselearning.lab.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

// Wire shapes of the endpoints the web client's sync uses (see docs in android-lab/README.md).

@Serializable
data class MeDto(
    val id: String,
    val name: String? = null,
    val email: String? = null,
    val new_cards_per_day: Int = 3,
    val secondary_cards_per_day: Int = 6,
    val picture_url: String? = null,
    val is_admin: Boolean = false,
    /** users.role: 'student' | 'tutor' — a tutor account gets the tutor-first shell (ui/nav/NavRole.kt). */
    val role: String? = null,
    /** Settings → App → "Start on": study | students | decks, null = automatic (nav/NavRole.kt resolveLanding). */
    val landing_page: String? = null,
    /** Settings → App → "Use the app as": learner | teacher, null = automatic (core AppModes). */
    val app_mode: String? = null,
    /** The voices this account's conversation exercises use (data/lessons/ConversationVoiceCache.kt). */
    val conversation_voices: List<String>? = null,
    /** Speed / delivery / voices of conversation exercises + where clips come from now (data/lessons/ConversationAudioCache.kt). */
    val conversation_audio: dev.jeromeswannack.chineselearning.lab.data.api.ConversationAudioStateDto? = null,
    /** users.voice_gender (Profile → "Your voice when your messages are read aloud"): male | female | other | null. */
    val voice_gender: String? = null,
    /** A new chat message also sends an e-mail (Settings → Notifications → Chat e-mails; docs/CHAT.md). */
    val email_chat_messages: Boolean = true,
    /** Homework e-mails: "<tutor> sent you homework" + the evening-before reminder (Settings → Notifications; docs/HOMEWORK.md §12). */
    val email_homework: Boolean = true,
    /** "Check my Chinese automatically" in the chat: true / false, null = the default (on unless a tutor account; core SayBetter.settingShown). */
    val chat_auto_check: Boolean? = null,
    /** "Ask Claude answers in": 'zh' | 'en', null = the default (Chinese; core AskClaude). */
    val ask_claude_language: String? = null,
    /** Ask Claude 🎧 Listen first: Claude's Chinese answers arrive hidden (core AskClaude.answerHidden). */
    val ask_claude_listening: Boolean = false,
    /** What my tutor can read of my chats with Claude: card_only (default) | all | none (core claude.TutorVisibility). */
    val claude_tutor_visibility: String? = null,
    /** The budget with who set it (a tutor can change it: shared/decks/tutor-budget.ts); null from an older server. */
    val study_budget: dev.jeromeswannack.chineselearning.lab.data.api.StudyBudgetInfoDto? = null,
    /** "Order new cards by" (shared/decks/new-card-order.ts → core NewCardOrder.parse); null from an older server. */
    val new_card_order: kotlinx.serialization.json.JsonObject? = null,
    /** "Don't show a word's other card types on the same day" (core CardHolds); null from an older server. */
    val bury_siblings: Boolean? = null,
    /** "Skip handwriting exercises" (core Handwriting); null from an older server. */
    val skip_handwriting: Boolean? = null,
    /** "Revision a day": minutes of Today's revision, 0 = Off (core RevisionPool); null from an older server. */
    val revision_box_minutes: Int? = null,
    /** "Revisions in the homework stack a day" (0 = Off; core HomeworkStack). */
    val stack_revisions_a_day: Int? = null,
    /** 🎯 "Mini goal": every 10 / 20 / 30 cards, 0 = Off (core MiniGoal; NULL = 20). */
    val mini_goal: Int? = null,
    /** 🗒️ Today's plan: { steps, set_by } (core DailyPlan.readSteps; data/study/DailyPlanStore.kt); null from an older server. */
    val daily_plan: kotlinx.serialization.json.JsonObject? = null,
    /** "🎧 Real voices (experimental)": what applies (docs/REAL_VOICES.md); null from an older server. */
    val real_voices: Boolean? = null,
    /** "New day starts at" (0–6; core StudyDay); null from an older server. */
    val day_rollover_hour: Int? = null,
    /** "Example sentence style" (standard | everyday | casual; core SentenceStyle); null from an older server. */
    val sentence_style: String? = null,
    /** "Tone check" (fussy | normal | off; core ToneCheck); null from an older server. */
    val tone_check: String? = null,
    /** "Listening speed" (core ListeningSpeed): { target, ramp, ramp_max, ramp_from }; absent from an older server. */
    val listening_speed: kotlinx.serialization.json.JsonElement? = null,
    /** Usage analytics on (Settings → Advanced → "Share usage data"; data/analytics/). */
    val share_usage: Boolean = true,
    /** Word checks: "Check new words for mistakes" — the effective switch (on by default for tutors); null from an older server. */
    val card_check: Boolean? = null,
    /** The account's own choice (null = the default). */
    val card_check_setting: Boolean? = null,
    /** How many voices new sentence clips are spread over (docs/AUDIO.md "Voice pool"); null from an older server. */
    val sentence_voice_pool: Int? = null,
)

@Serializable
data class CardDto(val id: String, val note_id: String, val card_type: String, val created_at: String? = null)

@Serializable
data class NoteDto(
    val id: String,
    val deck_id: String,
    val hanzi: String,
    val pinyin: String = "",
    val english: String = "",
    val audio_url: String? = null,
    val fun_facts: String? = null,
    val context: String? = null,
    val sentence_clue: String? = null,
    val sentence_clue_pinyin: String? = null,
    val sentence_clue_translation: String? = null,
    val sentence_clue_audio_url: String? = null,
    val alternatives: String? = null,
    val created_at: String? = null,
    val updated_at: String? = null,
    /** The learner's "long-term review" choice (1 in, 0 out, null = follow the deck). */
    val long_term: Int? = null,
    /** Word checks: JSON string of NoteCheckIssue[] (shared/cards/check.ts), or null. */
    val check_issues: String? = null,
    /** AI word tags: JSON string of AiWordTags (shared/cards/word-tags-ai.ts), or null. */
    val word_tags: String? = null,
    /** The note's picture (shared/cards/note-image.ts): R2 key, generated | upload, pending | failed. */
    val image_key: String? = null,
    val image_source: String? = null,
    val image_status: String? = null,
    /** ✨ The recording the note was made from (server migration 0168; core RecordingCards), or null. */
    val recording_ref: String? = null,
    val recording_at_ms: Long? = null,
    val recording_title: String? = null,
    /** A Spanish-app note's English gloss (server migration 0176; the Spanish app shows it), or null. */
    val english_gloss: String? = null,
    val cards: List<CardDto> = emptyList(),
)

@Serializable
data class DeckDto(
    val id: String,
    val name: String,
    val description: String? = null,
    val new_cards_per_day: Int = 3,
    val secondary_cards_per_day: Int? = null,
    val study_priority: Int = 0,
    val created_at: String = "",
    val updated_at: String? = null,
    /** The deck's folder (migration 0105), null = Unfiled. */
    val folder_id: String? = null,
    /** A source deck's key (migration 0150; core SourceDecks.kt), null = an ordinary deck. */
    val source_key: String? = null,
    val notes: List<NoteDto> = emptyList(),
)

@Serializable
data class DeletedDto(val deck_ids: List<String> = emptyList(), val note_ids: List<String> = emptyList(), val card_ids: List<String> = emptyList())

@Serializable
data class ChangesDto(
    val decks: List<DeckDto> = emptyList(),
    val notes: List<NoteDto> = emptyList(),
    val cards: List<CardDto> = emptyList(),
    val deleted: DeletedDto = DeletedDto(),
    val server_time: String,
    /** Every deck id the account has, and when that list was taken (ghost decks: [core.GhostDecks]). */
    val live_deck_ids: List<String>? = null,
    val live_deck_ids_at: String? = null,
    /** The account's daily new-card budget, so a tutor's change applies on the next sync (null from an older server). */
    val study_budget: dev.jeromeswannack.chineselearning.lab.data.api.StudyBudgetInfoDto? = null,
    /** "Order new cards by": which new words come first (core NewCardOrder.parse); null from an older server. */
    val new_card_order: kotlinx.serialization.json.JsonObject? = null,
    /** Every folder of the account (all kinds), sent whole: replaces the local copy (null from an older server). */
    val folders: List<dev.jeromeswannack.chineselearning.lab.data.api.FolderDto>? = null,
    /** "⚡ Study it today": the FULL active bump list, replaces the synced rows (null from an older server). */
    val bumps: List<dev.jeromeswannack.chineselearning.lab.data.api.StudyBumpDto>? = null,
    /** "Up next": the ordered list of chosen notes, sent whole (data/upnext/UpNextStore.kt). */
    val up_next: List<dev.jeromeswannack.chineselearning.lab.data.api.UpNextDto>? = null,
    /** Suspend & snooze: every active hold, sent whole (data/holds/HoldStore.kt); null from an older server. */
    val card_holds: List<dev.jeromeswannack.chineselearning.lab.data.api.CardHoldDto>? = null,
    /** "Forget this card": every live forget (the whole list). */
    val card_forgets: List<dev.jeromeswannack.chineselearning.lab.data.api.CardForgetDto>? = null,
    /** "Don't show a word's other card types on the same day"; null from an older server. */
    val bury_siblings: Boolean? = null,
    /** "Skip handwriting exercises" (core Handwriting); null from an older server. */
    val skip_handwriting: Boolean? = null,
    /** "Revision a day": minutes of Today's revision, 0 = Off (core RevisionPool); null from an older server. */
    val revision_box_minutes: Int? = null,
    /** "Revisions in the homework stack a day" (0 = Off; core HomeworkStack). */
    val stack_revisions_a_day: Int? = null,
    /** 🎯 "Mini goal": every 10 / 20 / 30 cards, 0 = Off (core MiniGoal; NULL = 20). */
    val mini_goal: Int? = null,
    /** 🗒️ Today's plan: { steps, set_by } (core DailyPlan.readSteps; data/study/DailyPlanStore.kt); null from an older server. */
    val daily_plan: kotlinx.serialization.json.JsonObject? = null,
    /** "New day starts at" (0–6; core StudyDay); null from an older server. */
    val day_rollover_hour: Int? = null,
    /** "Example sentence style" (standard | everyday | casual; core SentenceStyle); null from an older server. */
    val sentence_style: String? = null,
    /** "Tone check" (fussy | normal | off; core ToneCheck); null from an older server. */
    val tone_check: String? = null,
    /** "Listening speed" (core ListeningSpeed): { target, ramp, ramp_max, ramp_from }; absent from an older server. */
    val listening_speed: kotlinx.serialization.json.JsonElement? = null,
)

@Serializable
data class EventDto(
    val id: String,
    val card_id: String,
    val rating: Int,
    val reviewed_at: String,
    val time_spent_ms: Long? = null,
    val user_answer: String? = null,
    val created_at: String? = null,
)

@Serializable
data class EventsPageDto(val events: List<EventDto> = emptyList(), val has_more: Boolean = false)

@Serializable
data class UploadDto(val events: List<EventDto>)

/** POST /api/reviews: events whose card is not in the account come back as `orphan_event_ids`. */
@Serializable
data class UploadResultDto(val orphan_event_ids: List<String> = emptyList())

@Serializable
data class SentenceDto(
    val id: String,
    val note_id: String,
    val position: Int = 0,
    val hanzi: String,
    val pinyin: String? = null,
    val translation: String? = null,
    val audio_url: String? = null,
    val focus: String? = null,
    val focus_note: String? = null,
    /** 1 = the card's own sentence row (`<note>-card`, migration 0154). */
    val is_card: Int? = 0,
)

/**
 * [note_ids] = every note whose rows these are, one left with no row included (a removed card sentence) —
 * replace them whole. Null on a full dump (no cursor) and from an older server.
 */
@Serializable
data class SentencesPageDto(
    val sentences: List<SentenceDto> = emptyList(),
    val note_ids: List<String>? = null,
    val server_time: String? = null,
    /** Paged sync (`limit` sent): set while more notes follow — ask again with `after` = this. */
    val next: String? = null,
)

class UnauthorizedException : IOException("Signed out")
/** A non-2xx answer. [body] is the full response body when known (see data/api/Http.kt `serverMessage()`). */
class HttpException(val code: Int, message: String, val body: String? = null) : IOException("HTTP $code: $message")

/**
 * The API client. Sync's own calls are below; features add theirs as extension
 * functions in data/api/<Feature>Api.kt on top of the generic helpers in
 * data/api/Http.kt (`get` / `post` / `put` / `patch` / `delete` / `send` / `upload`).
 */
class Api(
    primaryBase: String = ServerConfig.API_BASE,
    /** The original workers.dev host, used for the rest of the run if [primaryBase] can't be reached (data/ApiHosts.kt). */
    fallbackBase: String? = if (primaryBase == ServerConfig.API_BASE) ServerConfig.API_BASE_FALLBACK else null,
    private val tokenProvider: () -> String?,
) {
    // Unit tests: production is out of reach before the client below is built (data/ProductionApiGuard.kt).
    init { ProductionApiGuard.installIfTesting() }

    /** Which of the API's two hosts this run uses (data/ApiHosts.kt). */
    val hosts = ApiHosts(primaryBase, fallbackBase)

    /** The API's base URL NOW: the primary host, or the fallback once this run moved to it. */
    val baseUrl: String get() = hosts.current
    val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

    /**
     * Told about every answer from OUR API to a request that carried the session (never Soniox,
     * never a request without a token): 401 → the signed-out state, anything else → it works
     * (data/auth/SessionHealth.kt). One interceptor sees every call, whichever helper made it.
     */
    interface AuthListener {
        fun unauthorized(path: String)
        fun authorized(path: String)
    }

    @Volatile var authListener: AuthListener? = null

    val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val req = chain.request()
            val res = chain.proceed(req)
            val listener = authListener
            if (listener != null && req.header("Authorization") != null && hosts.isOurs(req.url.toString())) {
                runCatching { if (res.code == 401) listener.unauthorized(req.url.encodedPath) else if (res.isSuccessful) listener.authorized(req.url.encodedPath) }
            }
            res
        }
        // After the auth listener: it sees the request as built (primary host) and the answer from
        // whichever host gave it.
        .addInterceptor(hosts.interceptor)
        .build()

    fun request(path: String): Request.Builder {
        val b = Request.Builder().url("$baseUrl$path")
        tokenProvider()?.let { b.header("Authorization", "Bearer $it") }
        return b
    }

    private suspend fun <T> call(req: Request, serializer: KSerializer<T>): T = withContext(Dispatchers.IO) {
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (res.code == 401) throw UnauthorizedException()
            if (!res.isSuccessful) throw HttpException(res.code, body.take(200))
            json.decodeFromString(serializer, body)
        }
    }

    private suspend fun status(req: Request): Int = withContext(Dispatchers.IO) {
        http.newCall(req).execute().use { res ->
            if (res.code == 401) throw UnauthorizedException()
            res.code
        }
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    suspend fun me(): MeDto = call(request("/api/auth/me").build(), MeDto.serializer())

    /** /api/auth/me with a session that isn't stored yet (a sign-in deciding same / different account). */
    suspend fun me(token: String): MeDto =
        call(Request.Builder().url("$baseUrl/api/auth/me").header("Authorization", "Bearer $token").build(), MeDto.serializer())

    /** POST /api/auth/logout with that session (a sign-in given back: "Sign back in as …"). Best effort. */
    suspend fun revoke(token: String) {
        runCatching {
            withContext(Dispatchers.IO) {
                http.newCall(Request.Builder().url("$baseUrl/api/auth/logout").header("Authorization", "Bearer $token").post(ByteArray(0).toRequestBody(null)).build()).execute().close()
            }
        }
    }

    suspend fun decks(): List<DeckDto> = call(request("/api/decks").build(), ListSerializer(DeckDto.serializer()))

    /** Deck with its notes and their cards; null when it was deleted meanwhile. */
    suspend fun deck(id: String): DeckDto? = try {
        call(request("/api/decks/${enc(id)}").build(), DeckDto.serializer())
    } catch (e: HttpException) {
        if (e.code == 404) null else throw e
    }

    suspend fun changes(sinceMs: Long): ChangesDto = call(request("/api/sync/changes?since=$sinceMs").build(), ChangesDto.serializer())

    /** Uploads a batch; returns the ids the server refused (their card is not in the account). */
    suspend fun uploadEvents(events: List<EventDto>): List<String> {
        val body = json.encodeToString(UploadDto.serializer(), UploadDto(events)).toRequestBody(JSON)
        // Idempotent: events are deduplicated by id, so the host fallback may send it again (ApiHosts).
        return call(request("/api/reviews").post(body).tag(ApiHosts.Idempotent::class.java, ApiHosts.Idempotent).build(), UploadResultDto.serializer()).orphan_event_ids
    }

    suspend fun events(since: String, afterId: String?, limit: Int = 1000): EventsPageDto {
        val q = StringBuilder("/api/reviews?since=${enc(since)}&limit=$limit")
        if (afterId != null) q.append("&after_id=${enc(afterId)}")
        return call(request(q.toString()).build(), EventsPageDto.serializer())
    }

    /** Undo of an already-synced review. 404 = already gone, which is fine. */
    suspend fun deleteEvent(id: String) {
        val code = status(request("/api/reviews/${enc(id)}").delete().build())
        if (code !in 200..299 && code != 404) throw HttpException(code, "delete failed")
    }

    /** One page of GET /api/sentences/changes: at most [limit] notes' rows after note id [after] (SentencePaging.kt). */
    suspend fun sentences(since: String?, after: String? = null, limit: Int? = null): SentencesPageDto {
        val query = listOfNotNull(since?.let { "since=${enc(it)}" }, after?.let { "after=${enc(it)}" }, limit?.let { "limit=$it" })
        return call(request("/api/sentences/changes" + (if (query.isEmpty()) "" else "?" + query.joinToString("&"))).build(), SentencesPageDto.serializer())
    }

    /**
     * The headers a request to [url] needs: the session for our own API (so person-made media —
     * recordings, lesson answers, call audio, uploaded card photos — downloads and streams; the
     * server answers 401 to an anonymous request for those since Oct 2026, docs/AUDIO.md
     * "Private media"), nothing for any other host.
     */
    fun mediaHeaders(url: String): Map<String, String> {
        if (!hosts.isOurs(url)) return emptyMap()
        val token = tokenProvider() ?: return emptyMap()
        return mapOf("Authorization" to "Bearer $token")
    }

    /** Downloads an R2 object (a clip, a picture, a recording) into [dest]; the session goes with it to our API. */
    suspend fun download(url: String, dest: File) = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(url)
        mediaHeaders(url).forEach { (k, v) -> req.header(k, v) }
        http.newCall(req.build()).execute().use { res ->
            if (!res.isSuccessful) throw HttpException(res.code, url)
            // Unique temp name: the card and the background prefetch may fetch the same clip at once.
            val tmp = File(dest.parentFile, dest.name + "." + java.util.UUID.randomUUID().toString().take(8) + ".part")
            try {
                res.body!!.byteStream().use { input -> tmp.outputStream().use { input.copyTo(it) } }
                if (!tmp.renameTo(dest)) throw IOException("rename failed")
            } finally {
                tmp.delete()
            }
        }
    }

    private companion object {
        val JSON = "application/json".toMediaType()
    }
}
