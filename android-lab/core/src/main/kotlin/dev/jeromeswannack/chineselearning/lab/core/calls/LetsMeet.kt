package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.ToneChange
import dev.jeromeswannack.chineselearning.lab.core.dates.CalendarDate
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesCalendar
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/meet.ts (+ the types of 📍 Let's meet, 约个时间见面): the inviter (a) has a plan card
 * (what, which day, what time, where, the exact spot, at the top level something to bring); the friend (b) has a diary
 * whose busy slots can clash with the first suggestion, the places they know with their meeting spots, and the form
 * (`booking_set`, the action Book by phone uses); ✓ Confirm (`reveal`) checks it field by field. Dealt from (session id,
 * round, deal) with Book by phone's seeded stream; days from the Dates calendar; every line joined by word
 * ([LessonAnswerCheck.wordsPinyinRaw]) with the 一 / 不 tone changes ([ToneChange.applyYiBuToneChanges]). Parity-tested
 * against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest); the spec is generated into NewGames.kt.
 */

/** `MeetSpot`. */
@Serializable
data class MeetSpot(val id: String = "", val hanzi: String = "", val pinyin: String = "", val english: String = "") {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `MeetPlace`. */
@Serializable
data class MeetPlace(
    val id: String = "",
    val emoji: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val spots: List<MeetSpot> = emptyList(),
) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `MeetPlan`: something to do together ([period] morning | afternoon | evening). */
@Serializable
data class MeetPlan(
    val id: String = "",
    val emoji: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val places: List<String> = emptyList(),
    val times: List<String> = emptyList(),
    val period: String = "afternoon",
) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `MeetThing`: something to bring, and why ([plans] null = any plan). */
@Serializable
data class MeetThing(
    val id: String = "",
    val emoji: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val why: ActivityWord = ActivityWord(),
    val plans: List<String>? = null,
) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `MeetLevel`: [days] week | relative; [bring] never | sometimes | always; [patterns] the card patterns dealt from. */
@Serializable
data class MeetLevel(
    val title: ActivityWord = ActivityWord(),
    val days: String = "week",
    val spot: Boolean = false,
    val bring: String = "never",
    val clash: Boolean = false,
    val patterns: List<String> = emptyList(),
)

/** `ActivitySummary.meet`. */
@Serializable
data class MeetSummary(
    val rounds: Int = 0,
    @kotlinx.serialization.SerialName("fields_right") val fieldsRight: Int = 0,
    @kotlinx.serialization.SerialName("fields_total") val fieldsTotal: Int = 0,
    val clashes: Int = 0,
    @kotlinx.serialization.SerialName("clashes_solved") val clashesSolved: Int = 0,
    val missed: List<String> = emptyList(),
)

/** `MeetDay`: one day of the diary ([weekday] 1 = Monday … 7 = Sunday; [week] 0 = this week, 1 = next). */
@Serializable
data class MeetDay(val offset: Int = 0, val month: Int = 0, val day: Int = 0, val weekday: Int = 1, val week: Int = 0)

/** `MeetBusy`: a busy slot [from, to) on [day], busy with `spec.busy[what]`. */
@Serializable
data class MeetBusy(val day: Int = 0, val from: String = "", val to: String = "", val what: Int = 0)

/** `MeetCombo`: a day the card accepts and its times (the first choice first). */
@Serializable
data class MeetCombo(val day: Int = 0, val times: List<String> = emptyList())

/** `MeetCardLine`: one line of the inviter's card ([field] plan | day | time | place | spot | bring). */
@Serializable
data class MeetCardLine(val field: String = "", val hanzi: String = "", val pinyin: String = "", val english: String = "") {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `MeetDeal`. */
@Serializable
data class MeetDeal(
    val days: List<MeetDay> = emptyList(),
    val mode: String = "week",
    val pattern: String = "plain",
    val plan: String = "",
    val place: String = "",
    val spot: String = "",
    val thing: String = "",
    val combos: List<MeetCombo> = emptyList(),
    val busy: List<MeetBusy> = emptyList(),
    val places: List<String> = emptyList(),
    val fields: List<String> = emptyList(),
    val card: List<MeetCardLine> = emptyList(),
    val clash: Boolean = false,
)

/** `MeetFieldCheck`: [verdict] right | missing | wrong | busy. */
@Serializable
data class MeetFieldCheck(val field: String = "", val verdict: String = "", val asked: String = "", val agreed: String = "")

/** Port of meet.ts. Pure. */
object LetsMeet {
    const val RIGHT = "right"
    const val MISSING = "missing"
    const val WRONG = "wrong"
    const val BUSY = "busy"

    /** `MEET_FIELDS`. */
    val FIELDS = listOf("day", "time", "place", "spot", "bring")

    private fun w(h: String, p: String, e: String) = ActivityWord(h, p, e)

