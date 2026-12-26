package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * 🀄 Port of shared/mahjong/guide.ts — the 胡牌 guide and the money practice (算一算). The words, the example hands and
 * the tutor's sixteen questions are the web app's own file (shared/data/mahjong/guide.json, a core resource); every
 * answer comes from the real scorer. Parity-tested.
 */
@Serializable
data class GuideText(val zh: String, val pinyin: String, val en: String)

@Serializable
data class GuideHand(
    val id: String, val zh: String, val pinyin: String, val en: String, val text: GuideText,
    val groups: List<List<String>>,
    /** The winning tile: group, place in it. */
    val win: List<Int>,
    /** It doubles the money (the others are names only). */
    val double: Boolean,
)

@Serializable
data class GuideEntry(val id: String, val zh: String, val pinyin: String, val en: String, val text: GuideText)

@Serializable
data class GuideRule(val id: String, val zh: String, val pinyin: String, val en: String)

@Serializable
data class MoneyKong(val tile: String, val concealed: Boolean)

/** Players seen from me: me, next (下家), across (对家), prev (上家). [from] null = self-drawn; [dealer] "none" = not said. */
@Serializable
data class MoneySituation(val winner: String, val dealer: String, val from: String? = null, val hand: String, val flowers: Int, val kongs: List<MoneyKong>)

@Serializable
data class MoneyWant(val each: Int, val total: Int)

/** [asks]: who · each · total · pay. */
@Serializable
data class MoneyQuestion(
    val id: String, val set: String, val zh: String, val pinyin: String, val en: String, val asks: List<String>,
    val situation: MoneySituation, val want: MoneyWant? = null,
)

@Serializable
data class MahjongGuideData(
    val hands: List<GuideHand>, val ways: List<GuideEntry>, val pays: List<GuideEntry>, val rules: List<GuideRule>,
    val money: List<GuideEntry>, val questions: List<MoneyQuestion>,
)

object MahjongGuide {
    private val json = Json { ignoreUnknownKeys = true }

    val data: MahjongGuideData by lazy {
        val text = MahjongGuide::class.java.getResourceAsStream("/mahjong/guide.json")!!.bufferedReader(Charsets.UTF_8).use { it.readText() }
        json.decodeFromString(MahjongGuideData.serializer(), text)
    }

    private val PLAYERS = listOf("me", "next", "across", "prev")
    val PLAYER_NAMES: Map<String, GuideText> = mapOf(
        "me" to GuideText("你", "nǐ", "you"),
        "next" to GuideText("下家", "xiàjiā", "the next player"),
        "across" to GuideText("对家", "duìjiā", "the player opposite"),
        "prev" to GuideText("上家", "shàngjiā", "the player before you"),
    )

    fun playerSeat(p: String): Int = PLAYERS.indexOf(p)

    private fun t(s: String) = s.split(" ")

    private class Shape(val sets: List<String>, val last: String, val win: String, val pair: String)
    private val SHAPES = mapOf(
        "plain" to Shape(listOf("m1 m2 m3", "s3 s4 s5", "m7 m8 m9"), "p4 p5 p6", "p6", "s8 s8"),
        "full_flush" to Shape(listOf("s1 s2 s3", "s2 s3 s4", "s7 s8 s9"), "s4 s5 s6", "s6", "s8 s8"),
        "half_flush" to Shape(listOf("m1 m2 m3", "z6 z6 z6", "m6 m7 m8"), "m3 m4 m5", "m5", "z5 z5"),
        "all_pungs" to Shape(listOf("m2 m2 m2", "s5 s5 s5", "p8 p8 p8"), "m6 m6 m6", "m6", "p3 p3"),
    )

    data class MoneyHand(val concealed: List<String>, val melds: List<Meld>, val win: String, val flowers: List<String>)

    /** Port of situationHand(): a real hand that fits the situation. */
    fun situationHand(s: MoneySituation): MoneyHand {
        val flowers = (1..s.flowers).map { "f$it" }
        if (s.hand == "seven_little_pairs") return MoneyHand(t("m2 m2 m5 m5 s3 s3 s7 s7 p1 p1 p4 p4 p9 p9"), emptyList(), "p9", flowers)
        val shape = SHAPES.getValue(s.hand)
        val melds = s.kongs.map { k ->
            Meld("kong", listOf(k.tile, k.tile, k.tile, k.tile), k.concealed, if (k.concealed) -1 else (playerSeat(s.winner) + 1) % 4, if (k.concealed) null else k.tile)
        }
        val sets = shape.sets.drop(s.kongs.size)
        return MoneyHand(MahjongTiles.sortTiles(sets.flatMap(::t) + t(shape.last) + t(shape.pair)), melds, shape.win, flowers)
    }

