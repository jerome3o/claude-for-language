package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.ToneChange
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/numbers.ts — 🔢 Numbers (听数字): the reader (b, the tutor) reads numbers
 * aloud, the typer (a, the student) types them, a timed race per round on the room's clock. The numbers
 * are DEALT from (session id, round, deal, level, index) with a seeded generator — the same in both apps
 * and the room. `reading` is THE number → Chinese helper (两 / 零 / 一十 rules, 一 tone changes).
 * Parity-tested against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest).
 */

/** `NumbersDone`: one number of the round — its index in the deal, the last thing typed, right or not. */
@Serializable
data class NumbersDone(val i: Int = 0, val typed: String = "", val ok: Boolean = false)

/** `NumbersItem`: one dealt number. */
@Serializable
data class NumbersItem(
    /** int | price | phone | year | date | time. */
    val kind: String = "int",
    /** The canonical answer ("3580", "38.5", "12/8", "8:30"). */
    val answer: String = "",
    /** What the reader sees big ("3,580", "¥38.5", "138 0571 2946", "12月8号"). */
    val shown: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
)

/** `ActivitySummary.numbers`. */
@Serializable
data class NumbersSummary(
    val level: String = "",
    val rounds: Int = 0,
    val tried: Int = 0,
    val right: Int = 0,
    val missed: List<String> = emptyList(),
)

data class NumbersLevelInfo(val label: String, val zh: String, val hint: String)

object Numbers {
    const val ACTIVITY_ID = "numbers"
    val LEVELS = listOf("small", "hundreds", "wan", "price", "phone", "date")
    const val DEFAULT_LEVEL = "hundreds"
    val LEVEL_INFO = mapOf(
        "small" to NumbersLevelInfo("0–99", "一到九十九", "十一 · 二十 · 九十九"),
        "hundreds" to NumbersLevelInfo("100–9,999", "百和千", "零 in the middle · 两千"),
        "wan" to NumbersLevelInfo("万 10,000+", "万", "grouping by 万"),
        "price" to NumbersLevelInfo("Prices ¥", "价钱", "块 / 毛 · 三十八块五"),
        "phone" to NumbersLevelInfo("Phone numbers", "电话号码", "11 digits · 1 = 幺 yāo"),
        "date" to NumbersLevelInfo("Years · dates · times", "年月日", "2026年 · 12月8号 · 8:30"),
    )
    const val SECONDS = 120
    const val MIN_SECONDS = 5
    const val MAX_SECONDS = 600
    val TIMER_CHOICES = listOf(60, 120, 180)
    const val MAX_TYPED = 24
    const val MAX_ATTEMPTS = 8
    const val END_SLACK_MS = 1500L
    const val MAX_MISSED = 20

    fun isLevel(v: String?): Boolean = v != null && v in LEVELS
    fun levelOf(v: String?): String = if (isLevel(v)) v!! else DEFAULT_LEVEL

    // ------------------------------------------------------------------ reading a number

    private val ZH = listOf("零", "一", "二", "三", "四", "五", "六", "七", "八", "九")
    private val PY = listOf("líng", "yī", "èr", "sān", "sì", "wǔ", "liù", "qī", "bā", "jiǔ")

    private class Word(var h: String, var p: String)

    private fun joinPy(a: String, b: String): String =
        if (a.isNotEmpty() && b.isNotEmpty() && b[0] in "aoeāáǎàōóǒòēéěè") "$a'$b" else a + b

    private fun liang() = Word("两", "liǎng")
    private fun digit(d: Int) = Word(ZH[d], PY[d])

