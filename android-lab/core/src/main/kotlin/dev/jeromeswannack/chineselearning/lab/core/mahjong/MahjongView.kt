package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * 🀄 Port of shared/mahjong/view.ts — what one person sees ([viewFor]) and the canonical text of a game
 * ([digest]) for the parity test. In a call the server sends exactly this JSON (`mahjong` messages); solo
 * practice builds it locally from the game the device holds.
 */
@Serializable
data class MahjongSeatView(
    val seat: Int,
    val wind: Int,
    val mine: Boolean = false,
    @SerialName("hand_count") val handCount: Int = 0,
    val hand: List<String>? = null,
    val drawn: String? = null,
    val melds: List<Meld> = emptyList(),
    val discards: List<String> = emptyList(),
    val taken: List<Int> = emptyList(),
    val flowers: List<String> = emptyList(),
    val ready: Boolean = false,
    @SerialName("void_suit") val voidSuit: String? = null,
    val won: Boolean = false,
    val score: Int = 0,
)

@Serializable
data class MahjongMyClaim(val seat: Int, val option: ClaimOption, val response: ClaimResponse? = null)

@Serializable
data class MahjongClaimView(
    val tile: String,
    val from: Int,
    val rob: Boolean = false,
    val deadline: Long = 0,
    /** The window stays open at least until then (a call's pause; 0 = none). */
    val until: Long = 0,
    /** My seats' choices only — never whether anyone else can claim or has answered. */
    val mine: List<MahjongMyClaim> = emptyList(),
)

@Serializable
data class MahjongTurnView(
    val seat: Int,
    val discards: List<String> = emptyList(),
    @SerialName("ready_discards") val readyDiscards: List<String> = emptyList(),
    val kongs: List<String> = emptyList(),
    val win: Boolean = false,
)

@Serializable
data class MahjongView(
    val id: String,
    val v: Int = 0,
    val rules: MahjongRules = MahjongRules(),
    val seats: Int = 4,
    @SerialName("hand_no") val handNo: Int = 1,
    val dealer: Int = 0,
    val streak: Int = 0,
    @SerialName("round_wind") val roundWind: Int = 27,
    @SerialName("wall_count") val wallCount: Int = 0,
    val phase: String = "play",
    val turn: Int = 0,
    val me: List<Int> = emptyList(),
    val bao: String? = null,
    @SerialName("bao_set") val baoSet: Boolean = false,
    val seat: List<MahjongSeatView> = emptyList(),
    val claim: MahjongClaimView? = null,
    @SerialName("turn_options") val turnOptions: MahjongTurnView? = null,
    @SerialName("to_act") val toAct: List<Int> = emptyList(),
    val last: LastEvent? = null,
    val wins: List<WinRecord> = emptyList(),
    @SerialName("hand_deltas") val handDeltas: List<Int> = emptyList(),
    val result: HandResult? = null,
)

object MahjongViews {
    fun viewFor(g: MahjongGame, mySeats: List<Int>): MahjongView {
        val me = mySeats.filter { it in 0 until g.seats }.distinct().sorted()
        fun mine(s: Int) = s in me
        val over = g.phase == "over"
        val voidsPublic = g.phase != "void"
        val seeBao = me.any { g.seat[it].ready }
        val seats = g.seat.mapIndexed { i, s ->
            MahjongSeatView(
                seat = i,
                wind = MahjongEngine.seatWindOf(g, i),
                mine = mine(i),
                handCount = s.hand.size,
                hand = if (mine(i) || over) s.hand.toList() else null,
                drawn = if (mine(i)) s.drawn else null,
                melds = s.melds.map { m -> if (!mine(i) && !over && m.type == "kong" && m.concealed) m.copy(tiles = emptyList()) else m.copy() },
                discards = s.discards.toList(),
                taken = s.taken.toList(),
                flowers = s.flowers.toList(),
                ready = s.ready,
                voidSuit = if (mine(i) || voidsPublic) s.voidSuit else null,
                won = s.won,
                score = s.score,
            )
        }
        var claim: MahjongClaimView? = null
        val c = g.claim
        if (g.phase == "claim" && c != null) {
            claim = MahjongClaimView(
                tile = c.tile, from = c.from, rob = c.rob, deadline = c.deadline, until = c.until,
                mine = me.filter { c.options[it] != null }.map { MahjongMyClaim(it, c.options[it]!!, c.responses[it]) },
            )
        }
        val to = MahjongEngine.turnOptions(g, g.turn)
        val toAct = mutableListOf<Int>()
        if (g.phase == "play" && mine(g.turn)) toAct.add(g.turn)
        if (g.phase == "claim" && claim != null) for (m in claim.mine) if (m.response == null) toAct.add(m.seat)
        if (g.phase == "void") for (s in me) if (g.seat[s].voidSuit == null) toAct.add(s)
        return MahjongView(
            id = g.id, v = g.v, rules = g.rules, seats = g.seats, handNo = g.handNo, dealer = g.dealer, streak = g.streak,
            roundWind = MahjongEngine.roundWindOf(g), wallCount = g.wall.size, phase = g.phase, turn = g.turn, me = me,
            bao = if (seeBao) g.bao else null, baoSet = g.bao != null, seat = seats, claim = claim,
            turnOptions = if (to != null && mine(g.turn)) MahjongTurnView(g.turn, to.discards, to.readyDiscards, to.kongs, to.win) else null,
            toAct = toAct, last = g.last, wins = g.wins, handDeltas = g.handDeltas,
            result = if (over) g.result else null,
        )
    }

