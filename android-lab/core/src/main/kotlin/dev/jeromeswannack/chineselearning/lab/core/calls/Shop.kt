package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/shop.ts (+ the types of 🛒 Shopkeeper, 卖东西): the seller (b) puts the real things on
 * the table up on a shared price board (a name in Chinese, an opening price); the buyer (a) shops from a list within a
 * budget and haggles (`shop_offer` / `shop_deal`, like 💰 haggling's board, one trail per thing) and puts each bought
 * thing against a line of his list (`shop_assign`); ✓ Done shopping (`reveal`) scores the trip — the round's
 * `items_right` is its stars. Parity-tested against the TS (parity/fixtures/call-activities.ts →
 * CallActivitiesParityTest); the packs are generated into NewGames.kt.
 */

/** `ShopWant`: one line of the buyer's list. */
@Serializable
data class ShopWant(val emoji: String = "", val hanzi: String = "", val pinyin: String = "", val english: String = "") {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `ShopList`: one shopping trip (a round). */
@Serializable
data class ShopList(
    val title: ActivityWord = ActivityWord(),
    val wants: List<ShopWant> = emptyList(),
    val budget: Int = 0,
    @SerialName("aim_pct") val aimPct: Int = 0,
    val tips: List<ActivityWord> = emptyList(),
)

/** `ShopItem`: one thing on the price board. [sold] null = not bought; [want] null = not on a line of the list. */
@Serializable
data class ShopItem(
    val id: String = "",
    val name: String = "",
    val offers: List<HaggleOffer> = emptyList(),
    val sold: Int? = null,
    val want: Int? = null,
)

/** `ActivitySummary.shop`. */
@Serializable
data class ShopSummary(
    val rounds: Int = 0,
    val done: Int = 0,
    @SerialName("avg_off") val avgOff: Int = 0,
)

object Shop {
    const val MAX_ITEMS = 12
    const val MAX_NAME = 12
    const val MAX_OFFERS = 20
    const val MAX_PRICE = 99999
    const val MAX_ID = 12

    private val HAN = Regex("\\p{IsHan}")
    private val BAD_NAME = Regex("[\\u0000-\\u001f\\u007f<>]")

    /** `shopName`: the trimmed name, or null when it isn't 1–12 characters with a hanzi (no control characters, < >). */
    fun name(raw: String?): String? {
        if (raw == null) return null
        val name = NoteSearch.jsTrim(raw)
        val n = name.codePointCount(0, name.length)
        if (n < 1 || n > MAX_NAME || !HAN.containsMatchIn(name) || BAD_NAME.containsMatchIn(name)) return null
        return name
    }

    /** TS `priceOk`: a whole number 1…MAX_PRICE. */
    fun priceOk(p: Double?): Boolean = p != null && p.isFinite() && p == Math.floor(p) && p >= 1 && p <= MAX_PRICE

    /** `shopOpening`: the seller's first price on a thing. */
    fun opening(item: ShopItem): Int = item.offers.firstOrNull { it.by == "b" }?.price ?: item.offers.firstOrNull()?.price ?: 0

    /** `shopLatest`. */
    fun latest(item: ShopItem): HaggleOffer? = item.offers.lastOrNull()

    data class Score(val spent: Int, val covered: List<Boolean>, val all: Boolean, val within: Boolean, val off: Int, val stars: Int)

    /** `shopScore`. */
    fun score(list: ShopList, items: List<ShopItem>): Score {
        val bought = items.filter { it.sold != null }
        var spent = 0
        var opening = 0
        for (i in bought) {
            spent += i.sold ?: 0
            opening += opening(i)
        }
        val covered = list.wants.indices.map { w -> bought.any { it.want == w } }
        val all = covered.all { it }
        val within = spent <= list.budget
        val off = if (opening > 0) Math.max(0, Math.min(100, Js.round(100.0 * (opening - spent) / opening).toInt())) else 0
        val stars = if (!(all && within)) 0 else if (off >= list.aimPct) 3 else if (off * 2 >= list.aimPct) 2 else 1
        return Score(spent, covered, all, within, off, stars)
    }

    private fun detail(list: ShopList, items: List<ShopItem>, sc: Score): List<String> {
        val lines = ArrayList<String>()
        list.wants.forEachIndexed { k, w ->
            val got = items.filter { it.sold != null && it.want == k }.map { "${it.name} ¥${it.sold}" }
            lines += "${if (sc.covered[k]) "✓" else "✗"} ${w.hanzi} (${w.english}) — ${if (got.isNotEmpty()) got.joinToString("、") else "nothing bought"}"
        }
        val other = items.filter { it.sold != null && it.want == null }.map { "${it.name} ¥${it.sold}" }
        if (other.isNotEmpty()) lines += "Also bought: ${other.joinToString("、")}"
        lines += "Spent ¥${sc.spent} of ¥${list.budget}${if (sc.within) " ✓" else " ✗"}"
        lines += "Haggled ${sc.off}% off the first prices (aim ${list.aimPct}%)"
        return lines
    }

    /** `stepShop`. */
    fun step(s: ActivitySession, action: ActivityAction, actor: String): ActivitySession? {
        if (s.phase != ActivityPhases.PLAY) return null
        val list = s.spec.lists.orEmpty().getOrNull(s.round) ?: return null
        val d = s.data
        val items = d.items.orEmpty()
        fun find(id: String?): Int = if (id != null && id.length <= MAX_ID) items.indexOfFirst { it.id == id } else -1
        fun put(k: Int, item: ShopItem) = s.copy(data = d.copy(items = items.mapIndexed { j, x -> if (j == k) item else x }))
        return when (action) {
            is ActivityAction.ShopItemAct -> {
                val name = name(action.name)
                if (name == null || !priceOk(action.price) || items.size >= MAX_ITEMS || items.any { it.name == name }) return null
                s.copy(data = d.copy(items = items + ShopItem("i${s.v}", name, listOf(HaggleOffer("b", action.price!!.toInt())), null, null)))
            }
            is ActivityAction.ShopRemove -> {
                val k = find(action.item)
                if (k < 0 || items[k].sold != null) return null
                s.copy(data = d.copy(items = items.filterIndexed { j, _ -> j != k }))
            }
            is ActivityAction.ShopOffer -> {
                val k = find(action.item)
                val side = action.side
                if (k < 0 || (side != "a" && side != "b") || s.roles.of(side) != actor || !priceOk(action.price)) return null
                val item = items[k]
                if (item.sold != null || item.offers.size >= MAX_OFFERS) return null
                val price = action.price!!.toInt()
                val last = latest(item)
                if (last != null && last.by == side && last.price == price) return null
                put(k, item.copy(offers = item.offers + HaggleOffer(side, price)))
            }
            is ActivityAction.ShopDeal -> {
                val k = find(action.item)
                if (k < 0) return null
                val item = items[k]
                val last = latest(item)
                if (item.sold != null || last == null || s.roles.of(if (last.by == "a") "b" else "a") != actor) return null
                put(k, item.copy(sold = last.price))
            }
            is ActivityAction.ShopAssign -> {
                val k = find(action.item)
                val w = action.want
                if (k < 0 || w == null || !w.isFinite() || w != Math.floor(w) || w < -1 || w >= list.wants.size) return null
                val item = items[k]
                val want = if (w == -1.0) null else w.toInt()
                if (item.sold == null || item.want == want) return null
                put(k, item.copy(want = want))
            }
            ActivityAction.Reveal -> {
                val sc = score(list, items)
                val result = ActivityRoundResult(
                    round = s.round, correct = sc.all && sc.within, answer = sc.off.toString(), detail = detail(list, items, sc), by = s.roles.a,
                    itemsRight = sc.stars, itemsTotal = 3,
                )
                s.copy(phase = ActivityPhases.REVEAL, results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round })
            }
            else -> null
        }
    }

    /** `shopRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val list = spec.lists.orEmpty().getOrNull(r.round)
        val name = list?.let { "${it.title.hanzi} (${it.title.english})" } ?: "Trip ${r.round + 1}"
        return "$name: ${if (r.correct == true) "everything within budget ✓" else "not everything within budget ✗"} · ${r.answer ?: "0"}% off"
    }

    /** `shopSummary`. */
    fun summary(results: List<ActivityRoundResult>): ShopSummary {
        var rounds = 0
        var done = 0
        var offSum = 0.0
        for (r in results) {
            if (r.skipped == true) continue
            rounds++
            if (r.correct == true) done++
            val off = r.answer?.toDoubleOrNull()
            if (off != null && off.isFinite()) offSum += off
        }
        return ShopSummary(rounds, done, if (rounds > 0) Js.round(offSum / rounds).toInt() else 0)
    }

    /** `validateShopSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.emoji.isNullOrEmpty()) p += "shop needs an emoji"
        val lists = spec.lists.orEmpty()
        if (lists.isEmpty()) p += "shop needs shopping lists"
        lists.forEachIndexed { i, l ->
            val where = "list ${i + 1}"
            p += PackWords.problems(l.title, "$where title")
            if (l.wants.size < 2 || l.wants.size > 4) p += "$where: needs 2–4 things to buy"
            l.wants.forEachIndexed { k, w ->
                if (w.emoji.isEmpty()) p += "$where want ${k + 1}: needs an emoji"
                p += PackWords.problems(w.word, "$where want ${k + 1}")
            }
            if (l.budget < 1 || l.budget > MAX_PRICE) p += "$where: the budget must be whole yuan 1–$MAX_PRICE"
            if (l.aimPct < 5 || l.aimPct > 60) p += "$where: the aim must be 5–60 %"
            if (l.tips.isEmpty()) p += "$where: the seller needs price tips"
            l.tips.forEachIndexed { k, w -> p += PackWords.problems(w, "$where tip ${k + 1}") }
        }
        val buyer = spec.buyerPhrases.orEmpty()
        val vendor = spec.vendorPhrases.orEmpty()
        if (buyer.isEmpty() || vendor.isEmpty()) p += "needs phrases for both sides"
        (buyer + vendor).forEachIndexed { k, w -> p += PackWords.problems(w, "phrase ${k + 1}") }
        return p
    }
}