    /** `MEET_FIELD_LABEL`. */
    val FIELD_LABEL: Map<String, ActivityWord> = linkedMapOf(
        "day" to w("日期", "rìqī", "Day"),
        "time" to w("时间", "shíjiān", "Time"),
        "place" to w("地方", "dìfang", "Place"),
        "spot" to w("在哪儿见", "zài nǎr jiàn", "Meeting spot"),
        "bring" to w("带什么", "dài shénme", "Bring"),
    )

    const val FIRST_HOUR = 8
    const val LAST_HOUR = 21
    val MINUTES = listOf(0, 15, 30, 45)
    const val DAY_START = "08:00"
    const val DAY_END = "22:00"

    /** `MEET_REASON`. */
    val REASON: Map<String, String> = linkedMapOf(MISSING to "not filled in", WRONG to "not what they asked for", BUSY to "you were busy then")

    data class Period(val from: String, val to: String, val starts: List<String>, val len: Int, val word: ActivityWord)

    /** `MEET_PERIODS`. */
    val PERIODS: Map<String, Period> = linkedMapOf(
        "morning" to Period("09:00", "12:00", listOf("09:00", "10:00"), 90, w("上午", "shàngwǔ", "in the morning")),
        "afternoon" to Period("13:00", "18:00", listOf("13:00", "14:00", "15:00"), 120, w("下午", "xiàwǔ", "in the afternoon")),
        "evening" to Period("18:00", "21:00", listOf("18:00", "19:00"), 90, w("晚上", "wǎnshang", "in the evening")),
    )

    /** `MEET_NOISE_BLOCKS`. */
    val NOISE_BLOCKS: List<Pair<String, String>> = listOf(
        "08:00" to "09:30", "09:00" to "11:00", "10:00" to "12:00", "12:00" to "13:30", "13:00" to "15:00",
        "14:00" to "17:00", "15:30" to "17:30", "18:00" to "20:00", "19:00" to "21:00", "20:00" to "22:00",
    )
    private const val NOISE_PCT = 35

    // ------------------------------------------------------------------ times and lines in words

    /** `meetMinutes`: "HH:MM" → minutes (-1 when it isn't one). */
    fun minutes(t: String): Int = BookByPhone.parseSlot(t)?.let { it.h * 60 + it.m } ?: -1

    /** `meetClock`: minutes → "HH:MM" (clamped to the day). */
    fun clock(n: Int): String {
        val v = Math.max(0, Math.min(23 * 60 + 59, n))
        return "${(v / 60).toString().padStart(2, '0')}:${(v % 60).toString().padStart(2, '0')}"
    }

    /** A line piece (`MeetPiece`): a word / phrase, or punctuation. */
    sealed class Piece {
        data class Word(val w: ActivityWord) : Piece()
        data class Punct(val text: String) : Piece()
    }

    private fun pw(h: String, p: String) = Piece.Word(ActivityWord(h, p, ""))
    private fun p(w: ActivityWord) = Piece.Word(w)

    private val SENTENCE_END = Regex("[。！？]$")

    /** `meetLine`: hanzi joined, pinyin joined by word, 一 / 不 tone changes over the line, a sentence capitalised. */
    fun line(pieces: List<Piece>, english: String): ActivityWord {
        val hanzi = StringBuilder()
        val tokens = ArrayList<Pair<String, String?>>()
        for (x in pieces) {
            when (x) {
                is Piece.Punct -> {
                    hanzi.append(x.text)
                    tokens += x.text to null
                }
                is Piece.Word -> {
                    hanzi.append(x.w.hanzi)
                    for (py in x.w.pinyin.split(" ")) if (py.isNotEmpty()) tokens += x.w.hanzi to py
                }
            }
        }
        val h = hanzi.toString()
        val toned = ToneChange.applyYiBuToneChanges(h, LessonAnswerCheck.wordsPinyinRaw(tokens))
        return ActivityWord(h, if (SENTENCE_END.containsMatchIn(h)) LessonAnswerCheck.sentenceCasePinyin(toned) else toned, english)
    }

    /** `meetTimeWords`: "下午三点半" / "晚上七点一刻"; [period] false leaves out the part of the day. */
    fun timeWords(t: String, period: Boolean = true): ActivityWord {
        val s = BookByPhone.parseSlot(t) ?: return ActivityWord(t, t, t)
        val h12 = if (s.h % 12 == 0) 12 else s.h % 12
        val hour = if (h12 == 2) ActivityWord("两", "liǎng") else BookByPhone.numberWords(h12)
        val per = BookByPhone.periodOf(s.h)
        val mins = when (s.m) {
            0 -> null
            15 -> pw("一刻", "yī kè")
            30 -> pw("半", "bàn")
            45 -> pw("三刻", "sān kè")
            else -> pw("${BookByPhone.numberWords(s.m).hanzi}分", "${BookByPhone.numberWords(s.m).pinyin} fēn")
        }
        val en = "$h12${if (s.m == 0) "" else ":${s.m.toString().padStart(2, '0')}"} ${if (s.h < 12) "am" else "pm"}"
        val pieces = ArrayList<Piece>()
        if (period) pieces += pw(per.hanzi, per.pinyin)
        pieces += pw("${hour.hanzi}点", "${hour.pinyin} diǎn")
        if (mins != null) pieces += mins
        return line(pieces, en)
    }