    private fun groupWords(v: Int, lead: Boolean, wan: Boolean): List<Word> {
        val ds = intArrayOf((v / 1000) % 10, (v / 100) % 10, (v / 10) % 10, v % 10)
        val out = mutableListOf<Word>()
        var seen = false
        var zero = false
        for (k in 0 until 4) {
            val d = ds[k]
            if (d == 0) {
                if (seen) zero = true
                continue
            }
            if (zero) {
                out += digit(0)
                zero = false
            }
            when (k) {
                0 -> { out += if (d == 2) liang() else digit(d); out += Word("千", "qiān") }
                1 -> { out += if (d == 2 && lead && !seen) liang() else digit(d); out += Word("百", "bǎi") }
                2 -> {
                    val w = if (d == 1 && lead && !seen) Word("十", "shí") else Word("${ZH[d]}十", joinPy(PY[d], "shí"))
                    if (ds[3] > 0) {
                        w.h += ZH[ds[3]]
                        w.p = joinPy(w.p, PY[ds[3]])
                    }
                    out += w
                    return out
                }
                else -> out += if (d == 2 && wan && v == 2) liang() else digit(d)
            }
            seen = true
        }
        return out
    }

    /** JS `Math.floor` then clamp, on a Double (fixtures pass 2.5 and -3). */
    private fun clampInt(n: Double, hi: Int): Int = Math.max(0.0, Math.min(hi.toDouble(), Math.floor(n))).toInt()

    private fun integerWords(n: Double): List<Word> {
        val v = clampInt(n, 99_999_999)
        if (v == 0) return listOf(digit(0))
        val hi = v / 10000
        val lo = v % 10000
        val out = mutableListOf<Word>()
        if (hi > 0) { out += groupWords(hi, true, true); out += Word("万", "wàn") }
        if (lo > 0) {
            if (hi > 0 && lo < 1000) out += digit(0)
            out += groupWords(lo, hi == 0, false)
        }
        return out
    }

    data class Reading(val hanzi: String, val pinyin: String)

    private fun toReading(ws: List<Word>, toneChange: Boolean = true): Reading {
        val hanzi = ws.joinToString("") { it.h }
        val pinyin = ws.joinToString(" ") { it.p }
        return Reading(hanzi, if (toneChange) ToneChange.applyYiBuToneChanges(hanzi, pinyin) else pinyin)
    }

    /** `numberReading`: THE Chinese reading of a whole number 0–99,999,999. */
    fun reading(n: Double): Reading = toReading(integerWords(n))
    fun reading(n: Int): Reading = reading(n.toDouble())

    /** `priceReading`: a price in jiao (¥38.5 = 385). */
    fun priceReading(jiao: Int): Reading {
        val v = Math.max(0, jiao)
        val yuan = v / 10
        val mao = v % 10
        val ws = mutableListOf<Word>()
        if (yuan > 0) { ws += if (yuan == 2) listOf(liang()) else integerWords(yuan.toDouble()); ws += Word("块", "kuài") }
        if (mao > 0) {
            if (yuan > 0) ws += digit(mao)
            else { ws += if (mao == 2) liang() else digit(mao); ws += Word("毛", "máo") }
        }
        if (ws.isEmpty()) { ws += digit(0); ws += Word("块", "kuài") }
        return toReading(ws)
    }

    /** `phoneReading`: digit by digit in groups of 3-4-4, 1 as 幺 (yāo). */
    fun phoneReading(digits: String): Reading {
        val groups = phoneGroups(digits)
        fun h(c: Char) = if (c == '1') "幺" else c.digitToIntOrNull()?.let { ZH[it] } ?: c.toString()
        fun p(c: Char) = if (c == '1') "yāo" else c.digitToIntOrNull()?.let { PY[it] } ?: c.toString()
        return Reading(
            groups.joinToString(" ") { g -> g.map(::h).joinToString("") },
            groups.joinToString(", ") { g -> g.map(::p).joinToString(" ") },
        )
    }

    /** `phoneGroupsOf`: "13805712946" → ["138", "0571", "2946"]. */
    fun phoneGroups(digits: String): List<String> {
        if (digits.length <= 3) return if (digits.isEmpty()) emptyList() else listOf(digits)
        val out = mutableListOf(digits.substring(0, 3))
        var i = 3
        while (i < digits.length) { out += digits.substring(i, Math.min(digits.length, i + 4)); i += 4 }
        return out
    }

    /** `yearReading`: 2026 → 二零二六年. */
    fun yearReading(year: Int): Reading {
        val ds = Math.max(0, year).toString().map { it - '0' }
        return Reading("${ds.joinToString("") { ZH[it] }}年", "${ds.joinToString(" ") { PY[it] }} nián")
    }

