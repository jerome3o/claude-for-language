package dev.jeromeswannack.chineselearning.es.ui.roleplay

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.delete
import dev.jeromeswannack.chineselearning.lab.data.api.get
import dev.jeromeswannack.chineselearning.lab.data.api.post
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/*
 * 情景对话 — the worker's /api/es/roleplay (routes/es/roleplay.ts, docs/SPANISH_APP.md "情景对话 voice
 * role-play"). Every call needs the network; the screen says so calmly when there is none.
 */

@Serializable
data class RolePlayConversationDto(
    val id: String,
    val title: String = "",
    val scenario_id: String = "",
    val level: String = "A2",
    val custom: String? = null,
    val created_at: String? = null,
    val last_message_at: String? = null,
    val turns: Int = 0,
    val ended: Boolean = false,
)

@Serializable
data class RolePlayLineDto(val id: String? = null, val text: String = "")

/** Claude's line in her es-ES voice: an MP3, base64 (made at interactive priority, sent with the line). */
@Serializable
data class RolePlayAudioDto(val mime: String = "audio/mpeg", val base64: String = "", val voice: String? = null)

@Serializable
data class RolePlayStartBody(val scenario_id: String, val level: String, val custom: String? = null, val client_id: String)

@Serializable
data class RolePlayStartDto(val conversation: RolePlayConversationDto, val line: RolePlayLineDto, val audio: RolePlayAudioDto? = null, val audio_error: String? = null)

@Serializable
data class RolePlayTurnBody(val text: String, val client_id: String, val unsure: List<String> = emptyList())

@Serializable
data class RolePlayTurnDto(val said: RolePlayLineDto, val line: RolePlayLineDto, val audio: RolePlayAudioDto? = null, val audio_error: String? = null)

/** One thing to say better: her words ('' = a useful phrase she didn't use), the natural Castilian, its meaning, why. */
@Serializable
data class RolePlayCorrectionDto(val said: String = "", val better: String = "", val meaning: String = "", val why: String = "")

@Serializable
data class RolePlaySummaryDto(val overall: String = "", val corrections: List<RolePlayCorrectionDto> = emptyList())

@Serializable
data class RolePlayEndDto(val summary: RolePlaySummaryDto, /** Corrections already made into cards. */ val added: List<Int> = emptyList())

@Serializable
data class RolePlayListDto(val conversations: List<RolePlayConversationDto> = emptyList())

@Serializable
data class RolePlayMessageDto(val id: String, val role: String, val text: String, val unsure: List<String> = emptyList())

@Serializable
data class RolePlayDetailDto(
    val conversation: RolePlayConversationDto,
    val messages: List<RolePlayMessageDto> = emptyList(),
    val summary: RolePlaySummaryDto? = null,
    val added: List<Int> = emptyList(),
)

/** What the role-play screens need from the server (a fake in the tests). */
interface RolePlayBackend {
    suspend fun list(): List<RolePlayConversationDto>
    suspend fun start(scenarioId: String, level: String, custom: String?, clientId: String): RolePlayStartDto
    suspend fun detail(id: String): RolePlayDetailDto
    /** [unsure] = the spans speech recognition was unsure of (Soniox confidence): the summary won't "correct" them. */
    suspend fun turn(id: String, text: String, clientId: String, unsure: List<String> = emptyList()): RolePlayTurnDto
    suspend fun end(id: String): RolePlayEndDto
    suspend fun delete(id: String)
    /**
     * "＋ 加成口语卡片": POST /api/es/roleplay/:id/corrections/:i/card — the correction as a Spanish note, made ONCE
     * by the server however often it is tapped (the Spanish card standard; Claude writes the example sentence).
     */
    suspend fun addCard(id: String, index: Int)
}

class ApiRolePlayBackend(private val api: Api) : RolePlayBackend {
    override suspend fun list(): List<RolePlayConversationDto> = api.get<RolePlayListDto>("/api/es/roleplay").conversations
    override suspend fun start(scenarioId: String, level: String, custom: String?, clientId: String): RolePlayStartDto =
        api.post("/api/es/roleplay", RolePlayStartBody(scenarioId, level, custom, clientId))
    override suspend fun detail(id: String): RolePlayDetailDto = api.get("/api/es/roleplay/$id")
    override suspend fun turn(id: String, text: String, clientId: String, unsure: List<String>): RolePlayTurnDto =
        api.post("/api/es/roleplay/$id/turns", RolePlayTurnBody(text, clientId, unsure))
    override suspend fun end(id: String): RolePlayEndDto = api.post("/api/es/roleplay/$id/end")
    override suspend fun delete(id: String) {
        api.delete<JsonObject>("/api/es/roleplay/$id")
    }
    override suspend fun addCard(id: String, index: Int) {
        api.post<JsonObject>("/api/es/roleplay/$id/corrections/$index/card")
    }
}
