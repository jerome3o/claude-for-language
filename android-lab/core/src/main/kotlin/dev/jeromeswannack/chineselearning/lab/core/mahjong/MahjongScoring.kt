package dev.jeromeswannack.chineselearning.lab.core.mahjong

import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongHand.Decomposition
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongHand.ShapeOpts
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles.KINDS

/** 🀄 Port of shared/mahjong/scoring.ts — legality of a win under the variant, the 番 tables, payments. */
object MahjongScoring {
    data class Info(val zh: String, val pinyin: String, val en: String)

    val FAN_ITEMS: Map<String, Info> = mapOf(
        "hu" to Info("平胡", "píng hú", "A plain win"),
        "self_draw" to Info("自摸", "zìmō", "Self-drawn"),
        "closed_wait" to Info("夹胡", "jiā hú", "Won on the middle tile"),
        "all_pungs" to Info("对对胡", "duìduì hú", "All pungs"),
        "piao" to Info("飘胡", "piāo hú", "All pungs"),
        "seven_pairs" to Info("七对", "qī duì", "Seven pairs"),
        "dragon_seven_pairs" to Info("龙七对", "lóng qī duì", "Seven pairs with four of a kind"),
        "thirteen_orphans" to Info("十三幺", "shísān yāo", "Thirteen orphans"),
        "full_flush" to Info("清一色", "qīng yí sè", "One suit only"),
        "half_flush" to Info("混一色", "hùn yí sè", "One suit and honours"),
        "all_honors" to Info("字一色", "zì yí sè", "All honours"),
        "concealed" to Info("门清", "mén qīng", "Nothing claimed"),
        "concealed_hand" to Info("门前清", "mén qián qīng", "Nothing claimed (won on a discard)"),
        "fully_concealed" to Info("不求人", "bù qiú rén", "Nothing claimed, self-drawn"),
        "kong_bloom" to Info("杠上开花", "gàng shàng kāi huā", "Won on the tile drawn after a kong"),
        "kong_cannon" to Info("杠上炮", "gàng shàng pào", "Won on a discard made right after a kong"),
        "rob_kong" to Info("抢杠胡", "qiǎng gàng hú", "Robbed a kong"),
        "last_tile" to Info("海底捞月", "hǎi dǐ lāo yuè", "Won on the last tile"),
        "last_draw" to Info("妙手回春", "miào shǒu huí chūn", "Self-drawn on the last tile"),
        "seven_little_pairs" to Info("七小对儿", "qī xiǎo duìr", "Seven pairs"),
        "single_tile_wait" to Info("单吊", "dān diào", "Single wait: won on the pair"),
        "discard_win" to Info("点炮", "diǎn pào", "Won on a discard"),
        "heaven_win" to Info("天胡", "tiān hú", "The dealer won straight after the deal"),
        "flower_tile" to Info("花儿", "huār", "Flower tile"),
        "wind_kong_open" to Info("风牌明杠", "fēngpái míng gàng", "Open kong of winds"),
        "wind_kong_hidden" to Info("风牌暗杠", "fēngpái àn gàng", "Hidden kong of winds"),
        "dealer" to Info("庄家", "zhuāngjiā", "The dealer won"),
        "mo_bao" to Info("摸宝", "mō bǎo", "Drew the treasure tile"),
        "bao_bao" to Info("宝中宝", "bǎo zhōng bǎo", "The treasure was the tile you waited for"),
        "outside" to Info("带幺九", "dài yāo jiǔ", "Every set has a 1 or 9"),
        "golden_hook" to Info("金钩钓", "jīn gōu diào", "Four sets claimed, won on the pair"),
        "gen" to Info("根", "gēn", "Four of a kind (each)"),
        "self_draw_base" to Info("自摸加底", "zìmō jiā dǐ", "Self-drawn: +1 from each"),
        "chicken" to Info("鸡胡", "jī hú", "Chicken hand (no faan)"),
        "all_chows" to Info("平和", "píng hé", "All runs"),
        "dragon_pung" to Info("箭刻", "jiàn kè", "A pung of dragons"),
        "seat_wind" to Info("门风刻", "mén fēng kè", "A pung of your seat wind"),
        "round_wind" to Info("圈风刻", "quān fēng kè", "A pung of the round wind"),
        "little_dragons" to Info("小三元", "xiǎo sān yuán", "Two dragon pungs and a dragon pair"),
        "big_dragons" to Info("大三元", "dà sān yuán", "Pungs of all three dragons"),
        "little_winds" to Info("小四喜", "xiǎo sì xǐ", "Three wind pungs and a wind pair"),
        "big_winds" to Info("大四喜", "dà sì xǐ", "Pungs of all four winds"),
        "mixed_orphans" to Info("混幺九", "hùn yāo jiǔ", "Only 1s, 9s and honours"),
        "all_terminals" to Info("清幺九", "qīng yāo jiǔ", "Only 1s and 9s"),
        "four_concealed_pungs" to Info("四暗刻", "sì àn kè", "Four hidden pungs"),
        "nine_gates" to Info("九莲宝灯", "jiǔ lián bǎo dēng", "Nine gates"),
        "own_flower" to Info("正花", "zhèng huā", "Your own flower (each)"),
        "no_flowers" to Info("无花", "wú huā", "No flowers"),
        "chicken_gb" to Info("无番和", "wú fān hé", "Chicken hand"),
        "pure_double_chow" to Info("一般高", "yì bān gāo", "Two identical runs"),
        "mixed_double_chow" to Info("喜相逢", "xǐ xiāng féng", "The same run in two suits"),
        "short_straight" to Info("连六", "lián liù", "Six in a row in one suit"),
        "two_terminal_chows" to Info("老少副", "lǎo shào fù", "1-2-3 and 7-8-9 of a suit"),
        "terminal_pung" to Info("幺九刻", "yāo jiǔ kè", "A pung of 1s, 9s or winds (each)"),
        "melded_kong" to Info("明杠", "míng gàng", "An open kong"),
        "concealed_kong" to Info("暗杠", "àn gàng", "A hidden kong"),
        "one_voided_suit" to Info("缺一门", "quē yì mén", "One suit missing"),
        "no_honors" to Info("无字", "wú zì", "No honours"),
        "edge_wait" to Info("边张", "biān zhāng", "Edge wait (3 of 1-2 / 7 of 8-9)"),
        "closed_wait_gb" to Info("嵌张", "qiàn zhāng", "Middle wait"),
        "single_wait" to Info("单钓将", "dān diào jiàng", "Won on the pair"),
        "flower" to Info("花牌", "huāpái", "Flowers (each)"),
        "tile_hog" to Info("四归一", "sì guī yī", "All four of a tile, not as a kong"),
        "double_pung" to Info("双同刻", "shuāng tóng kè", "Pungs of one number in two suits"),
        "two_concealed_pungs" to Info("双暗刻", "shuāng àn kè", "Two hidden pungs"),
        "all_simples" to Info("断幺", "duàn yāo", "No 1s, 9s or honours"),
        "outside_hand" to Info("全带幺", "quán dài yāo", "Every set has a 1, 9 or honour"),
        "two_melded_kongs" to Info("双明杠", "shuāng míng gàng", "Two open kongs"),
        "all_types" to Info("五门齐", "wǔ mén qí", "All three suits, a wind and a dragon"),
        "melded_hand" to Info("全求人", "quán qiú rén", "Everything claimed, won on the pair"),
        "two_dragon_pungs" to Info("双箭刻", "shuāng jiàn kè", "Two dragon pungs"),
        "mixed_shifted_chows" to Info("三色三步高", "sān sè sān bù gāo", "Stepping runs in three suits"),
        "mixed_straight" to Info("花龙", "huā lóng", "1–9 across three suits"),
        "mixed_triple_chow" to Info("三色三同顺", "sān sè sān tóng shùn", "The same run in all three suits"),
        "mixed_shifted_pungs" to Info("三色三节高", "sān sè sān jié gāo", "Stepping pungs in three suits"),
        "two_concealed_kongs" to Info("双暗杠", "shuāng àn gàng", "Two hidden kongs"),
        "pure_straight" to Info("清龙", "qīng lóng", "1 to 9 in one suit"),
        "pure_shifted_chows" to Info("一色三步高", "yí sè sān bù gāo", "Three stepping runs in one suit"),
        "triple_pung" to Info("三同刻", "sān tóng kè", "Pungs of one number in all suits"),
        "three_concealed_pungs" to Info("三暗刻", "sān àn kè", "Three hidden pungs"),
        "big_three_winds" to Info("三风刻", "sān fēng kè", "Three wind pungs"),
        "pure_triple_chow" to Info("一色三同顺", "yí sè sān tóng shùn", "Three identical runs"),
        "pure_shifted_pungs" to Info("一色三节高", "yí sè sān jié gāo", "Three stepping pungs in one suit"),
        "three_kongs" to Info("三杠", "sān gàng", "Three kongs"),
        "four_kongs" to Info("四杠", "sì gàng", "Four kongs"),
        "quadruple_chow" to Info("一色四同顺", "yí sè sì tóng shùn", "Four identical runs"),
    )