    /** `dateReading`: 12月8号 → 十二月八号. */
    fun dateReading(month: Int, day: Int): Reading =
        toReading(integerWords(month.toDouble()) + Word("月", "yuè") + integerWords(day.toDouble()) + Word("号", "hào"))

    /** `timeReading`: 8:30 → 八点半; 2:00 → 两点; 9:05 → 九点零五分 (no tone change). */
    fun timeReading(h: Int, m: Int): Reading {
        val ws = mutableListOf<Word>()
        ws += if (h == 2) listOf(liang()) else integerWords(h.toDouble())
        ws += Word("点", "diǎn")
        when {
            m == 30 -> ws += Word("半", "bàn")
            m in 1..9 -> { ws += digit(0); ws += digit(m); ws += Word("分", "fēn") }
            m >= 10 -> { ws += integerWords(m.toDouble()); ws += Word("分", "fēn") }
        }
        return toReading(ws, false)
    }

    /** `groupThousands`: 3580 → "3,580". */
    fun groupThousands(n: Long): String {
        val s = Math.max(0L, n).toString()
        val sb = StringBuilder()
        for (i in s.indices) {
            if (i > 0 && (s.length - i) % 3 == 0) sb.append(',')
            sb.append(s[i])
        }
        return sb.toString()
    }

    // ------------------------------------------------------------------ the deal

    /** A seeded uint32 stream: FNV-1a of [key], then xorshift32 (the engine's shuffle). */
    private class Stream(key: String) {
        private var x: Int = CallActivities.hash32(key).toInt().let { if (it == 0) 1 else it }
        fun int(n: Int): Int {
            x = x xor (x shl 13)
            x = x xor (x ushr 17)
            x = x xor (x shl 5)
            return if (n > 0) ((x.toLong() and 0xFFFFFFFFL) % n).toInt() else 0
        }
    }

    private val MONTH_DAYS = intArrayOf(31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)

    private fun intItem(n: Int): NumbersItem {
        val r = reading(n)
        return NumbersItem("int", n.toString(), groupThousands(n.toLong()), r.hanzi, r.pinyin)
    }

