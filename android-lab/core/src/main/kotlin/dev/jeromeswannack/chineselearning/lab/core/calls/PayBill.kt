package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/bill.ts (+ the types of 🧾 Fighting to pay the bill, 抢着买单): the guest (a)
 * has a situation, a goal and 3–4 strategies / gestures in English (each with a Chinese peek); the friend (b)
 * plays the other diner from a Chinese console, ticks each strategy the guest pulled off in Chinese
 * (`bill_tick`) and ends the round with who paid (`bill_end`). Parity-tested against the TS
 * (parity/fixtures/call-activities.ts → CallActivitiesParityTest); the content is generated into MarketGames.kt.
 */

/** `BillStrategy`: a strategy or gesture to win (or lose gracefully) the fight for the bill. */
@Serializable
data class BillStrategy(
    val id: String = "",
    val emoji: String = "",
    val english: String = "",
    /** A gesture to go with it ("" = none). */
    val gesture: String = "",
    /** How to say it — the first is the main line. */
    val say: List<ActivityWord> = emptyList(),
)

/** `BillSituation`: one social situation (a round). [goal] a (the guest pays) | b (the friend) | aa. */
@Serializable
data class BillSituation(
    val emoji: String = "",
    val title: ActivityWord = ActivityWord(),
    val scene: ActivityWord = ActivityWord(),
    val goal: String = "",
    @SerialName("goal_say") val goalSay: ActivityWord = ActivityWord(),
    val strategies: List<String> = emptyList(),
    val stance: ActivityWord = ActivityWord(),
    val lines: List<ActivityWord> = emptyList(),
    val amount: Int = 0,
)

/** `ActivitySummary.bill`. */
@Serializable
data class BillSummary(
    val rounds: Int = 0,
    val won: Int = 0,
    val used: Int = 0,
    val total: Int = 0,
    val phrases: List<String> = emptyList(),
)

object PayBill {
    /** `BILL_PAYERS`. */
    val PAYERS = listOf("a", "b", "aa")
    /** `BILL_MAX_ID`. */
    const val MAX_ID = 40

    /** `BILL_PAYER_TEXT`: who paid, as each side reads it. */
    data class PayerText(val guest: String, val friend: String, val zh: String)

    val PAYER_TEXT: Map<String, PayerText> = linkedMapOf(
        "a" to PayerText("You paid", "They paid", "他买单了"),
        "b" to PayerText("They paid", "You paid", "我买单了"),
        "aa" to PayerText("Split it (AA)", "Split it (AA)", "AA制"),
    )

    fun isPayer(v: String?): Boolean = v == "a" || v == "b" || v == "aa"

    fun strategy(spec: ActivitySpec, id: String): BillStrategy? = spec.strategies.orEmpty().firstOrNull { it.id == id }

    /** `billStrategies`: the strategies of situation [round], in the card's order (unknown ids left out). */
    fun strategies(spec: ActivitySpec, round: Int): List<BillStrategy> {
        val out = ArrayList<BillStrategy>()
        for (id in spec.situations.orEmpty().getOrNull(round)?.strategies.orEmpty()) {
            val t = strategy(spec, id) ?: continue
            if (t !in out) out += t
        }
        return out
    }

    /** `billPayerOf`. */
    fun payerOf(r: ActivityRoundResult?): String? {
        if (r == null || r.skipped == true) return null
        return r.answer?.takeIf { isPayer(it) }
    }

    /** `billGoalWords`. */
    fun goalWords(goal: String): String = when (goal) {
        "a" -> "you pay"
        "b" -> "they pay (accept graciously)"
        else -> "split it (AA)"
    }

    private fun detail(spec: ActivitySpec, sit: BillSituation, round: Int, used: List<String>, payer: String): List<String> {
        val who = when (payer) { "a" -> "the guest paid"; "b" -> "the friend paid"; else -> "split it (AA)" }
        val lines = arrayListOf("In the end $who — the goal: ${goalWords(sit.goal)}${if (payer == sit.goal) " ✓" else " ✗"}")
        for (t in strategies(spec, round)) {
            val main = t.say.firstOrNull()
            lines += "${if (t.id in used) "✓" else "·"} ${t.english}${if (main != null) " — ${main.hanzi} (${main.pinyin})" else ""}"
        }
        return lines
    }

