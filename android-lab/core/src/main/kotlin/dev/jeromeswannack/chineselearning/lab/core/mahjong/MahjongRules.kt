package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/** 🀄 Port of shared/mahjong/rules.ts — the variant model, the presets, the settings sheet's fields. */
@Serializable
data class MahjongRules(
    /** Ids every installed app knows; the money table is "northeast" with [variant] "money" ([MahjongRulesKit.presetKey]). */
    val preset: String = "northeast",
    val variant: String = "",
    val suits: Int = 3,
    val winds: Boolean = true,
    val dragons: Int = 3,
    val flowers: Boolean = false,
    val chow: Boolean = true,
    val kong: Boolean = true,
    @SerialName("rob_kong") val robKong: Boolean = true,
    @SerialName("seven_pairs") val sevenPairs: Boolean = false,
    @SerialName("thirteen_orphans") val thirteenOrphans: Boolean = false,
    @SerialName("open_required") val openRequired: Boolean = false,
    @SerialName("need_terminal") val needTerminal: Boolean = false,
    @SerialName("min_suits") val minSuits: Int = 0,
    @SerialName("need_pung") val needPung: Boolean = false,
    @SerialName("dragon_pair_counts") val dragonPairCounts: Boolean = false,
    @SerialName("missing_suit") val missingSuit: Boolean = false,
    @SerialName("declare_ready") val declareReady: Boolean = false,
    val bao: Boolean = false,
    @SerialName("min_fan") val minFan: Int = 0,
    @SerialName("max_fan") val maxFan: Int = 0,
    val scoring: String = "northeast",
    val payment: String = "discarder",
    @SerialName("after_win") val afterWin: String = "end",
    @SerialName("multi_win") val multiWin: Boolean = false,
    @SerialName("kong_pay") val kongPay: Boolean = false,
    val dealer: String = "keeps",
    @SerialName("claim_ms") val claimMs: Int = 15000,
) {
    /** Value of a settings-sheet field by its key (as the TS object's property). */
    fun value(key: String): Any = when (key) {
        "suits" -> suits; "winds" -> winds; "dragons" -> dragons; "flowers" -> flowers; "chow" -> chow; "kong" -> kong
        "rob_kong" -> robKong; "seven_pairs" -> sevenPairs; "thirteen_orphans" -> thirteenOrphans; "open_required" -> openRequired
        "need_terminal" -> needTerminal; "min_suits" -> minSuits; "need_pung" -> needPung; "dragon_pair_counts" -> dragonPairCounts
        "missing_suit" -> missingSuit; "declare_ready" -> declareReady; "bao" -> bao; "min_fan" -> minFan; "max_fan" -> maxFan
        "scoring" -> scoring; "payment" -> payment; "after_win" -> afterWin; "multi_win" -> multiWin; "kong_pay" -> kongPay
        "dealer" -> dealer; "claim_ms" -> claimMs; else -> preset
    }

    /** A copy with one field changed (the settings sheet); the result still goes through [MahjongRulesKit.normalize]. */
    fun with(key: String, v: Any): MahjongRules = when (key) {
        "suits" -> copy(suits = v as Int); "winds" -> copy(winds = v as Boolean); "dragons" -> copy(dragons = v as Int)
        "flowers" -> copy(flowers = v as Boolean); "chow" -> copy(chow = v as Boolean); "kong" -> copy(kong = v as Boolean)
        "rob_kong" -> copy(robKong = v as Boolean); "seven_pairs" -> copy(sevenPairs = v as Boolean)
        "thirteen_orphans" -> copy(thirteenOrphans = v as Boolean); "open_required" -> copy(openRequired = v as Boolean)
        "need_terminal" -> copy(needTerminal = v as Boolean); "min_suits" -> copy(minSuits = v as Int)
        "need_pung" -> copy(needPung = v as Boolean); "dragon_pair_counts" -> copy(dragonPairCounts = v as Boolean)
        "missing_suit" -> copy(missingSuit = v as Boolean); "declare_ready" -> copy(declareReady = v as Boolean)
        "bao" -> copy(bao = v as Boolean); "min_fan" -> copy(minFan = v as Int); "max_fan" -> copy(maxFan = v as Int)
        "scoring" -> copy(scoring = v as String); "payment" -> copy(payment = v as String); "after_win" -> copy(afterWin = v as String)
        "multi_win" -> copy(multiWin = v as Boolean); "kong_pay" -> copy(kongPay = v as Boolean); "dealer" -> copy(dealer = v as String)
        "claim_ms" -> copy(claimMs = v as Int); else -> this
    }
}