    private val WEEKDAY_ZH = listOf("一", "二", "三", "四", "五", "六", "天")
    private val WEEKDAY_PY = listOf("xīngqīyī", "xīngqī'èr", "xīngqīsān", "xīngqīsì", "xīngqīwǔ", "xīngqīliù", "xīngqītiān")
    private val WEEKDAY_EN = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    /** `MEET_SHORT_WEEKDAYS` (1 = 周一 … 7 = 周日). */
    val SHORT_WEEKDAYS = listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")

    /** `meetWeekdayWord`: 星期一 … 星期天. */
    fun weekdayWord(wd: Int): ActivityWord = ActivityWord("星期${WEEKDAY_ZH[wd - 1]}", WEEKDAY_PY[wd - 1], WEEKDAY_EN[wd - 1])

    fun place(spec: ActivitySpec, id: String): MeetPlace? = spec.places.orEmpty().firstOrNull { it.id == id }
    fun spot(spec: ActivitySpec, id: String): MeetSpot? {
        for (pl in spec.places.orEmpty()) for (s in pl.spots) if (s.id == id) return s
        return null
    }
    fun thing(spec: ActivitySpec, id: String): MeetThing? = spec.things.orEmpty().firstOrNull { it.id == id }
    /** `meetSpotPlace`. */
    fun spotPlace(spec: ActivitySpec, spotId: String): MeetPlace? = spec.places.orEmpty().firstOrNull { pl -> pl.spots.any { it.id == spotId } }

    /** `meetCalendar`. */
    fun calendar(today: CalendarDate, count: Int): List<MeetDay> {
        val wd0 = DatesCalendar.weekdayOf(today.year, today.month, today.day)
        return (0 until count).map { i ->
            val d = DatesCalendar.addDays(today, i)
            MeetDay(i, d.month, d.day, DatesCalendar.weekdayOf(d.year, d.month, d.day), if (i <= 7 - wd0) 0 else 1)
        }
    }

    /** `meetDayShort`: "周六 12/18" ("今天 12/13"). */
    fun dayShort(d: MeetDay): String = "${if (d.offset == 0) "今天" else SHORT_WEEKDAYS[d.weekday - 1]} ${d.month}/${d.day}"

    /** `meetDayWords`. */
    fun dayWords(d: MeetDay, mode: String): ActivityWord {
        val wd = weekdayWord(d.weekday)
        if (d.offset == 0) return w("今天", "jīntiān", "today")
        if (d.offset == 1) return w("明天", "míngtiān", "tomorrow")
        if (mode == "week") return wd
        if (d.offset == 2) return w("后天", "hòutiān", "the day after tomorrow")
        return if (d.week == 0) line(listOf(pw("这个", "zhège"), p(wd)), "this ${wd.english}") else line(listOf(pw("下个", "xià gè"), p(wd)), "next ${wd.english}")
    }

    /** `meetPeriodSlots`. */
    fun periodSlots(period: String): List<String> {
        val pr = PERIODS[period] ?: return emptyList()
        val out = ArrayList<String>()
        var m = minutes(pr.from)
        while (m < minutes(pr.to)) {
            out += clock(m)
            m += 15
        }
        return out
    }

    /** `meetBusyAt`. */
    fun busyAt(busy: List<MeetBusy>, day: Int, t: String): MeetBusy? = busy.firstOrNull { it.day == day && it.from <= t && t < it.to }

    private fun sayable(m: Int): Boolean = m >= FIRST_HOUR * 60 && m <= LAST_HOUR * 60 + 45 && (m / 60) % 12 != 1

    private data class Forced(val day: Int, val from: Int, val to: Int, val at: Int)
    private data class Free(val day: Int, val t: String)

