package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/booking.ts (+ the types of 📞 Book by phone, 打电话预订): the caller (a)
 * has a task card, the staff (b) the booking console and the form; Confirm (`reveal`) checks the form
 * against the card, field by field. The details of each call are DEALT from (session id, round, deal)
 * with a seeded generator — the same in both apps and the room. Parity-tested against the TS
 * (parity/fixtures/call-activities.ts → CallActivitiesParityTest); BookingScenarios.kt is generated.
 */

/** `BookingOption`: a seat, a room type, a dish to order ahead, an allergy… */
@Serializable
data class BookingOption(
    val id: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    /** How the caller asks for it on the card. */
    val say: ActivityWord = ActivityWord(),
    /** What the staff console says about it (a minimum spend, a price, "order a day ahead"). */
    val note: ActivityWord? = null,
) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `BookingField`: one field of the staff's form (its card line has `{x}` for the value). */
@Serializable
data class BookingField(
    val id: String = "",
    /** day | checkout | time | count | surname | phone | choice | multi. */
    val type: String = "",
    val label: ActivityWord = ActivityWord(),
    val say: ActivityWord? = null,
    @SerialName("flex_say") val flexSay: ActivityWord? = null,
    @SerialName("alt_say") val altSay: ActivityWord? = null,
    val options: List<BookingOption>? = null,
    val slots: List<String>? = null,
    val grid: Boolean? = null,
    val stock: Boolean? = null,
    val min: Int? = null,
    val max: Int? = null,
)

/** `BookingCall`: one phone call (a round) — what the card asks for and how hard it is. */
@Serializable
data class BookingCall(
    val title: String = "",
    @SerialName("title_zh") val titleZh: String = "",
    val ask: List<String> = emptyList(),
    val days: List<Int>? = null,
    val nights: List<Int>? = null,
    val count: List<Int>? = null,
    val times: List<String>? = null,
    val pick: Map<String, List<String>>? = null,
    val multi: Map<String, List<Int>>? = null,
    val flex: List<String>? = null,
    val full: List<String>? = null,
    val spell: Boolean? = null,
    @SerialName("checkout_date") val checkoutDate: Boolean? = null,
)

/** `ActivitySummary.booking`. */
@Serializable
data class BookingSummary(
    val venue: String = "",
    val calls: Int = 0,
    @SerialName("fields_right") val fieldsRight: Int = 0,
    @SerialName("fields_total") val fieldsTotal: Int = 0,
    val missed: List<String> = emptyList(),
)

/** `BookingDay`: one day of the console's calendar ([weekday] 0 = Sunday). */
@Serializable
data class BookingDay(val offset: Int = 0, val month: Int = 0, val day: Int = 0, val weekday: Int = 0)

/** `BookingWant`: what the caller wants for one field ([ok] = every acceptable value, want first). */
@Serializable
data class BookingWant(val field: String = "", val want: String = "", val ok: List<String> = emptyList())

/** `BookingCardLine`: one line of the caller's task card. */
@Serializable
data class BookingCardLine(val field: String = "", val hanzi: String = "", val pinyin: String = "", val english: String = "")

/** `BookingDeal`: the caller's card and the staff's console for one call. */
@Serializable
data class BookingDeal(
    val days: List<BookingDay> = emptyList(),
    val wants: List<BookingWant> = emptyList(),
    val surname: String = "",
    val phone: String = "",
    val card: List<BookingCardLine> = emptyList(),
    val full: List<String> = emptyList(),
    @SerialName("sold_out") val soldOut: List<String> = emptyList(),
)

/** `BookingFieldCheck`: one field of the check. */
@Serializable
data class BookingFieldCheck(val field: String = "", val verdict: String = "", val asked: String = "", val booked: String = "")

/** `BookingSurname`: a common surname and how people spell it on the phone. */
data class BookingSurname(val hanzi: String, val pinyin: String, val english: String, val spell: ActivityWord, val easy: Boolean = false)

/** Port of booking.ts. Pure. */
object BookByPhone {
    /** `BOOKING_MAX_TEXT`. */
    const val MAX_TEXT = 20
    /** `BOOKING_MAX_ID`. */
    const val MAX_ID = 40
    /** `BOOKING_YEAR`. */
    const val YEAR = 2027

    const val RIGHT = "right"
    const val MISSING = "missing"
    const val WRONG = "wrong"
    const val FULL = "full"

    /** `BOOKING_REASON`. */
    val REASON: Map<String, String> = linkedMapOf(
        MISSING to "not filled in",
        WRONG to "not what they asked for",
        FULL to "that was already full",
    )

    private fun w(h: String, p: String, e: String) = ActivityWord(h, p, e)

