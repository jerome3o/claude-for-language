package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * 🀄 Port of shared/mahjong/call.ts — mahjong in a call: the public side the activity session carries, which seats
 * each role plays, and the client → room ops (`{ type: "mahjong", session_id, op }`, CallProtocol). The room decides
 * everything; the Lab only renders its own [MahjongView].
 */
@Serializable
data class MahjongPublic(
    val status: String = "lobby",
    val seats: Int = 2,
    val rules: MahjongRules = MahjongRulesKit.preset(MahjongRulesKit.DEFAULT_PRESET),
    @SerialName("game_id") val gameId: String? = null,
    val hands: Int = 0,
    val scores: List<Int> = emptyList(),
    val log: List<String> = emptyList(),
)

object MahjongCall {
    const val ACTIVITY_ID = "mahjong"

    fun lobby(): MahjongPublic = MahjongPublic()

    /** `seatRoles`: 2 seats → a, b; 4 seats → a, b, a, b. */
    fun seatRoles(seats: Int): List<String> = if (seats == 4) listOf("a", "b", "a", "b") else listOf("a", "b")

    /** `seatsForRoles`: the seats the holder of these roles plays (a solo caller holds both → every seat). */
    fun seatsForRoles(roles: List<String>, seats: Int): List<Int> = seatRoles(seats).mapIndexedNotNull { i, r -> if (r in roles) i else null }

    private val json = Json { encodeDefaults = true; explicitNulls = false }

    fun configOp(seats: Int, rules: MahjongRules): JsonObject = buildJsonObject {
        put("op", "config")
        put("seats", seats)
        put("rules", json.encodeToJsonElement(MahjongRules.serializer(), rules))
    }

    fun startOp(): JsonObject = buildJsonObject { put("op", "start") }
    fun tickOp(): JsonObject = buildJsonObject { put("op", "tick") }
    fun lobbyOp(): JsonObject = buildJsonObject { put("op", "lobby") }
    /** Deal the next hand after hand `hand` of game `gameId` ended. */
    fun nextHandOp(gameId: String, hand: Int): JsonObject = buildJsonObject {
        put("op", "next_hand")
        put("game_id", gameId)
        put("hand", hand)
    }

    /** A move made on view `gameId` / `hand` / `v` (the room refuses it once the game has moved past that view). */
    fun actOp(seat: Int, action: MahjongAction, gameId: String, hand: Int, v: Int): JsonObject = buildJsonObject {
        put("op", "act")
        put("seat", seat)
        put("action", json.encodeToJsonElement(MahjongAction.serializer(), action))
        put("game_id", gameId)
        put("hand", hand)
        put("v", v)
    }
}
