package dev.jeromeswannack.chineselearning.lab.core.mahjong

/**
 * 🀄 Port of shared/mahjong/tiles.ts + rng.ts (docs/MAHJONG.md): tile codes m1–m9 万, p1–p9 筒, s1–s9 条,
 * z1–z7 东南西北中发白, f1–f8 flowers; kind index 0–33 (flowers 34–41); names; the seeded wall shuffle.
 * Parity-tested by `MahjongParityTest` (parity/fixtures/mahjong.ts).
 */
object MahjongTiles {
    const val KINDS = 34
    val SUITS = listOf("m", "p", "s")

    val CODES: List<String> = buildList {
        for (s in SUITS) for (n in 1..9) add("$s$n")
        for (n in 1..7) add("z$n")
        for (n in 1..8) add("f$n")
    }

    fun kindIndex(t: String?): Int {
        if (t == null || t.length != 2) return -1
        val n = t[1].code - 48
        return when (t[0]) {
            'm' -> if (n in 1..9) n - 1 else -1
            'p' -> if (n in 1..9) 8 + n else -1
            's' -> if (n in 1..9) 17 + n else -1
            'z' -> if (n in 1..7) 26 + n else -1
            'f' -> if (n in 1..8) 33 + n else -1
            else -> -1
        }
    }

    fun tileAt(i: Int): String = CODES[i]
    fun isTile(t: String?): Boolean = kindIndex(t) >= 0
    fun isFlower(t: String): Boolean = t[0] == 'f'
    fun isHonor(t: String): Boolean = t[0] == 'z'
    fun isSuited(t: String): Boolean = t[0] == 'm' || t[0] == 'p' || t[0] == 's'
    fun rank(t: String): Int = if (isSuited(t)) t[1].code - 48 else 0
    fun isTerminal(t: String): Boolean = rank(t).let { it == 1 || it == 9 }
    fun isTerminalOrHonor(t: String): Boolean = isTerminal(t) || isHonor(t)

    fun sortTiles(tiles: Iterable<String>): List<String> = tiles.sortedWith(compareBy { kindIndex(it) })

    fun countKinds(tiles: Iterable<String>): IntArray {
        val c = IntArray(KINDS)
        for (t in tiles) {
            val i = kindIndex(t)
            if (i in 0 until KINDS) c[i]++
        }
        return c
    }

    data class TileName(val zh: String, val pinyin: String, val en: String, val alt: String? = null)

    private val NUM_ZH = listOf("", "一", "二", "三", "四", "五", "六", "七", "八", "九")
    private val NUM_PY = listOf("", "yī", "èr", "sān", "sì", "wǔ", "liù", "qī", "bā", "jiǔ")
    private val NUM_EN = listOf("", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine")
    private val SUIT_ZH = mapOf('m' to "万", 'p' to "筒", 's' to "条")
    private val SUIT_PY = mapOf('m' to "wàn", 'p' to "tǒng", 's' to "tiáo")
    private val SUIT_EN = mapOf('m' to "Characters", 'p' to "Dots", 's' to "Bamboo")
    private val YI_BEFORE = mapOf('m' to "yí", 'p' to "yì", 's' to "yì")
    private val HONORS = listOf(
        Triple("东风", "dōngfēng", "East wind"), Triple("南风", "nánfēng", "South wind"), Triple("西风", "xīfēng", "West wind"),
        Triple("北风", "běifēng", "North wind"), Triple("红中", "hóngzhōng", "Red dragon"), Triple("发财", "fācái", "Green dragon"),
        Triple("白板", "báibǎn", "White dragon"),
    )
    private val FLOWERS = listOf(
        Triple("春", "chūn", "Spring"), Triple("夏", "xià", "Summer"), Triple("秋", "qiū", "Autumn"), Triple("冬", "dōng", "Winter"),
        Triple("梅", "méi", "Plum"), Triple("兰", "lán", "Orchid"), Triple("竹", "zhú", "Bamboo flower"), Triple("菊", "jú", "Chrysanthemum"),
    )
    private val HONOR_GLYPHS = listOf("东", "南", "西", "北", "中", "发", "")

    fun tileName(t: String): TileName {
        val i = kindIndex(t)
        if (i < 0) return TileName("?", "", "Unknown tile")
        if (isSuited(t)) {
            val s = t[0]
            val n = rank(t)
            return TileName(
                zh = "${NUM_ZH[n]}${SUIT_ZH[s]}",
                pinyin = "${if (n == 1) YI_BEFORE[s] else NUM_PY[n]} ${SUIT_PY[s]}",
                en = "${NUM_EN[n]} of ${SUIT_EN[s]}",
                alt = if (s == 'p') "${NUM_ZH[n]}饼" else if (t == "s1") "幺鸡" else null,
            )
        }
        if (isHonor(t)) HONORS[i - 27].let { return TileName(it.first, it.second, it.third) }
        val f = FLOWERS[i - 34]
        return TileName(f.first, f.second, "Flower: ${f.third}")
    }

    fun tileGlyph(t: String): String = when {
        t[0] == 'm' -> NUM_ZH[rank(t)]
        isHonor(t) -> HONOR_GLYPHS[kindIndex(t) - 27]
        isFlower(t) -> FLOWERS[kindIndex(t) - 34].first
        else -> rank(t).toString()
    }

    // ---------------------------------------------------------------- rng (shared/mahjong/rng.ts)

    fun hash32(s: String): Int {
        var h = 0x811c9dc5.toInt()
        for (ch in s) {
            h = h xor ch.code
            h *= 0x01000193
        }
        return h
    }

    /** Port of nextRandom(): one xorshift32 step. */
    fun nextRandom(x0: Int): Int {
        var x = x0
        x = x xor (x shl 13)
        x = x xor (x ushr 17)
        x = x xor (x shl 5)
        return x
    }

    fun <T> shuffle(items: List<T>, seed: String): List<T> {
        val out = items.toMutableList()
        var x = hash32(seed).let { if (it == 0) 1 else it }
        repeat(4) { x = nextRandom(x) }
        for (i in out.size - 1 downTo 1) {
            x = nextRandom(x)
            val j = ((x.toLong() and 0xffffffffL) % (i + 1)).toInt()
            val t = out[i]
            out[i] = out[j]
            out[j] = t
        }
        return out
    }
}