    private fun meldText(m: Meld) = "${m.type}:${m.tiles.joinToString("")}:${if (m.concealed) "c" else "o"}:${m.from}:${m.claimed ?: "-"}"
    private fun optText(o: ClaimOption?): String {
        if (o == null) return "-"
        return (if (o.win) "W" else "") + (if (o.pung) "P" else "") + (if (o.kong) "K" else "") + o.chows.joinToString("/") { it.joinToString("") }
    }
    private fun respText(r: ClaimResponse?): String = when {
        r == null -> "-"
        r.tiles != null -> "${r.type}:${r.tiles.joinToString("")}"
        else -> r.type
    }
    private fun winText(w: WinRecord): String =
        "${w.seat}<${w.from}:${w.tile}:${if (w.selfDraw) "s" else "d"}:${w.score.fan}/${w.score.rawFan}:${w.score.shape}:${w.score.winKind}:" +
            w.score.items.joinToString("+") { "${it.id}x${it.count}=${it.fan}" } + ":" + w.deltas.joinToString(",") +
            (w.score.money?.let { ":${it.base}+${it.flowers}x${it.doubles}=${it.each}" } ?: "")

    fun digest(g: MahjongGame): String {
        val lines = mutableListOf<String>()
        lines.add("v=${g.v} sec=${g.secureWall} pause=${g.pauseMs} hand=${g.handNo} dealer=${g.dealer} rot=${g.rotations} streak=${g.streak} phase=${g.phase} turn=${g.turn} ak=${g.afterKong} kd=${g.kongDiscard} bao=${g.bao ?: "-"}")
        lines.add("wall=${g.wall.joinToString("")}")
        g.seat.forEachIndexed { i, s ->
            lines.add("s$i hand=${s.hand.joinToString("")} drawn=${s.drawn ?: "-"} melds=${s.melds.joinToString(";") { meldText(it) }} disc=${s.discards.joinToString("")} taken=${s.taken.joinToString(",")} fl=${s.flowers.joinToString("")} ready=${s.ready} void=${s.voidSuit ?: "-"} won=${s.won} score=${s.score}")
        }
        g.claim?.let { c ->
            lines.add("claim ${c.tile}<${c.from} rob=${c.rob} dl=${c.deadline} un=${c.until} opts=${c.options.joinToString("|") { optText(it) }} resp=${c.responses.joinToString("|") { respText(it) }}")
        }
        lines.add("last=${g.last?.let { "${it.seat}:${it.type}:${it.tile ?: "-"}" } ?: "-"}")
        lines.add("wins=${g.wins.joinToString(" ; ") { winText(it) }}")
        lines.add("deltas=${g.handDeltas.joinToString(",")}")
        g.result?.let { lines.add("result=${it.outcome} ${it.deltas.joinToString(",")} ready=${it.readyAtDraw.joinToString(",")}") }
        return lines.joinToString("\n")
    }
}
