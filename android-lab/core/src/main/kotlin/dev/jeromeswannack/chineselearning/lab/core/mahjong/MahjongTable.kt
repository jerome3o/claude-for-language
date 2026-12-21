package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * 🀄 Port of shared/mahjong/table.ts — the physical table from a [MahjongView] ALONE (what every player at the table
 * can see): the dice (from the public game id + hand), the wall standing two high round four sides (from the tile
 * count, the wall's count and the public tiles taken from the back), the rivers in rows of 6, and what happened
 * between two views. Two people at the same table get the very same wall, dice and events. Parity-tested
 * (parity/fixtures/mahjong-table.ts → MahjongTableParityTest).
 *
 * Absolute side = where a seat sits in turn order (2 seats: 0 and 2; 4 seats: the seat). Relative side = as one
 * player sees it: 0 me at the bottom, 1 right, 2 across, 3 left. Along a side `pos` 0 is the owner's right end.
 */
object MahjongTableKit {
    fun seatSide(seats: Int, seat: Int): Int = if (seats == 2) (if (seat == 0) 0 else 2) else ((seat % 4) + 4) % 4

    fun relativeSide(side: Int, viewerSeat: Int, seats: Int): Int = (((side - seatSide(seats, viewerSeat)) % 4) + 4) % 4

    fun seatAtSide(seats: Int, side: Int): Int = if (seats == 2) (if (side == 0) 0 else if (side == 2) 1 else -1) else side

    /** Port of mahjongDice(): the two dice from the game's public id and the hand number. */
    fun dice(id: String, handNo: Int): List<Int> {
        val h = MahjongTiles.hash32("$id:$handNo:dice").toLong() and 0xffffffffL
        return listOf((h % 6).toInt() + 1, ((h / 6) % 6).toInt() + 1)
    }

    fun wallSideLengths(total: Int): List<Int> {
        val stacks = total / 2
        val base = stacks / 4
        val extra = stacks - base * 4
        val out = mutableListOf(base, base, base, base)
        val order = listOf(0, 2, 1, 3)
        for (i in 0 until extra) out[order[i]]++
        return out
    }

    fun backTaken(v: MahjongView): Int {
        var n = if (v.baoSet) 1 else 0
        for (s in v.seat) {
            n += s.flowers.size
            n += s.melds.count { it.type == "kong" }
        }
        return n
    }

    private val CLOCKWISE = listOf(0, 3, 2, 1)

    fun wall(v: MahjongView): MahjongWall {
        val dice = dice(v.id, v.handNo)
        val total = MahjongRulesKit.tileCount(v.rules)
        val sideLen = wallSideLengths(total)
        val ring = mutableListOf<WallPos>()
        for (side in CLOCKWISE) for (p in 0 until sideLen[side]) ring.add(WallPos(side, p))
        val n = ring.size
        val sum = dice[0] + dice[1]
        val breakSide = (seatSide(v.seats, v.dealer) + sum - 1) % 4
        val sideStart = ring.indexOfFirst { it.side == breakSide }
        val start = if (n == 0) 0 else (sideStart + sum) % n
        val taken = maxOf(0, minOf(total, total - maxOf(0, v.wallCount)))
        val back = minOf(taken, backTaken(v))
        val front = taken - back
        val counts = sideLen.map { MutableList(it) { 0 } }
        var frontAt: WallPos? = null
        var backAt: WallPos? = null
        for (o in 0 until n) {
            val fromFront = maxOf(0, minOf(2, front - 2 * o))
            val fromBack = maxOf(0, minOf(2, back - 2 * (n - 1 - o)))
            val left = maxOf(0, 2 - fromFront - fromBack)
            val at = ring[(start + o) % n]
            counts[at.side][at.pos] = left
            if (left > 0 && frontAt == null) frontAt = at
        }
        for (o in n - 1 downTo 0) {
            val at = ring[(start + o) % n]
            if (counts[at.side][at.pos] > 0) { backAt = at; break }
        }
        val brk = ring.getOrNull(start) ?: WallPos(0, 0)
        return MahjongWall(dice, total, sideLen, counts.map { it.toList() }, brk.side, brk.pos, front, back, frontAt, backAt)
    }

    fun wallStanding(w: MahjongWall): Int = w.counts.sumOf { it.sum() }

    const val RIVER_ROW = 6

    fun riverSlots(discards: List<String>, taken: List<Int>, perRow: Int = RIVER_ROW): List<RiverSlot> {
        val out = mutableListOf<RiverSlot>()
        var k = 0
        discards.forEachIndexed { index, tile ->
            if (index in taken) return@forEachIndexed
            out.add(RiverSlot(tile, index, k / perRow, k % perRow))
            k++
        }
        return out
    }

    private fun added(prev: List<String>, next: List<String>): List<String> {
        val left = prev.toMutableList()
        val out = mutableListOf<String>()
        for (t in next) { if (!left.remove(t)) out.add(t) }
        return out
    }

    /** Port of tableEvents(): what happened between two views, in order. Public parts only. */
    fun events(prev: MahjongView?, next: MahjongView): List<MahjongTableEvent> {
        if (prev == null || prev.id != next.id || prev.handNo != next.handNo) return listOf(MahjongTableEvent("deal", next.dealer))
        if (next.v <= prev.v) return emptyList()
        val out = mutableListOf<MahjongTableEvent>()
        val n = minOf(prev.seat.size, next.seat.size)
        for (s in 0 until n) {
            val p = prev.seat[s]
            val q = next.seat[s]
            for (i in p.discards.size until q.discards.size) {
                val declared = q.ready && !p.ready && i == q.discards.size - 1
                out.add(MahjongTableEvent("discard", s, tile = q.discards[i], index = i, ready = declared))
            }
        }
        val melded = mutableSetOf<Int>()
        for (s in 0 until n) {
            val p = prev.seat[s]
            val q = next.seat[s]
            q.melds.forEachIndexed { i, m ->
                val was = p.melds.getOrNull(i)
                if (was == null) {
                    melded.add(s)
                    out.add(MahjongTableEvent(m.type, s, tile = if (m.concealed) null else m.claimed, from = m.from, index = i, concealed = m.concealed))
                } else if (was.type == "pung" && m.type == "kong") {
                    melded.add(s)
                    out.add(MahjongTableEvent("kong", s, tile = m.tiles.firstOrNull(), from = m.from, index = i, added = true))
                }
            }
        }
        val flowered = mutableSetOf<Int>()
        for (s in 0 until n) for (f in added(prev.seat[s].flowers, next.seat[s].flowers)) {
            flowered.add(s)
            out.add(MahjongTableEvent("flower", s, tile = f))
        }
        val l = next.last
        if (l != null && l.type == "draw" && next.wallCount < prev.wallCount) {
            out.add(MahjongTableEvent("draw", l.seat, back = l.seat in melded || l.seat in flowered))
        }
        for (s in 0 until n) {
            val withDiscard = out.any { it.type == "discard" && it.seat == s && it.ready }
            if (next.seat[s].ready && !prev.seat[s].ready && !withDiscard) out.add(MahjongTableEvent("ready", s))
        }
        for (i in prev.wins.size until next.wins.size) {
            val w = next.wins[i]
            out.add(MahjongTableEvent("win", w.seat, tile = w.tile, from = if (w.selfDraw) -1 else w.from, selfDraw = w.selfDraw))
        }
        if (next.phase == "over" && prev.phase != "over" && next.result?.outcome == "draw") out.add(MahjongTableEvent("draw_game", next.last?.seat ?: next.dealer))
        return out
    }
}

@Serializable
data class WallPos(val side: Int, val pos: Int)

@Serializable
data class MahjongWall(
    val dice: List<Int>,
    val total: Int,
    @SerialName("side_len") val sideLen: List<Int>,
    val counts: List<List<Int>>,
    @SerialName("break_side") val breakSide: Int,
    @SerialName("break_pos") val breakPos: Int,
    @SerialName("front_taken") val frontTaken: Int,
    @SerialName("back_taken") val backTaken: Int,
    val front: WallPos?,
    val back: WallPos?,
)

@Serializable
data class RiverSlot(val tile: String, val index: Int, val row: Int, val col: Int)

@Serializable
data class MahjongTableEvent(
    val type: String,
    val seat: Int,
    val tile: String? = null,
    val from: Int = -1,
    val index: Int = -1,
    val back: Boolean = false,
    val concealed: Boolean = false,
    val added: Boolean = false,
    val ready: Boolean = false,
    @SerialName("self_draw") val selfDraw: Boolean = false,
)
