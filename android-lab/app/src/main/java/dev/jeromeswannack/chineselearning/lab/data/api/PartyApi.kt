package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/*
 * 🎉 Party games — the host's side (web: api/party.ts; worker routes/party.ts; docs/PARTY_GAMES.md). The family is
 * always on the public web page `/party#<token>`.
 */

@Serializable data class PartyRoomDto(val id: String, val expires_at: Long = 0)
@Serializable data class PartyOpenDto(val room: PartyRoomDto? = null)
@Serializable data class PartyCreatedDto(val room: PartyRoomDto, val token: String, val app_url: String? = null)
@Serializable data class PartyLinkDto(val token: String, val app_url: String? = null)
@Serializable data class PartyJoinDto(val ticket: String, val ws_path: String)
@Serializable data class PartyEndedDto(val ended: Boolean = false)
@Serializable data class PartyRoundBody(val round: Int)
@Serializable data class PartySpeechDto(val audio_base64: String, val content_type: String = "audio/mpeg")
@Serializable data class PartyBetterDto(val better: kotlinx.serialization.json.JsonElement? = null)

private fun path(id: String) = "/api/party/${enc(id)}"

suspend fun Api.openParty(): PartyRoomDto? = get<PartyOpenDto>("/api/party").room
suspend fun Api.createParty(): PartyCreatedDto = post("/api/party")
suspend fun Api.newPartyLink(id: String): PartyLinkDto = post(path(id) + "/link")
suspend fun Api.joinParty(id: String): PartyJoinDto = post(path(id) + "/join")
suspend fun Api.endParty(id: String): PartyEndedDto = post(path(id) + "/end")
/** 🎬 What he said in a round and one better way: the room sends it in the next view. */
suspend fun Api.partyBetter(id: String, round: Int): PartyBetterDto = post(path(id) + "/better", PartyRoundBody(round))

sealed interface PartySpeechResult {
    class Clip(val dto: PartySpeechDto) : PartySpeechResult
    /** The voice service can't: this phone's own voice says it. */
    data class Say(val text: String) : PartySpeechResult
}

/** 🎮 The round's command, spoken. Throws when there is neither a clip nor the words. */
suspend fun Api.partySpeech(id: String, round: Int): PartySpeechResult = try {
    PartySpeechResult.Clip(post(path(id) + "/speech", PartyRoundBody(round)))
} catch (e: HttpException) {
    val say = runCatching { (Json.parseToJsonElement(e.body.orEmpty()).jsonObject["say"] as? JsonPrimitive)?.contentOrNull }.getOrNull()
    if (say.isNullOrBlank()) throw e
    PartySpeechResult.Say(say)
}