    /** `billRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val sit = spec.situations.orEmpty().getOrNull(r.round)
        val payer = payerOf(r)
        val name = if (sit != null) "${sit.emoji} ${sit.title.hanzi} (${sit.title.english})" else "Round ${r.round + 1}"
        val who = payer?.let { PAYER_TEXT[it]!!.guest.lowercase() } ?: "?"
        return "$name: $who${if (r.correct == true) " ✓" else " ✗"} · ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} strategies in Chinese"
    }

    /** `billSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): BillSummary {
        var rounds = 0
        var won = 0
        var used = 0
        var total = 0
        val phrases = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true || payerOf(r) == null) continue
            rounds++
            if (r.correct == true) won++
            used += r.itemsRight ?: 0
            total += r.itemsTotal ?: 0
            val list = strategies(spec, r.round)
            r.detail.orEmpty().drop(1).forEachIndexed { k, line ->
                val zh = if (line.startsWith("✓ ")) list.getOrNull(k)?.say?.firstOrNull()?.hanzi else null
                if (!zh.isNullOrEmpty() && zh !in phrases) phrases += zh
            }
        }
        return BillSummary(rounds, won, used, total, phrases)
    }

    /** `billKey`: a round's strategies, or ([round] null) every strategy the game uses, each once. */
    fun key(spec: ActivitySpec, round: Int?): List<BillStrategy> {
        if (round != null) return strategies(spec, round)
        val out = ArrayList<BillStrategy>()
        spec.situations.orEmpty().indices.forEach { i -> for (t in strategies(spec, i)) if (t !in out) out += t }
        return out
    }

    /** `stepBill`: ticks and the end of the round, while it plays. */
    fun step(s: ActivitySession, action: ActivityAction): ActivitySession? {
        if (s.phase != ActivityPhases.PLAY) return null
        val spec = s.spec
        val sit = spec.situations.orEmpty().getOrNull(s.round) ?: return null
        val d = s.data
        val used = d.used.orEmpty()
        val mine = strategies(spec, s.round).map { it.id }
        return when (action) {
            is ActivityAction.BillTick -> {
                val id = action.strategy ?: return null
                if (id.length > MAX_ID || id !in mine) return null
                val on = action.on
                if (on == (id in used)) return null
                s.copy(data = d.copy(used = mine.filter { x -> if (x == id) on else x in used }))
            }
            is ActivityAction.BillEnd -> {
                val payer = action.payer
                if (!isPayer(payer)) return null
                val got = mine.filter { it in used }
                val result = ActivityRoundResult(
                    round = s.round, correct = payer == sit.goal, answer = payer, detail = detail(spec, sit, s.round, got, payer!!),
                    by = s.roles.a, itemsRight = got.size, itemsTotal = mine.size,
                )
                s.copy(phase = ActivityPhases.REVEAL, data = d.copy(used = got), results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round })
            }
            else -> null
        }
    }

    /** `validateBillSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        val ids = HashSet<String>()
        for (t in spec.strategies.orEmpty()) {
            if (t.id.isEmpty() || t.id.length > MAX_ID || t.id in ids) p += "strategy id \"${t.id}\" is empty, too long or repeated"
            ids += t.id
            if (t.english.isEmpty()) p += "strategy ${t.id}: needs an English line"
            if (t.say.isEmpty() || t.say.any { it.hanzi.isEmpty() || it.pinyin.isEmpty() || it.english.isEmpty() }) p += "strategy ${t.id}: needs Chinese lines with pinyin and English"
        }
        val sits = spec.situations.orEmpty()
        if (sits.isEmpty()) p += "bill needs situations"
        sits.forEachIndexed { i, sit ->
            val where = "situation ${i + 1}"
            if (sit.title.hanzi.isEmpty() || sit.scene.english.isEmpty() || sit.goalSay.english.isEmpty()) p += "$where: needs a title, a scene and a goal"
            if (!isPayer(sit.goal)) p += "$where: unknown goal ${sit.goal}"
            if (sit.strategies.size < 3 || sit.strategies.size > 4) p += "$where: needs 3–4 strategies"
            if (sit.strategies.toSet().size != sit.strategies.size) p += "$where: a strategy twice"
            for (id in sit.strategies) if (id !in ids) p += "$where: unknown strategy $id"
            if (sit.stance.hanzi.isEmpty() || sit.lines.isEmpty()) p += "$where: the friend needs a stance and lines"
            if (sit.amount <= 0) p += "$where: the bill must be a whole amount"
        }
        if (spec.guestPhrases.isNullOrEmpty() || spec.hostPhrases.isNullOrEmpty()) p += "needs phrases for both sides"
        return p
    }
}
