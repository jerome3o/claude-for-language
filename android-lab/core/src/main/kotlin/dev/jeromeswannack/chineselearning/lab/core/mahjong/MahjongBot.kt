package dev.jeromeswannack.chineselearning.lab.core.mahjong

import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongHand.ShapeOpts
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles.KINDS

/** 🀄 Port of shared/mahjong/bot.ts — the same choices, move for move (parity-tested by replaying bot games). */
object MahjongBot {
    private fun opts(g: MahjongGame, melded: Int) = ShapeOpts(g.rules.sevenPairs, g.rules.thirteenOrphans, melded)
    private fun sh(g: MahjongGame, tiles: List<String>, melded: Int) = MahjongHand.shanten(MahjongTiles.countKinds(tiles), opts(g, melded))

    private fun without(hand: List<String>, tiles: List<String>): List<String> {
        val out = hand.toMutableList()
        for (t in tiles) {
            val i = out.indexOf(t)
            if (i >= 0) out.removeAt(i)
        }
        return out
    }

    private fun seen(g: MahjongGame): IntArray {
        val c = IntArray(KINDS)
        for (s in g.seat) {
            s.discards.forEachIndexed { i, t -> if (i !in s.taken) c[MahjongTiles.kindIndex(t)]++ }
            for (m in s.melds) if (!m.concealed) for (t in m.tiles) c[MahjongTiles.kindIndex(t)]++
        }
        return c
    }

    private fun nearKinds(counts: IntArray, present: BooleanArray): List<Int> {
        val out = mutableListOf<Int>()
        for (k in 0 until KINDS) {
            if (!present[k]) continue
            var near = counts[k] > 0
            if (!near && k < 27) {
                for (d in -2..2) {
                    val j = k + d
                    if (d != 0 && j in 0 until 27 && j / 9 == k / 9 && counts[j] > 0) near = true
                }
            }
            if (near) out.add(k)
        }
        return out
    }

    private fun ukeire(g: MahjongGame, rest: List<String>, melded: Int, base: Int, seenC: IntArray): Int {
        val counts = MahjongTiles.countKinds(rest)
        val present = MahjongScoring.kindsInPlay(g.rules)
        var n = 0
        for (k in nearKinds(counts, present)) {
            val left = 4 - counts[k] - seenC[k]
            if (left <= 0) continue
            counts[k]++
            if (MahjongHand.shanten(counts, opts(g, melded)) < base) n += left
            counts[k]--
        }
        return n
    }

    /** How many tiles of other suits a hand may still hold when it starts keeping to one suit. */
    private const val FLUSH_STRAYS = 2

    /** Port of flushSuit(): money table — the suit this hand keeps to, or null. */
    private fun flushSuit(g: MahjongGame, s: SeatState): Char? {
        if (g.rules.scoring != "money") return null
        for (suit in MahjongTiles.SUITS) {
            val su = suit[0]
            if (s.melds.any { MahjongTiles.isSuited(it.tiles[0]) && it.tiles[0][0] != su }) continue
            if (s.hand.count { MahjongTiles.isSuited(it) && it[0] != su } <= FLUSH_STRAYS) return su
        }
        return null
    }

    private fun requirementPenalty(g: MahjongGame, s: SeatState, rest: List<String>, t: String): Int {
        val r = g.rules
        val all = rest + s.melds.flatMap { it.tiles }
        var p = 0
        if (r.needTerminal) {
            fun isTO(x: String) = !MahjongTiles.isSuited(x) || MahjongTiles.rank(x) == 1 || MahjongTiles.rank(x) == 9
            if (isTO(t) && all.none(::isTO)) p++
        }
        val need = minOf(r.minSuits, r.suits)
        if (need > 0 && MahjongTiles.isSuited(t)) {
            val suits = all.filter(MahjongTiles::isSuited).map { it[0] }.toSet()
            if (t[0] !in suits && suits.size < need) p++
        }
        return p
    }

    private fun compareKeys(a: IntArray, b: IntArray): Int {
        for (i in a.indices) if (a[i] != b[i]) return a[i] - b[i]
        return 0
    }