    data class WinInput(
        val rules: MahjongRules,
        val concealed: List<String>,
        val melds: List<Meld>,
        val winTile: String,
        val selfDraw: Boolean = false,
        val robKong: Boolean = false,
        val afterKong: Boolean = false,
        val kongDiscard: Boolean = false,
        val lastTile: Boolean = false,
        val bao: Boolean = false,
        val baoTile: String? = null,
        val flowers: List<String> = emptyList(),
        val ready: Boolean = false,
        val dealer: Boolean = false,
        val seatWind: Int = 27,
        val roundWind: Int = 27,
        val voidSuit: String? = null,
        /** The dealer's own first fourteen tiles (天胡). */
        val onDeal: Boolean = false,
    )

    private data class SSet(val type: String, val k: Int, val concealed: Boolean, val melded: Boolean)
    private data class WinRole(val set: Int, val role: String)
    private class Facts(
        val r: MahjongRules, val input: WinInput, val d: Decomposition, val role: WinRole, val sets: List<SSet>,
        val all: IntArray, val w: Int, val singleWait: Boolean, val concealedHand: Boolean,
    )
    private data class Raw(val id: String, val fan: Int, val count: Int = 1, val add: Int = 0)

    fun kindsInPlay(r: MahjongRules): BooleanArray {
        val out = BooleanArray(KINDS)
        for (i in 0 until 9) out[i] = true
        if (r.suits == 3) for (i in 9 until 27) out[i] = true
        if (r.winds) for (i in 27 until 31) out[i] = true
        if (r.dragons == 1) out[31] = true
        if (r.dragons == 3) for (i in 31 until 34) out[i] = true
        return out
    }

