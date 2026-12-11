package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/haggle.ts (+ the types of 💰 Haggling at a market, 讨价还价): the buyer (a)
 * has an English card (the thing, an aim, a walk-away price, a tactic), the vendor (b) a Chinese console
 * (the opening price, the secret lowest price, what makes them drop). Both see ONE price board: offers typed
 * as whole yuan, made as a side; either accepts the other side's last offer (a deal) or the buyer walks away.
 * Parity-tested against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest); the markets
 * are generated into MarketGames.kt.
 */

/** `HaggleTactic`: a way to get the price down (English on the card, the Chinese is the peek / answer key). */
@Serializable
data class HaggleTactic(
    val id: String = "",
    val emoji: String = "",
    val english: String = "",
    val hint: String = "",
    val say: List<ActivityWord> = emptyList(),
)

/** `HaggleGood`: one thing to buy (a round). Prices are whole yuan; the board's price is the total. */
@Serializable
data class HaggleGood(
    val emoji: String = "",
    val item: ActivityWord = ActivityWord(),
    val want: ActivityWord = ActivityWord(),
    val list: Int = 0,
    val floor: Int = 0,
    val target: Int = 0,
    val limit: Int = 0,
    val tactic: String = "",
    val drops: List<ActivityWord> = emptyList(),
    val lines: List<ActivityWord> = emptyList(),
)

/** `HaggleOffer`: one offer on the price board — who (role a / b) and how much. */
@Serializable
data class HaggleOffer(val by: String = "a", val price: Int = 0)

/** `ActivitySummary.haggle`. */
@Serializable
data class HaggleSummary(
    val market: String = "",
    val rounds: Int = 0,
    val deals: Int = 0,
    @kotlinx.serialization.SerialName("on_target") val onTarget: Int = 0,
    val walked: Int = 0,
    @kotlinx.serialization.SerialName("avg_pct") val avgPct: Int = 0,
)

object Haggle {
    /** `HAGGLE_MAX_PRICE`. */
    const val MAX_PRICE = 99999
    /** `HAGGLE_MAX_OFFERS`. */
    const val MAX_OFFERS = 40
    /** `HAGGLE_WALKED`: the result's answer when the buyer walked away. */
    const val WALKED = "walk"

    /** JS `Math.round` (halves round up). */
    private fun jsRound(x: Double): Int = Math.floor(x + 0.5).toInt()

    fun tactic(spec: ActivitySpec, id: String): HaggleTactic? = spec.tactics.orEmpty().firstOrNull { it.id == id }

    /** `haggleLatest`: the last offer on the board. */
    fun latest(offers: List<HaggleOffer>?): HaggleOffer? = offers.orEmpty().lastOrNull()

    /** `haggleLastBy`: the last offer [side] made. */
    fun lastBy(offers: List<HaggleOffer>?, side: String): HaggleOffer? = offers.orEmpty().lastOrNull { it.by == side }

    /** `hagglePct`: 100 at the floor or under, 0 at the opening price or over, linear in between. */
    fun pct(good: HaggleGood, price: Int): Int {
        val span = good.list - good.floor
        if (span <= 0) return if (price <= good.floor) 100 else 0
        val v = jsRound(100.0 * (good.list - price) / span)
        return v.coerceIn(0, 100)
    }

    /** `haggleStars`: 3 at or under the aim, 2 up to the walk-away price, 1 any deal, 0 none. */
    fun stars(good: HaggleGood, price: Int?): Int = when {
        price == null -> 0
        price <= good.target -> 3
        price <= good.limit -> 2
        else -> 1
    }

    private val PRICE = Regex("[0-9]{1,5}")

    /** `haggleDealPrice`: the deal price of a result (null = walked away / skipped). */
    fun dealPrice(r: ActivityRoundResult?): Int? {
        val a = r?.answer
        if (r == null || r.skipped == true || a.isNullOrEmpty() || !PRICE.matches(a)) return null
        return a.toInt()
    }

    /** `yuan`: "¥120". */
    fun yuan(n: Int): String = "¥$n"

    private fun detail(good: HaggleGood, offers: List<HaggleOffer>, price: Int?): List<String> {
        val trail = offers.joinToString(" → ") { "${if (it.by == "a") "买" else "卖"} ${it.price}" }
        val head = if (price == null) "Walked away — no deal (aim ${yuan(good.target)}, lowest price ${yuan(good.floor)})"
        else {
            val mark = if (price <= good.target) " ✓" else if (price > good.limit) ", over the limit ${yuan(good.limit)} ✗" else " ✗"
            "Deal at ${yuan(price)} — ${pct(good, price)}% of the way down to the lowest price ${yuan(good.floor)} (opened at ${yuan(good.list)}; aim ${yuan(good.target)}$mark)"
        }
        return if (trail.isNotEmpty()) listOf(head, "Offers: $trail") else listOf(head)
    }