    /** `numbersItem`: the [index]-th number of a round, dealt from [key]. */
    fun item(level: String, key: String, index: Int): NumbersItem {
        val rnd = Stream("$key:$level:$index")
        fun int(n: Int) = rnd.int(n)
        val c = int(10)
        when (level) {
            "small" -> return intItem(if (c == 0) int(11) else if (c <= 2) 11 + int(9) else if (c == 3) (2 + int(8)) * 10 else 20 + int(80))
            "hundreds" -> {
                val n = when (c) {
                    0 -> (1 + int(9)) * 100 + 1 + int(9)
                    1 -> (1 + int(9)) * 1000 + (1 + int(9)) * 10
                    2 -> (1 + int(9)) * 1000 + 1 + int(9)
                    3 -> if (int(2) == 0) 200 + int(100) else 2000 + int(1000)
                    4 -> (1 + int(9)) * 100 + 10 + int(10)
                    5 -> if (int(2) == 0) (1 + int(9)) * 100 else (1 + int(9)) * 1000
                    else -> 100 + int(9900)
                }
                return intItem(n)
            }
            "wan" -> {
                val n = when (c) {
                    0 -> (1 + int(99)) * 10000 + 1 + int(999)
                    1 -> (1 + int(99)) * 10000
                    2 -> (10 + int(10)) * 10000 + int(10) * 1000
                    3 -> 2 * intArrayOf(10000, 100000, 1000000, 10000000)[int(4)]
                    4 -> if (int(2) == 0) (1 + int(99)) * 10000 + (1 + int(9)) * 100 else (1 + int(9)) * 1000000 + (1 + int(9)) * 10000
                    else -> {
                        val lo = intArrayOf(10000, 100000, 1000000, 10000000)[int(4)]
                        lo + int(9 * lo)
                    }
                }
                return intItem(n)
            }
            "price" -> {
                val j = when (c) {
                    0 -> int(10) * 10 + 5
                    1 -> (10 + int(90)) * 10
                    2 -> (10 + int(90)) * 10 + 1 + int(9)
                    3 -> ((1 + int(9)) * 100 + 1 + int(9)) * 10
                    4 -> 1 + int(9)
                    else -> {
                        val y = (1 + int(999)) * 10
                        y + (if (int(2) == 0) 0 else 1 + int(9))
                    }
                }
                val yuan = j / 10
                val answer = if (j % 10 != 0) "$yuan.${j % 10}" else yuan.toString()
                val r = priceReading(j)
                return NumbersItem("price", answer, "¥$answer", r.hanzi, r.pinyin)
            }
            "phone" -> {
                val sb = StringBuilder("1").append(3 + int(7))
                repeat(9) { sb.append(if (int(6) == 0) "1" else int(10).toString()) }
                val d = sb.toString()
                val r = phoneReading(d)
                return NumbersItem("phone", d, phoneGroups(d).joinToString(" "), r.hanzi, r.pinyin)
            }
            else -> {
                // "date" (and anything unknown — the TS switch is exhaustive over levelOf()).
                if (c <= 2) {
                    val y = if (int(4) == 0) 1949 + int(51) else 2000 + int(36)
                    val r = yearReading(y)
                    return NumbersItem("year", y.toString(), "${y}年", r.hanzi, r.pinyin)
                }
                if (c <= 5) {
                    val m = 1 + int(12)
                    val d = 1 + int(MONTH_DAYS[m - 1])
                    val r = dateReading(m, d)
                    return NumbersItem("date", "$m/$d", "${m}月${d}号", r.hanzi, r.pinyin)
                }
                val h = 1 + int(12)
                val k = int(5)
                val m = when (k) {
                    0 -> 0
                    1 -> 30
                    2 -> if (int(2) == 0) 15 else 45
                    3 -> 1 + int(9)
                    else -> 10 + int(50)
                }
                val answer = "$h:${if (m < 10) "0$m" else "$m"}"
                val r = timeReading(h, m)
                return NumbersItem("time", answer, answer, r.hanzi, r.pinyin)
            }
        }
    }

    /** `numbersKey`: the deal key of the session's current round. */
    fun key(s: ActivitySession): String = "${s.sessionId}:${s.round}:${s.data.deal ?: 0}:numbers"

    /** `numbersItemAt`. */
    fun itemAt(s: ActivitySession, index: Int): NumbersItem = item(levelOf(s.data.level), key(s), index)

    // ------------------------------------------------------------------ the check

    private const val SPACES = " \t\n\r　 "

    /** `numbersTrim`. */
    fun trim(s: String): String {
        var a = 0
        var b = s.length
        while (a < b && s[a] in SPACES) a++
        while (b > a && s[b - 1] in SPACES) b--
        return s.substring(a, b)
    }

    /** `numbersNorm`: full-width digits / punctuation to ASCII, trimmed. */
    fun norm(raw: String): String {
        val sb = StringBuilder()
        for (ch in raw) {
            val c = ch.code
            when {
                c in 0xff10..0xff19 -> sb.append((c - 0xff10 + 48).toChar())
                ch == '：' -> sb.append(':')
                ch == '，' || ch == '、' -> sb.append(',')
                ch == '．' || ch == '。' -> sb.append('.')
                ch == '￥' -> sb.append('¥')
                ch == '　' || ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' -> sb.append(' ')
                else -> sb.append(ch)
            }
        }
        return trim(sb.toString())
    }

    private fun isDigits(s: String) = s.isNotEmpty() && s.all { it in '0'..'9' }
    private fun strip0(s: String): String {
        var i = 0
        while (i < s.length - 1 && s[i] == '0') i++
        return s.substring(i)
    }
    private fun without(s: String, chars: String) = s.filter { it !in chars }
    private fun digitRuns(s: String): List<String> {
        val out = mutableListOf<String>()
        val cur = StringBuilder()
        for (c in s) {
            if (c in '0'..'9') cur.append(c)
            else if (cur.isNotEmpty()) { out += cur.toString(); cur.clear() }
        }
        if (cur.isNotEmpty()) out += cur.toString()
        return out
    }
    private fun pad2(s: String) = if (s.length < 2) "0$s" else s