    private fun suitOf(k: Int) = if (k < 27) k / 9 else -1
    private fun isTermOrHonorK(k: Int) = k >= 27 || k % 9 == 0 || k % 9 == 8
    private fun setHasTermOrHonor(s: SSet) = if (s.type == "chow") s.k % 9 == 0 || s.k % 9 == 6 else isTermOrHonorK(s.k)
    private fun meldSet(m: Meld): SSet {
        val k = MahjongTiles.kindIndex(m.tiles.firstOrNull())
        val hidden = m.type == "kong" && m.concealed
        return SSet(m.type, k, hidden, !hidden)
    }

    private fun rolesFor(d: Decomposition, w: Int): List<WinRole> {
        if (d.shape != "standard") return listOf(WinRole(-1, "shape"))
        val out = mutableListOf<WinRole>()
        if (d.pair == w) out.add(WinRole(-1, "pair"))
        d.sets.forEachIndexed { i, s ->
            if (s.type == "pung" && s.k == w) out.add(WinRole(i, "pung"))
            if (s.type == "chow" && w >= s.k && w <= s.k + 2) {
                when {
                    w == s.k + 1 -> out.add(WinRole(i, "closed"))
                    (w == s.k + 2 && s.k % 9 == 0) || (w == s.k && s.k % 9 == 6) -> out.add(WinRole(i, "edge"))
                    else -> out.add(WinRole(i, "side"))
                }
            }
        }
        return out
    }

    private fun requirementsMet(f: Facts): Boolean {
        val r = f.r
        val special = f.d.shape != "standard"
        if (r.declareReady && !f.input.ready) return false
        if (r.openRequired && !special && f.concealedHand) return false
        val suits = HashSet<Int>()
        var term = false
        for (k in 0 until KINDS) {
            if (f.all[k] == 0) continue
            if (k < 27) suits.add(suitOf(k))
            if (isTermOrHonorK(k)) term = true
        }
        if (r.needTerminal && !term) return false
        if (suits.size < minOf(r.minSuits, r.suits)) return false
        if (r.needPung && !special) {
            val pung = f.sets.any { it.type != "chow" }
            val dragonPair = r.dragonPairCounts && f.d.pair >= 31
            if (!pung && !dragonPair) return false
        }
        if (r.missingSuit && f.input.voidSuit != null) {
            val vs = listOf("m", "p", "s").indexOf(f.input.voidSuit)
            if (vs >= 0 && vs in suits) return false
        }
        return true
    }

    private data class Flush(val suits: Int, val honors: Boolean, val onlyHonors: Boolean)
    private fun flushInfo(f: Facts): Flush {
        val suits = HashSet<Int>()
        var honors = false
        for (k in 0 until KINDS) {
            if (f.all[k] == 0) continue
            if (k < 27) suits.add(suitOf(k)) else honors = true
        }
        return Flush(suits.size, honors, suits.isEmpty())
    }
    private fun allPungs(f: Facts) = f.d.shape == "standard" && f.sets.all { it.type != "chow" }
    private fun allChowsPlain(f: Facts) = f.d.shape == "standard" && f.sets.all { it.type == "chow" } && f.d.pair < 27
    private fun concealedPungs(f: Facts) = f.sets.count { it.type != "chow" && it.concealed }
    private fun kongMelded(f: Facts) = f.sets.count { it.type == "kong" && !it.concealed }
    private fun kongConcealed(f: Facts) = f.sets.count { it.type == "kong" && it.concealed }
    private fun pungKinds(f: Facts) = f.sets.filter { it.type != "chow" }.map { it.k }
    private fun dragonPungs(f: Facts) = pungKinds(f).count { it >= 31 }
    private fun windPungs(f: Facts) = pungKinds(f).count { it in 27..30 }
    private fun genCount(f: Facts) = (0 until KINDS).count { f.all[it] == 4 }
    private fun everySetTermOrHonor(f: Facts) = f.d.shape == "standard" && f.sets.all(::setHasTermOrHonor) && isTermOrHonorK(f.d.pair)
    private fun onlyTermOrHonor(f: Facts) = (0 until KINDS).none { f.all[it] > 0 && !isTermOrHonorK(it) }
    private fun onlyTerminals(f: Facts) = (0 until KINDS).none { f.all[it] > 0 && (it >= 27 || (it % 9 != 0 && it % 9 != 8)) }
    private fun isNineGates(f: Facts): Boolean {
        if (!f.concealedHand || f.d.shape != "standard" || f.sets.any { it.type == "kong" }) return false
        val fi = flushInfo(f)
        if (fi.suits != 1 || fi.honors) return false
        var base = -1
        for (k in 0 until 27) if (f.all[k] > 0) { base = (k / 9) * 9; break }
        val need = intArrayOf(3, 1, 1, 1, 1, 1, 1, 1, 3)
        for (i in 0 until 9) if (f.all[base + i] < need[i]) return false
        return true
    }

