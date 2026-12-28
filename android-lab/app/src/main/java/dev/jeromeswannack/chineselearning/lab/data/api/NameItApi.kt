package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/* 🌍 Name It — a picture hunt as a public game for friends: the owner's side (worker routes/name-it.ts, docs/NAME_IT.md). */

/** NameItShare (shared/name-it/types.ts). `url` only while the game is live. */
@Serializable
data class NameItShareDto(
    val hunt_id: String = "",
    /** making | ready | error | off */
    val status: String,
    val progress: String? = null,
    val error: String? = null,
    val url: String? = null,
    val object_count: Int = 0,
    val left_out: Int = 0,
    val kept_ids: List<String> = emptyList(),
)

@Serializable data class NameItEnvelopeDto(val game: NameItShareDto? = null)

/** `public: true` is the maker's yes to "anyone with the link can see this photo": only the confirm button sends it. */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class PublishNameItBody(val object_ids: List<String>, @EncodeDefault @SerialName("public") val yesPublic: Boolean = true)

private fun gamePath(huntId: String) = "${PictureHuntPaths.hunt(huntId)}/game"

suspend fun Api.nameItShare(huntId: String): NameItShareDto? = get<NameItEnvelopeDto>(gamePath(huntId)).game
suspend fun Api.publishNameIt(huntId: String, objectIds: List<String>): NameItShareDto? =
    post<PublishNameItBody, NameItEnvelopeDto>(gamePath(huntId), PublishNameItBody(objectIds)).game
suspend fun Api.turnOffNameIt(huntId: String): NameItShareDto? = delete<NameItEnvelopeDto>(gamePath(huntId)).game