    private fun priceParts(s: String): Pair<String, String>? {
        var t = without(s, " ,")
        if (t.startsWith("¥") || t.startsWith("$")) t = t.substring(1)
        if (t.endsWith("元") || t.endsWith("块")) t = t.substring(0, t.length - 1)
        val dot = t.indexOf('.')
        val whole = if (dot < 0) t else t.substring(0, dot)
        val frac = if (dot < 0) "" else t.substring(dot + 1)
        if (!isDigits(whole) || frac.length > 2 || (frac.isNotEmpty() && !isDigits(frac))) return null
        return strip0(whole) to (frac + "00").substring(0, 2)
    }

    /** `numbersCheck`: is [typed] this number? */
    fun check(item: NumbersItem, typed: String): Boolean = check(item.kind, item.answer, typed)

    fun check(kind: String, answer: String, typed: String): Boolean {
        val t = norm(typed)
        if (t.isEmpty()) return false
        return when (kind) {
            "int" -> { val d = without(t, " ,'"); isDigits(d) && strip0(d) == answer }
            "phone" -> { val d = without(t, " ,-"); isDigits(d) && d == answer }
            "price" -> { val a = priceParts(answer); val b = priceParts(t); a != null && b != null && a == b }
            "year", "date", "time" -> {
                val want = digitRuns(answer)
                val got = digitRuns(t)
                if (got.size == want.size) got.indices.all { strip0(got[it]) == strip0(want[it]) }
                else if (got.size == 1 && want.size == 2) {
                    val g = got[0]
                    g == want[0] + want[1] || g == want[0] + pad2(want[1]) || g == pad2(want[0]) + pad2(want[1])
                } else false
            }
            else -> false
        }
    }

    // ------------------------------------------------------------------ the round

    /** `numbersSecondsLeft`: seconds left at room time [now] (0 when over / not running). */
    fun secondsLeft(s: ActivitySession, now: Long): Int {
        val end = s.data.endsAt ?: return 0
        if (s.phase != ActivityPhases.PLAY) return 0
        return Math.max(0L, Math.ceil((end - now) / 1000.0).toLong()).toInt()
    }

    /** `numbersClock`: "1:05". */
    fun clock(seconds: Int): String {
        val v = Math.max(0, seconds)
        val sec = v % 60
        return "${v / 60}:${if (sec < 10) "0$sec" else "$sec"}"
    }

    /** `numbersLine`. */
    fun line(item: NumbersItem, done: NumbersDone): String {
        val head = "${item.shown} ${item.hanzi}"
        if (done.ok) return "$head ✓"
        return if (done.typed.isNotEmpty()) "$head — typed ${done.typed} ✗" else "$head — skipped ✗"
    }

