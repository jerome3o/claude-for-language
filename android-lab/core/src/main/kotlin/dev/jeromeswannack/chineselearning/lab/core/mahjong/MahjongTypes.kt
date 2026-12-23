package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * 🀄 Port of shared/mahjong/types.ts. The engine mutates a private copy ([MahjongGame.deepCopy]); lists are
 * immutable and always replaced, never changed in place, so a copy of each object level is a deep copy.
 */
@Serializable
data class Meld(
    var type: String,
    var tiles: List<String>,
    val concealed: Boolean = false,
    val from: Int = -1,
    val claimed: String? = null,
)

@Serializable
data class SeatState(
    var hand: List<String> = emptyList(),
    var drawn: String? = null,
    var melds: List<Meld> = emptyList(),
    var discards: List<String> = emptyList(),
    var taken: List<Int> = emptyList(),
    var flowers: List<String> = emptyList(),
    var ready: Boolean = false,
    @SerialName("void_suit") var voidSuit: String? = null,
    var won: Boolean = false,
    var score: Int = 0,
) {
    fun deepCopy() = copy(melds = melds.map { it.copy() })
}

@Serializable
data class ClaimOption(val win: Boolean = false, val pung: Boolean = false, val kong: Boolean = false, val chows: List<List<String>> = emptyList())

@Serializable
data class ClaimResponse(val type: String, val tiles: List<String>? = null)

@Serializable
data class ClaimWindow(
    val tile: String,
    val from: Int,
    val rob: Boolean = false,
    val options: List<ClaimOption?> = emptyList(),
    var responses: List<ClaimResponse?> = emptyList(),
    val deadline: Long = 0,
    /** The window never closes before this (a call's pause after every discard; 0 = none). */
    val until: Long = 0,
)

@Serializable
data class LastEvent(val seat: Int, val type: String, val tile: String? = null)

@Serializable
data class ScoreItem(
    val id: String, val zh: String, val pinyin: String, val en: String, val fan: Int, val count: Int = 1,
    /** Money table: 块 added before the doubling (each, times [count]): a flower, a kong. */
    val add: Int = 0,
)

/** Money table: each payer pays [each] = ([base] + [flowers]) × 2 for each of the [doubles], in 块. */
@Serializable
data class MoneyScore(val base: Int = 1, val flowers: Int = 0, val doubles: Int = 0, val each: Int = 1)

@Serializable
data class HandScore(
    val items: List<ScoreItem> = emptyList(),
    val fan: Int = 0,
    @SerialName("raw_fan") val rawFan: Int = 0,
    val shape: String = "standard",
    @SerialName("win_kind") val winKind: Int = -1,
    /** Money table only: what each payer pays. */
    val money: MoneyScore? = null,
)

@Serializable
data class WinRecord(
    val seat: Int,
    val from: Int,
    val tile: String,
    @SerialName("self_draw") val selfDraw: Boolean = false,
    val score: HandScore = HandScore(),
    val deltas: List<Int> = emptyList(),
)

@Serializable
data class HandResult(
    val outcome: String,
    val wins: List<WinRecord> = emptyList(),
    val deltas: List<Int> = emptyList(),
    val hands: List<List<String>> = emptyList(),
    @SerialName("ready_at_draw") val readyAtDraw: List<Boolean> = emptyList(),
)

@Serializable
data class MahjongGame(
    val id: String,
    val seed: String,
    /** Walls from a CSPRNG, not the seed (games between people; solo / parity: false). */
    @SerialName("secure_wall") val secureWall: Boolean = false,
    /** > 0: every discard opens a claim window at least this long, claimable or not (calls). 0: solo. */
    @SerialName("pause_ms") val pauseMs: Long = 0,
    var v: Int = 0,
    val rules: MahjongRules,
    val seats: Int,
    @SerialName("hand_no") var handNo: Int = 1,
    var dealer: Int = 0,
    var rotations: Int = 0,
    var streak: Int = 0,
    var wall: List<String> = emptyList(),
    var bao: String? = null,
    var seat: List<SeatState> = emptyList(),
    var turn: Int = 0,
    var phase: String = "play",
    var claim: ClaimWindow? = null,
    @SerialName("after_kong") var afterKong: Boolean = false,
    @SerialName("kong_discard") var kongDiscard: Boolean = false,
    var last: LastEvent? = null,
    var wins: List<WinRecord> = emptyList(),
    @SerialName("hand_deltas") var handDeltas: List<Int> = emptyList(),
    var result: HandResult? = null,
) {
    fun deepCopy() = copy(seat = seat.map { it.deepCopy() }, claim = claim?.copy())
}

/** `MahjongAction`. */
@Serializable
data class MahjongAction(
    val type: String,
    val suit: String? = null,
    val tile: String? = null,
    val ready: Boolean? = null,
    val tiles: List<String>? = null,
)
