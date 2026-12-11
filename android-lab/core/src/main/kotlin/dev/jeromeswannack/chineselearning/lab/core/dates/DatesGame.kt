package dev.jeromeswannack.chineselearning.lab.core.dates

import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.ToneChange
import kotlin.math.floor
import kotlin.math.max

/**
 * Port of shared/dates (docs/DATES_GAME.md) — 📅 Dates by ear: the item generator (deterministic from
 * (level, seed); the random calls in the SAME order as generate.ts), the calendar arithmetic and the round
 * rules. Parity-tested against the TypeScript (parity/fixtures/dates.ts → DatesParityTest).
 */
object Dates {
    val LEVELS = listOf(1, 2, 3)
    val DURATIONS = listOf(60, 120, 300)
    const val DEFAULT_DURATION = 60
    const val DEFAULT_LEVEL = 1
    const val YEAR_MIN = 1970
    const val YEAR_MAX = 2039
    const val PREFETCH_AHEAD = 10
    const val POOL_SIZE = 60
    const val TTS_SPEED = 0.9
    const val SLOW_RATE = 0.75

    /** Port of DATES_VOICES (every id is a practice-TTS voice). */
    val VOICES = listOf(
        "Chinese (Mandarin)_Radio_Host",
        "Chinese (Mandarin)_Kind-hearted_Antie",
        "Chinese (Mandarin)_Male_Announcer",
        "presenter_female",
    )
}

data class CalendarDate(val year: Int, val month: Int, val day: Int)

data class DatesToday(val year: Int, val month: Int, val day: Int, val weekday: Int)

/** What the clip says; [year] / [weekday] are null when the item doesn't ask for them. weekday 1 = Monday … 7 = Sunday. */
data class DateAnswer(val month: Int, val day: Int, val year: Int? = null, val weekday: Int? = null)

data class DateItem(
    val key: String,
    val level: Int,
    val seed: Int,
    val format: String,
    val hanzi: String,
    val pinyin: String,
    val answer: DateAnswer,
    val today: DatesToday?,
    val voice: String,
)

data class DateGuess(val month: Int? = null, val day: Int? = null, val year: Int? = null, val weekday: Int? = null) {
    operator fun get(f: DateField): Int? = when (f) {
        DateField.YEAR -> year
        DateField.MONTH -> month
        DateField.DAY -> day
        DateField.WEEKDAY -> weekday
    }
}

enum class DateField(val id: String) { YEAR("year"), MONTH("month"), DAY("day"), WEEKDAY("weekday") }

data class DatesScore(val right: Int, val total: Int)

data class DateVerdict(val right: Boolean, val wrong: List<DateField>)

/** Port of shared/dates/calendar.ts. */
object DatesCalendar {
    fun isLeapYear(y: Int): Boolean = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0

    private val MONTH_DAYS = intArrayOf(31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)

    fun daysInMonth(year: Int, month: Int): Int = if (month == 2 && isLeapYear(year)) 29 else MONTH_DAYS[month - 1]

    fun dayNumber(year: Int, month: Int, day: Int): Int {
        val y = if (month <= 2) year - 1 else year
        val era = Math.floorDiv(y, 400)
        val yoe = y - era * 400
        val doy = Math.floorDiv(153 * (month + (if (month > 2) -3 else 9)) + 2, 5) + day - 1
        val doe = yoe * 365 + Math.floorDiv(yoe, 4) - Math.floorDiv(yoe, 100) + doy
        return era * 146097 + doe - 719468
    }

    fun weekdayOf(year: Int, month: Int, day: Int): Int = Math.floorMod(dayNumber(year, month, day) + 3, 7) + 1

    fun addDays(date: CalendarDate, days: Int): CalendarDate {
        var (year, month, day) = date
        repeat(days) {
            day++
            if (day > daysInMonth(year, month)) {
                day = 1
                month++
                if (month > 12) { month = 1; year++ }
            }
        }
        return CalendarDate(year, month, day)
    }

    fun nextWeekDay(today: CalendarDate, weekday: Int): CalendarDate =
        addDays(today, 7 - weekdayOf(today.year, today.month, today.day) + weekday)
}

/** Port of datesRng() — mulberry32 on Int arithmetic (the same wrap-around as JS's int32 / uint32 steps). */
class DatesRng(seed: Int) {
    private var a = seed

    fun next(): Double {
        a += 0x6d2b79f5
        var t = a
        t = (t xor (t ushr 15)) * (t or 1)
        t = t xor (t + (t xor (t ushr 7)) * (t or 61))
        return ((t xor (t ushr 14)).toLong() and 0xffffffffL).toDouble() / 4294967296.0
    }