    /** `meetDeal`: deterministic; the random calls in the same order as the TS. */
    fun deal(spec: ActivitySpec, sessionId: String, round: Int, deal: Int = 0): MeetDeal {
        val levels = spec.meetLevels.orEmpty()
        val level = levels.getOrNull(round)
        val rnd = BookByPhone.Stream("$sessionId:$round:$deal:meet")
        val month = 1 + rnd.int(12)
        val dom = 1 + rnd.int(28)
        val mode = level?.days ?: "week"
        var today = CalendarDate(BookByPhone.YEAR, month, dom)
        if (mode == "week") today = DatesCalendar.addDays(today, (8 - DatesCalendar.weekdayOf(today.year, today.month, today.day)) % 7)
        val wd0 = DatesCalendar.weekdayOf(today.year, today.month, today.day)
        val count = if (mode == "week") 7 else 7 - wd0 + 8
        val days = calendar(today, count)
        val empty = MeetDeal(days = days, mode = mode)
        val plans = spec.plans.orEmpty()
        if (level == null || plans.isEmpty() || level.patterns.isEmpty()) return empty

        val pattern = level.patterns[rnd.int(level.patterns.size)]
        val plan = plans[rnd.int(plans.size)]
        val pl = place(spec, plan.places.getOrNull(rnd.int(plan.places.size)) ?: "")
        if (pl == null || pl.spots.isEmpty() || plan.times.isEmpty()) return empty
        val sp = if (level.spot) pl.spots[rnd.int(pl.spots.size)] else null
        val bringOn = level.bring == "always" || (level.bring == "sometimes" && rnd.int(2) == 0)
        val pool = spec.things.orEmpty().filter { it.plans == null || plan.id in it.plans }
        val th = if (bringOn && pool.isNotEmpty()) pool[rnd.int(pool.size)] else null
        val t1 = plan.times[rnd.int(plan.times.size)]
        val d1 = 1 + rnd.int(count - 1)
        val m1 = minutes(t1)
        // A plan's part of the day; an unknown one (a broken spec) reads as the afternoon.
        val period = if (PERIODS[plan.period] != null) plan.period else "afternoon"

        var combos: List<MeetCombo>
        var forced: Forced? = null
        val free = ArrayList<Free>()
        when (pattern) {
            "two_times" -> {
                val near = plan.times.filter { Math.abs(minutes(it) - m1) >= 60 && Math.abs(minutes(it) - m1) <= 180 }
                val t2 = if (near.isNotEmpty()) near[rnd.int(near.size)] else clock(listOf(m1 + 60, m1 - 60, m1 + 120).firstOrNull(::sayable) ?: (m1 + 120))
                val times = listOf(t1, t2).sorted()
                combos = listOf(MeetCombo(d1, times))
                val clash = level.clash && rnd.int(2) == 0
                if (clash) {
                    val k = rnd.int(2)
                    forced = Forced(d1, minutes(times[k]) - 60, minutes(times[k]) + 60, minutes(times[k]))
                    free += Free(d1, times[1 - k])
                } else for (t in times) free += Free(d1, t)
            }
            "range" -> {
                val slots = periodSlots(period)
                combos = listOf(MeetCombo(d1, slots))
                val clash = level.clash && rnd.int(2) == 0
                if (clash) {
                    val pr = PERIODS[period]!!
                    val start = minutes(pr.starts[rnd.int(pr.starts.size)])
                    forced = Forced(d1, start, start + pr.len, start)
                    for (t in slots) if (minutes(t) < start || minutes(t) >= start + pr.len) free += Free(d1, t)
                } else for (t in slots) free += Free(d1, t)
            }
            "day_clash" -> {
                val others = (1 until count).filter { it != d1 }
                val d2 = others[rnd.int(others.size)]
                combos = listOf(MeetCombo(d1, listOf(t1)), MeetCombo(d2, listOf(t1)))
                forced = Forced(d1, m1 - 60, m1 + 60, m1)
                free += Free(d2, t1)
            }
            "time_clash" -> {
                val far = plan.times.filter { Math.abs(minutes(it) - m1) >= 120 }
                val t2 = if (far.isNotEmpty()) far[rnd.int(far.size)] else clock(listOf(m1 + 120, m1 - 120, m1 + 180, m1 - 180).firstOrNull(::sayable) ?: (m1 + 180))
                combos = listOf(MeetCombo(d1, listOf(t1)), MeetCombo(d1, listOf(t2)))
                forced = Forced(d1, m1 - 60, m1 + 60, m1)
                free += Free(d1, t2)
            }
            "weekend" -> {
                val sat = if (wd0 <= 5) 6 - wd0 else 13 - wd0
                combos = listOf(MeetCombo(sat, listOf(t1)), MeetCombo(sat + 1, listOf(t1)))
                val clash = level.clash && rnd.int(2) == 0
                if (clash) {
                    val k = rnd.int(2)
                    forced = Forced(sat + k, m1 - 60, m1 + 60, m1)
                    free += Free(sat + 1 - k, t1)
                } else for (c in combos) free += Free(c.day, t1)
            }
            else -> {
                combos = listOf(MeetCombo(d1, listOf(t1)))
                free += Free(d1, t1)
            }
        }

        val busy = ArrayList<MeetBusy>()
        val fc = forced
        if (fc != null) {
            var from = Math.max(minutes(DAY_START), fc.from)
            var to = Math.min(minutes(DAY_END), fc.to)
            for (f in free) {
                if (f.day != fc.day) continue
                val fm = minutes(f.t)
                if (fm < from || fm >= to) continue
                if (fm < fc.at) from = fm + 15 else to = fm
            }
            busy += MeetBusy(fc.day, clock(from), clock(to), rnd.int(spec.busy.orEmpty().size))
        }
        for (d in days) {
            for (k in 0 until 2) {
                val roll = rnd.int(100)
                val (from, to) = NOISE_BLOCKS[rnd.int(NOISE_BLOCKS.size)]
                val what = rnd.int(spec.busy.orEmpty().size)
                if (roll >= NOISE_PCT) continue
                if (busy.any { it.day == d.offset && it.from < to && from < it.to }) continue
                if (free.any { it.day == d.offset && from <= it.t && it.t < to }) continue
                busy += MeetBusy(d.offset, from, to, what)
            }
        }
        val sortedBusy = busy.sortedWith(compareBy<MeetBusy>({ it.day }, { it.from }))

        val rest = spec.places.orEmpty().filter { it.id != pl.id }.toMutableList()
        val chosen = arrayListOf(pl.id)
        var i = 0
        while (i < 3 && rest.isNotEmpty()) {
            chosen += rest.removeAt(rnd.int(rest.size)).id
            i++
        }
        val places = spec.places.orEmpty().filter { it.id in chosen }.map { it.id }

        val fields = arrayListOf("day", "time", "place")
        if (sp != null) fields += "spot"
        if (th != null) fields += "bring"

        val card = ArrayList<MeetCardLine>()
        fun addLine(field: String, pieces: List<Piece>, english: String) {
            val l = line(pieces, english)
            card += MeetCardLine(field, l.hanzi, l.pinyin, l.english)
        }
        addLine("plan", listOf(pw("一起", "yīqǐ"), p(plan.word)), "${plan.english} together")
        fun dayW(o: Int) = dayWords(days[o], mode)
        val notOk = pw("不行的话", "bù xíng de huà")
        val tooOk = pw("也可以", "yě kěyǐ")
        val comma = Piece.Punct("，")
        when (pattern) {
            "weekend" -> {
                val thisWeek = days[combos[0].day].week == 0
                val wk = if (thisWeek) w("这个周末", "zhège zhōumò", "") else w("下个周末", "xià gè zhōumò", "")
                addLine("day", listOf(p(wk), comma, p(weekdayWord(6)), pw("或者", "huòzhě"), p(weekdayWord(7)), pw("都行", "dōu xíng")), "${if (thisWeek) "this" else "next"} weekend — Saturday or Sunday")
            }
            "day_clash" -> {
                val a = dayW(combos[0].day)
                val b = dayW(combos[1].day)
                addLine("day", listOf(p(a)), if (mode == "week" && combos[0].day > 1) "on ${a.english}" else a.english)
                addLine("day", listOf(p(a), notOk, comma, p(b), tooOk), "if ${a.english} doesn’t work, ${b.english} is fine too")
            }
            else -> {
                val a = dayW(combos[0].day)
                addLine("day", listOf(p(a)), if (mode == "week" && combos[0].day > 1) "on ${a.english}" else a.english)
            }
        }
        when (pattern) {
            "two_times" -> {
                val x = combos[0].times[0]
                val y = combos[0].times[1]
                val same = BookByPhone.periodOf(minutes(x) / 60).hanzi == BookByPhone.periodOf(minutes(y) / 60).hanzi
                val a = timeWords(x)
                val b = timeWords(y, !same)
                addLine("time", listOf(p(a), pw("或者", "huòzhě"), p(b)), "at ${a.english} or ${b.english}")
            }
            "range" -> {
                val pr = PERIODS[period]!!.word
                addLine("time", listOf(p(pr), pw("都可以", "dōu kěyǐ")), "any time ${pr.english}")
            }
            "time_clash" -> {
                val a = timeWords(t1)
                val t2 = combos[1].times[0]
                val same = BookByPhone.periodOf(m1 / 60).hanzi == BookByPhone.periodOf(minutes(t2) / 60).hanzi
                addLine("time", listOf(p(a)), "at ${a.english}")
                addLine("time", listOf(p(timeWords(t1, false)), notOk, comma, p(timeWords(t2, !same)), tooOk), "if ${a.english} doesn’t work, ${timeWords(t2).english} is fine too")
            }
            else -> {
                val a = timeWords(t1)
                addLine("time", listOf(p(a)), "at ${a.english}")
            }
        }
        addLine("place", listOf(pw("去", "qù"), p(pl.word)), "at ${pl.english} (${pl.hanzi})")
        if (sp != null) addLine("spot", listOf(pw("在", "zài"), p(sp.word), pw("见", "jiàn")), "meet ${sp.english}")
        if (th != null) addLine("bring", listOf(pw("记得", "jìde"), pw("带", "dài"), p(th.word), comma, p(th.why)), "tell them to bring ${th.english} — ${th.why.english}")

        return MeetDeal(days, mode, pattern, plan.id, pl.id, sp?.id ?: "", th?.id ?: "", combos, sortedBusy, places, fields, card, fc != null)
    }