    /** `BOOKING_SURNAMES`. */
    val SURNAMES: List<BookingSurname> = listOf(
        BookingSurname("王", "Wáng", "Wang", w("三横王", "sān héng Wáng", "three-strokes Wang (三 + a line)"), easy = true),
        BookingSurname("李", "Lǐ", "Li", w("木子李", "mù zǐ Lǐ", "Li of 木 + 子 (tree + child)"), easy = true),
        BookingSurname("林", "Lín", "Lin", w("双木林", "shuāng mù Lín", "Lin of two 木 (two trees)"), easy = true),
        BookingSurname("刘", "Liú", "Liu", w("文刀刘", "wén dāo Liú", "Liu of 文 + 刀 (writing + knife)"), easy = true),
        BookingSurname("周", "Zhōu", "Zhou", w("周末的周", "zhōumò de Zhōu", "Zhou as in 周末 (weekend)"), easy = true),
        BookingSurname("黄", "Huáng", "Huang", w("草头黄", "cǎotóu Huáng", "Huang with the grass top"), easy = true),
        BookingSurname("张", "Zhāng", "Zhang", w("弓长张", "gōng cháng Zhāng", "Zhang of 弓 + 长 (bow + long) — not 章")),
        BookingSurname("章", "Zhāng", "Zhang", w("立早章", "lì zǎo Zhāng", "Zhang of 立 + 早 (stand + early) — not 张")),
        BookingSurname("陈", "Chén", "Chen", w("耳东陈", "ěr dōng Chén", "Chen of 阝 + 东 (ear + east) — not 程")),
        BookingSurname("程", "Chéng", "Cheng", w("禾呈程", "hé chéng Chéng", "Cheng of 禾 + 呈 (grain + present) — not 陈")),
        BookingSurname("杨", "Yáng", "Yang", w("木易杨", "mù yì Yáng", "Yang of 木 + 易 (tree + easy)")),
        BookingSurname("吴", "Wú", "Wu", w("口天吴", "kǒu tiān Wú", "Wu of 口 + 天 (mouth + sky)")),
        BookingSurname("胡", "Hú", "Hu", w("古月胡", "gǔ yuè Hú", "Hu of 古 + 月 (old + moon)")),
        BookingSurname("徐", "Xú", "Xu", w("双人徐", "shuāng rén Xú", "Xu with the \"two people\" side (彳)")),
        BookingSurname("汪", "Wāng", "Wang", w("三点水的汪", "sān diǎn shuǐ de Wāng", "Wang with the water side (氵) — not 王")),
    )

    // ------------------------------------------------------------------ numbers, days and times in words