    private fun chooseDiscard(g: MahjongGame, seat: Int, candidates: List<String>): String {
        val s = g.seat[seat]
        val melded = s.melds.size
        val seenC = seen(g)
        val keep = flushSuit(g, s)
        fun stray(t: String) = keep != null && MahjongTiles.isSuited(t) && t[0] != keep
        var best = candidates[0]
        var bestKey: IntArray? = null
        data class Row(val t: String, val rest: List<String>, val sh: Int, val pen: Int)
        val rows = candidates.map { t ->
            val rest = without(s.hand, listOf(t))
            Row(t, rest, sh(g, rest, melded), requirementPenalty(g, s, rest, t) + (if (!stray(t) && rest.any(::stray)) 1 else 0))
        }
        var minSh = 99
        for (r in rows) minSh = minOf(minSh, r.sh + r.pen)
        for (r in rows) {
            if (r.sh + r.pen > minSh) continue
            val u = ukeire(g, r.rest, melded, r.sh, seenC)
            val k = MahjongTiles.kindIndex(r.t)
            val lone = if (MahjongTiles.countKinds(r.rest)[k] == 0) 1 else 0
            val edge = if (k >= 27) 2 else if (MahjongTiles.rank(r.t) == 1 || MahjongTiles.rank(r.t) == 9) 1 else 0
            val key = intArrayOf(r.sh + r.pen, -u, -(lone * 3 + edge), k)
            if (bestKey == null || compareKeys(key, bestKey) < 0) {
                bestKey = key
                best = r.t
            }
        }
        return best
    }

    private fun afterClaim(g: MahjongGame, s: SeatState, fromHand: List<String>): Int {
        val rest = without(s.hand, fromHand)
        val melded = s.melds.size + 1
        var best = 99
        for (t in LinkedHashSet(rest)) best = minOf(best, sh(g, without(rest, listOf(t)), melded))
        return best
    }

    fun action(g: MahjongGame, seat: Int): MahjongAction? {
        val s = g.seat.getOrNull(seat) ?: return null
        if (s.won) return null
        if (g.phase == "void") {
            if (s.voidSuit != null) return null
            var bestSuit = MahjongTiles.SUITS[0]
            var fewest = 99
            for (su in MahjongTiles.SUITS) {
                val n = s.hand.count { it[0].toString() == su }
                if (n < fewest) {
                    fewest = n
                    bestSuit = su
                }
            }
            return MahjongAction("void", suit = bestSuit)
        }
        val c = g.claim
        if (g.phase == "claim" && c != null) {
            val o = c.options.getOrNull(seat) ?: return null
            if (c.responses[seat] != null) return null
            if (o.win) return MahjongAction("win")
            val tile = c.tile
            val keep = flushSuit(g, s)
            if (keep != null && MahjongTiles.isSuited(tile) && tile[0] != keep) return MahjongAction("pass")
            val cur = sh(g, s.hand, s.melds.size)
            val mustOpen = g.rules.openRequired && s.melds.all { it.type == "kong" && it.concealed }
            if (o.kong) {
                val after = sh(g, without(s.hand, listOf(tile, tile, tile)), s.melds.size + 1)
                if (after <= cur) return MahjongAction("kong")
            }
            if (o.pung) {
                val after = afterClaim(g, s, listOf(tile, tile))
                if (after < cur || (mustOpen && after <= cur)) return MahjongAction("pung")
            }
            var bestChow: List<String>? = null
            var bestAfter = 99
            for (ch in o.chows) {
                val after = afterClaim(g, s, ch)
                if (after < bestAfter) {
                    bestAfter = after
                    bestChow = ch
                }
            }
            if (bestChow != null && (bestAfter < cur || (mustOpen && bestAfter <= cur))) return MahjongAction("chow", tiles = bestChow.toList())
            return MahjongAction("pass")
        }
        if (g.phase == "play" && g.turn == seat) {
            val opts = MahjongEngine.turnOptions(g, seat) ?: return null
            if (opts.win) return MahjongAction("win")
            if (opts.kongs.isNotEmpty()) {
                val melded = s.melds.size
                var bestNow = 99
                for (t in LinkedHashSet(s.hand)) bestNow = minOf(bestNow, sh(g, without(s.hand, listOf(t)), melded))
                for (t in opts.kongs) {
                    val four = s.hand.count { it == t } == 4
                    val rest = if (four) without(s.hand, listOf(t, t, t, t)) else without(s.hand, listOf(t))
                    if (sh(g, rest, melded + (if (four) 1 else 0)) <= bestNow) return MahjongAction("kong", tile = t)
                }
            }
            val tile = chooseDiscard(g, seat, opts.discards)
            return if (tile in opts.readyDiscards) MahjongAction("discard", tile = tile, ready = true) else MahjongAction("discard", tile = tile)
        }
        return null
    }

    data class Run(val game: MahjongGame, val steps: Int)

    fun runBots(game: MahjongGame, isBot: (Int) -> Boolean, now: Long, max: Int = 400): Run {
        var g = game
        var steps = 0
        while (steps < max) {
            val seat = MahjongEngine.seatsToAct(g).firstOrNull(isBot) ?: break
            val a = action(g, seat) ?: break
            g = MahjongEngine.apply(g, seat, a, now) ?: break
            steps++
        }
        return Run(g, steps)
    }
}
