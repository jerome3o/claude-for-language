package dev.jeromeswannack.chineselearning.lab.core.dates

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/**
 * 📅 Dates by ear reproduces shared/dates exactly (parity/fixtures/dates.ts): the same random stream, the same
 * calendar, the same item — sentence, pinyin, answer, today, voice — for every (level, seed), and the same round
 * rules. A change to the TypeScript without the Kotlin turns this red.
 */
class DatesParityTest {
    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "dates.json").readText()).jsonObject
    }

    private val JsonElement.intOrNull: Int? get() = if (this is JsonNull) null else jsonPrimitive.int
    private val JsonElement.strOrNull: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private fun JsonObject.i(k: String) = this[k]!!.jsonPrimitive.int
    private fun JsonObject.s(k: String) = this[k]!!.jsonPrimitive.content

    private fun date(e: JsonElement) = e.jsonObject.let { CalendarDate(it.i("year"), it.i("month"), it.i("day")) }

    private fun answer(e: JsonElement) = e.jsonObject.let { DateAnswer(it.i("month"), it.i("day"), it["year"]!!.intOrNull, it["weekday"]!!.intOrNull) }

    private fun item(e: JsonElement): DateItem? {
        if (e is JsonNull) return null
        val o = e.jsonObject
        val today = o["today"]!!.let { t -> if (t is JsonNull) null else t.jsonObject.let { DatesToday(it.i("year"), it.i("month"), it.i("day"), it.i("weekday")) } }
        return DateItem(o.s("key"), o.i("level"), o.i("seed"), o.s("format"), o.s("hanzi"), o.s("pinyin"), answer(o["answer"]!!), today, o.s("voice"))
    }

    private fun guess(e: JsonElement) = e.jsonObject.let { DateGuess(it["month"]!!.intOrNull, it["day"]!!.intOrNull, it["year"]!!.intOrNull, it["weekday"]!!.intOrNull) }

    @Test
    fun constants() {
        val c = data["constants"]!!.jsonObject
        assertEquals(c["durations"]!!.jsonArray.map { it.jsonPrimitive.int }, Dates.DURATIONS)
        assertEquals(c.i("pool_size"), Dates.POOL_SIZE)
        assertEquals(c.i("prefetch_ahead"), Dates.PREFETCH_AHEAD)
        assertEquals(c["slow_rate"]!!.jsonPrimitive.double, Dates.SLOW_RATE)
        assertEquals(c["tts_speed"]!!.jsonPrimitive.double, Dates.TTS_SPEED)
        assertEquals(c["voices"]!!.jsonArray.map { it.jsonPrimitive.content }, Dates.VOICES)
        assertEquals(c.i("year_min"), Dates.YEAR_MIN)
        assertEquals(c.i("year_max"), Dates.YEAR_MAX)
        assertEquals(c.s("best_key"), DatesRound.bestKey(2, 120))
    }

    @Test
    fun theRandomStreamMatches() {
        for (r in data["rngs"]!!.jsonArray) {
            val o = r.jsonObject
            val rng = DatesRng(o.i("seed"))
            for (v in o["values"]!!.jsonArray) assertEquals(v.jsonPrimitive.double, rng.next(), "seed ${o.i("seed")}")
        }
    }

    @Test
    fun theCalendarMatches() {
        for (c in data["calendar"]!!.jsonArray) {
            val o = c.jsonObject
            val (y, m, d) = Triple(o.i("year"), o.i("month"), o.i("day"))
            assertEquals(o.i("weekday"), DatesCalendar.weekdayOf(y, m, d), "$y-$m-$d")
            assertEquals(o.i("days_in_month"), DatesCalendar.daysInMonth(y, m))
            assertEquals(date(o["added"]!!), DatesCalendar.addDays(CalendarDate(y, m, d), o.i("add")))
            assertEquals(date(o["next_week"]!!), DatesCalendar.nextWeekDay(CalendarDate(y, m, d), o.i("wd")))
        }
    }

    @Test
    fun everyItemIsTheSame() {
        val items = data["items"]!!.jsonArray
        assertEquals(1200, items.size)
        for (e in items) {
            val want = item(e)!!
            assertEquals(want, DatesGenerator.dateItem(want.level, want.seed), want.key)
        }
        for (k in data["keys"]!!.jsonArray) {
            val o = k.jsonObject
            assertEquals(item(o["item"]!!), DatesGenerator.dateItemForKey(o.s("key")), o.s("key"))
        }
    }

    @Test
    fun theRoundRulesMatch() {
        for (v in data["verdicts"]!!.jsonArray) {
            val o = v.jsonObject
            val it = DatesGenerator.dateItemForKey(o.s("key"))!!
            val g = guess(o["guess"]!!)
            assertEquals(o["fields"]!!.jsonArray.map { f -> f.jsonPrimitive.content }, DatesRound.dateFields(it.answer).map { f -> f.id })
            assertEquals(o["complete"]!!.jsonPrimitive.boolean, DatesRound.guessComplete(it, g))
            val verdict = DatesRound.checkDateGuess(it, g)
            val want = o["verdict"]!!.jsonObject
            assertEquals(want["right"]!!.jsonPrimitive.boolean, verdict.right, o.s("key"))
            assertEquals(want["wrong"]!!.jsonArray.map { f -> f.jsonPrimitive.content }, verdict.wrong.map { f -> f.id })
            assertEquals(o.s("label"), DatesRound.dateLabel(it.answer))
            assertEquals(o["today_line"]!!.strOrNull, DatesRound.todayLine(it))
        }
        for (s in data["scores"]!!.jsonArray) {
            val o = s.jsonObject
            assertEquals(o.i("accuracy"), DatesRound.accuracy(DatesScore(o.i("right"), o.i("total"))), "${o.i("right")}/${o.i("total")}")
        }
        for (b in data["bests"]!!.jsonArray) {
            val o = b.jsonObject
            val prev = o["prev"]!!.let { p -> if (p is JsonNull) null else p.jsonObject.let { DatesScore(it.i("right"), it.i("total")) } }
            val score = o["score"]!!.jsonObject.let { DatesScore(it.i("right"), it.i("total")) }
            assertEquals(o["best"]!!.jsonPrimitive.boolean, DatesRound.isNewBest(prev, score))
        }
        for (c in data["clocks"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o.s("label"), DatesRound.clockLabel(o["s"]!!.jsonPrimitive.double))
        }
        for (p in data["pools"]!!.jsonArray) {
            val o = p.jsonObject
            val pool = o["pool"]!!.jsonArray.map { it.jsonPrimitive.int }
            assertEquals(o["out"]!!.jsonArray.map { it.jsonPrimitive.int }, DatesRound.addToPool(pool, o.i("seed"), o.i("max")))
        }
        for (x in data["ready"]!!.jsonArray) {
            val o = x.jsonObject
            val ready = o["ready"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet()
            assertEquals(o.i("index"), DatesRound.nextReadyIndex(o["keys"]!!.jsonArray.map { it.jsonPrimitive.content }) { it in ready })
        }
    }
}