    /** Port of moneyItems(): what doubles (番 1 each), what adds, and the names with no money of their own. */
    private fun moneyItems(f: Facts): List<Raw> {
        val out = mutableListOf<Raw>()
        val inp = f.input
        if (f.d.shape == "pairs") out.add(Raw("seven_little_pairs", 1))
        if (f.d.shape == "orphans") out.add(Raw("thirteen_orphans", 1))
        if (allPungs(f)) out.add(Raw("all_pungs", 1))
        val fi = flushInfo(f)
        if (fi.suits == 1) out.add(Raw(if (fi.honors) "half_flush" else "full_flush", 1))
        if (out.isEmpty()) out.add(Raw("hu", 0))
        if (inp.dealer) out.add(Raw("dealer", 1))
        if (inp.flowers.isNotEmpty()) out.add(Raw("flower_tile", 0, inp.flowers.size, 1))
        fun add(id: String, wind: Boolean, hidden: Boolean, each: Int) {
            val n = f.sets.count { it.type == "kong" && (it.k in 27..30) == wind && it.concealed == hidden }
            if (n > 0) out.add(Raw(id, 0, n, each))
        }
        add("melded_kong", wind = false, hidden = false, each = 1)
        add("concealed_kong", wind = false, hidden = true, each = 2)
        add("wind_kong_open", wind = true, hidden = false, each = 2)
        add("wind_kong_hidden", wind = true, hidden = true, each = 3)
        out.add(Raw(if (inp.selfDraw) "self_draw" else if (inp.robKong) "rob_kong" else "discard_win", 0))
        when {
            inp.onDeal -> out.add(Raw("heaven_win", 0))
            f.singleWait && f.role.role == "pair" -> out.add(Raw("single_tile_wait", 0))
            f.singleWait && f.role.role == "closed" -> out.add(Raw("closed_wait", 0))
        }
        if (inp.selfDraw && inp.afterKong) out.add(Raw("kong_bloom", 0))
        if (inp.selfDraw && inp.lastTile) out.add(Raw("last_tile", 0))
        if (inp.bao) out.add(Raw("mo_bao", 0))
        return out
    }

    /** Port of moneyOf(): 1 底 + the flowers first, then × 2 for each double. */
    private fun moneyOf(items: List<ScoreItem>, doubles: Int): MoneyScore {
        val flowers = items.sumOf { it.add * it.count }
        return MoneyScore(1, flowers, doubles, (1 + flowers) * pow2(doubles))
    }

    private fun northeastItems(f: Facts): List<Raw> {
        val out = mutableListOf(Raw("hu", 0))
        val inp = f.input
        if (inp.selfDraw) out.add(Raw("self_draw", 1))
        if (f.role.role == "closed") out.add(Raw("closed_wait", 1))
        if (f.d.shape == "pairs") out.add(Raw("seven_pairs", 2))
        if (f.d.shape == "orphans") out.add(Raw("thirteen_orphans", 4))
        if (allPungs(f)) out.add(Raw("piao", 2))
        val fi = flushInfo(f)
        if (fi.suits == 1 && !fi.honors) out.add(Raw("full_flush", 2))
        if (f.concealedHand && !f.r.openRequired) out.add(Raw("concealed", 1))
        if (inp.afterKong) out.add(Raw("kong_bloom", 1))
        if (inp.robKong) out.add(Raw("rob_kong", 1))
        if (inp.lastTile) out.add(Raw("last_tile", 1))
        if (inp.bao) {
            out.add(Raw("mo_bao", 1))
            if (inp.baoTile != null && MahjongTiles.kindIndex(inp.baoTile) == f.w) out.add(Raw("bao_bao", 1))
        }
        if (inp.dealer) out.add(Raw("dealer", 1))
        return out
    }

    private fun sichuanItems(f: Facts): List<Raw> {
        val out = mutableListOf(Raw("hu", 0))
        val inp = f.input
        var gen = genCount(f)
        if (f.d.shape == "pairs") {
            if (gen > 0) {
                out.add(Raw("dragon_seven_pairs", 3)); gen--
            } else out.add(Raw("seven_pairs", 2))
        } else if (allPungs(f)) out.add(Raw("all_pungs", 1))
        val fi = flushInfo(f)
        if (fi.suits == 1 && !fi.honors) out.add(Raw("full_flush", 2))
        if (everySetTermOrHonor(f)) out.add(Raw("outside", 2))
        if (f.d.shape == "standard" && f.sets.count { it.melded } == 4 && f.role.role == "pair") out.add(Raw("golden_hook", 1))
        if (gen > 0) out.add(Raw("gen", 1, gen))
        if (inp.afterKong) out.add(Raw("kong_bloom", 1))
        if (inp.kongDiscard) out.add(Raw("kong_cannon", 1))
        if (inp.robKong) out.add(Raw("rob_kong", 1))
        if (inp.lastTile) out.add(Raw("last_tile", 1))
        if (inp.selfDraw) out.add(Raw("self_draw_base", 0))
        return out
    }

