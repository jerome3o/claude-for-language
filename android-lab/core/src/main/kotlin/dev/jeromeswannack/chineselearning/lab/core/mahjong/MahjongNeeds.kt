package dev.jeromeswannack.chineselearning.lab.core.mahjong

/**
 * 🀄 Port of shared/mahjong/needs.ts (docs/MAHJONG.md "Why no 胡 button"): what a table asks of a winning hand besides
 * four sets and a pair, and why a full hand may not win. From the player's own tiles, on their own device.
 */
object MahjongNeeds {
    data class Need(val id: String, val ok: Boolean, val zh: String, val pinyin: String, val en: String, val detail: String = "")
    data class Hand(val rules: MahjongRules, val hand: List<String>, val melds: List<Meld>, val ready: Boolean, val voidSuit: String?)
    data class Seat(val needs: List<Need> = emptyList(), val blocked: String? = null)

    private val SUIT_ZH = listOf("万", "筒", "条")

    private fun counts(h: Hand) = MahjongTiles.countKinds(h.hand.filter { !MahjongTiles.isFlower(it) })
    private fun shapes(h: Hand) = MahjongHand.decompositions(counts(h), MahjongHand.ShapeOpts(h.rules.sevenPairs, h.rules.thirteenOrphans, h.melds.size))
    private fun holdsSuit(all: IntArray, s: Int) = (s * 9 until s * 9 + 9).any { all[it] > 0 }

    /** Each thing the rules ask of the hand, and whether it has it so far. Empty at a table where any full hand wins. */
    fun winNeeds(h: Hand): List<Need> {
        val r = h.rules
        val out = mutableListOf<Need>()
        fun add(id: String, ok: Boolean, zh: String, pinyin: String, en: String, detail: String = "") = out.add(Need(id, ok, zh, pinyin, en, if (ok) "" else detail))
        val inHand = counts(h)
        val all = inHand.copyOf()
        for (m in h.melds) for (t in m.tiles) MahjongTiles.kindIndex(t).let { if (it >= 0) all[it]++ }
        val full = shapes(h)
        // Seven pairs and thirteen orphans need no claimed set and no pung.
        val special = full.isNotEmpty() && full.all { it.shape != "standard" }
        if (r.declareReady) add("ready", h.ready, "报听", "bào tīng", "say 听 first")
        if (r.openRequired && !special) add("open", h.melds.any { !(it.type == "kong" && it.concealed) }, "开门", "kāi mén", "a claimed set")
        if (r.needTerminal) add("terminal", all.indices.any { k -> all[k] > 0 && (k >= 27 || k % 9 == 0 || k % 9 == 8) }, "幺九", "yāo jiǔ", "a 1, a 9 or an honour")
        val want = minOf(r.minSuits, r.suits)
        if (want > 1) {
            val missing = (0..2).filter { !holdsSuit(all, it) }
            val three = want == 3
            add(
                "suits", 3 - missing.size >= want, if (three) "三色全" else "两色", if (three) "sān sè quán" else "liǎng sè", if (three) "all three suits" else "two suits",
                "no " + missing.joinToString(if (three) ", no " else " or ") { SUIT_ZH[it] },
            )
        }
        if (r.needPung && !special) {
            fun pair(k: Int) = r.dragonPairCounts && k >= 31
            val has = h.melds.any { it.type != "chow" } ||
                if (full.isNotEmpty()) full.any { d -> d.shape == "standard" && (pair(d.pair) || d.sets.any { it.type == "pung" }) }
                else inHand.indices.any { k -> inHand[k] >= 3 || (inHand[k] == 2 && pair(k)) }
            add("pung", has, "刻子", "kèzi", "three of a kind")
        }
        if (r.missingSuit && !h.voidSuit.isNullOrEmpty()) {
            val s = listOf("m", "p", "s").indexOf(h.voidSuit)
            add("void", s < 0 || !holdsSuit(all, s), "缺一门", "quē yì mén", "none of the suit you dropped", if (s < 0) "" else "you hold ${SUIT_ZH[s]}")
        }
        return out
    }

    /** Why this full hand may not win (only asked once the game has said it may not). Null = it isn't a full hand. */
    fun whyNoWin(h: Hand): List<Need>? {
        if (shapes(h).isEmpty()) return null
        val missing = winNeeds(h).filter { !it.ok }
        if (missing.isNotEmpty()) return missing
        if (h.rules.minFan <= 0) return null
        val points = h.rules.scoring == "guobiao"
        return listOf(Need("fan", false, if (points) "分不够" else "番不够", if (points) "fēn bú gòu" else "fān bú gòu", "at least ${h.rules.minFan} ${if (points) "分" else "番"}", "this hand is worth less"))
    }

    fun whyNoWinText(rules: MahjongRules, missing: List<Need>): String =
        "A full hand, but ${MahjongRulesKit.presetName(rules).zh} also needs " +
            missing.joinToString("; ") { "${it.zh} ${it.pinyin}: ${it.en}" + if (it.detail.isNotEmpty()) " (${it.detail})" else "" } + "."

    /** For one of my seats: the checklist, and the reason when the tile just drawn / thrown makes a full hand that can't win. */
    fun forSeat(v: MahjongView, seat: Int): Seat {
        val s = v.seat.getOrNull(seat) ?: return Seat()
        val tiles = s.hand
        if (!s.mine || tiles == null || s.won || v.phase == "over" || v.phase == "void") return Seat()
        val h = Hand(v.rules, tiles, s.melds, s.ready, s.voidSuit)
        val turn = v.turnOptions
        val claim = v.claim
        val why = when {
            v.phase == "play" && turn?.seat == seat && s.drawn != null && !turn.win -> whyNoWin(h)
            v.phase == "claim" && claim != null && claim.from != seat && claim.mine.none { it.seat == seat && it.option.win } -> whyNoWin(h.copy(hand = tiles + claim.tile))
            else -> null
        }
        return Seat(winNeeds(h).filter { it.id != "ready" && it.id != "void" }, why?.let { whyNoWinText(v.rules, it) })
    }
}