    fun int(lo: Int, hi: Int): Int = lo + floor(next() * (hi - lo + 1)).toInt()
    fun <T> pick(xs: List<T>): T = xs[floor(next() * xs.size).toInt()]
}

/** Port of shared/dates/generate.ts. */
object DatesGenerator {
    private data class Word(val text: String, val pinyin: String?)

    private val CHAR_PY = mapOf(
        "〇" to "líng", "零" to "líng", "一" to "yī", "二" to "èr", "三" to "sān", "四" to "sì", "五" to "wǔ",
        "六" to "liù", "七" to "qī", "八" to "bā", "九" to "jiǔ", "十" to "shí", "日" to "rì", "天" to "tiān",
    )
    private val VOWEL_START = Regex("^[aeoāáǎàēéěèōóǒò]")

    private fun joinSyllables(syllables: List<String>): String =
        syllables.mapIndexed { i, s -> if (i > 0 && VOWEL_START.containsMatchIn(s)) "'$s" else s }.joinToString("")

    private fun word(text: String, pinyin: String) = Word(text, ToneChange.applyYiBuToneChanges(text, pinyin))
    private fun punct(text: String) = Word(text, null)
    private fun words(vararg pairs: Pair<String, String>) = pairs.map { word(it.first, it.second) }

    private fun chars(s: String): List<String> {
        val out = ArrayList<String>()
        var i = 0
        while (i < s.length) {
            val n = Character.charCount(s.codePointAt(i))
            out.add(s.substring(i, i + n))
            i += n
        }
        return out
    }

    private fun numberWord(n: Int): Word {
        val hanzi = AnswerKey.intToHanzi(n.toLong())
        return word(hanzi, joinSyllables(chars(hanzi).map { CHAR_PY.getValue(it) }))
    }

    private fun yearWords(year: Int): List<Word> =
        chars(AnswerKey.digitRunToHanzi(year.toString(), "年")).map { word(it, CHAR_PY.getValue(it)) } + word("年", "nián")

    private fun monthWords(month: Int) = listOf(numberWord(month), word("月", "yuè"))
    private fun dayWords(day: Int, suffix: String) = listOf(numberWord(day), word(suffix, if (suffix == "号") "hào" else "rì"))

    private val PREFIX_PY = mapOf("星期" to listOf("xīng", "qī"), "礼拜" to listOf("lǐ", "bài"), "周" to listOf("zhōu"))
    private val WEEKDAY_CHARS = listOf("一", "二", "三", "四", "五", "六")

    private fun weekdayWord(prefix: String, weekday: Int, sundayTian: Boolean): Word {
        val ch = if (weekday <= 6) WEEKDAY_CHARS[weekday - 1] else if (prefix == "礼拜" || (prefix == "星期" && sundayTian)) "天" else "日"
        return word(prefix + ch, joinSyllables(PREFIX_PY.getValue(prefix) + CHAR_PY.getValue(ch)))
    }

    private val SUFFIXES = listOf("号", "号", "日")
    private val PREFIXES = listOf("星期", "星期", "礼拜", "周")
    private val PLACES = listOf("北京" to "Běijīng", "上海" to "Shànghǎi", "成都" to "Chéngdū", "西安" to "Xī'ān")

    private fun pickMonthDay(r: DatesRng, year: Int): Pair<Int, Int> {
        val month = r.int(1, 12)
        return month to r.int(1, if (month == 2) 28 else DatesCalendar.daysInMonth(year, month))
    }

    private fun pickToday(r: DatesRng): DatesToday {
        val year = r.int(2026, 2027)
        val (month, day) = pickMonthDay(r, year)
        return DatesToday(year, month, day, DatesCalendar.weekdayOf(year, month, day))
    }

    private fun finish(level: Int, seed: Int, format: String, ws: List<Word>, answer: DateAnswer, today: DatesToday?, voice: String) = DateItem(
        key = "$level-$seed",
        level = level,
        seed = seed,
        format = format,
        hanzi = ws.joinToString("") { it.text },
        pinyin = LessonAnswerCheck.sentenceCasePinyin(LessonAnswerCheck.wordsPinyinRaw(ws.map { it.text to it.pinyin })),
        answer = answer,
        today = today,
        voice = voice,
    )

    private fun md(month: Int, day: Int) = DateAnswer(month, day)

    private fun level1(seed: Int, r: DatesRng, voice: String): DateItem {
        val (month, day) = pickMonthDay(r, 2026)
        val suffix = r.pick(SUFFIXES)
        return finish(1, seed, if (suffix == "号") "md_hao" else "md_ri", monthWords(month) + dayWords(day, suffix), md(month, day), null, voice)
    }