    /** [deltas]: me, next, across, prev. [pay]: what I pay (0 when I don't). */
    data class MoneyResult(val score: HandScore, val deltas: List<Int>, val each: Int, val total: Int, val pay: Int)

    /** Port of playSituation(): scored with the real rules. */
    fun play(s: MoneySituation): MoneyResult {
        val rules = MahjongRulesKit.preset(MahjongRulesKit.DEFAULT_PRESET)
        val h = situationHand(s)
        val winner = playerSeat(s.winner)
        val dealer = if (s.dealer == "none") (winner + 1) % 4 else playerSeat(s.dealer)
        val score = MahjongScoring.scoreWin(
            MahjongScoring.WinInput(
                rules = rules, concealed = h.concealed, melds = h.melds, winTile = h.win, selfDraw = s.from == null, flowers = h.flowers,
                dealer = dealer == winner, seatWind = 27 + ((winner - dealer + 4) % 4), roundWind = 27,
            ),
        )
        val money = checkNotNull(score?.money) { "mahjong: a money situation that is not a win" }
        val deltas = MahjongScoring.settleWin(rules, 4, winner, (0..3).filter { it != winner }, s.from?.let(::playerSeat) ?: -1, score!!, dealer)
        return MoneyResult(score, deltas, money.each, deltas[winner], maxOf(0, -deltas[0]))
    }

    /** Port of askText(). */
    fun askText(ask: String, s: MoneySituation): GuideText = when (ask) {
        "who" -> GuideText("谁给钱？", "Shéi gěi qián?", "Who pays?")
        "total" -> GuideText("你一共赢多少钱？", "Nǐ yígòng yíng duōshao qián?", "How much do you win altogether?")
        "pay" -> GuideText("你给多少？", "Nǐ gěi duōshao?", "How much do you pay?")
        else -> if (s.from == null) GuideText("每家给多少？", "Měi jiā gěi duōshao?", "How much does each player pay?") else PLAYER_NAMES.getValue(s.from).let { p ->
            GuideText("${p.zh}给你多少？", "${MahjongMoney.capital(p.pinyin)} gěi nǐ duōshao?", "How much does ${p.en} pay you?")
        }
    }

    /** Port of WHO_OPTIONS: id to its words. */
    val WHO_OPTIONS: List<Pair<String, GuideText>> = listOf(
        "prev" to PLAYER_NAMES.getValue("prev"),
        "across" to PLAYER_NAMES.getValue("across"),
        "next" to PLAYER_NAMES.getValue("next"),
        "all" to GuideText("三家都给", "sān jiā dōu gěi", "all three"),
    )

    fun whoAnswer(s: MoneySituation): String = if (s.from == null || s.from == "me") "all" else s.from

    fun answer(ask: String, r: MoneyResult): Int = when (ask) { "total" -> r.total; "pay" -> r.pay; else -> r.each }

    /** Port of moneyChoices(): six amounts, smallest first. */
    fun choices(ask: String, r: MoneyResult): List<Int> {
        val m = r.score.money!!
        val right = answer(ask, r)
        val twos = 1 shl m.doubles
        val times = if (ask == "total" && r.total != r.each) 3 else 1
        val slips = listOf(
            (m.base * twos + m.flowers) * times, (m.base + m.flowers) * times, m.each, m.each * 3, m.flowers * twos * times,
            right * 2, right + 1, right + 2, right + 3, right + 4, right + 5,
        )
        val out = mutableListOf(right)
        if (ask == "pay" && right != 0) out.add(0)
        for (x in slips) {
            if (out.size >= 6) break
            if (x > 0 && x !in out) out.add(x)
        }
        return out.sorted()
    }

