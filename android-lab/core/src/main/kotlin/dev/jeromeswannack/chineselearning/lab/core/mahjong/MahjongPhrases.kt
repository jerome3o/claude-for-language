package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.Serializable

/**
 * 🀄 Port of shared/mahjong/phrases.ts — things to say at the table (the phrase strip: suggestions he says out
 * loud, nothing is sent) and the announcements a seat "says" when it discards or claims. Parity-tested.
 */
@Serializable
data class MahjongPhrase(val id: String, val zh: String, val pinyin: String, val en: String)

@Serializable
data class MahjongAnnouncement(val seat: Int, val zh: String, val pinyin: String, val en: String, val say: String)

object MahjongPhrases {
    private fun p(id: String, zh: String, pinyin: String, en: String) = MahjongPhrase(id, zh, pinyin, en)

    /** In the same order as MAHJONG_PHRASES. */
    val ALL: List<MahjongPhrase> = listOf(
        p("my_turn", "轮到我了", "lún dào wǒ le", "My turn"),
        p("i_draw", "我摸牌", "wǒ mō pái", "I draw a tile"),
        p("let_me_think", "让我想想", "ràng wǒ xiǎngxiang", "Let me think"),
        p("your_turn", "轮到你了", "lún dào nǐ le", "Your turn"),
        p("youre_up", "该你了", "gāi nǐ le", "You’re up"),
        p("hurry", "快点儿！", "kuài diǎnr!", "Hurry up!"),
        p("pung", "碰！", "pèng!", "Pung! (three the same)"),
        p("chow", "吃！", "chī!", "Chow! (a run)"),
        p("kong", "杠！", "gàng!", "Kong! (four the same)"),
        p("hu", "胡了！", "hú le!", "I win!"),
        p("zimo", "自摸！", "zìmō!", "Self-drawn win!"),
        p("pass", "过", "guò", "Pass"),
        p("ready", "我听牌了", "wǒ tīng pái le", "I’m one tile from winning"),
        p("nice_tile", "好牌！", "hǎo pái!", "Nice tile!"),
        p("congrats", "恭喜！", "gōngxǐ!", "Congratulations!"),
        p("lucky", "你运气真好", "nǐ yùnqi zhēn hǎo", "You’re so lucky"),
        p("again", "再来一局", "zài lái yì jú", "Another hand"),
        p("how_many_fan", "几番？", "jǐ fān?", "How many fan?"),
        p("you_deal", "你坐庄", "nǐ zuò zhuāng", "You’re the dealer"),
        p("i_deal", "我坐庄", "wǒ zuò zhuāng", "I’m the dealer"),
        p("roll_dice", "掷骰子", "zhì shǎizi", "Roll the dice"),
        p("no_winner", "流局了", "liújú le", "Nobody won"),
        p("i_won", "我赢了！", "wǒ yíng le!", "I won!"),
        p("want_it", "你要吗？", "nǐ yào ma?", "Do you want it?"),
        p("so_close", "差一点儿", "chà yìdiǎnr", "So close"),
        p("flower", "补花", "bǔ huā", "A flower — draw again"),
        p("who_pays", "谁给钱？", "shéi gěi qián?", "Who pays?"),
        p("how_much", "多少钱？", "duōshao qián?", "How much is it?"),
    )
    private val BY_ID = ALL.associateBy { it.id }
    fun phrase(id: String): MahjongPhrase = BY_ID.getValue(id)

    private val SUIT_ZH = mapOf("m" to ("万" to "wàn"), "p" to ("筒" to "tǒng"), "s" to ("条" to "tiáo"))

    fun discardPhrase(tile: String): MahjongPhrase {
        val n = MahjongTiles.tileName(tile)
        return p("discard", "打${n.zh}", "dǎ ${n.pinyin}", "I throw ${n.en}")
    }

    fun voidPhrase(suit: String): MahjongPhrase {
        val (zh, py) = SUIT_ZH.getValue(suit)
        return p("void_$suit", "我缺$zh", "wǒ quē $py", "I’m dropping " + when (suit) { "m" -> "characters"; "p" -> "dots"; else -> "bamboo" })
    }