    private val ZH_DIGITS = listOf("零", "一", "二", "三", "四", "五", "六", "七", "八", "九")
    private val PY_DIGITS = listOf("líng", "yī", "èr", "sān", "sì", "wǔ", "liù", "qī", "bā", "jiǔ")
    private val EN_NUMBERS = listOf("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")
    private val ZH_WEEKDAYS = listOf("星期天", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六")
    private val PY_WEEKDAYS = listOf("xīngqītiān", "xīngqīyī", "xīngqī'èr", "xīngqīsān", "xīngqīsì", "xīngqīwǔ", "xīngqīliù")
    /** `BOOKING_SHORT_WEEKDAYS`: the console's short day names (周六). */
    val SHORT_WEEKDAYS = listOf("周日", "周一", "周二", "周三", "周四", "周五", "周六")
    private val EN_WEEKDAYS = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
    private val EN_MONTHS = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
    private const val APOSTROPHE_START = "aoeāáǎàōóǒòēéěè"

    /** A syllable starting with a / o / e takes an apostrophe after another syllable (shí'èr). */
    private fun joinPy(a: String, b: String): String = if (a.isNotEmpty() && b.isNotEmpty() && b[0] in APOSTROPHE_START) "$a'$b" else a + b

    /** `numberWords`: 0–99 in Chinese (hanzi + pinyin; english left empty). */
    fun numberWords(n: Int): ActivityWord {
        val v = Math.max(0, Math.min(99, n))
        if (v < 10) return ActivityWord(ZH_DIGITS[v], PY_DIGITS[v], "")
        val tens = v / 10
        val ones = v % 10
        var hanzi = if (tens == 1) "十" else "${ZH_DIGITS[tens]}十"
        var pinyin = if (tens == 1) "shí" else joinPy(PY_DIGITS[tens], "shí")
        if (ones > 0) {
            hanzi += ZH_DIGITS[ones]
            pinyin = joinPy(pinyin, PY_DIGITS[ones])
        }
        return ActivityWord(hanzi, pinyin, "")
    }

    /** `countWords`: before a measure word 2 is 两 (liǎng); 1 is 一 with its tone change before [measureTone]. */
    fun countWords(n: Int, measureTone: Int = 4): ActivityWord {
        if (n == 2) return ActivityWord("两", "liǎng", "two")
        if (n == 1) return ActivityWord("一", if (measureTone == 4) "yí" else "yì", "one")
        val w = numberWords(n)
        return ActivityWord(w.hanzi, w.pinyin, if (n <= 10) EN_NUMBERS.getOrNull(n) ?: "undefined" else n.toString())
    }

    private val DAYS_IN_MONTH = listOf(31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)

    /** `weekdayOf` (Sakamoto; 0 = Sunday). */
    fun weekdayOf(year: Int, month: Int, day: Int): Int {
        val t = intArrayOf(0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4)
        val y = if (month < 3) year - 1 else year
        return (y + Math.floorDiv(y, 4) - Math.floorDiv(y, 100) + Math.floorDiv(y, 400) + t[month - 1] + day) % 7
    }

    /** `bookingCalendar`: [count] days from (month, day), rolling over month / year ends. */
    fun calendar(month: Int, day: Int, count: Int): List<BookingDay> {
        val out = ArrayList<BookingDay>()
        var m = month
        var d = day
        var y = YEAR
        for (i in 0 until count) {
            out += BookingDay(i, m, d, weekdayOf(y, m, d))
            d++
            if (d > DAYS_IN_MONTH[m - 1]) {
                d = 1
                m++
                if (m > 12) {
                    m = 1
                    y++
                }
            }
        }
        return out
    }

    /** `dayWords`: "星期六（12月6号）" / "明天（12月6号）". */
    fun dayWords(d: BookingDay): ActivityWord {
        val date = "${d.month}月${d.day}号"
        val datePy = "${numberWords(d.month).pinyin} yuè ${numberWords(d.day).pinyin} hào"
        val dateEn = "${EN_WEEKDAYS[d.weekday]} ${d.day} ${EN_MONTHS[d.month - 1]}"
        if (d.offset == 0) return ActivityWord("今天（$date）", "jīntiān ($datePy)", "today, $dateEn")
        if (d.offset == 1) return ActivityWord("明天（$date）", "míngtiān ($datePy)", "tomorrow, $dateEn")
        return ActivityWord("${ZH_WEEKDAYS[d.weekday]}（$date）", "${PY_WEEKDAYS[d.weekday]} ($datePy)", dateEn)
    }

    /** `dayShort`: "周六 12/6". */
    fun dayShort(d: BookingDay): String = "${SHORT_WEEKDAYS[d.weekday]} ${d.month}/${d.day}"

    data class Slot(val h: Int, val m: Int)

    private val SLOT = Regex("^([01][0-9]|2[0-3]):([0-5][0-9])$")

    /** `parseSlot`: hour and minute of "HH:MM" (null when it isn't one). */
    fun parseSlot(t: String): Slot? {
        val m = SLOT.find(t) ?: return null
        return Slot(m.groupValues[1].toInt(), m.groupValues[2].toInt())
    }

    private fun periodOf(h: Int): ActivityWord = when {
        h < 5 -> ActivityWord("凌晨", "língchén")
        h < 9 -> ActivityWord("早上", "zǎoshang")
        h < 12 -> ActivityWord("上午", "shàngwǔ")
        h == 12 -> ActivityWord("中午", "zhōngwǔ")
        h < 18 -> ActivityWord("下午", "xiàwǔ")
        else -> ActivityWord("晚上", "wǎnshang")
    }

    /** `timeWords`: "晚上七点半" (wǎnshang qī diǎn bàn, 7:30 pm); [period] false leaves out 晚上. */
    fun timeWords(t: String, period: Boolean = true): ActivityWord {
        val p = parseSlot(t) ?: return ActivityWord(t, t, t)
        val h12 = if (p.h % 12 == 0) 12 else p.h % 12
        val hour = if (h12 == 2) ActivityWord("两", "liǎng") else numberWords(h12)
        val per = periodOf(p.h)
        val minsH = when (p.m) { 0 -> ""; 30 -> "半"; else -> "${numberWords(p.m).hanzi}分" }
        val minsP = when (p.m) { 0 -> ""; 30 -> " bàn"; else -> " ${numberWords(p.m).pinyin} fēn" }
        val en = "$h12${if (p.m == 0) "" else ":${p.m.toString().padStart(2, '0')}"} ${if (p.h < 12) "am" else "pm"}"
        return ActivityWord(
            "${if (period) per.hanzi else ""}${hour.hanzi}点$minsH",
            "${if (period) "${per.pinyin} " else ""}${hour.pinyin} diǎn$minsP",
            en,
        )
    }

    /** `phoneGroups`: "13805712946" → 138 / 0571 / 2946. */
    fun phoneGroups(digits: String): List<String> {
        if (digits.length <= 3) return if (digits.isNotEmpty()) listOf(digits) else emptyList()
        val out = arrayListOf(digits.substring(0, 3))
        var i = 3
        while (i < digits.length) {
            out += digits.substring(i, Math.min(digits.length, i + 4))
            i += 4
        }
        return out
    }

    /** `phoneWords`: digits in groups, 1 read as 幺 (yāo). */
    fun phoneWords(digits: String): ActivityWord {
        val groups = phoneGroups(digits)
        val py = groups.joinToString(", ") { g -> g.map { c -> if (c == '1') "yāo" else PY_DIGITS.getOrNull(c - '0') ?: c.toString() }.joinToString(" ") }
        return ActivityWord(groups.joinToString(" "), py, groups.joinToString(" "))
    }

    /** `fillSay`: a card template with `{x}` filled in (no template = the value itself). */
    fun fillSay(t: ActivityWord?, x: ActivityWord): ActivityWord {
        if (t == null) return x
        return ActivityWord(t.hanzi.replace("{x}", x.hanzi), t.pinyin.replace("{x}", x.pinyin), t.english.replace("{x}", x.english))
    }

    private fun joinLine(a: ActivityWord, b: ActivityWord) = ActivityWord("${a.hanzi}，${b.hanzi}", "${a.pinyin}, ${b.pinyin}", "${a.english}, ${b.english}")

    /** `nightsWords`: 一晚 yì wǎn, 两晚 liǎng wǎn. */
    fun nightsWords(n: Int): ActivityWord {
        val c = countWords(n, 3)
        return ActivityWord("${c.hanzi}晚", "${c.pinyin} wǎn", "${c.english} night${if (n == 1) "" else "s"}")
    }

    // ------------------------------------------------------------------ the deal

    /** A seeded uint32 stream: FNV-1a of [key], then xorshift32 (the engine's shuffle). */
    private class Stream(key: String) {
        private var x: Int = CallActivities.hash32(key).toInt().let { if (it == 0) 1 else it }

        fun next(): Long {
            x = x xor (x shl 13)
            x = x xor (x ushr 17)
            x = x xor (x shl 5)
            return x.toLong() and 0xFFFFFFFFL
        }

        fun int(n: Int): Int = if (n > 0) (next() % n).toInt() else 0
    }

    fun field(spec: ActivitySpec, id: String): BookingField? = spec.fields.orEmpty().firstOrNull { it.id == id }
    private fun optionOf(f: BookingField, id: String): BookingOption? = f.options.orEmpty().firstOrNull { it.id == id }
    private fun dayFieldOf(spec: ActivitySpec) = spec.fields.orEmpty().firstOrNull { it.type == "day" }
    private fun checkoutFieldOf(spec: ActivitySpec) = spec.fields.orEmpty().firstOrNull { it.type == "checkout" }
    private fun timeGridOf(spec: ActivitySpec) = spec.fields.orEmpty().firstOrNull { it.type == "time" && it.grid == true }

    /** `bookingDeal`: the details of call [round] (session [sessionId], deal [deal]). Deterministic. */
    fun deal(spec: ActivitySpec, sessionId: String, round: Int, deal: Int = 0): BookingDeal {
        val call = spec.calls.orEmpty().getOrNull(round)
        val rnd = Stream("$sessionId:$round:$deal:booking")
        fun between(r: List<Int>?, lo: Int, hi: Int): Int {
            val a = r?.getOrNull(0) ?: lo
            val b = r?.getOrNull(1) ?: hi
            return if (b <= a) a else a + rnd.int(b - a + 1)
        }
        val window = Math.max(1, Math.min(31, spec.window ?: 0))
        val month = 1 + rnd.int(12)
        val dom = 1 + rnd.int(28)
        val days = calendar(month, dom, window)
        if (call == null) return BookingDeal(days = days)

        val flex = call.flex.orEmpty().toSet()
        val full = call.full.orEmpty().toSet()
        val wants = ArrayList<BookingWant>()
        val card = ArrayList<BookingCardLine>()
        var surname = ""
        var phone = ""
        var dayOffset = -1
        var checkoutOffset = -1
        fun clampDay(v: Int) = Math.max(0, Math.min(window - 1, v))
        fun line(id: String, w: ActivityWord) = BookingCardLine(id, w.hanzi, w.pinyin, w.english)

        for (id in call.ask) {
            val f = field(spec, id) ?: continue
            when (f.type) {
                "day" -> {
                    dayOffset = clampDay(between(call.days, 1, window - 1))
                    wants += BookingWant(id, "$dayOffset", listOf("$dayOffset"))
                    card += line(id, fillSay(f.say, dayWords(days[dayOffset])))
                }
                "checkout" -> {
                    val nights = Math.max(1, between(call.nights, 1, 3))
                    val from = if (dayOffset < 0) 0 else dayOffset
                    checkoutOffset = clampDay(from + nights)
                    wants += BookingWant(id, "$checkoutOffset", listOf("$checkoutOffset"))
                    card += line(id, if (call.checkoutDate == true) fillSay(f.say, dayWords(days[checkoutOffset])) else fillSay(f.altSay, nightsWords(checkoutOffset - from)))
                }
                "time" -> {
                    val slots = f.slots.orEmpty()
                    val pool = (call.times ?: slots).filter { it in slots }
                    val pref = if (pool.isNotEmpty()) pool[rnd.int(pool.size)] else ""
                    val ok = arrayListOf(pref)
                    var l = fillSay(f.say, timeWords(pref))
                    if (id in flex && slots.size > 1) {
                        val i = slots.indexOf(pref)
                        val alt = if (i + 1 < slots.size) slots[i + 1] else slots[i - 1]
                        ok += alt
                        val pa = parseSlot(alt)
                        val pp = parseSlot(pref)
                        val samePeriod = pa != null && pp != null && periodOf(pa.h).hanzi == periodOf(pp.h).hanzi
                        l = joinLine(l, fillSay(f.flexSay, timeWords(alt, !samePeriod)))
                    }
                    wants += BookingWant(id, pref, ok)
                    card += line(id, l)
                }
                "count" -> {
                    val n = between(call.count, f.min ?: 1, f.max ?: 10)
                    wants += BookingWant(id, "$n", listOf("$n"))
                    card += line(id, fillSay(f.say, countWords(n)))
                }
                "surname" -> {
                    val pool = if (call.spell == true) SURNAMES else SURNAMES.filter { it.easy }
                    val s = pool[rnd.int(pool.size)]
                    surname = s.hanzi
                    wants += BookingWant(id, s.hanzi, listOf(s.hanzi))
                    // The English names the character too (TS: a name can't be worked out from English).
                    val x = if (call.spell == true) ActivityWord("${s.hanzi}，${s.spell.hanzi}", "${s.pinyin}, ${s.spell.pinyin}", "${s.english} (${s.hanzi}) — ${s.spell.english}")
                    else ActivityWord(s.hanzi, s.pinyin, "${s.english} (${s.hanzi})")
                    card += line(id, fillSay(f.say, x))
                }
                "phone" -> {
                    val sb = StringBuilder("1").append(listOf("3", "5", "8")[rnd.int(3)])
                    for (i in 0 until 9) sb.append(rnd.int(10))
                    phone = sb.toString()
                    wants += BookingWant(id, phone, listOf(phone))
                    card += line(id, fillSay(f.say, phoneWords(phone)))
                }
                "choice" -> {
                    val all = f.options.orEmpty().map { it.id }
                    val pool = (call.pick?.get(id) ?: all).filter { it in all }
                    val pref = if (pool.isNotEmpty()) pool[rnd.int(pool.size)] else ""
                    val ok = arrayListOf(pref)
                    val o = optionOf(f, pref)
                    var l = o?.say ?: ActivityWord(pref, "", "")
                    if (id in flex) {
                        val rest = pool.filter { it != pref }
                        val others = if (rest.isNotEmpty()) rest else all.filter { it != pref }
                        if (others.isNotEmpty()) {
                            val alt = others[rnd.int(others.size)]
                            ok += alt
                            optionOf(f, alt)?.let { ao -> l = joinLine(l, fillSay(f.flexSay, ao.word)) }
                        }
                    }
                    wants += BookingWant(id, pref, ok)
                    card += line(id, l)
                }
                "multi" -> {
                    val all = f.options.orEmpty().map { it.id }
                    val rest = (call.pick?.get(id) ?: all).filter { it in all }.toMutableList()
                    val k = Math.min(rest.size, Math.max(0, between(call.multi?.get(id), 1, 1)))
                    val chosen = ArrayList<String>()
                    for (i in 0 until k) chosen += rest.removeAt(rnd.int(rest.size))
                    val want = all.filter { it in chosen }.joinToString(",")
                    wants += BookingWant(id, want, listOf(want))
                    for (c in all.filter { it in chosen }) optionOf(f, c)?.let { card += line(id, it.say) }
                }
            }
        }

        val fullCells = ArrayList<String>()
        val grid = timeGridOf(spec)
        val tw = grid?.let { g -> wants.firstOrNull { it.field == g.id } }
        if (grid != null) {
            for (d in days) {
                for (t in grid.slots.orEmpty()) {
                    val busy = rnd.int(100) < 22
                    if (tw != null && d.offset == dayOffset) {
                        if (t == tw.ok[0]) {
                            if (grid.id in full && tw.ok.size > 1) fullCells += "${d.offset}@$t"
                            continue
                        }
                        if (t in tw.ok) continue
                    }
                    if (busy) fullCells += "${d.offset}@$t"
                }
            }
        }
        val stay = ArrayList<Int>()
        if (dayOffset >= 0) {
            if (checkoutOffset > dayOffset) for (n in dayOffset until checkoutOffset) stay += n
            else stay += dayOffset
        }
        val taken = ArrayList<String>()
        for (f in spec.fields.orEmpty()) {
            if (f.type != "choice" || f.stock != true) continue
            val w = wants.firstOrNull { it.field == f.id }
            val takeFirst = w != null && f.id in full && w.ok.size > 1 && stay.isNotEmpty()
            val night = if (takeFirst) stay[rnd.int(stay.size)] else -1
            for (d in days) {
                for (o in f.options.orEmpty()) {
                    val busy = rnd.int(100) < 15
                    if (w != null && d.offset in stay && o.id in w.ok) {
                        if (takeFirst && o.id == w.ok[0] && d.offset == night) taken += "${f.id}:${o.id}@${d.offset}"
                        continue
                    }
                    if (busy) taken += "${f.id}:${o.id}@${d.offset}"
                }
            }
        }
        return BookingDeal(days, wants, surname, phone, card, fullCells, taken)
    }

    /** `bookingDealOf`: the deal a session's current round plays. */
    fun dealOf(s: ActivitySession): BookingDeal? =
        if (s.spec.kind != ActivityKinds.BOOKING) null else deal(s.spec, s.sessionId, s.round, s.data.deal ?: 0)

    // ------------------------------------------------------------------ the form

    private val DIGITS_1_2 = Regex("^[0-9]{1,2}$")

    /** `bookingSetValue`: the canonical form value for [raw] in [f], "" to clear, or null when it can't take it. */
    fun setValue(spec: ActivitySpec, f: BookingField, raw: String?): String? {
        if (raw == null) return null
        if (raw == "") return ""
        return when (f.type) {
            "day", "checkout" -> {
                if (!DIGITS_1_2.matches(raw)) null
                else raw.toInt().let { n -> if (n < (spec.window ?: 0)) "$n" else null }
            }
            "time" -> if (raw in f.slots.orEmpty()) raw else null
            "count" -> {
                if (!DIGITS_1_2.matches(raw)) null
                else raw.toInt().let { n -> if (n >= (f.min ?: 1) && n <= (f.max ?: 99)) "$n" else null }
            }
            "surname", "phone" -> raw.take(MAX_TEXT)
            "choice" -> if (optionOf(f, raw) != null) raw else null
            "multi" -> {
                val ids = raw.split(",")
                if (ids.any { optionOf(f, it) == null }) null
                else f.options.orEmpty().map { it.id }.filter { it in ids }.joinToString(",")
            }
            else -> null
        }
    }

    /** `bookingFormFields`: the fields the staff's form shows in [round]. */
    fun formFields(spec: ActivitySpec, round: Int): List<BookingField> {
        val out = ArrayList<BookingField>()
        for (id in spec.calls.orEmpty().getOrNull(round)?.ask.orEmpty()) {
            val f = field(spec, id) ?: continue
            if (f !in out) out += f
        }
        return out
    }

    // ------------------------------------------------------------------ the check

    private const val SPACES = " \t\n\r 　"
    private fun dropSpaces(v: String) = v.filter { it !in SPACES }

    /** `normSurname`: no spaces, a trailing 先生 / 女士 / 小姐 dropped. */
    fun normSurname(v: String): String {
        val s = dropSpaces(v)
        for (t in listOf("先生", "女士", "小姐")) if (s.length > t.length && s.endsWith(t)) return s.substring(0, s.length - t.length)
        return s
    }

    /** `normPhone`: only the digits. */
    fun normPhone(v: String): String = v.filter { it in '0'..'9' }

    /** `bookingValueText`: how a form value reads ("周六 12/6", "靠窗", "吃素、花生过敏"; "—" when empty). */
    fun valueText(f: BookingField, value: String, days: List<BookingDay>): String {
        if (value == "") return "—"
        return when (f.type) {
            "day", "checkout" -> (if (DIGITS_1_2.matches(value)) days.getOrNull(value.toInt()) else null)?.let(::dayShort) ?: value
            "phone" -> normPhone(value).let { d -> if (d.isNotEmpty()) phoneGroups(d).joinToString(" ") else value }
            "surname" -> dropSpaces(value).ifEmpty { "—" }
            "choice" -> optionOf(f, value)?.hanzi ?: value
            "multi" -> value.split(",").joinToString("、") { id -> optionOf(f, id)?.hanzi ?: id }
            else -> value
        }
    }

    /** `bookingChecks`: the staff's form scored against the caller's card, per asked field. */
    fun checks(spec: ActivitySpec, deal: BookingDeal, form: Map<String, String>?): List<BookingFieldCheck> {
        val fm = form.orEmpty()
        fun get(id: String) = fm[id] ?: ""
        fun want(id: String) = deal.wants.firstOrNull { it.field == id }
        fun dayOf(f: BookingField?): Int {
            if (f == null) return -1
            val v = get(f.id).ifEmpty { want(f.id)?.want ?: "" }
            // Only a day of the calendar counts (a canonical value); anything else is no day.
            return if (DIGITS_1_2.matches(v) && v.toInt() < deal.days.size) v.toInt() else -1
        }
        val from = dayOf(dayFieldOf(spec))
        val to = dayOf(checkoutFieldOf(spec))
        val stay = ArrayList<Int>()
        if (from >= 0) {
            if (to > from) for (n in from until to) stay += n
            else stay += from
        }
        return deal.wants.mapNotNull { w ->
            val f = field(spec, w.field) ?: return@mapNotNull null
            val value = get(f.id)
            val asked = if (f.type in listOf("surname", "phone", "multi", "day", "checkout", "count")) valueText(f, w.want, deal.days)
            else w.ok.joinToString(" / ") { valueText(f, it, deal.days) }
            val booked = valueText(f, value, deal.days)
            val verdict = when {
                value == "" || (f.type == "surname" && normSurname(value) == "") || (f.type == "phone" && normPhone(value) == "") -> MISSING
                f.type == "surname" -> if (normSurname(value) == w.want) RIGHT else WRONG
                f.type == "phone" -> if (normPhone(value) == w.want) RIGHT else WRONG
                value !in w.ok -> WRONG
                f.type == "time" && f.grid == true && from >= 0 && "$from@$value" in deal.full -> FULL
                f.type == "choice" && f.stock == true && stay.any { "${f.id}:$value@$it" in deal.soldOut } -> FULL
                else -> RIGHT
            }
            BookingFieldCheck(f.id, verdict, asked, booked)
        }
    }

    /**
     * `bookingValueFull`: the console's warning while the staff fills in the form — is this field's value
     * already full on the FORM's day (a 满 time cell, a seat / room taken on the day / a night of the stay)?
     * Reads only the form, never the caller's card.
     */
    fun valueFull(spec: ActivitySpec, deal: BookingDeal, form: Map<String, String>?, fieldId: String): Boolean {
        val fm = form.orEmpty()
        fun get(id: String) = fm[id] ?: ""
        val f = field(spec, fieldId) ?: return false
        val value = get(f.id)
        if (value == "") return false
        fun dayOf(d: BookingField?): Int {
            val v = if (d == null) "" else get(d.id)
            return if (DIGITS_1_2.matches(v) && v.toInt() < deal.days.size) v.toInt() else -1
        }
        val from = dayOf(dayFieldOf(spec))
        if (from < 0) return false
        if (f.type == "time" && f.grid == true) return "$from@$value" in deal.full
        if (f.type == "choice" && f.stock == true) {
            val to = dayOf(checkoutFieldOf(spec))
            val stay = if (to > from) (from until to).toList() else listOf(from)
            return stay.any { "${f.id}:$value@$it" in deal.soldOut }
        }
        return false
    }

    /** `bookingDetail`: one line per field for the result. */
    fun detail(spec: ActivitySpec, checks: List<BookingFieldCheck>): List<String> = checks.map { c ->
        val label = field(spec, c.field)?.label?.hanzi ?: c.field
        when (c.verdict) {
            RIGHT -> "$label ✓ ${c.booked}"
            MISSING -> "$label ✗ not filled in — asked ${c.asked}"
            FULL -> "$label ✗ ${c.booked} was already full — asked ${c.asked}"
            else -> "$label ✗ booked ${c.booked} — asked ${c.asked}"
        }
    }

    data class Tally(val right: Int, val total: Int)

    /** `bookingTally`: fields right / checked over the confirmed calls. */
    fun tally(results: List<ActivityRoundResult>): Tally {
        var right = 0
        var total = 0
        for (r in results) {
            if (r.skipped == true || r.itemsTotal == null) continue
            right += r.itemsRight ?: 0
            total += r.itemsTotal
        }
        return Tally(right, total)
    }

    /** `bookingSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): BookingSummary {
        val t = tally(results)
        val missed = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true) continue
            for (l in r.detail.orEmpty()) {
                val i = l.indexOf(" ✗")
                if (i > 0 && l.substring(0, i) !in missed) missed += l.substring(0, i)
            }
        }
        return BookingSummary(spec.venue ?: "", results.count { it.skipped != true && it.itemsTotal != null }, t.right, t.total, missed)
    }

    data class Filled(val filled: Int, val total: Int)

    /** `bookingFilled`: asked fields with a value / asked fields. */
    fun filled(spec: ActivitySpec, round: Int, form: Map<String, String>?): Filled {
        val fields = formFields(spec, round)
        val fm = form.orEmpty()
        return Filled(fields.count { (fm[it.id] ?: "") != "" }, fields.size)
    }

    /** `stepBooking`: `booking_set` (the staff, while playing) and `reveal` (Confirm). */
    fun step(s: ActivitySession, action: ActivityAction): ActivitySession? {
        val spec = s.spec
        val d = s.data
        val form = d.form.orEmpty()
        return when (action) {
            is ActivityAction.BookingSet -> {
                if (s.phase != ActivityPhases.PLAY || action.field.length > MAX_ID) return null
                if (action.field !in spec.calls.orEmpty().getOrNull(s.round)?.ask.orEmpty()) return null
                val f = field(spec, action.field) ?: return null
                val v = setValue(spec, f, action.value) ?: return null
                val has = f.id in form
                if (if (v == "") !has else has && form[f.id] == v) return null
                val next = LinkedHashMap<String, String>()
                for ((k, x) in form) if (k != f.id) next[k] = x
                if (v != "") next[f.id] = v
                s.copy(data = d.copy(form = next))
            }
            ActivityAction.Reveal -> {
                if (s.phase != ActivityPhases.PLAY) return null
                val dl = deal(spec, s.sessionId, s.round, d.deal ?: 0)
                val cs = checks(spec, dl, form)
                val right = cs.count { it.verdict == RIGHT }
                val result = ActivityRoundResult(
                    round = s.round, correct = right == cs.size, answer = "$right/${cs.size}", detail = detail(spec, cs),
                    by = s.roles.b, itemsRight = right, itemsTotal = cs.size,
                )
                s.copy(
                    phase = ActivityPhases.REVEAL,
                    data = d.copy(wrong = cs.filter { it.verdict != RIGHT }.map { it.field }),
                    results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round },
                )
            }
            else -> null
        }
    }