    /** Port of answerText(): 一加二是三，翻倍是六，上家给我六块。 */
    fun answerText(s: MoneySituation, r: MoneyResult): GuideText {
        val sum = MahjongMoney.sentence(r.score.money!!)
        val zh = mutableListOf(sum.zh)
        val py = mutableListOf(sum.pinyin)
        val each = MahjongMoney.kuai(r.each)
        val en: String
        if (s.winner == "me") {
            if (s.from == null) {
                val t = MahjongMoney.kuai(r.total)
                zh.add("每家给${each.zh}"); zh.add("一共${t.zh}")
                py.add("měi jiā gěi ${each.pinyin}"); py.add("yígòng ${t.pinyin}")
                en = "Each player pays ${r.each} 块, ${r.total} altogether."
            } else {
                val p = PLAYER_NAMES.getValue(s.from)
                zh.add("${p.zh}给我${each.zh}")
                py.add("${p.pinyin} gěi wǒ ${each.pinyin}")
                en = "${MahjongMoney.capital(p.en)} pays me ${r.each} 块."
            }
        } else if (r.pay > 0) {
            zh.add("我给${each.zh}")
            py.add("wǒ gěi ${each.pinyin}")
            en = "I pay ${r.each} 块."
        } else {
            val p = PLAYER_NAMES.getValue(s.from!!)
            zh.add("${p.zh}给${each.zh}"); zh.add("我不用给钱")
            py.add("${p.pinyin} gěi ${each.pinyin}"); py.add("wǒ bú yòng gěi qián")
            en = "${MahjongMoney.capital(p.en)} pays ${r.each} 块. I don't pay."
        }
        return GuideText("${zh.joinToString("，")}。", "${py.joinToString(", ")}.", en)
    }

    private val HAND_TEXT = mapOf(
        "plain" to GuideText("平胡", "píng hú", "a plain win"),
        "seven_little_pairs" to GuideText("七小对儿", "qī xiǎo duìr", "seven pairs"),
        "full_flush" to GuideText("清一色", "qīng yí sè", "one suit only"),
        "half_flush" to GuideText("混一色", "hùn yí sè", "one suit and honours"),
        "all_pungs" to GuideText("对对胡", "duìduì hú", "all pungs"),
    )
    private val EN_NUM = listOf("no", "one", "two", "three", "four")

    /** Port of situationText(). */
    fun situationText(s: MoneySituation): GuideText {
        val w = PLAYER_NAMES.getValue(s.winner)
        val hand = HAND_TEXT.getValue(s.hand)
        val zh = mutableListOf<String>()
        val py = mutableListOf<String>()
        val en = mutableListOf<String>()
        val cap = MahjongMoney.capital(w.en)
        val me = s.winner == "me"
        fun leadZh() = if (zh.isEmpty()) w.zh else ""
        fun leadPy() = if (zh.isEmpty()) "${w.pinyin} " else ""
        fun who() = if (me) "You" else if (en.isEmpty()) cap else "They"
        fun verb(they: String, one: String) = if (me || en.isNotEmpty()) they else one
        fun say(z: String, p: String) { zh.add(z); py.add(p) }
        if (s.dealer == s.winner) {
            say("${w.zh}是庄家", "${w.pinyin} shì zhuāngjiā")
            en.add("$cap ${if (me) "are" else "is"} the dealer.")
        }
        s.kongs.forEachIndexed { i, k ->
            val t = MahjongTiles.tileName(k.tile)
            val wind = k.tile[0] == 'z' && k.tile[1] <= '4'
            say(
                "${leadZh()}${if (i == 0) "先" else "又"}${if (k.concealed) "暗杠" else "明杠"}了${if (wind) t.zh else "一次"}",
                "${leadPy()}${if (i == 0) "xiān" else "yòu"} ${if (k.concealed) "àn" else "míng"} gàng le ${if (wind) t.pinyin else "yí cì"}",
            )
            en.add("${who()} made ${if (k.concealed) "a hidden" else "an open"} kong${if (wind) " of the ${t.en}" else ""}.")
        }
        if (s.flowers > 0) {
            val n = when (s.flowers) { 1 -> MahjongMoney.Text("一", "yì"); 2 -> MahjongMoney.Text("两", "liǎng"); else -> MahjongMoney.number(s.flowers) }
            say("${leadZh()}有${n.zh}张花儿", "${leadPy()}yǒu ${n.pinyin} zhāng huār")
            en.add("${who()} ${verb("have", "has")} ${EN_NUM.getOrNull(s.flowers) ?: s.flowers} flower${if (s.flowers > 1) "s" else ""}.")
        }
        val laterZh = if (s.kongs.isNotEmpty()) "后来" else ""
        val laterPy = if (s.kongs.isNotEmpty()) "hòulái " else ""
        if (s.from == null) {
            say("$laterZh${leadZh()}自摸${hand.zh}", "$laterPy${leadPy()}zìmō ${hand.pinyin}")
            en.add(if (me) "You draw your own winning tile: ${hand.en}." else "${who()} ${verb("draw", "draws")} the winning tile: ${hand.en}.")
        } else {
            val f = PLAYER_NAMES.getValue(s.from)
            say("$laterZh${f.zh}点炮", "$laterPy${f.pinyin} diǎn pào")
            say("${w.zh}胡了${hand.zh}", "${w.pinyin} hú le ${hand.pinyin}")
            en.add("${MahjongMoney.capital(f.en)} ${if (s.from == "me") "throw" else "throws"} the winning tile, and ${w.en} ${if (me) "win" else "wins"}: ${hand.en}.")
        }
        return GuideText("${zh.joinToString("，")}。", "${MahjongMoney.capital(py.joinToString(", "))}.", en.joinToString(" "))
    }