    private fun ownFlowers(f: Facts): Int {
        val seatIdx = f.input.seatWind - 27
        return f.input.flowers.count { val i = MahjongTiles.kindIndex(it) - 34; i == seatIdx || i == seatIdx + 4 }
    }

    private fun cantoneseItems(f: Facts): List<Raw> {
        val out = mutableListOf<Raw>()
        val inp = f.input
        val fi = flushInfo(f)
        if (f.d.shape == "orphans") out.add(Raw("thirteen_orphans", 13))
        else if (f.d.shape == "pairs") out.add(Raw("seven_pairs", 4))
        if (fi.onlyHonors) out.add(Raw("all_honors", 10))
        else if (fi.suits == 1 && !fi.honors) out.add(if (isNineGates(f)) Raw("nine_gates", 10) else Raw("full_flush", 7))
        else if (fi.suits == 1 && fi.honors) out.add(Raw("half_flush", 3))
        if (f.d.shape == "standard") {
            if (onlyTerminals(f)) out.add(Raw("all_terminals", 10))
            else if (onlyTermOrHonor(f) && !fi.onlyHonors) out.add(Raw("mixed_orphans", 1))
            val dp = dragonPungs(f)
            val wp = windPungs(f)
            if (dp == 3) out.add(Raw("big_dragons", 8))
            else if (dp == 2 && f.d.pair >= 31) out.add(Raw("little_dragons", 5))
            else if (dp > 0) out.add(Raw("dragon_pung", 1, dp))
            if (wp == 4) out.add(Raw("big_winds", 13))
            else if (wp == 3 && f.d.pair in 27..30) out.add(Raw("little_winds", 6))
            else {
                val pk = pungKinds(f)
                if (inp.seatWind in pk) out.add(Raw("seat_wind", 1))
                if (inp.roundWind in pk) out.add(Raw("round_wind", 1))
            }
            if (concealedPungs(f) == 4) out.add(Raw("four_concealed_pungs", 10))
            else if (allPungs(f)) out.add(Raw("all_pungs", 3))
            if (allChowsPlain(f)) out.add(Raw("all_chows", 1))
        }
        if (inp.selfDraw) out.add(Raw("self_draw", 1))
        if (f.concealedHand && f.d.shape == "standard") out.add(Raw("concealed_hand", 1))
        if (inp.robKong) out.add(Raw("rob_kong", 1))
        if (inp.lastTile) out.add(Raw("last_tile", 1))
        if (inp.afterKong) out.add(Raw("kong_bloom", 2))
        if (f.r.flowers) {
            val own = ownFlowers(f)
            if (own > 0) out.add(Raw("own_flower", 1, own))
            if (inp.flowers.isEmpty()) out.add(Raw("no_flowers", 1))
        }
        if (out.isEmpty()) out.add(Raw("chicken", 0))
        return out
    }

    private data class SN(val suit: Int, val n: Int)
    private val PERMS = listOf(listOf(0, 1, 2), listOf(0, 2, 1), listOf(1, 0, 2), listOf(1, 2, 0), listOf(2, 0, 1), listOf(2, 1, 0))

