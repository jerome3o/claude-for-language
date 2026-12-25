package dev.jeromeswannack.chineselearning.lab.core.party

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * 🎉 Party games (docs/PARTY_GAMES.md): what the PartyRoom sends his phone — port of the view types of
 * shared/party/protocol.ts. The rules themselves run in the room (shared/party/engine.ts), never here; PartyParityTest
 * decodes the views of whole games the engine played.
 */

@Serializable
data class PartyPlayer(val id: String, val name: String, val avatar: String, val score: Int = 0, val online: Boolean = true, val kids: Boolean = false)

@Serializable data class PartyHostInfo(val name: String = "", val score: Int = 0, val online: Boolean = true)
@Serializable data class PartySubtitle(val id: Int, val en: String, val cheat: Boolean = false, val final: Boolean = true)
@Serializable data class PartyGuess(val n: Int, val by: String, val text: String, val right: Boolean = false, val warm: Boolean = false)
@Serializable data class PartyForbidden(val zh: String, val py: String, val en: String)
@Serializable data class PartySecret(val id: String, val emoji: String, val en: String, val zh: String, val py: String, val no: List<PartyForbidden> = emptyList())
@Serializable data class PartySaid(val zh: String, val en: String)
@Serializable data class PartyVote(val by: String, val v: String)

@Serializable
data class PartyBetter(
    val english: String,
    @SerialName("better_zh") val zh: String,
    @SerialName("better_py") val py: String,
    val tip: String,
)

/** 🎮 The round so far: the command's Chinese / English only once he has asked for the hint. */
@Serializable
data class PartyRemote(
    val setter: String? = null,
    val en: String? = null,
    val pic: String? = null,
    val zh: String? = null,
    val py: String? = null,
    val hints: List<String> = emptyList(),
    @SerialName("started_at") val startedAt: Long? = null,
    val done: Boolean = false,
    @SerialName("time_up") val timeUp: Boolean = false,
    @SerialName("nope_at") val nopeAt: Long? = null,
    val voted: List<String> = emptyList(),
)

/** 🎬 The round so far: his card, his subtitles, their guesses. */
@Serializable
data class PartySubs(
    val secret: PartySecret? = null,
    @SerialName("swaps_left") val swapsLeft: Int = 0,
    val category: String? = null,
    @SerialName("started_at") val startedAt: Long? = null,
    val lines: List<PartySubtitle> = emptyList(),
    val guesses: List<PartyGuess> = emptyList(),
    val cheats: Int = 0,
)

/** A finished round, with his notes (Chinese, what he said, the better way). */
@Serializable
data class PartyReveal(
    val game: String,
    val round: Int,
    val en: String,
    val emoji: String = "",
    val zh: String? = null,
    val py: String? = null,
    @SerialName("host_points") val hostPoints: Int = 0,
    val setter: String? = null,
    @SerialName("setter_points") val setterPoints: Int = 0,
    val verdict: String? = null,
    val votes: List<PartyVote> = emptyList(),
    val winner: String? = null,
    @SerialName("winner_points") val winnerPoints: Int = 0,
    val cheats: Int = 0,
    val funniest: List<String> = emptyList(),
    val ms: Long = 0,
    val said: List<PartySaid> = emptyList(),
    val better: PartyBetter? = null,
    @SerialName("better_state") val betterState: String = "none",
)

@Serializable data class PartyAward(val id: String, val emoji: String, val title: String, val who: String, val why: String)

@Serializable
data class PartyView(
    val you: String = "host",
    val v: Int = 0,
    val phase: String = "lobby",
    @SerialName("phase_at") val phaseAt: Long = 0,
    val deadline: Long? = null,
    val game: String? = null,
    val level: String = "easy",
    val round: Int = 0,
    val rounds: Int = 0,
    val host: PartyHostInfo = PartyHostInfo(),
    val players: List<PartyPlayer> = emptyList(),
    val remote: PartyRemote? = null,
    val subs: PartySubs? = null,
    val reveal: PartyReveal? = null,
    val awards: List<PartyAward> = emptyList(),
    val log: List<PartyReveal> = emptyList(),
) {
    fun player(id: String?): PartyPlayer? = players.firstOrNull { it.id == id }
    /** Whose name to print: him, a player, or someone who has left. */
    fun nameOf(id: String?): String = if (id == "host") host.name else player(id)?.name ?: "Someone"
    val onlineCount: Int get() = players.count { it.online }
}