object MahjongRulesKit {
    private val BASE = MahjongRules()

    val PRESETS: Map<String, MahjongRules> = linkedMapOf(
        "northeast_money" to BASE.copy(preset = "northeast", variant = "money", flowers = true, sevenPairs = true, thirteenOrphans = true, scoring = "money", payment = "discarder", dealer = "keeps"),
        "northeast" to BASE.copy(preset = "northeast", openRequired = true, needTerminal = true, minSuits = 3, needPung = true, dragonPairCounts = true, maxFan = 6, scoring = "northeast", payment = "all_pay", dealer = "keeps"),
        "harbin" to BASE.copy(preset = "harbin", winds = false, dragons = 1, openRequired = true, needTerminal = true, minSuits = 2, needPung = true, dragonPairCounts = true, declareReady = true, bao = true, maxFan = 6, scoring = "northeast", payment = "discarder", dealer = "keeps"),
        "sichuan" to BASE.copy(preset = "sichuan", winds = false, dragons = 0, chow = false, sevenPairs = true, missingSuit = true, maxFan = 4, scoring = "sichuan", payment = "discarder", afterWin = "bloody", multiWin = true, kongPay = true, dealer = "winner"),
        "cantonese" to BASE.copy(preset = "cantonese", flowers = true, thirteenOrphans = true, minFan = 3, maxFan = 10, scoring = "cantonese", payment = "discarder_double", dealer = "keeps"),
        "guobiao" to BASE.copy(preset = "guobiao", flowers = true, sevenPairs = true, thirteenOrphans = true, minFan = 8, maxFan = 0, scoring = "guobiao", payment = "guobiao", dealer = "rotate"),
        "twoplayer" to BASE.copy(preset = "twoplayer", suits = 1, sevenPairs = true, minFan = 8, maxFan = 0, scoring = "guobiao", payment = "guobiao", dealer = "rotate"),
    )
    val PRESET_ORDER = listOf("northeast_money", "northeast", "harbin", "sichuan", "cantonese", "guobiao", "twoplayer")
    const val DEFAULT_PRESET = "northeast_money"
    const val MIN_WALL_AFTER_DEAL = 16

    data class PresetName(val zh: String, val pinyin: String, val en: String, val blurb: String)

    val PRESET_NAMES = mapOf(
        "northeast_money" to PresetName("东北麻将", "Dōngběi májiàng", "Northeast, for money", "All the tiles, and any four sets and a pair win. A win is 1 块, plus the flowers and kongs, doubled for a special hand."),
        "northeast" to PresetName("东北老规矩", "Dōngběi lǎo guīju", "Northeast, strict house rules", "All three suits, a 1 or 9, an open set and a pung to win. Self-draw and closed waits double."),
        "harbin" to PresetName("哈尔滨麻将", "Hā'ěrbīn májiàng", "Harbin", "Northeast rules with 红中, two suits, declare 听 to win, and the hidden 宝 tile."),
        "sichuan" to PresetName("四川血战到底", "Sìchuān xuèzhàn dàodǐ", "Sichuan \"bloody battle\"", "No chow, drop one suit, and the hand goes on after a win until one player is left."),
        "cantonese" to PresetName("广东麻将", "Guǎngdōng májiàng", "Cantonese / Hong Kong", "Faan scoring with flowers; a win needs 3 faan."),
        "guobiao" to PresetName("国标麻将", "Guóbiāo májiàng", "Chinese Official (Guobiao)", "The competition rules: a win needs 8 points (simplified list of scoring patterns)."),
        "twoplayer" to PresetName("二人麻将", "èrrén májiàng", "Two-player", "Only 万 and honours (64 tiles), Guobiao points, 8 to win."),
    )

    fun preset(id: String): MahjongRules = PRESETS[id] ?: PRESETS.getValue(DEFAULT_PRESET)

