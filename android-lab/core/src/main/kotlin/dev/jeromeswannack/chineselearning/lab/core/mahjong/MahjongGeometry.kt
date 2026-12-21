package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * 🀄 Port of shared/mahjong/geometry.ts — where every tile lies on the drawn table, in a 1000 × 1000 square seen from
 * above with the viewer at the bottom (the Lab's `MahjongFelt` draws exactly these rectangles and animates between
 * them). Built from the view alone. Each side is laid out as the bottom one, then turned round the centre.
 */
object MahjongGeometry {
    const val SIZE = 1000.0
    private const val C = SIZE / 2
    val SIDE_ANGLE = listOf(0, -90, 180, 90)

    data class Pt(val x: Double, val y: Double)

    data class TableTile(
        val key: String,
        val kind: String,
        val tile: String?,
        val x: Double,
        val y: Double,
        val w: Double,
        val h: Double,
        val rot: Int,
        val seat: Int,
        val layer: Int,
        val standing: Boolean,
        val highlight: Boolean,
    )

    data class Label(val seat: Int, val side: Int, val disc: Pt)

    data class Geometry(
        val wall: MahjongWall,
        val tiles: List<TableTile>,
        val labels: List<Label>,
        val diceX: Double,
        val diceY: Double,
        val diceSize: Double,
        val dice: List<Int>,
        val front: Pt?,
        val back: Pt?,
        val hand: List<Pt>,
    )

    private fun turn(x: Double, y: Double, deg: Int): Pt {
        val r = Math.toRadians(deg.toDouble())
        val dx = x - C
        val dy = y - C
        val c = cos(r).roundToInt()
        val s = sin(r).roundToInt()
        return Pt(C + dx * c - dy * s, C + dx * s + dy * c)
    }

    private fun newest(v: MahjongView): Pair<Int, Int>? {
        val l = v.last ?: return null
        if (l.type != "discard" && l.type != "ready") return null
        val d = v.seat.getOrNull(l.seat)?.discards ?: return null
        return if (d.isEmpty()) null else l.seat to d.size - 1
    }