    /** `meetDealOf`. */
    fun dealOf(s: ActivitySession): MeetDeal? =
        if (s.spec.kind != ActivityKinds.MEET) null else deal(s.spec, s.sessionId, s.round, s.data.deal ?: 0)

    /** `meetFreeTimes`. */
    fun freeTimes(deal: MeetDeal, c: MeetCombo): List<String> = c.times.filter { busyAt(deal.busy, c.day, it) == null }

    /** `meetSolution`: a right form. */
    fun solution(deal: MeetDeal): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for (c in deal.combos) {
            val t = freeTimes(deal, c).firstOrNull()
            if (t != null) {
                out["day"] = c.day.toString()
                out["time"] = t
                break
            }
        }
        out["place"] = deal.place
        if (deal.spot.isNotEmpty()) out["spot"] = deal.spot
        if (deal.thing.isNotEmpty()) out["bring"] = deal.thing
        return out
    }

    // ------------------------------------------------------------------ the form

    private val DAY_DIGITS = Regex("^[0-9]{1,2}$")

    /** `meetSetValue`: the canonical value, "" to clear, or null when the field can't take it. */
    fun setValue(spec: ActivitySpec, deal: MeetDeal, field: String, raw: String?): String? {
        if (raw == null) return null
        if (raw == "") return ""
        return when (field) {
            "day" -> if (DAY_DIGITS.matches(raw) && raw.toInt() < deal.days.size) raw.toInt().toString() else null
            "time" -> BookByPhone.parseSlot(raw)?.let { s -> if (s.h >= FIRST_HOUR && s.h <= LAST_HOUR && s.m in MINUTES) raw else null }
            "place" -> if (raw in deal.places) raw else null
            "spot" -> spotPlace(spec, raw)?.let { if (it.id in deal.places) raw else null }
            "bring" -> if (thing(spec, raw) != null) raw else null
            else -> null
        }
    }