    /** Port of presetKey(): which preset these rules started from. */
    fun presetKey(r: MahjongRules): String = if (r.preset == "northeast" && r.variant == "money") "northeast_money" else r.preset

    /** Port of presetName(): an id this app doesn't know (a newer room) is just 麻将. */
    fun presetName(r: MahjongRules): PresetName = PRESET_NAMES[presetKey(r)] ?: PresetName("麻将", "májiàng", "Mahjong", "")

    /** Port of savedLobbyRules(): a lobby saved before the money table existed ([before]), untouched, moves to the new default. */
    fun savedLobbyRules(saved: MahjongRules, seats: Int, before: Boolean): MahjongRules {
        val r = fix(saved, seats)
        return if (before && presetKey(r) == "northeast" && changedFromPreset(r).isEmpty()) fix(preset(DEFAULT_PRESET), seats) else r
    }

    fun tileCount(r: MahjongRules): Int = r.suits * 36 + (if (r.winds) 16 else 0) + r.dragons * 4 + (if (r.flowers) 8 else 0)

    fun rulesProblem(r: MahjongRules, seats: Int): String? {
        if (seats != 2 && seats != 4) return "Play with 2 or 4 seats."
        val nonFlower = tileCount(r) - (if (r.flowers) 8 else 0)
        if (nonFlower - seats * 13 - 1 < MIN_WALL_AFTER_DEAL) return "Not enough tiles for that many hands — add suits or honours."
        if (r.missingSuit && r.suits < 3) return "Dropping a suit (缺一门) needs all three suits."
        return null
    }