    /** `haggleRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val g = spec.goods.orEmpty().getOrNull(r.round)
        val name = if (g != null) "${g.emoji} ${g.item.hanzi} (${g.item.pinyin}, ${g.item.english})" else "Round ${r.round + 1}"
        val price = dealPrice(r) ?: return "$name: walked away"
        return "$name: deal at ${yuan(price)}${if (r.correct == true) " ✓" else " ✗"}"
    }

    /** `haggleSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): HaggleSummary {
        var rounds = 0
        var deals = 0
        var onTarget = 0
        var walked = 0
        var pctSum = 0
        for (r in results) {
            if (r.skipped == true) continue
            val g = spec.goods.orEmpty().getOrNull(r.round) ?: continue
            rounds++
            val price = dealPrice(r)
            if (price == null) {
                walked++
                continue
            }
            deals++
            if (price <= g.target) onTarget++
            pctSum += pct(g, price)
        }
        return HaggleSummary(spec.market?.hanzi.orEmpty(), rounds, deals, onTarget, walked, if (deals > 0) jsRound(pctSum.toDouble() / deals) else 0)
    }

    /** `haggleKey`: what you want, the tactic's Chinese, then the buyer's sentences (each hanzi once). */
    fun key(spec: ActivitySpec, round: Int): List<ActivityWord> {
        val out = ArrayList<ActivityWord>()
        fun add(w: ActivityWord) {
            if (w.hanzi.isNotEmpty() && out.none { it.hanzi == w.hanzi }) out += w
        }
        spec.goods.orEmpty().getOrNull(round)?.let { g ->
            add(g.want)
            tactic(spec, g.tactic)?.say.orEmpty().forEach(::add)
        }
        spec.buyerPhrases.orEmpty().forEach(::add)
        return out
    }

    /** `stepHaggle`: offers, a deal, walking away — while the round plays. */
    fun step(s: ActivitySession, action: ActivityAction, actor: String): ActivitySession? {
        if (s.phase != ActivityPhases.PLAY) return null
        val good = s.spec.goods.orEmpty().getOrNull(s.round) ?: return null
        val d = s.data
        val offers = d.offers.orEmpty()
        fun end(price: Int?, by: String): ActivitySession {
            val result = ActivityRoundResult(
                round = s.round,
                correct = price != null && price <= good.target,
                answer = price?.toString() ?: WALKED,
                detail = detail(good, offers, price),
                by = by,
                itemsRight = stars(good, price),
                itemsTotal = 3,
            )
            return s.copy(phase = ActivityPhases.REVEAL, results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round })
        }
        return when (action) {
            is ActivityAction.HaggleOfferAct -> {
                val side = action.side
                if (side != "a" && side != "b") return null
                if (s.roles.of(side) != actor) return null
                val p = action.price ?: return null
                if (p != Math.floor(p) || p.isInfinite() || p < 1 || p > MAX_PRICE) return null
                val price = p.toInt()
                if (offers.size >= MAX_OFFERS) return null
                val last = latest(offers)
                if (last != null && last.by == side && last.price == price) return null
                s.copy(data = d.copy(offers = offers + HaggleOffer(side, price)))
            }
            ActivityAction.HaggleDeal -> {
                val last = latest(offers) ?: return null
                // Accept the OTHER side's offer: the actor holds the role that didn't make it.
                if (s.roles.of(if (last.by == "a") "b" else "a") != actor) return null
                end(last.price, s.roles.a)
            }
            ActivityAction.HaggleWalk -> end(null, s.roles.a)
            else -> null
        }
    }

    /** `validateHaggleSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.market?.hanzi.isNullOrEmpty()) p += "needs a market"
        val goods = spec.goods.orEmpty()
        if (goods.isEmpty()) p += "haggle needs goods"
        val ids = HashSet<String>()
        for (t in spec.tactics.orEmpty()) {
            if (t.id.isEmpty() || t.id in ids) p += "tactic id \"${t.id}\" is empty or repeated"
            ids += t.id
            if (t.english.isEmpty()) p += "tactic ${t.id}: needs an English line"
            if (t.say.isEmpty() || t.say.any { it.hanzi.isEmpty() || it.pinyin.isEmpty() || it.english.isEmpty() }) p += "tactic ${t.id}: needs Chinese lines with pinyin and English"
        }
        goods.forEachIndexed { i, g ->
            val where = "good ${i + 1}"
            if (g.item.hanzi.isEmpty() || g.want.hanzi.isEmpty() || g.want.english.isEmpty()) p += "$where: needs the item and the want"
            val whole = listOf(g.list, g.floor, g.target, g.limit).all { it in 1..MAX_PRICE }
            if (!whole) p += "$where: prices must be whole yuan 1–$MAX_PRICE"
            else if (!(g.floor <= g.target && g.target < g.limit && g.limit < g.list)) p += "$where: needs floor ≤ aim < limit < opening price"
            if (g.tactic !in ids) p += "$where: unknown tactic ${g.tactic}"
            if (g.drops.isEmpty() || g.lines.isEmpty()) p += "$where: the vendor needs drops and lines"
        }
        if (spec.buyerPhrases.isNullOrEmpty() || spec.vendorPhrases.isNullOrEmpty()) p += "needs phrases for both sides"
        return p
    }
}