    // ------------------------------------------------------------------ the check

    /** `meetValueText`. */
    fun valueText(spec: ActivitySpec, days: List<MeetDay>, field: String, value: String): String {
        if (value == "") return "—"
        return when (field) {
            "day" -> (if (DAY_DIGITS.matches(value)) days.getOrNull(value.toInt()) else null)?.let(::dayShort) ?: value
            "place" -> place(spec, value)?.hanzi ?: value
            "spot" -> spot(spec, value)?.hanzi ?: value
            "bring" -> thing(spec, value)?.hanzi ?: value
            else -> value
        }
    }

    /** `meetTimeRuns`: "13:00–13:45 / 16:00–17:45", "14:00 / 15:00". */
    fun timeRuns(times: List<String>): String {
        val ms = times.map(::minutes).filter { it >= 0 }.distinct().sorted()
        val runs = ArrayList<String>()
        var i = 0
        while (i < ms.size) {
            var j = i
            while (j + 1 < ms.size && ms[j + 1] - ms[j] == 15) j++
            runs += if (j - i >= 2) "${clock(ms[i])}–${clock(ms[j])}" else ms.subList(i, j + 1).joinToString(" / ") { clock(it) }
            i = j + 1
        }
        return runs.joinToString(" / ")
    }

    /** `meetChecks`. */
    fun checks(spec: ActivitySpec, deal: MeetDeal, form: Map<String, String>?): List<MeetFieldCheck> {
        val fm = form.orEmpty()
        fun get(id: String) = fm[id] ?: ""
        val dayV = get("day")
        val dayN = if (DAY_DIGITS.matches(dayV) && dayV.toInt() < deal.days.size) dayV.toInt() else -1
        val freeDays = deal.combos.filter { freeTimes(deal, it).isNotEmpty() }.map { it.day }
        val dayRight = dayN >= 0 && dayN in freeDays
        return deal.fields.map { field ->
            val value = get(field)
            val verdict: String
            val asked: String
            when (field) {
                "day" -> {
                    asked = freeDays.distinct().sorted().joinToString(" / ") { dayShort(deal.days[it]) }
                    verdict = when {
                        value == "" -> MISSING
                        dayRight -> RIGHT
                        dayN >= 0 && deal.combos.any { it.day == dayN } -> BUSY
                        else -> WRONG
                    }
                }
                "time" -> {
                    val cand = deal.combos.filter { !dayRight || it.day == dayN }
                    asked = timeRuns(cand.flatMap { freeTimes(deal, it) })
                    verdict = when {
                        value == "" -> MISSING
                        cand.any { value in it.times && busyAt(deal.busy, it.day, value) == null } -> RIGHT
                        cand.any { value in it.times } -> BUSY
                        else -> WRONG
                    }
                }
                else -> {
                    val want = when (field) { "place" -> deal.place; "spot" -> deal.spot; else -> deal.thing }
                    asked = valueText(spec, deal.days, field, want)
                    verdict = if (value == "") MISSING else if (value == want) RIGHT else WRONG
                }
            }
            MeetFieldCheck(field, verdict, asked, valueText(spec, deal.days, field, value))
        }
    }