    /** Port of suggestedPhrases(). */
    fun suggested(v: MahjongView, seat: Int, selected: String? = null): List<MahjongPhrase> {
        val out = mutableListOf<MahjongPhrase>()
        fun add(x: MahjongPhrase) { if (out.none { it.id == x.id && it.zh == x.zh }) out.add(x) }
        val mine = seat in v.me
        if (v.phase == "over") {
            val wins = v.result?.wins ?: emptyList()
            fun worth() {
                if (v.rules.scoring != "money") return add(phrase("how_many_fan"))
                add(phrase("who_pays"))
                add(phrase("how_much"))
            }
            when {
                wins.isEmpty() -> add(phrase("no_winner"))
                wins.any { it.seat in v.me } -> { add(phrase("i_won")); worth() }
                else -> { add(phrase("congrats")); add(phrase("lucky")); worth(); add(phrase("so_close")) }
            }
            add(phrase("again"))
            return out
        }
        val claim = v.claim?.mine?.firstOrNull { it.seat == seat && it.response == null }
        if (v.phase == "claim" && claim != null) {
            if (claim.option.win) add(phrase("hu"))
            if (claim.option.kong) add(phrase("kong"))
            if (claim.option.pung) add(phrase("pung"))
            if (claim.option.chows.isNotEmpty()) add(phrase("chow"))
            add(phrase("pass"))
            add(phrase("let_me_think"))
            return out
        }
        if (v.phase == "void" && mine && v.seat.getOrNull(seat)?.let { it.voidSuit == null } == true) {
            for (s in listOf("m", "p", "s")) add(voidPhrase(s))
            return out
        }
        if (v.last?.type == "deal") {
            add(phrase("roll_dice"))
            add(if (v.dealer in v.me) phrase("i_deal") else phrase("you_deal"))
        }
        val t = v.turnOptions?.takeIf { it.seat == seat }
        if (v.phase == "play" && t != null) {
            if (t.win) add(phrase("zimo"))
            if (selected != null && selected in t.discards) add(discardPhrase(selected))
            if (t.kongs.isNotEmpty()) add(phrase("kong"))
            if (selected != null && selected in t.readyDiscards) add(phrase("ready"))
            add(phrase("my_turn"))
            add(phrase("i_draw"))
            add(phrase("let_me_think"))
            return out
        }
        if (v.phase == "play" && v.turn !in v.me) {
            add(phrase("your_turn"))
            add(phrase("youre_up"))
            add(phrase("hurry"))
            if (v.last?.type == "discard" || v.last?.type == "ready") add(phrase("nice_tile"))
        }
        val c = v.claim
        if (v.phase == "claim" && c != null) {
            if (c.from in v.me) add(phrase("want_it")) else add(phrase("nice_tile"))
        }
        if (v.seat.getOrNull(seat)?.ready == true) add(phrase("ready"))
        if (out.isEmpty()) add(if (v.turn in v.me) phrase("let_me_think") else phrase("your_turn"))
        return out
    }

    /** Port of announcement(). */
    fun announcement(e: MahjongTableEvent): MahjongAnnouncement? {
        fun a(zh: String, pinyin: String, en: String, say: String = zh) = MahjongAnnouncement(e.seat, zh, pinyin, en, say)
        return when (e.type) {
            "discard" -> {
                val tile = e.tile ?: return null
                val n = MahjongTiles.tileName(tile)
                if (e.ready) a("听！${n.zh}", "tīng! ${n.pinyin}", "Ready! ${n.en}", "听！${n.zh}") else a("${n.zh}！", "${n.pinyin}!", n.en, n.zh)
            }
            "chow" -> a("吃！", "chī!", "Chow!")
            "pung" -> a("碰！", "pèng!", "Pung!")
            "kong" -> if (e.concealed) a("暗杠！", "àn gàng!", "A hidden kong!") else a("杠！", "gàng!", "Kong!")
            "flower" -> a("补花", "bǔ huā", "A flower — draw again")
            "ready" -> a("听！", "tīng!", "Ready!")
            "win" -> if (e.selfDraw) a("自摸！", "zìmō!", "Self-drawn win!") else a("胡了！", "hú le!", "I win!")
            "draw_game" -> a("流局", "liújú", "Nobody won")
            else -> null
        }
    }

    /** Port of mahjongSpokenTexts(): every text the table may read aloud (kept on the phone for offline). */
    fun spokenTexts(tiles: List<String>): List<String> {
        val out = LinkedHashSet<String>()
        for (x in ALL) out.add(x.zh)
        for (x in listOf("吃！", "碰！", "杠！", "暗杠！", "补花", "听！", "自摸！", "胡了！", "流局")) out.add(x)
        for (t in tiles) {
            out.add(MahjongTiles.tileName(t).zh)
            out.add(discardPhrase(t).zh)
            out.add("听！${MahjongTiles.tileName(t).zh}")
        }
        for (s in listOf("m", "p", "s")) out.add(voidPhrase(s).zh)
        return out.toList()
    }
}