    private fun level2(seed: Int, r: DatesRng, voice: String): DateItem {
        val format = r.pick(listOf("ymd", "md_wd", "ymd_wd"))
        val year = r.int(1980, 2035)
        val (month, day) = pickMonthDay(r, year)
        val suffix = r.pick(SUFFIXES)
        val prefix = r.pick(PREFIXES)
        val sundayTian = r.int(0, 1) == 1
        val weekday = DatesCalendar.weekdayOf(year, month, day)
        val withYear = format != "md_wd"
        val withWeekday = format != "ymd"
        val ws = ArrayList<Word>()
        if (withYear) ws += yearWords(year)
        ws += monthWords(month)
        ws += dayWords(day, suffix)
        if (withWeekday) { ws += punct("，"); ws += weekdayWord(prefix, weekday, sundayTian) }
        return finish(2, seed, format, ws, DateAnswer(month, day, if (withYear) year else null, if (withWeekday) weekday else null), null, voice)
    }

    private val LEVEL3_FORMATS = listOf(
        "birthday", "trip", "meeting", "today_q", "born",
        "tomorrow", "after_tomorrow", "tomorrow_trip", "next_week", "next_week_q", "this_month",
    )

    private fun level3(seed: Int, r: DatesRng, voice: String): DateItem {
        var format = r.pick(LEVEL3_FORMATS)
        val today = pickToday(r)
        val todayDate = CalendarDate(today.year, today.month, today.day)
        val (month, day) = pickMonthDay(r, today.year)
        val suffix = r.pick(SUFFIXES)
        val prefix = r.pick(PREFIXES)
        val sundayTian = r.int(0, 1) == 1
        val weekday = r.int(1, 7)
        val place = r.pick(PLACES)
        val bornYear = r.int(1970, 2015)
        val monthLen = DatesCalendar.daysInMonth(today.year, today.month)
        val laterDay = r.int(today.day + 3, max(today.day + 3, monthLen))
        if (format == "this_month" && laterDay > monthLen) format = "tomorrow"
        val date = monthWords(month) + dayWords(day, suffix)
        val end = punct("。")
        return when (format) {
            "birthday" -> finish(3, seed, format, words("我" to "wǒ", "的" to "de", "生日" to "shēngrì", "是" to "shì") + date + end, md(month, day), null, voice)
            "trip" -> finish(3, seed, format, date + words("我" to "wǒ", "去" to "qù", place) + end, md(month, day), null, voice)
            "meeting" -> finish(3, seed, format, words("我们" to "wǒmen") + date + words("开会" to "kāihuì") + end, md(month, day), null, voice)
            "today_q" -> finish(3, seed, format, words("今天" to "jīntiān", "几" to "jǐ", "号" to "hào") + punct("？") + words("今天" to "jīntiān") + date + end, md(month, day), null, voice)
            "born" -> {
                val (bm, bd) = pickMonthDay(r, bornYear)
                finish(
                    3, seed, format,
                    words("我" to "wǒ", "是" to "shì") + yearWords(bornYear) + monthWords(bm) + dayWords(bd, "号") + words("出生" to "chūshēng", "的" to "de") + end,
                    DateAnswer(bm, bd, bornYear, null), null, voice,
                )
            }
            "tomorrow" -> {
                val d = DatesCalendar.addDays(todayDate, 1)
                finish(3, seed, format, words("我们" to "wǒmen", "明天" to "míngtiān", "见" to "jiàn", "吧" to "ba") + end, md(d.month, d.day), today, voice)
            }
            "after_tomorrow" -> {
                val d = DatesCalendar.addDays(todayDate, 2)
                finish(3, seed, format, words("后天" to "hòutiān", "是" to "shì", "我" to "wǒ", "的" to "de", "生日" to "shēngrì") + end, md(d.month, d.day), today, voice)
            }
            "tomorrow_trip" -> {
                val d = DatesCalendar.addDays(todayDate, 1)
                finish(3, seed, format, words("明天" to "míngtiān", "我" to "wǒ", "要" to "yào", "去" to "qù", place) + end, md(d.month, d.day), today, voice)
            }
            "next_week" -> {
                val d = DatesCalendar.nextWeekDay(todayDate, weekday)
                val head = if (prefix == "周") words("下" to "xià") else words("下" to "xià", "个" to "ge")
                val tail = if (prefix == "礼拜") words("我" to "wǒ", "回国" to "huíguó") else words("我" to "wǒ", "有" to "yǒu", "考试" to "kǎoshì")
                finish(3, seed, format, head + weekdayWord(prefix, weekday, sundayTian) + tail + end, md(d.month, d.day), today, voice)
            }
            "next_week_q" -> {
                val d = DatesCalendar.nextWeekDay(todayDate, weekday)
                finish(
                    3, seed, format,
                    words("下" to "xià") + weekdayWord("周", weekday, false) + words("是" to "shì", "几" to "jǐ", "号" to "hào") + punct("？") +
                        words("是" to "shì") + monthWords(d.month) + dayWords(d.day, "号") + end,
                    md(d.month, d.day), today, voice,
                )
            }
            else -> finish(3, seed, format, words("我们" to "wǒmen") + dayWords(laterDay, "号") + words("见" to "jiàn", "吧" to "ba") + end, md(today.month, laterDay), today, voice)
        }
    }

