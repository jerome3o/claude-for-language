package dev.jeromeswannack.chineselearning.lab.core.mahjong

import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles.KINDS

/** 🀄 Port of shared/mahjong/hand.ts — decompositions, waits, shanten (same search order as the TS). */
object MahjongHand {
    data class HandSet(val type: String, val k: Int)
    data class Decomposition(val shape: String, val pair: Int, val sets: List<HandSet>)
    data class ShapeOpts(val sevenPairs: Boolean, val orphans: Boolean, val melded: Int)

    val ORPHAN_KINDS = listOf(0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33)

    private fun canChowFrom(i: Int) = i < 27 && i % 9 <= 6

    private fun splitSets(c: IntArray, from: Int, acc: MutableList<HandSet>, out: MutableList<List<HandSet>>) {
        var i = from
        while (i < KINDS && c[i] == 0) i++
        if (i >= KINDS) {
            out.add(acc.toList())
            return
        }
        if (c[i] >= 3) {
            c[i] -= 3
            acc.add(HandSet("pung", i))
            splitSets(c, i, acc, out)
            acc.removeAt(acc.size - 1)
            c[i] += 3
        }
        if (canChowFrom(i) && c[i + 1] > 0 && c[i + 2] > 0) {
            c[i]--; c[i + 1]--; c[i + 2]--
            acc.add(HandSet("chow", i))
            splitSets(c, i, acc, out)
            acc.removeAt(acc.size - 1)
            c[i]++; c[i + 1]++; c[i + 2]++
        }
    }

    fun decompositions(counts: IntArray, opts: ShapeOpts): List<Decomposition> {
        val c = counts.copyOf()
        val total = c.sum()
        val out = mutableListOf<Decomposition>()
        if (total % 3 != 2) return out
        val seen = HashSet<String>()
        for (p in 0 until KINDS) {
            if (c[p] < 2) continue
            c[p] -= 2
            val found = mutableListOf<List<HandSet>>()
            splitSets(c, 0, mutableListOf(), found)
            c[p] += 2
            for (sets in found) {
                val key = "$p|" + sets.joinToString(",") { "${it.type[0]}${it.k}" }
                if (!seen.add(key)) continue
                out.add(Decomposition("standard", p, sets))
            }
        }
        if (opts.melded == 0 && total == 14) {
            if (opts.sevenPairs && c.all { it % 2 == 0 }) out.add(Decomposition("pairs", -1, emptyList()))
            if (opts.orphans) {
                var pair = -1
                var ok = true
                for (i in 0 until KINDS) {
                    val orphan = i in ORPHAN_KINDS
                    if (!orphan && c[i] > 0) ok = false
                    if (orphan && c[i] == 0) ok = false
                    if (orphan && c[i] == 2) pair = i
                    if (c[i] > 2) ok = false
                }
                if (ok && pair >= 0) out.add(Decomposition("orphans", pair, emptyList()))
            }
        }
        return out
    }

    fun isComplete(counts: IntArray, opts: ShapeOpts) = decompositions(counts, opts).isNotEmpty()

    fun waitingKinds(counts: IntArray, present: BooleanArray, opts: ShapeOpts): List<Int> {
        val out = mutableListOf<Int>()
        val c = counts.copyOf()
        for (k in 0 until KINDS) {
            if (!present[k] || c[k] >= 4) continue
            c[k]++
            if (isComplete(c, opts)) out.add(k)
            c[k]--
        }
        return out
    }

    private class Best(var v: Int)

    private fun regularSearch(c: IntArray, start: Int, sets: Int, partials: Int, pair: Int, best: Best) {
        var i = start
        while (i < KINDS && c[i] == 0) i++
        if (i >= KINDS) {
            val usable = minOf(partials, 4 - sets)
            val s = 8 - 2 * sets - usable - pair
            if (s < best.v) best.v = s
            return
        }
        if (c[i] >= 3) {
            c[i] -= 3
            regularSearch(c, i, sets + 1, partials, pair, best)
            c[i] += 3
        }
        if (canChowFrom(i) && c[i + 1] > 0 && c[i + 2] > 0) {
            c[i]--; c[i + 1]--; c[i + 2]--
            regularSearch(c, i, sets + 1, partials, pair, best)
            c[i]++; c[i + 1]++; c[i + 2]++
        }
        if (sets + partials < 4) {
            if (c[i] >= 2) {
                c[i] -= 2
                regularSearch(c, i, sets, partials + 1, pair, best)
                c[i] += 2
            }
            if (i < 27 && i % 9 <= 7 && c[i + 1] > 0) {
                c[i]--; c[i + 1]--
                regularSearch(c, i, sets, partials + 1, pair, best)
                c[i]++; c[i + 1]++
            }
            if (canChowFrom(i) && c[i + 2] > 0) {
                c[i]--; c[i + 2]--
                regularSearch(c, i, sets, partials + 1, pair, best)
                c[i]++; c[i + 2]++
            }
        }
        c[i]--
        regularSearch(c, i, sets, partials, pair, best)
        c[i]++
    }

    fun shantenRegular(counts: IntArray, melded: Int): Int {
        val c = counts.copyOf()
        val best = Best(8)
        regularSearch(c, 0, melded, 0, 0, best)
        for (p in 0 until KINDS) {
            if (c[p] < 2) continue
            c[p] -= 2
            regularSearch(c, 0, melded, 0, 1, best)
            c[p] += 2
        }
        return best.v
    }

    fun shantenPairs(counts: IntArray): Int {
        var pairs = 0
        var kinds = 0
        for (i in 0 until KINDS) {
            if (counts[i] >= 2) pairs++
            if (counts[i] >= 1) kinds++
        }
        return 6 - pairs + maxOf(0, 7 - kinds)
    }

    fun shantenOrphans(counts: IntArray): Int {
        var kinds = 0
        var pair = 0
        for (i in ORPHAN_KINDS) {
            if (counts[i] >= 1) kinds++
            if (counts[i] >= 2) pair = 1
        }
        return 13 - kinds - pair
    }

    fun shanten(counts: IntArray, opts: ShapeOpts): Int {
        var s = shantenRegular(counts, opts.melded)
        if (opts.melded == 0) {
            if (opts.sevenPairs) s = minOf(s, shantenPairs(counts))
            if (opts.orphans) s = minOf(s, shantenOrphans(counts))
        }
        return s
    }
}