    /** Port of madeQuestion(): the same seed gives the same questions. */
    fun made(seed: String, n: Int): MoneyQuestion {
        var x = MahjongTiles.hash32("$seed:$n").let { if (it == 0) 1 else it }
        repeat(4) { x = MahjongTiles.nextRandom(x) }
        fun roll(k: Int): Int {
            x = MahjongTiles.nextRandom(x)
            return ((x.toLong() and 0xffffffffL) % k).toInt()
        }
        fun <T> pick(xs: List<T>): T = xs[roll(xs.size)]
        val winner = if (roll(10) < 7) "me" else pick(listOf("next", "across", "prev"))
        val others = PLAYERS.filter { it != winner }
        val from = if (roll(2) == 0) null else pick(others)
        val dealer = if (roll(5) < 2) winner else "none"
        val hand = pick(listOf("plain", "plain", "plain", "plain", "full_flush", "half_flush", "all_pungs", "all_pungs", "seven_little_pairs", "seven_little_pairs", "half_flush"))
        val kongs = mutableListOf<MoneyKong>()
        if (hand != "seven_little_pairs") {
            val many = roll(10)
            val wind = pick(listOf("z1", "z2", "z3", "z4"))
            val ordinary = when (hand) { "full_flush" -> "s1"; "half_flush" -> "m9"; else -> "p1" }
            if (many >= 5) {
                val tile = if (hand != "full_flush" && roll(2) == 0) wind else ordinary
                kongs.add(MoneyKong(tile, roll(2) == 0))
            }
            if (many == 9 && hand != "full_flush") kongs.add(MoneyKong(if (kongs[0].tile == ordinary) wind else ordinary, roll(2) == 0))
        }
        val flowers = pick(listOf(0, 0, 0, 1, 1, 2, 3))
        val situation = MoneySituation(winner, dealer, from, hand, flowers, kongs)
        val asks = when {
            winner != "me" -> listOf("pay")
            from == null -> listOf(pick(listOf("each", "total", "total")))
            roll(3) == 0 -> listOf("who", "each")
            else -> listOf("each")
        }
        val text = situationText(situation)
        return MoneyQuestion("made$n", "made", text.zh, text.pinyin, text.en, asks, situation)
    }

    /** Port of moneyQuestion(): her examples, her questions, then made ones for ever. */
    fun question(seed: String, n: Int): MoneyQuestion = data.questions.getOrNull(n) ?: made(seed, n - data.questions.size)

    /** Port of moneyParts(): where each part starts. */
    fun parts(): List<Pair<String, Int>> = listOf("examples" to 0, "questions" to data.questions.indexOfFirst { it.set != "example" }, "more" to data.questions.size)

    fun say(zh: String, text: GuideText): String = "$zh。${text.zh}"

    /** Port of guideSpokenTexts(): what is kept on the phone so ▶ works offline. */
    fun spokenTexts(): List<String> {
        val out = LinkedHashSet<String>()
        for (x in data.hands) out.add(say(x.zh, x.text))
        for (x in data.ways + data.pays + data.money) out.add(say(x.zh, x.text))
        for (x in data.rules) out.add(x.zh)
        for (q in data.questions) {
            out.add(q.zh)
            for (a in q.asks) out.add(askText(a, q.situation).zh)
            out.add(answerText(q.situation, play(q.situation)).zh)
        }
        return out.toList()
    }
}