    private fun bool(o: JsonObject, k: String, d: Boolean): Boolean = (o[k] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: d
    private fun int(o: JsonObject, k: String, d: Int, lo: Int, hi: Int): Int {
        val p = o[k] as? JsonPrimitive ?: return d
        if (p.isString) return d
        val v = p.doubleOrNull ?: return d
        if (v.isNaN() || v.isInfinite()) return d
        return kotlin.math.max(lo.toDouble(), kotlin.math.min(hi.toDouble(), jsRound(v))).toInt()
    }
    private fun jsRound(v: Double): Double = kotlin.math.floor(v + 0.5)
    private fun <T> oneOf(o: JsonObject, k: String, xs: List<T>, d: T): T {
        val p = o[k] as? JsonPrimitive ?: return d
        for (x in xs) {
            if (x is String && p.isString && p.content == x) return x
            if (x is Int && !p.isString && p.doubleOrNull == x.toDouble()) return x
        }
        return d
    }

    /** `normalizeRules`: rebuild rules from untrusted JSON, the preset's values overlaid by every valid key. */
    fun normalize(input: JsonElement?, seats: Int = 4): MahjongRules {
        val o = input as? JsonObject ?: JsonObject(emptyMap())
        fun text(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val id = if (text("preset") == "northeast" && text("variant") == "money") "northeast_money" else oneOf(o, "preset", PRESET_ORDER, DEFAULT_PRESET)
        val p = PRESETS.getValue(id)
        var r = MahjongRules(
            preset = p.preset,
            variant = p.variant,
            suits = oneOf(o, "suits", listOf(1, 3), p.suits),
            winds = bool(o, "winds", p.winds),
            dragons = oneOf(o, "dragons", listOf(0, 1, 3), p.dragons),
            flowers = bool(o, "flowers", p.flowers),
            chow = bool(o, "chow", p.chow),
            kong = bool(o, "kong", p.kong),
            robKong = bool(o, "rob_kong", p.robKong),
            sevenPairs = bool(o, "seven_pairs", p.sevenPairs),
            thirteenOrphans = bool(o, "thirteen_orphans", p.thirteenOrphans),
            openRequired = bool(o, "open_required", p.openRequired),
            needTerminal = bool(o, "need_terminal", p.needTerminal),
            minSuits = oneOf(o, "min_suits", listOf(0, 2, 3), p.minSuits),
            needPung = bool(o, "need_pung", p.needPung),
            dragonPairCounts = bool(o, "dragon_pair_counts", p.dragonPairCounts),
            missingSuit = bool(o, "missing_suit", p.missingSuit),
            declareReady = bool(o, "declare_ready", p.declareReady),
            bao = bool(o, "bao", p.bao),
            minFan = int(o, "min_fan", p.minFan, 0, 88),
            maxFan = int(o, "max_fan", p.maxFan, 0, 88),
            scoring = oneOf(o, "scoring", listOf("money", "northeast", "sichuan", "cantonese", "guobiao"), p.scoring),
            payment = oneOf(o, "payment", listOf("discarder", "discarder_double", "all_pay", "guobiao"), p.payment),
            afterWin = oneOf(o, "after_win", listOf("end", "bloody"), p.afterWin),
            multiWin = bool(o, "multi_win", p.multiWin),
            kongPay = bool(o, "kong_pay", p.kongPay),
            dealer = oneOf(o, "dealer", listOf("keeps", "rotate", "winner"), p.dealer),
            claimMs = int(o, "claim_ms", p.claimMs, 0, 120000),
        )
        return fix(r, seats)
    }

    /** The consistency fixes of `normalizeRules` (also for a rules object built on the device). */
    fun fix(input: MahjongRules, seats: Int): MahjongRules {
        var r = input
        if (r.bao) r = r.copy(declareReady = true)
        // The money table names a winner's hidden kongs, so the hand must be over (and shown) when someone wins.
        if (r.scoring == "money") r = r.copy(afterWin = "end")
        if (r.missingSuit && r.suits < 3) r = r.copy(missingSuit = false)
        if (r.thirteenOrphans && (r.suits < 3 || !r.winds || r.dragons < 3)) r = r.copy(thirteenOrphans = false)
        if (r.maxFan > 0 && r.maxFan < r.minFan) r = r.copy(maxFan = r.minFan)
        if (rulesProblem(r, seats) != null && r.suits == 1) r = r.copy(suits = 3)
        if (rulesProblem(r, seats) != null && !r.winds) r = r.copy(winds = true)
        if (rulesProblem(r, seats) != null && r.dragons < 3) r = r.copy(dragons = 3)
        return r
    }

    fun changedFromPreset(r: MahjongRules): List<String> {
        val p = PRESETS[presetKey(r)] ?: return emptyList()
        return RULE_FIELDS.map { it.key }.filter { r.value(it) != p.value(it) }
    }

    data class Choice(val value: Any, val label: String)
    data class RuleField(val key: String, val group: String, val zh: String, val pinyin: String, val en: String, val help: String, val choices: List<Choice>? = null)
    data class RuleGroup(val id: String, val en: String, val zh: String)

    val RULE_GROUPS = listOf(
        RuleGroup("tiles", "Tiles", "牌"), RuleGroup("claims", "Claiming", "吃碰杠"), RuleGroup("winning", "What a win needs", "胡牌条件"),
        RuleGroup("scoring", "Scoring & paying", "算番"), RuleGroup("flow", "How a hand goes", "流程"),
    )

    val RULE_FIELDS: List<RuleField> = listOf(
        RuleField("suits", "tiles", "花色", "huāsè", "Suits", "All three suits (万 筒 条), or 万 only.", listOf(Choice(3, "万 筒 条"), Choice(1, "万 only"))),
        RuleField("winds", "tiles", "风牌", "fēngpái", "Wind tiles", "Play with 东 南 西 北."),
        RuleField("dragons", "tiles", "箭牌", "jiànpái", "Dragon tiles", "None, only 红中, or 中 发 白.", listOf(Choice(3, "中 发 白"), Choice(1, "红中 only"), Choice(0, "None"))),
        RuleField("flowers", "tiles", "花牌", "huāpái", "Flowers", "Eight bonus tiles: put one aside when you draw it and draw again."),
        RuleField("chow", "claims", "吃", "chī", "Chow", "Take the previous player's discard to finish a run (1-2-3)."),
        RuleField("kong", "claims", "杠", "gàng", "Kong", "Four of a kind; you draw a replacement tile."),
        RuleField("rob_kong", "claims", "抢杠胡", "qiǎng gàng hú", "Rob a kong", "Win on the tile someone adds to their pung."),
        RuleField("seven_pairs", "winning", "七对", "qī duì", "Seven pairs", "Seven pairs is a winning hand."),
        RuleField("thirteen_orphans", "winning", "十三幺", "shísān yāo", "Thirteen orphans", "One of each 1, 9 and honour plus a pair is a winning hand."),
        RuleField("open_required", "winning", "开门", "kāimén", "Must open", "You need at least one claimed set (吃 / 碰 / 明杠) to win — no fully hidden hands."),
        RuleField("need_terminal", "winning", "幺九", "yāo jiǔ", "Needs a 1 or 9", "The hand must have a 1 or a 9 somewhere (an honour counts)."),
        RuleField("min_suits", "winning", "三色全", "sān sè quán", "Suits needed", "How many different suits the hand must use.", listOf(Choice(3, "All three (三色全)"), Choice(2, "Two"), Choice(0, "No rule"))),
        RuleField("need_pung", "winning", "刻子", "kèzi", "Needs a pung", "The hand must have three (or four) of a kind."),
        RuleField("dragon_pair_counts", "winning", "中发白做将", "zhōng fā bái zuò jiàng", "Dragon pair counts", "A pair of dragons counts as the pung and as the 1 / 9."),
        RuleField("missing_suit", "winning", "缺一门", "quē yì mén", "Drop a suit", "Each player picks a suit at the start, throws those tiles first and can't win holding one."),
        RuleField("declare_ready", "winning", "报听", "bào tīng", "Declare ready", "Say 听 when you discard into a ready hand; only then can you win, and your hand is locked."),
        RuleField("bao", "winning", "宝牌", "bǎopái", "Treasure tile", "When someone first says 听, a hidden 宝 tile is set aside. A ready player who draws that tile wins with it (摸宝)."),
        RuleField("min_fan", "scoring", "起胡番数", "qǐ hú fānshù", "Fewest points to win", "A win needs at least this many 番 / points.", listOf(Choice(0, "Any win"), Choice(1, "1"), Choice(3, "3"), Choice(8, "8"))),
        RuleField("max_fan", "scoring", "封顶", "fēngdǐng", "Cap", "The most 番 a hand can score.", listOf(Choice(0, "No cap"), Choice(3, "3"), Choice(4, "4"), Choice(6, "6"), Choice(10, "10"), Choice(13, "13"))),
        RuleField("scoring", "scoring", "算番", "suàn fān", "Scoring table", "Which list of scoring patterns to use.", listOf(Choice("money", "东北 money (块)"), Choice("northeast", "东北 doubles"), Choice("sichuan", "四川 番"), Choice("cantonese", "广东 番"), Choice("guobiao", "国标 points"))),
        RuleField("payment", "scoring", "给分", "gěi fēn", "Who pays", "Who pays when someone wins off a discard (a self-draw is always paid by everyone).", listOf(Choice("all_pay", "Everyone; the discarder double"), Choice("discarder", "Only the discarder"), Choice("discarder_double", "The discarder pays double"), Choice("guobiao", "Guobiao: points + 8"))),
        RuleField("kong_pay", "scoring", "刮风下雨", "guā fēng xià yǔ", "Kongs paid at once", "A kong is paid straight away: hidden 2 from each, added 1 from each, off a discard 2 from the discarder."),
        RuleField("after_win", "flow", "血战到底", "xuèzhàn dàodǐ", "After a win", "The hand ends, or the winner sits out and the others play on until one is left.", listOf(Choice("end", "The hand ends"), Choice("bloody", "Play on (血战)"))),
        RuleField("multi_win", "flow", "一炮多响", "yí pào duō xiǎng", "Several winners", "Everyone who can win on a discard wins; otherwise the next in turn takes it (截胡)."),
        RuleField("dealer", "flow", "坐庄", "zuò zhuāng", "Next dealer", "Who deals the next hand.", listOf(Choice("keeps", "Dealer keeps after a win or draw (连庄)"), Choice("rotate", "Always the next player"), Choice("winner", "The first winner"))),
        RuleField("claim_ms", "flow", "等待", "děngdài", "Time to claim", "How long the others have to say 吃 / 碰 / 杠 / 胡 on a discard.", listOf(Choice(10000, "10 s"), Choice(15000, "15 s"), Choice(30000, "30 s"), Choice(0, "Wait for an answer"))),
    )

    /** Port of ruleFieldsFor(): a money table always ends the hand with a win. */
    fun fieldsFor(r: MahjongRules): List<RuleField> = if (r.scoring == "money") RULE_FIELDS.filter { it.key != "after_win" } else RULE_FIELDS
}