    /** Port of dateItem(): the item for (level, seed); seed a non-negative 31-bit integer. */
    fun dateItem(level: Int, seed: Int): DateItem {
        val r = DatesRng(seed * 31 + level)
        val voice = r.pick(Dates.VOICES)
        return when (level) {
            1 -> level1(seed, r, voice)
            2 -> level2(seed, r, voice)
            else -> level3(seed, r, voice)
        }
    }

    private val KEY = Regex("^([123])-([0-9]{1,10})$")

    /** Port of dateItemForKey(). */
    fun dateItemForKey(key: String): DateItem? {
        val m = KEY.find(key) ?: return null
        val seed = m.groupValues[2].toLong()
        if (seed > Int.MAX_VALUE) return null
        return dateItem(m.groupValues[1].toInt(), seed.toInt())
    }
}

/** Port of shared/dates/round.ts. */
object DatesRound {
    val MONTH_NAMES = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
    val MONTH_SHORT = MONTH_NAMES.map { it.take(3) }
    val WEEKDAY_NAMES = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    val WEEKDAY_SHORT = WEEKDAY_NAMES.map { it.take(3) }
    val WEEKDAY_HANZI = listOf("一", "二", "三", "四", "五", "六", "日")

    fun dateFields(answer: DateAnswer): List<DateField> = buildList {
        if (answer.year != null) add(DateField.YEAR)
        add(DateField.MONTH)
        add(DateField.DAY)
        if (answer.weekday != null) add(DateField.WEEKDAY)
    }

    private fun answerField(a: DateAnswer, f: DateField): Int? = when (f) {
        DateField.YEAR -> a.year
        DateField.MONTH -> a.month
        DateField.DAY -> a.day
        DateField.WEEKDAY -> a.weekday
    }

    fun guessComplete(item: DateItem, guess: DateGuess): Boolean = dateFields(item.answer).all { guess[it] != null }

    fun checkDateGuess(item: DateItem, guess: DateGuess): DateVerdict {
        val wrong = dateFields(item.answer).filter { guess[it] != answerField(item.answer, it) }
        return DateVerdict(wrong.isEmpty(), wrong)
    }

    fun dateLabel(month: Int, day: Int, year: Int? = null, weekday: Int? = null): String {
        val core = "$day ${MONTH_NAMES[month - 1]}" + (if (year != null) " $year" else "")
        return if (weekday != null) "${WEEKDAY_NAMES[weekday - 1]}, $core" else core
    }

    fun dateLabel(a: DateAnswer): String = dateLabel(a.month, a.day, a.year, a.weekday)

    fun todayLine(item: DateItem): String? = item.today?.let { "Today is ${dateLabel(it.month, it.day, null, it.weekday)}" }

    /** Math.round(100 * right / total) — JS rounds .5 up. */
    fun accuracy(score: DatesScore): Int = if (score.total == 0) 0 else floor(100.0 * score.right / score.total + 0.5).toInt()

    fun bestKey(level: Int, seconds: Int): String = "$level-$seconds"

    fun isNewBest(previous: DatesScore?, score: DatesScore): Boolean {
        if (score.right == 0) return false
        if (previous == null) return true
        return score.right > previous.right || (score.right == previous.right && score.total < previous.total)
    }

    fun clockLabel(secondsLeft: Double): String {
        val s = max(0, kotlin.math.ceil(secondsLeft).toInt())
        return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
    }

    fun addToPool(pool: List<Int>, seed: Int, max: Int = Dates.POOL_SIZE): List<Int> {
        val out = pool.filter { it != seed } + seed
        return if (out.size > max) out.takeLast(max) else out
    }

    fun nextReadyIndex(keys: List<String>, isReady: (String) -> Boolean): Int = keys.indexOfFirst(isReady)
}
