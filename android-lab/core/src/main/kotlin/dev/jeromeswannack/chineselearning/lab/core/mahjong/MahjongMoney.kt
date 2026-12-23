package dev.jeromeswannack.chineselearning.lab.core.mahjong

/**
 * 🀄 Port of shared/mahjong/money.ts — the money of the default Northeast table worked out in steps (底 1, the flowers
 * and kongs, then × 2 per double), the sentence that says it, and amounts in Chinese. Parity-tested.
 */
object MahjongMoney {
    data class Text(val zh: String, val pinyin: String)

    private val D_ZH = listOf("零", "一", "二", "三", "四", "五", "六", "七", "八", "九")
    private val D_PY = listOf("líng", "yī", "èr", "sān", "sì", "wǔ", "liù", "qī", "bā", "jiǔ")

    private fun join(a: String, b: String) = if (b.isNotEmpty() && b[0] in "aeoāáǎàēéěèōóǒò") "$a'$b" else a + b

    private fun under100(n: Int, inside: Boolean): Text {
        val t = n / 10
        val u = n % 10
        if (t == 0) return Text(D_ZH[u], D_PY[u])
        val tens = if (t == 1 && !inside) Text("十", "shí") else Text("${D_ZH[t]}十", "${D_PY[t]}shí")
        return if (u == 0) tens else Text(tens.zh + D_ZH[u], join(tens.pinyin, D_PY[u]))
    }

    /** Port of numberZh(): 0–9999 as it is counted. */
    fun number(n: Int): Text {
        if (n < 0 || n > 9999) return Text(n.toString(), n.toString())
        if (n < 100) return under100(n, false)
        val zh = StringBuilder()
        val py = mutableListOf<String>()
        var rest = n
        var gap = false
        for ((unit, uz, up) in listOf(Triple(1000, "千", "qiān"), Triple(100, "百", "bǎi"))) {
            val d = rest / unit
            rest %= unit
            if (d == 0) {
                gap = zh.isNotEmpty()
                continue
            }
            if (gap) {
                zh.append("零"); py.add("líng")
                gap = false
            }
            val first = zh.isEmpty()
            zh.append(if (d == 2) "两" else D_ZH[d]).append(uz)
            py.add((if (d == 1) (if (first) "yì" else "yī") else if (d == 2) "liǎng" else D_PY[d]) + up)
        }
        if (rest > 0) {
            if (gap || rest < 10) {
                zh.append("零"); py.add("líng")
            }
            val r = under100(rest, true)
            zh.append(r.zh); py.add(r.pinyin)
        }
        return Text(zh.toString(), py.joinToString(" "))
    }

    /** Port of kuai(): 一块, 两块, 十二块. */
    fun kuai(n: Int): Text = when (n) {
        1 -> Text("一块", "yí kuài")
        2 -> Text("两块", "liǎng kuài")
        else -> number(n).let { Text("${it.zh}块", "${it.pinyin} kuài") }
    }

    data class Double(val item: ScoreItem, val after: Int)
    data class Working(val adds: List<ScoreItem>, val sum: Int, val doubles: List<Double>, val each: Int, val extra: List<ScoreItem>, val capped: Boolean)

    /** Port of moneyWorking(): null when the hand wasn't scored for money. */
    fun working(score: HandScore): Working? {
        val m = score.money ?: return null
        val sum = m.base + m.flowers
        var after = sum
        val doubles = score.items.filter { it.fan > 0 }.take(m.doubles).map {
            after *= 2
            Double(it, after)
        }
        return Working(
            adds = score.items.filter { it.add > 0 }, sum = sum, doubles = doubles, each = m.each,
            extra = score.items.filter { it.fan == 0 && it.add == 0 && it.id != "hu" }, capped = score.rawFan > score.fan,
        )
    }

    /** Port of moneySum(): "(1 + 2) × 2 = 6". */
    fun sum(m: MoneyScore): String {
        val base = if (m.flowers > 0) "${m.base} + ${m.flowers}" else "${m.base}"
        val head = if (m.flowers > 0 && m.doubles > 0) "($base)" else base
        return if (m.flowers > 0 || m.doubles > 0) "$head${" × 2".repeat(m.doubles)} = ${m.each}" else head
    }

    /** Port of moneySentence(): 一加二是三，翻倍是六. */
    fun sentence(m: MoneyScore): Text {
        val zh = mutableListOf<String>()
        val py = mutableListOf<String>()
        var n = m.base + m.flowers
        if (m.flowers > 0) {
            val f = number(m.flowers)
            val s = number(n)
            zh.add("一加${f.zh}是${s.zh}")
            py.add("yī jiā ${f.pinyin} shì ${s.pinyin}")
        } else if (m.doubles == 0) {
            zh.add("平胡算一块")
            py.add("píng hú suàn yí kuài")
        }
        for (i in 0 until m.doubles) {
            n *= 2
            val t = if (m.flowers > 0) number(n) else kuai(n)
            val (lz, lp) = if (i > 0) "再翻倍" to "zài fānbèi" else if (m.flowers > 0) "翻倍" to "fānbèi" else "一块翻倍" to "yí kuài fānbèi"
            zh.add("${lz}是${t.zh}")
            py.add("$lp shì ${t.pinyin}")
        }
        return Text(zh.joinToString("，"), capital(py.joinToString(", ")))
    }

    fun capital(s: String): String = if (s.isEmpty()) s else s.substring(0, 1).uppercase() + s.substring(1)
}