    private fun guobiaoItems(f: Facts): List<Raw> {
        val out = mutableListOf<Raw>()
        val inp = f.input
        val fi = flushInfo(f)
        val ex = HashSet<String>()
        fun add(id: String, pts: Int, count: Int = 1) { if (count > 0) out.add(Raw(id, pts, count)) }
        val km = kongMelded(f)
        val kcon = kongConcealed(f)
        val cp = concealedPungs(f)
        val std = f.d.shape == "standard"
        if (f.d.shape == "orphans") { add("thirteen_orphans", 88); ex.addAll(listOf("all_types", "concealed_hand", "single_wait", "mixed_orphans")) }
        if (std && windPungs(f) == 4) { add("big_winds", 88); ex.addAll(listOf("big_three_winds", "all_pungs", "seat_wind", "round_wind", "terminal_pung_w")) }
        if (std && dragonPungs(f) == 3) { add("big_dragons", 88); ex.addAll(listOf("dragon_pung", "two_dragon_pungs")) }
        if (std && isNineGates(f)) { add("nine_gates", 88); ex.addAll(listOf("full_flush", "concealed_hand", "terminal_pung", "no_honors", "one_voided_suit")) }
        if (km + kcon == 4) { add("four_kongs", 88); ex.addAll(listOf("three_kongs", "all_pungs", "single_wait", "two_melded_kongs", "two_concealed_kongs", "melded_kong", "concealed_kong")) }
        if (std && onlyTerminals(f)) { add("all_terminals", 64); ex.addAll(listOf("all_pungs", "mixed_orphans", "outside_hand", "no_honors", "terminal_pung", "double_pung")) }
        if (std && windPungs(f) == 3 && f.d.pair in 27..30) { add("little_winds", 64); ex.addAll(listOf("big_three_winds", "terminal_pung_w")) }
        if (std && dragonPungs(f) == 2 && f.d.pair >= 31) { add("little_dragons", 64); ex.addAll(listOf("dragon_pung", "two_dragon_pungs")) }
        if (fi.onlyHonors) { add("all_honors", 64); ex.addAll(listOf("all_pungs", "terminal_pung", "terminal_pung_w", "mixed_orphans", "outside_hand")) }
        if (std && cp == 4) { add("four_concealed_pungs", 64); ex.addAll(listOf("all_pungs", "three_concealed_pungs", "two_concealed_pungs", "concealed_hand", "fully_concealed")) }
        val chows = f.sets.filter { it.type == "chow" }.map { SN(suitOf(it.k), it.k % 9) }
        if (chows.size == 4 && chows.all { it == chows[0] }) { add("quadruple_chow", 48); ex.addAll(listOf("pure_triple_chow", "pure_double_chow", "tile_hog")) }
        if (km + kcon == 3) { add("three_kongs", 32); ex.addAll(listOf("two_melded_kongs", "two_concealed_kongs")) }
        if (std && onlyTermOrHonor(f) && !onlyTerminals(f) && !fi.onlyHonors) { add("mixed_orphans", 32); ex.addAll(listOf("all_pungs", "terminal_pung", "terminal_pung_w", "outside_hand")) }
        if (f.d.shape == "pairs") { add("seven_pairs", 24); ex.addAll(listOf("concealed_hand", "single_wait")) }
        if (fi.suits == 1 && !fi.honors && "full_flush" !in ex) { add("full_flush", 24); ex.addAll(listOf("no_honors", "one_voided_suit")) }
        val tripleChow = chows.size >= 3 && chows.any { c -> chows.count { it == c } == 3 }
        if (tripleChow && out.none { it.id == "quadruple_chow" }) { add("pure_triple_chow", 24); ex.add("pure_double_chow") }
        val sp = f.sets.filter { it.type != "chow" && it.k < 27 }.map { SN(suitOf(it.k), it.k % 9) }
        val pureShiftedPungs = sp.any { a -> sp.any { b -> b.suit == a.suit && b.n == a.n + 1 } && sp.any { c -> c.suit == a.suit && c.n == a.n + 2 } }
        if (pureShiftedPungs) add("pure_shifted_pungs", 24)
        val pureStraight = (0..2).any { s -> listOf(0, 3, 6).all { n -> chows.any { it.suit == s && it.n == n } } }
        if (pureStraight) { add("pure_straight", 16); ex.addAll(listOf("short_straight", "two_terminal_chows")) }
        fun shifted(step: Int) = chows.any { a -> chows.any { b -> b.suit == a.suit && b.n == a.n + step } && chows.any { c -> c.suit == a.suit && c.n == a.n + 2 * step } }
        if (shifted(1) || shifted(2)) add("pure_shifted_chows", 16)
        val triplePung = sp.any { a -> (0..2).all { s -> sp.any { b -> b.suit == s && b.n == a.n } } }
        if (triplePung) { add("triple_pung", 16); ex.add("double_pung") }
        if (cp == 3 && "three_concealed_pungs" !in ex) { add("three_concealed_pungs", 16); ex.add("two_concealed_pungs") }
        if (std && windPungs(f) == 3 && "big_three_winds" !in ex) { add("big_three_winds", 12); ex.add("terminal_pung_w") }
        val mixedStraight = !pureStraight && PERMS.any { p -> chows.any { it.suit == p[0] && it.n == 0 } && chows.any { it.suit == p[1] && it.n == 3 } && chows.any { it.suit == p[2] && it.n == 6 } }
        if (mixedStraight) add("mixed_straight", 8)
        val mixedTripleChow = chows.any { a -> (0..2).all { s -> chows.any { b -> b.suit == s && b.n == a.n } } }
        if (mixedTripleChow) { add("mixed_triple_chow", 8); ex.add("mixed_double_chow") }
        val mixedShiftedPungs = PERMS.any { p -> sp.any { a -> a.suit == p[0] && sp.any { b -> b.suit == p[1] && b.n == a.n + 1 } && sp.any { c -> c.suit == p[2] && c.n == a.n + 2 } } }
        if (mixedShiftedPungs) add("mixed_shifted_pungs", 8)
        if (inp.lastTile && inp.selfDraw) { add("last_draw", 8); ex.add("self_draw") } else if (inp.lastTile) add("last_tile", 8)
        if (inp.afterKong) { add("kong_bloom", 8); ex.add("self_draw") }
        if (inp.robKong) add("rob_kong", 8)
        if (kcon == 2 && "two_concealed_kongs" !in ex) { add("two_concealed_kongs", 8); ex.add("concealed_kong") }
        if (allPungs(f) && "all_pungs" !in ex) add("all_pungs", 6)
        if (fi.suits == 1 && fi.honors) { add("half_flush", 6); ex.add("one_voided_suit") }
        val mixedShiftedChows = PERMS.any { p -> chows.any { a -> a.suit == p[0] && chows.any { b -> b.suit == p[1] && b.n == a.n + 1 } && chows.any { c -> c.suit == p[2] && c.n == a.n + 2 } } }
        if (mixedShiftedChows) add("mixed_shifted_chows", 6)
        if (std) {
            var suits = 0
            for (s in 0 until 3) if ((s * 9 until s * 9 + 9).any { f.all[it] > 0 }) suits++
            val wind = (27 until 31).any { f.all[it] > 0 }
            val dragon = (31 until 34).any { f.all[it] > 0 }
            if (suits == 3 && wind && dragon && "all_types" !in ex) add("all_types", 6)
        }
        if (std && f.sets.count { it.melded } == 4 && !inp.selfDraw && f.role.role == "pair") { add("melded_hand", 6); ex.add("single_wait") }
        if (dragonPungs(f) == 2 && "two_dragon_pungs" !in ex) { add("two_dragon_pungs", 6); ex.add("dragon_pung") }
        if (everySetTermOrHonor(f) && "outside_hand" !in ex) add("outside_hand", 4)
        if (f.concealedHand && inp.selfDraw && "fully_concealed" !in ex && f.d.shape == "standard") { add("fully_concealed", 4); ex.addAll(listOf("concealed_hand", "self_draw")) }
        if (km == 2 && "two_melded_kongs" !in ex) { add("two_melded_kongs", 4); ex.add("melded_kong") }
        val dp = dragonPungs(f)
        if (dp > 0 && "dragon_pung" !in ex) add("dragon_pung", 2, dp)
        val pk = pungKinds(f)
        if ("round_wind" !in ex && inp.roundWind in pk) add("round_wind", 2)
        if ("seat_wind" !in ex && inp.seatWind in pk) add("seat_wind", 2)
        if (f.concealedHand && !inp.selfDraw && "concealed_hand" !in ex && f.d.shape == "standard") add("concealed_hand", 2)
        if (allChowsPlain(f)) { add("all_chows", 2); ex.add("no_honors") }
        if (std && "tile_hog" !in ex) {
            val hogs = (0 until KINDS).count { k -> f.all[k] == 4 && f.sets.none { it.type == "kong" && it.k == k } }
            add("tile_hog", 2, hogs)
        }
        val doublePung = sp.any { a -> sp.any { b -> b.suit != a.suit && b.n == a.n } }
        if (doublePung && "double_pung" !in ex) add("double_pung", 2)
        if (cp == 2 && "two_concealed_pungs" !in ex) add("two_concealed_pungs", 2)
        if (kcon == 1 && "concealed_kong" !in ex) add("concealed_kong", 2)
        if ((0 until KINDS).none { f.all[it] > 0 && isTermOrHonorK(it) }) { add("all_simples", 2); ex.add("no_honors") }
        val pureDouble = chows.withIndex().any { (i, a) -> chows.withIndex().any { (j, b) -> j > i && a == b } }
        if (pureDouble && "pure_double_chow" !in ex) add("pure_double_chow", 1)
        val mixedDouble = chows.withIndex().any { (i, a) -> chows.withIndex().any { (j, b) -> j > i && a.n == b.n && a.suit != b.suit } }
        if (mixedDouble && "mixed_double_chow" !in ex) add("mixed_double_chow", 1)
        val shortStraight = chows.any { a -> chows.any { b -> b.suit == a.suit && b.n == a.n + 3 } }
        if (shortStraight && "short_straight" !in ex) add("short_straight", 1)
        val twoTerm = chows.any { a -> a.n == 0 && chows.any { b -> b.suit == a.suit && b.n == 6 } }
        if (twoTerm && "two_terminal_chows" !in ex) add("two_terminal_chows", 1)
        if ("terminal_pung" !in ex) {
            var n = 0
            for (k in pk) {
                if (k >= 31) continue
                if (k >= 27) {
                    if ("terminal_pung_w" in ex || k == inp.seatWind || k == inp.roundWind) continue
                    n++
                } else if (k % 9 == 0 || k % 9 == 8) n++
            }
            add("terminal_pung", 1, n)
        }
        if (km == 1 && "melded_kong" !in ex) add("melded_kong", 1)
        if (fi.suits == 2 && "one_voided_suit" !in ex) add("one_voided_suit", 1)
        if (!fi.honors && "no_honors" !in ex) add("no_honors", 1)
        if (f.singleWait && std) {
            when {
                f.role.role == "edge" -> add("edge_wait", 1)
                f.role.role == "closed" -> add("closed_wait_gb", 1)
                f.role.role == "pair" && "single_wait" !in ex -> add("single_wait", 1)
            }
        }
        if (inp.selfDraw && "self_draw" !in ex) add("self_draw", 1)
        if (out.isEmpty()) add("chicken_gb", 8)
        return out
    }