    /** `meetFormBusy`: the diary is busy at the FORM's day + time (the friend's ⚠). */
    fun formBusy(deal: MeetDeal, form: Map<String, String>?): MeetBusy? {
        val d = form.orEmpty()["day"] ?: ""
        val t = form.orEmpty()["time"] ?: ""
        if (!DAY_DIGITS.matches(d) || d.toInt() >= deal.days.size || BookByPhone.parseSlot(t) == null) return null
        return busyAt(deal.busy, d.toInt(), t)
    }

    /** `meetDetail`. */
    fun detail(checks: List<MeetFieldCheck>): List<String> = checks.map { c ->
        val label = FIELD_LABEL[c.field]?.hanzi ?: c.field
        when (c.verdict) {
            RIGHT -> "$label ✓ ${c.agreed}"
            MISSING -> "$label ✗ not filled in — it works: ${c.asked}"
            BUSY -> "$label ✗ ${c.agreed}: you were busy then — it works: ${c.asked}"
            else -> "$label ✗ agreed ${c.agreed} — asked ${c.asked}"
        }
    }

    /** `meetSummary`. */
    fun summary(results: List<ActivityRoundResult>): MeetSummary {
        var right = 0
        var total = 0
        var rounds = 0
        var clashes = 0
        var solved = 0
        val missed = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true || r.itemsTotal == null) continue
            rounds++
            right += r.itemsRight ?: 0
            total += r.itemsTotal
            val detail = r.detail.orEmpty()
            if ((r.variant ?: "").startsWith("clash:")) {
                clashes++
                fun ok(label: String) = detail.any { it.startsWith("$label ✓") }
                if (ok(FIELD_LABEL["day"]!!.hanzi) && ok(FIELD_LABEL["time"]!!.hanzi)) solved++
            }
            for (l in detail) {
                val i = l.indexOf(" ✗")
                if (i > 0 && l.substring(0, i) !in missed) missed += l.substring(0, i)
            }
        }
        return MeetSummary(rounds, right, total, clashes, solved, missed)
    }

    data class Filled(val filled: Int, val total: Int)

    /** `meetFilled`. */
    fun filled(deal: MeetDeal, form: Map<String, String>?): Filled = Filled(deal.fields.count { (form.orEmpty()[it] ?: "") != "" }, deal.fields.size)

    /** `meetRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val title = spec.meetLevels.orEmpty().getOrNull(r.round)?.title?.hanzi ?: "Level ${r.round + 1}"
        if (r.skipped == true) return "$title — skipped"
        val clash = if ((r.variant ?: "").startsWith("clash:")) " (a diary clash)" else ""
        return "$title — ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} agreed$clash"
    }

    /** `stepMeet`: `booking_set` (the friend, while playing) and `reveal` (✓ Confirm). */
    fun step(s: ActivitySession, action: ActivityAction): ActivitySession? {
        val spec = s.spec
        val d = s.data
        val form = d.form.orEmpty()
        return when (action) {
            is ActivityAction.BookingSet -> {
                if (s.phase != ActivityPhases.PLAY || action.field.length > BookByPhone.MAX_ID) return null
                val dl = deal(spec, s.sessionId, s.round, d.deal ?: 0)
                if (action.field !in dl.fields) return null
                val v = setValue(spec, dl, action.field, action.value) ?: return null
                val has = action.field in form
                if (if (v == "") !has else has && form[action.field] == v) return null
                val next = LinkedHashMap<String, String>()
                for ((k, x) in form) if (k != action.field) next[k] = x
                if (v != "") next[action.field] = v
                s.copy(data = d.copy(form = next))
            }
            ActivityAction.Reveal -> {
                if (s.phase != ActivityPhases.PLAY) return null
                val dl = deal(spec, s.sessionId, s.round, d.deal ?: 0)
                val cs = checks(spec, dl, form)
                val right = cs.count { it.verdict == RIGHT }
                val result = ActivityRoundResult(
                    round = s.round, correct = right == cs.size, answer = "$right/${cs.size}", detail = detail(cs),
                    by = s.roles.b, itemsRight = right, itemsTotal = cs.size, variant = "${if (dl.clash) "clash:" else ""}${dl.pattern}",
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

    private val PATTERNS = listOf("plain", "two_times", "range", "day_clash", "time_clash", "weekend")

    /** `validateMeetSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.emoji.isNullOrEmpty()) p += "needs an emoji"
        val places = spec.places.orEmpty()
        val placeIds = HashSet<String>()
        val spotIds = HashSet<String>()
        for (pl in places) {
            if (pl.id.isEmpty() || pl.id in placeIds) p += "place id \"${pl.id}\" is empty or repeated"
            placeIds += pl.id
            if (pl.hanzi.isEmpty() || pl.pinyin.isEmpty() || pl.english.isEmpty()) p += "place ${pl.id}: needs hanzi, pinyin and English"
            if (pl.spots.isEmpty()) p += "place ${pl.id}: needs a meeting spot"
            for (s in pl.spots) {
                if (s.id.isEmpty() || s.id.length > BookByPhone.MAX_ID || s.id in spotIds) p += "spot id \"${s.id}\" is empty, too long or repeated"
                spotIds += s.id
                if (s.hanzi.isEmpty() || s.pinyin.isEmpty() || s.english.isEmpty()) p += "spot ${s.id}: needs hanzi, pinyin and English"
            }
        }
        if (places.size < 4) p += "needs at least 4 places (the friend knows four)"
        val plans = spec.plans.orEmpty()
        val planIds = HashSet<String>()
        if (plans.isEmpty()) p += "needs plans"
        for (pl in plans) {
            if (pl.id.isEmpty() || pl.id in planIds) p += "plan id \"${pl.id}\" is empty or repeated"
            planIds += pl.id
            if (pl.hanzi.isEmpty() || pl.pinyin.isEmpty() || pl.english.isEmpty()) p += "plan ${pl.id}: needs hanzi, pinyin and English"
            if (pl.places.isEmpty() || pl.places.any { it !in placeIds }) p += "plan ${pl.id}: needs places that exist"
            if (PERIODS[pl.period] == null) p += "plan ${pl.id}: unknown period"
            if (pl.times.isEmpty()) p += "plan ${pl.id}: needs times"
            for (t in pl.times) {
                val s = BookByPhone.parseSlot(t)
                if (s == null || s.m !in MINUTES || !sayable(minutes(t))) p += "plan ${pl.id}: time $t is not a quarter hour 08:00–21:45 (and not one o'clock)"
                if (pl.times.none { Math.abs(minutes(it) - minutes(t)) >= 120 }) p += "plan ${pl.id}: $t has no time two hours away (a time clash needs one)"
                if (pl.times.none { Math.abs(minutes(it) - minutes(t)) in 60..180 }) p += "plan ${pl.id}: $t has no time one to three hours away (\"两点或者三点\" needs one)"
            }
        }
        val things = spec.things.orEmpty()
        val thingIds = HashSet<String>()
        for (t in things) {
            if (t.id.isEmpty() || t.id.length > BookByPhone.MAX_ID || t.id in thingIds) p += "thing id \"${t.id}\" is empty, too long or repeated"
            thingIds += t.id
            if (t.hanzi.isEmpty() || t.why.hanzi.isEmpty()) p += "thing ${t.id}: needs a word and a why"
            if (t.plans.orEmpty().any { it !in planIds }) p += "thing ${t.id}: an unknown plan"
        }
        for (pl in plans) if (things.none { it.plans == null || pl.id in it.plans }) p += "plan ${pl.id}: nothing to bring fits it"
        if (spec.busy.orEmpty().isEmpty()) p += "needs things to be busy with"
        val levels = spec.meetLevels.orEmpty()
        if (levels.isEmpty()) p += "needs levels"
        levels.forEachIndexed { i, l ->
            val where = "level ${i + 1}"
            if (l.title.hanzi.isEmpty() || l.title.english.isEmpty()) p += "$where: needs a title"
            if (l.days != "week" && l.days != "relative") p += "$where: days must be week or relative"
            if (l.bring != "never" && l.bring != "sometimes" && l.bring != "always") p += "$where: bring must be never, sometimes or always"
            if (l.patterns.isEmpty()) p += "$where: needs patterns"
            for (pt in l.patterns) {
                if (pt !in PATTERNS) p += "$where: unknown pattern $pt"
                if ((pt == "day_clash" || pt == "time_clash") && !l.clash) p += "$where: $pt needs clashes on"
                if (pt == "weekend" && l.days != "relative") p += "$where: weekend needs relative days"
            }
        }
        if (spec.inviterPhrases.orEmpty().isEmpty() || spec.friendPhrases.orEmpty().isEmpty()) p += "needs phrases for both sides"
        return p
    }
}
