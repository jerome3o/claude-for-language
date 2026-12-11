package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.calls.CallGames
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import java.io.File

/*
 * 🤝 In-person games — the host's side (web: api/inPerson.ts; worker routes/in-person.ts;
 * docs/IN_PERSON_GAMES.md). The guest is always the public web page `/play#<token>`.
 */

/** `InPersonGameView`: a game as its host sees it (never the token). */
@Serializable
data class InPersonGameDto(
    val id: String,
    val activity_id: String = "",
    val kind: String = "",
    val title: String = "",
    val title_zh: String? = null,
    val emoji: String = "🎲",
    val guest_name: String? = null,
    val status: String = "waiting",
    val record: Boolean = true,
    /** 🇨🇳 Chinese only (English costs a round a star; this phone listens). */
    val chinese_only: Boolean = false,
    val created_at: Long = 0,
    val started_at: Long? = null,
    val ended_at: Long? = null,
    val expires_at: Long = 0,
    val best_stars: Int? = null,
    /** The session's ActivitySummary (its `lines`, `correct` / `scored`…), as the web shows it. */
    val summary: JsonElement? = null,
    val has_audio: Boolean = false,
    val audio_ms: Long? = null,
)

@Serializable data class InPersonListDto(val games: List<InPersonGameDto> = emptyList())
@Serializable data class InPersonBestsDto(val bests: List<CallGames.GameBest> = emptyList())
@Serializable data class InPersonCreateBody(val activity_id: String, val record: Boolean, val chinese_only: Boolean = false)
@Serializable data class InPersonCreatedDto(val game: InPersonGameDto, val token: String, val app_url: String? = null)
@Serializable data class InPersonGameEnvelope(val game: InPersonGameDto)
@Serializable data class InPersonLinkDto(val token: String, val app_url: String? = null)
@Serializable data class InPersonJoinDto(val ticket: String, val ws_path: String)
@Serializable data class InPersonDeletedDto(val deleted: Boolean = false)

private fun path(id: String) = "/api/in-person/${enc(id)}"

suspend fun Api.inPersonGames(): List<InPersonGameDto> = get<InPersonListDto>("/api/in-person").games
suspend fun Api.inPersonBests(): List<CallGames.GameBest> = get<InPersonBestsDto>("/api/in-person/bests").bests
suspend fun Api.createInPersonGame(activityId: String, record: Boolean, chineseOnly: Boolean = false): InPersonCreatedDto = post("/api/in-person", InPersonCreateBody(activityId, record, chineseOnly))
/** 🎲 A finished round from this (the host's) phone → its ✓ / ● (POST /api/in-person/:id/game-feedback); the details land in the game's history. */
suspend fun Api.postInPersonGameRound(id: String, body: GameRoundBody): GameRoundResultDto = post(path(id) + "/game-feedback", body)
suspend fun Api.inPersonGame(id: String): InPersonGameDto = get<InPersonGameEnvelope>(path(id)).game
suspend fun Api.newInPersonLink(id: String): InPersonLinkDto = post(path(id) + "/link")
suspend fun Api.joinInPersonGame(id: String): InPersonJoinDto = post(path(id) + "/join")
suspend fun Api.endInPersonGame(id: String): InPersonGameDto = post<InPersonGameEnvelope>(path(id) + "/end").game
suspend fun Api.deleteInPersonGame(id: String): InPersonDeletedDto = delete(path(id))

/** The recording (owner only), saved to [dest]. */
suspend fun Api.downloadInPersonAudio(id: String, dest: File) = downloadAuthed("/api/in-person-audio/${enc(id)}", dest)

/** Upload path of the recording (multipart `file` + `ms`, queued through the Outbox). */
fun inPersonAudioPath(id: String) = path(id) + "/audio"