    private fun toItems(raw: List<Raw>): MutableList<ScoreItem> = raw.map {
        val info = FAN_ITEMS.getValue(it.id)
        ScoreItem(it.id, info.zh, info.pinyin, info.en, it.fan, it.count, it.add)
    }.toMutableList()

    private data class Scored(val items: List<ScoreItem>, val raw: Int, val counted: Int)

    private fun scoreFacts(f: Facts): Scored {
        val raw = when (f.r.scoring) {
            "money" -> moneyItems(f)
            "northeast" -> northeastItems(f)
            "sichuan" -> sichuanItems(f)
            "cantonese" -> cantoneseItems(f)
            else -> guobiaoItems(f)
        }
        val items = toItems(raw)
        var t = items.sumOf { it.fan * it.count }
        val counted = t
        if (f.r.scoring == "guobiao" && f.input.flowers.isNotEmpty()) {
            val info = FAN_ITEMS.getValue("flower")
            items.add(ScoreItem("flower", info.zh, info.pinyin, info.en, 1, f.input.flowers.size))
            t += f.input.flowers.size
        }
        return Scored(items, t, counted)
    }

    private fun buildSets(d: Decomposition, melds: List<Meld>, role: WinRole, selfDraw: Boolean): List<SSet> {
        val sets = melds.map(::meldSet).toMutableList()
        d.sets.forEachIndexed { i, s ->
            val finishedByDiscard = !selfDraw && role.set == i
            sets.add(SSet(s.type, s.k, s.type == "pung" && !finishedByDiscard, false))
        }
        return sets
    }