    fun geometry(v: MahjongView, viewer: Int, showViewerHand: Boolean = false): Geometry {
        val w = MahjongTableKit.wall(v)
        val tiles = mutableListOf<TableTile>()
        val maxLen = max(w.sideLen.maxOrNull() ?: 1, 1)
        val tw = min(44.0, 620.0 / maxLen)
        val tl = tw * 1.3
        val half = max(maxLen * tw / 2 + 6, 300.0)
        val rim = 18.0
        val over = v.phase == "over"
        val newest = newest(v)
        fun push(key: String, kind: String, tile: String?, tw0: Double, th0: Double, seat: Int, layer: Int, standing: Boolean, highlight: Boolean, bx: Double, by: Double, side: Int, upright: Boolean = false) {
            val p = turn(bx, by, SIDE_ANGLE[side])
            val rot = if (upright && side == 2) 0 else SIDE_ANGLE[side]
            tiles.add(TableTile(key, kind, tile, p.x, p.y, tw0, th0, rot, seat, layer, standing, highlight))
        }
        fun wallPt(abs: Int, pos: Int): Pt {
            val side = MahjongTableKit.relativeSide(abs, viewer, v.seats)
            val len = w.sideLen[abs]
            return turn(C + len * tw / 2 - (pos + 0.5) * tw, C + half + tl / 2, SIDE_ANGLE[side])
        }
        for (abs in 0 until 4) {
            val side = MahjongTableKit.relativeSide(abs, viewer, v.seats)
            val len = w.sideLen[abs]
            for (pos in 0 until len) {
                val n = w.counts[abs][pos]
                for (layer in 0 until n) push("w-$abs-$pos-$layer", "wall", null, tw, tl, -1, layer, false, false, C + len * tw / 2 - (pos + 0.5) * tw, C + half + tl / 2, side)
            }
        }
        val backPos = w.back
        if (v.baoSet && backPos != null) {
            val p = wallPt(backPos.side, backPos.pos)
            tiles.add(TableTile("bao", "bao", v.bao, C + (p.x - C) * 0.84, C + (p.y - C) * 0.84, tw, tl, 0, -1, 1, false, false))
        }
        val two = v.seats == 2
        val dwBase = if (two) 50.0 else 31.0
        val rc = if (two) 62.0 else 3 * dwBase + 12
        val avail = half - rc - 8
        val labels = mutableListOf<Label>()
        val hand = MutableList(v.seats) { Pt(C, C) }
        for (seat in 0 until v.seats) {
            val s = v.seat[seat]
            val side = MahjongTableKit.relativeSide(MahjongTableKit.seatSide(v.seats, seat), viewer, v.seats)
            val slots = MahjongTableKit.riverSlots(s.discards, s.taken)
            val rows = max(1, ceil(slots.size / 6.0).toInt())
            val dh = min(dwBase * (4.0 / 3.0), avail / rows)
            val dw = dh * 0.75
            for (sl in slots) {
                push("r-$seat-${sl.index}", "river", sl.tile, dw, dh, seat, 0, false, newest != null && newest.first == seat && newest.second == sl.index,
                    C - 3 * dw + (sl.col + 0.5) * dw, C + rc + (sl.row + 0.5) * dh, side, true)
            }
            labels.add(Label(seat, side, turn(C, C + rc - (if (two) 24 else 26), SIDE_ANGLE[side])))

            val mine = seat in v.me
            val hidden = seat == viewer && !over && !showViewerHand
            val result = v.result
            val handTiles: List<String?> = if (over && result != null) result.hands.getOrNull(seat) ?: emptyList() else s.hand ?: List(s.handCount) { null }
            val faceUp = over || (mine && s.hand != null)
            val hw = if (faceUp) 38.0 else 40.0
            val hh = if (faceUp) 50.0 else 32.0
            val mw = 34.0
            val mh = 45.0
            fun meldW(m: Meld): Double {
                val k = if (m.type == "kong") 4 else 3
                return (k - (if (m.from >= 0) 1 else 0)) * mw + (if (m.from >= 0) mh else 0.0)
            }
            val drawnGap = if (!hidden && !over && handTiles.size % 3 == 2) 10.0 else 0.0
            val handW = if (hidden) 0.0 else handTiles.size * hw + drawnGap
            val meldsW = s.melds.sumOf { meldW(it) + 10 }
            val total = handW + (if (handW != 0.0 && meldsW != 0.0) 16.0 else 0.0) + meldsW
            val room = SIZE - 2 * rim - 120
            val k = if (total > room) room / total else 1.0
            var x = if (hidden) C + (SIZE / 2 - rim - 60) - meldsW * k else C - total * k / 2
            val rowY = SIZE - rim - max(hh, mh) * k / 2 - 4
            hand[seat] = turn(if (seat == viewer && hidden) C else C - total * k / 2 + handW * k / 2, if (hidden) SIZE + 30 else rowY, SIDE_ANGLE[side])
            if (!hidden) {
                handTiles.forEachIndexed { i, t ->
                    if (drawnGap != 0.0 && i == handTiles.size - 1) x += drawnGap * k
                    push("h-$seat-$i", "hand", if (faceUp) t else null, hw * k, hh * k, seat, 1, !faceUp, false, x + hw * k / 2, rowY, side, true)
                    x += hw * k
                }
                if (meldsW != 0.0) x += 16 * k
            }
            s.melds.forEachIndexed { mi, m ->
                val n = if (m.type == "kong") 4 else 3
                var sidewaysAt = -1
                if (m.from >= 0) {
                    val fromRel = MahjongTableKit.relativeSide(MahjongTableKit.seatSide(v.seats, m.from), seat, v.seats)
                    sidewaysAt = if (fromRel == 3) 0 else if (fromRel == 2) 1 else n - 1
                }
                val shown: MutableList<String?> = if (m.tiles.isNotEmpty()) m.tiles.toMutableList() else MutableList(4) { null }
                val claimed = m.claimed
                if (m.from >= 0 && claimed != null) {
                    val ci = shown.indexOf(claimed)
                    if (ci >= 0) shown.removeAt(ci)
                    shown.add(sidewaysAt.coerceIn(0, shown.size), claimed)
                }
                for (j in 0 until n) {
                    val sideways = j == sidewaysAt
                    val tw2 = (if (sideways) mh else mw) * k
                    val th2 = (if (sideways) mw else mh) * k
                    val down = m.concealed && (j == 0 || j == 3)
                    val t = if (down) null else shown.getOrNull(j)
                    val p = turn(x + tw2 / 2, rowY + (if (sideways) (mh - mw) * k / 2 else 0.0), SIDE_ANGLE[side])
                    val upright = side == 2
                    tiles.add(TableTile(
                        "m-$seat-$mi-${if (sideways) "c" else j.toString()}", "meld", t, p.x, p.y,
                        if (sideways) th2 else tw2, if (sideways) tw2 else th2,
                        (if (upright) 0 else SIDE_ANGLE[side]) + (if (sideways) -90 else 0), seat, 0, false, false,
                    ))
                    x += tw2
                }
                x += 10 * k
            }
            val fw = 26.0
            val fh = 34.0
            s.flowers.forEachIndexed { i, f ->
                push("f-$seat-$i", "flower", f, fw, fh, seat, 0, false, false, C + maxLen * tw / 2 - (s.flowers.size - i - 0.5) * (fw + 2), C + half + tl + fh / 2 + 8, side, true)
            }
        }
        return Geometry(
            wall = w, tiles = tiles, labels = labels, diceX = C, diceY = C, diceSize = if (two) 30.0 else 34.0, dice = w.dice,
            front = w.front?.let { wallPt(it.side, it.pos) }, back = w.back?.let { wallPt(it.side, it.pos) }, hand = hand,
        )
    }
}