    private fun endRound(s: ActivitySession): ActivitySession {
        val d = s.data
        val attempts = d.attempts.orEmpty()
        val nums = d.nums.orEmpty().toMutableList()
        if (attempts.isNotEmpty()) nums += NumbersDone(d.seq ?: 0, attempts.last(), false)
        val level = levelOf(d.level)
        val key = key(s)
        val right = nums.count { it.ok }
        val result = ActivityRoundResult(
            round = s.round,
            correct = null,
            answer = level,
            detail = nums.map { line(item(level, key, it.i), it) },
            by = s.roles.a,
            itemsRight = right,
            itemsTotal = nums.size,
        )
        return s.copy(
            phase = ActivityPhases.REVEAL,
            data = d.copy(nums = nums, attempts = emptyList()),
            results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round },
        )
    }

    /** `numbersRoundData`: the round when it is set up — level, timer and deal carry on. */
    fun roundData(spec: ActivitySpec, prev: ActivityRoundData?): ActivityRoundData =
        ActivityRoundData(level = levelOf(prev?.level), secs = prev?.secs ?: spec.seconds ?: SECONDS, deal = prev?.deal ?: 0)

    /** `stepNumbers`. */
    fun step(s: ActivitySession, action: ActivityAction, now: Long): ActivitySession? {
        val d = s.data
        val over = d.endsAt != null && now >= d.endsAt
        return when (action) {
            is ActivityAction.NumbersLevel -> {
                if (s.phase != ActivityPhases.READY || !isLevel(action.level) || action.level == levelOf(d.level)) null
                else s.copy(data = d.copy(level = action.level))
            }
            is ActivityAction.NumbersGo -> {
                if (s.phase != ActivityPhases.READY || action.bad) return null
                val secs: Double = action.seconds ?: (d.secs ?: s.spec.seconds ?: SECONDS).toDouble()
                if (secs != Math.floor(secs) || secs < MIN_SECONDS || secs > MAX_SECONDS) return null
                val sec = secs.toInt()
                s.copy(phase = ActivityPhases.PLAY, data = d.copy(level = levelOf(d.level), secs = sec, endsAt = now + sec * 1000L, seq = 0, nums = emptyList(), attempts = emptyList()))
            }
            is ActivityAction.NumbersAnswer -> {
                if (s.phase != ActivityPhases.PLAY) return null
                if (over) return endRound(s)
                val raw = action.value ?: return null
                val typed = trim(raw)
                if (typed.isEmpty() || typed.length > MAX_TYPED) return null
                val seq = d.seq ?: 0
                if (check(itemAt(s, seq), typed)) {
                    s.copy(data = d.copy(seq = seq + 1, nums = d.nums.orEmpty() + NumbersDone(seq, typed, true), attempts = emptyList()))
                } else {
                    s.copy(data = d.copy(attempts = (d.attempts.orEmpty() + typed).takeLast(MAX_ATTEMPTS)))
                }
            }
            ActivityAction.NumbersSkip -> {
                if (s.phase != ActivityPhases.PLAY) return null
                if (over) return endRound(s)
                val seq = d.seq ?: 0
                s.copy(data = d.copy(seq = seq + 1, nums = d.nums.orEmpty() + NumbersDone(seq, d.attempts.orEmpty().lastOrNull() ?: "", false), attempts = emptyList()))
            }
            ActivityAction.NumbersEnd -> {
                val end = d.endsAt
                if (s.phase != ActivityPhases.PLAY || end == null || now < end - END_SLACK_MS) null else endRound(s)
            }
            else -> null
        }
    }

    /** `numbersFinish`: finishing during a round keeps the round so far. */
    fun finish(s: ActivitySession): ActivitySession = if (s.phase == ActivityPhases.PLAY) endRound(s) else s

    // ------------------------------------------------------------------ the summary

    data class Tally(val right: Int, val total: Int)

    /** `numbersTally`. */
    fun tally(results: List<ActivityRoundResult>): Tally {
        var right = 0
        var total = 0
        for (r in results) {
            if (r.skipped == true) continue
            right += r.itemsRight ?: 0
            total += r.itemsTotal ?: 0
        }
        return Tally(right, total)
    }

    /** `numbersRoundLine`: "Round 1 · 100–9,999: 7/9 right". */
    fun roundLine(r: ActivityRoundResult): String =
        "Round ${r.round + 1} · ${LEVEL_INFO.getValue(levelOf(r.answer)).label}: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} right"

    /** `numbersSummary`. */
    fun summary(results: List<ActivityRoundResult>): NumbersSummary {
        val played = results.filter { it.skipped != true }
        val t = tally(played)
        val levels = mutableListOf<String>()
        for (r in played) { val l = levelOf(r.answer); if (l !in levels) levels += l }
        val missed = played.flatMap { r -> r.detail.orEmpty().filter { !it.endsWith(" ✓") } }.take(MAX_MISSED)
        return NumbersSummary(levels.joinToString(", ").ifEmpty { DEFAULT_LEVEL }, played.size, t.total, t.right, missed)
    }

    /** `validateNumbersSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = mutableListOf<String>()
        val sec = spec.seconds
        if (sec == null || sec < MIN_SECONDS || sec > MAX_SECONDS) p += "seconds out of range"
        val r = spec.maxRounds
        if (r == null || r < 1 || r > 50) p += "max_rounds must be 1–50"
        return p
    }
}