    private fun allCounts(concealed: IntArray, melds: List<Meld>): IntArray {
        val c = concealed.copyOf()
        for (m in melds) for (t in m.tiles) {
            val i = MahjongTiles.kindIndex(t)
            if (i in 0 until KINDS) c[i]++
        }
        return c
    }

    fun scoreWin(input: WinInput): HandScore? {
        val r = input.rules
        val opts = ShapeOpts(r.sevenPairs, r.thirteenOrphans, input.melds.size)
        val concealedCounts = MahjongTiles.countKinds(input.concealed.filter { !MahjongTiles.isFlower(it) })
        val present = kindsInPlay(r)
        val concealedHand = input.melds.all { it.type == "kong" && it.concealed }
        val wi = MahjongTiles.kindIndex(input.winTile)
        if (!input.bao && MahjongHand.decompositions(concealedCounts, opts).isEmpty()) return null
        val without = concealedCounts.copyOf()
        if (wi in 0 until KINDS) without[wi]--
        val waits = MahjongHand.waitingKinds(without, present, opts)
        val tries = if (input.bao) waits else listOf(wi)
        var best: HandScore? = null
        var bestCounted = -1
        for (w in tries) {
            if (w < 0 || w >= KINDS) continue
            val counts = without.copyOf()
            counts[w]++
            val all = allCounts(counts, input.melds)
            for (d in MahjongHand.decompositions(counts, opts)) {
                for (role in rolesFor(d, w)) {
                    val f = Facts(r, input, d, role, buildSets(d, input.melds, role, input.selfDraw), all, w, waits.size == 1, concealedHand)
                    if (!requirementsMet(f)) continue
                    val s = scoreFacts(f)
                    if (s.counted < r.minFan) continue
                    val capped = if (r.maxFan > 0) minOf(s.raw, r.maxFan) else s.raw
                    val tie = s.counted == bestCounted && best != null
                    val named = r.scoring == "money" && tie && s.items.size > best!!.items.size
                    if (s.counted > bestCounted || (tie && capped > best!!.fan) || named) {
                        bestCounted = s.counted
                        best = HandScore(s.items, capped, s.raw, d.shape, w, if (r.scoring == "money") moneyOf(s.items, capped) else null)
                    }
                }
            }
        }
        return best
    }

    /** `legalWaits(base, concealed)`: `base.concealed` / `base.winTile` are ignored. */
    fun legalWaits(base: WinInput, concealed: List<String>): List<Int> {
        val r = base.rules
        val shapes = MahjongHand.waitingKinds(MahjongTiles.countKinds(concealed), kindsInPlay(r), ShapeOpts(r.sevenPairs, r.thirteenOrphans, base.melds.size))
        return shapes.filter { k ->
            val t = MahjongTiles.tileAt(k)
            scoreWin(base.copy(bao = false, concealed = concealed + t, winTile = t)) != null
        }
    }

    private fun pow2(n: Int): Int = 1 shl n

    fun settleWin(rules: MahjongRules, seats: Int, winner: Int, payers: List<Int>, discarder: Int, score: HandScore, dealer: Int): List<Int> {
        val out = IntArray(seats)
        val selfDraw = discarder < 0
        val linear = rules.scoring == "guobiao"
        val sichuanBase = if (rules.scoring == "sichuan" && selfDraw) 1 else 0
        fun capFan(fan: Int) = if (rules.maxFan > 0) minOf(fan, rules.maxFan) else fan
        for (p in payers) {
            if (p == winner) continue
            var fan = score.fan
            if (rules.scoring == "northeast" && p == dealer && winner != dealer) fan += 1
            val share = if (score.money != null) score.money.each else if (linear) score.fan else pow2(capFan(fan)) + sichuanBase
            val pay = when {
                selfDraw -> if (rules.payment == "guobiao") share + 8 else share
                p == discarder -> when (rules.payment) { "guobiao" -> share + 8; "discarder" -> share; else -> share * 2 }
                else -> when (rules.payment) { "guobiao" -> 8; "all_pay" -> share; else -> 0 }
            }
            out[p] -= pay
            out[winner] += pay
        }
        return out.toList()
    }
}