    // ------------------------------------------------------------------ validation

    private val TYPES = listOf("day", "checkout", "time", "count", "surname", "phone", "choice", "multi")

    /** `validateBookingSpec`: problems with a booking spec (empty = fine). */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        val W = spec.window ?: 0
        if (W < 2 || W > 31) p += "window must be 2–31 days"
        if (spec.business?.hanzi.isNullOrEmpty()) p += "needs a business name"
        if (spec.venue.isNullOrEmpty()) p += "needs a venue"
        val fields = spec.fields.orEmpty()
        val ids = HashSet<String>()
        for (f in fields) {
            if (f.id.isEmpty() || f.id.length > MAX_ID || f.id in ids) p += "field id \"${f.id}\" is empty, too long or repeated"
            ids += f.id
            if (f.type !in TYPES) p += "field ${f.id}: unknown type ${f.type}"
            if (f.label.hanzi.isEmpty()) p += "field ${f.id}: needs a label"
            if (f.type == "choice" || f.type == "multi") {
                val opts = f.options.orEmpty()
                if (opts.isEmpty()) p += "field ${f.id}: needs options"
                val oids = HashSet<String>()
                for (o in opts) {
                    if (o.id.isEmpty() || o.id.contains(',') || o.id in oids) p += "field ${f.id}: option id \"${o.id}\" is empty, has a comma or is repeated"
                    oids += o.id
                    if (o.say.hanzi.isEmpty()) p += "field ${f.id}: option ${o.id} needs a card line"
                }
            }
            if (f.type == "time") {
                val slots = f.slots.orEmpty()
                if (slots.isEmpty()) p += "field ${f.id}: needs slots"
                if (slots.any { parseSlot(it) == null } || slots.toSet().size != slots.size) p += "field ${f.id}: slots must be different HH:MM times"
            }
            if (f.type == "count") {
                val lo = f.min ?: 1
                val hi = f.max ?: 99
                if (!(lo >= 1 && lo <= hi && hi <= 99)) p += "field ${f.id}: min / max out of order"
            }
            if (f.stock == true && f.type != "choice") p += "field ${f.id}: only a choice can have stock"
            if (f.grid == true && f.type != "time") p += "field ${f.id}: only a time can have a grid"
        }
        if (fields.count { it.type == "day" } > 1) p += "one day field at most"
        if (fields.count { it.type == "checkout" } > 1) p += "one checkout field at most"
        if (fields.count { it.type == "time" && it.grid == true } > 1) p += "one time grid at most"
        val calls = spec.calls.orEmpty()
        if (calls.isEmpty()) p += "booking needs calls"
        calls.forEachIndexed { ci, c ->
            val where = "call ${ci + 1}"
            if (c.title.isEmpty() || c.titleZh.isEmpty()) p += "$where: needs a title"
            if (c.ask.isEmpty()) p += "$where: asks for nothing"
            if (c.ask.toSet().size != c.ask.size) p += "$where: a field twice"
            var sawDay = false
            for (id in c.ask) {
                val f = field(spec, id)
                if (f == null) {
                    p += "$where: no field $id"
                    continue
                }
                if (f.type == "day") sawDay = true
                if (f.type == "checkout" && !sawDay) p += "$where: checkout before the day"
                if (f.type == "checkout" && (if (c.checkoutDate == true) f.say == null else f.altSay == null)) p += "$where: checkout needs its card line"
            }
            for (id in c.flex.orEmpty()) {
                val f = field(spec, id)
                if (id !in c.ask || f == null || (f.type != "time" && f.type != "choice")) p += "$where: only an asked time or choice can be flexible ($id)"
                else if (f.flexSay == null) p += "$where: $id needs a flex line"
            }
            for (id in c.full.orEmpty()) {
                val f = field(spec, id)
                if (id !in c.flex.orEmpty()) p += "$where: $id can only be full when it is flexible"
                else if (f != null && f.type == "time" && f.grid != true) p += "$where: $id is full but has no grid"
                else if (f != null && f.type == "choice" && f.stock != true) p += "$where: $id is full but has no stock"
                if (f != null && f.type == "choice" && (c.pick?.get(id)?.size ?: f.options.orEmpty().size) < 2 && f.options.orEmpty().size < 2) p += "$where: $id needs a second option"
            }
            val d0 = c.days?.getOrNull(0) ?: 1
            val d1 = c.days?.getOrNull(1) ?: (W - 1)
            if (!(d0 >= 0 && d0 <= d1 && d1 < W)) p += "$where: days out of the calendar"
            if (c.ask.any { field(spec, it)?.type == "checkout" }) {
                val n0 = c.nights?.getOrNull(0) ?: 1
                val n1 = c.nights?.getOrNull(1) ?: 3
                if (!(n0 >= 1 && n0 <= n1 && d1 + n1 < W)) p += "$where: the stay runs past the calendar"
            }
            for (id in c.ask) {
                val f = field(spec, id) ?: continue
                val cnt = c.count
                if (f.type == "count" && cnt != null && !(cnt[0] >= (f.min ?: 1) && cnt[0] <= cnt[1] && cnt[1] <= (f.max ?: 99))) p += "$where: count out of range"
                if (f.type == "time" && c.times.orEmpty().any { it !in f.slots.orEmpty() }) p += "$where: a time that is not a slot"
                if ((f.type == "choice" || f.type == "multi") && c.pick?.get(id).orEmpty().any { optionOf(f, it) == null }) p += "$where: $id picks an unknown option"
                if (f.type == "multi") {
                    val pool = c.pick?.get(id) ?: f.options.orEmpty().map { it.id }
                    val k0 = c.multi?.get(id)?.getOrNull(0) ?: 1
                    val k1 = c.multi?.get(id)?.getOrNull(1) ?: 1
                    if (!(k0 >= 1 && k0 <= k1 && k1 <= pool.size)) p += "$where: $id asks for more options than it has"
                }
            }
        }
        if (spec.staffPhrases.orEmpty().isEmpty() || spec.callerPhrases.orEmpty().isEmpty()) p += "needs phrases for both sides"
        return p
    }
}
