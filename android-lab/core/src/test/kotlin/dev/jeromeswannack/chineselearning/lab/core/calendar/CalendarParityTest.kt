package dev.jeromeswannack.chineselearning.lab.core.calendar

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** The shared calendar's rules reproduce shared/calendar exactly (parity/fixtures/calendar.ts). */
class CalendarParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "calendar.json").readText()).jsonObject
    }

    private fun JsonObject.list(k: String): List<JsonElement> = getValue(k).jsonArray
    private fun JsonObject.str(k: String): String? = getValue(k).let { if (it is JsonNull) null else it.jsonPrimitive.content }
    private fun JsonObject.num(k: String): Int = getValue(k).jsonPrimitive.int
    private fun JsonObject.numOrNull(k: String): Int? = getValue(k).let { if (it is JsonNull) null else it.jsonPrimitive.int }
    private fun JsonObject.ms(k: String): Long = getValue(k).jsonPrimitive.long
    private fun JsonObject.bool(k: String): Boolean = getValue(k).jsonPrimitive.boolean
    private fun span(e: JsonElement): CalendarSpan? = if (e is JsonNull) null else e.jsonObject.let { CalendarSpan(it.ms("start"), it.ms("end")) }
    private fun spans(e: JsonElement): List<CalendarSpan> = e.jsonArray.map { span(it)!! }

    private fun person(o: JsonObject) = CalendarPerson(
        homeZone = o.str("home_zone"),
        trips = o.list("trips").map { it.jsonObject }.map { CalendarTrip(it.str("id")!!, it.str("time_zone")!!, it.str("start_date")!!, it.str("end_date"), HoursMode.entries.first { m -> m.wire == it.str("hours") }) },
        weekly = o.list("weekly").map { it.jsonObject }.map { WeeklyHours(it.str("id")!!, it.num("weekday"), it.num("start_min"), it.num("end_min"), it.str("time_zone")!!, it.bool("follows"), it.str("relationship_id")) },
        dates = o.list("dates").map { it.jsonObject }.map { DateEntry(it.str("id")!!, it.str("kind") == "free", it.str("start_date")!!, it.str("end_date")!!, it.numOrNull("start_min"), it.numOrNull("end_min"), it.str("time_zone")!!, it.str("relationship_id"), it.str("set_at")!!, if ("starts_at" in it) CalendarSpan(java.time.Instant.parse(it.str("starts_at")!!).toEpochMilli(), java.time.Instant.parse(it.str("ends_at")!!).toEpochMilli()) else null) },
    )

    @Test
    fun clockTimesAndChangesInEveryZone() {
        val kinds = mutableMapOf<String, Int>()
        for (w in root.list("walls").map { it.jsonObject }) {
            val zone = w.str("zone")!!
            val r = CalendarZones.resolveWall(w.str("date")!!, w.num("minutes"), zone)
            val want = w["r"]!!.jsonObject
            val label = "$zone ${w.str("date")} ${w.num("minutes")}"
            assertEquals(listOf(want.str("kind"), want.ms("at"), want.ms("edge"), want.ms("last")), listOf(r.kind.wire, r.at, r.edge, r.last), label)
            assertEquals(w["back"]!!.jsonObject.let { CalendarZones.WallTime(it.str("date")!!, it.num("minutes")) }, CalendarZones.wallAt(r.at, zone), label)
            kinds.merge(r.kind.wire, 1, Int::plus)
        }
        assertTrue((kinds["skipped"] ?: 0) >= 10 && (kinds["twice"] ?: 0) >= 10, "enough of the awkward times: $kinds")
        for (c in root.list("changes").map { it.jsonObject }) {
            assertEquals(c.list("r").map { it.jsonObject }.map { CalendarZones.ClockChange(it.ms("at"), it.num("minutes")) }, CalendarZones.clockChanges(c.str("zone")!!, c.ms("from"), c.ms("to")), c.str("zone"))
        }
    }

    @Test
    fun peopleTimesAndLabels() {
        var questions = 0
        for (c in root.list("cases").map { it.jsonObject }) {
            val label = "case ${c.num("k")}"
            val p = person(c["person"]!!.jsonObject)
            val now = c.ms("now")
            val zone = c.str("zone")!!
            val theirZone = c.str("theirZone")
            val date = c.str("date")!!
            val (from, to) = c["range"]!!.jsonObject.let { it.ms("from") to it.ms("to") }
            val booked = spans(c["booked"]!!)
            val s = span(c["span"]!!)!!

            val free = CalendarPeople.freeSpans(p, "a", from, to, booked)
            assertEquals(spans(c["free"]!!), free, "$label free")
            assertEquals(c.bool("said"), CalendarPeople.hasSaidWhen(p, "a", c.str("today")!!), "$label said")
            val zones = CalendarPeople.zoneSpans(p, from, to)
            assertEquals(c.list("zones").map { it.jsonObject }.map { ZoneSpan(it.ms("start"), it.ms("end"), it.str("zone")) }, zones, "$label zones")
            assertEquals(c.str("inZone"), CalendarPeople.zoneInSpans(zones, now), "$label zone now")
            assertEquals(c.list("entries").map(::span), p.dates.map { CalendarPeople.dateEntrySpan(p, it) }, "$label dates")
            assertEquals(date, CalendarZones.dateAt(now, zone), "$label date")
            assertEquals(span(c["day"]!!), CalendarZones.dayRange(date, zone), "$label day")
            assertEquals(
                c.list("blocks").map { d -> d.jsonArray.map { b -> b.jsonArray.map { it.jsonPrimitive.int } } },
                CalendarZones.weekDates(date).map { d -> CalendarLabels.dayBlocks(free, d, zone) { it }.map { listOf(it.fromMin, it.toMin) } },
                "$label blocks",
            )
            val two = c["two"]!!.jsonObject
            assertEquals(
                CalendarLabels.TwoTimes(two.str("mine")!!, two.str("theirs"), two.num("day_shift"), two.bool("their_night"), two.bool("my_night")),
                CalendarLabels.twoTimes(s.start, s.end, zone, theirZone, "Ana", now),
                "$label two times",
            )
            assertEquals(
                c.list("slots").map { it.jsonObject }.map { CalendarLabels.Slot(it.ms("start"), it.ms("end"), it.bool("night")) },
                CalendarLabels.lessonSlots(free, 60, zone, { theirZone }, now, 60),
                "$label slots",
            )
            assertEquals(c.list("outside").map { it.jsonPrimitive.content }, CalendarLabels.outsideOf(s.start, s.end, true, free, p.weekly.isNotEmpty(), booked).map { it.wire }, "$label outside")
            assertEquals(spans(c["both"]!!), CalendarSpans.intersect(free, booked.map { CalendarSpan(it.start - 7_200_000, it.end + 7_200_000) }), "$label both")
            assertEquals(c["asWeekly"]!!.jsonObject.let { CalendarPeople.WeeklyPick(it.num("weekday"), it.num("start_min"), it.num("end_min")) }, CalendarPeople.spanAsWeekly(p, s, zone), "$label as weekly")
            assertEquals(c["asEntry"]!!.jsonObject.let { CalendarPeople.EntryPick(it.str("start_date")!!, it.num("start_min"), it.str("end_date")!!, it.num("end_min")) }, CalendarPeople.spanAsEntry(s, zone), "$label as entry")
            assertEquals(span(c["picked"]!!), CalendarPeople.pickSpan(date, c.num("f"), c.num("to"), zone), "$label picked")
            assertEquals(c["time"]!!.jsonObject.let { CalendarPeople.PickedTime(it.ms("start"), it.ms("end"), it.bool("skipped"), it.bool("twice")) }, CalendarPeople.pickTime(date, c.num("f"), 60, zone), "$label time")
            for ((key, answered) in listOf("questionOpen" to emptyList(), "questionAnswered" to listOf("${p.homeZone ?: ""}>$zone"))) {
                val got = CalendarTravel.question(p, zone, now, answered)
                val want = c[key]!!.let { if (it is JsonNull) null else it.jsonObject }?.let { q ->
                    CalendarTravel.Question(
                        CalendarTravel.Kind.entries.first { it.wire == q.str("kind") }, q.str("key")!!, q.str("zone")!!, q.str("expected"), q.str("trip_id"),
                        q["example"]!!.let { if (it is JsonNull) null else it.jsonObject }?.let { CalendarTravel.Example(it.str("clock")!!, it.str("moment")!!, it.str("before")!!) },
                    )
                }
                assertEquals(want, got, "$label $key")
                if (got != null) questions++
            }
            assertEquals(c.list("still").map { it.jsonPrimitive.content }, CalendarTravel.answeredStill(p, zone, now, listOf("x")), "$label still")
            assertEquals(c.list("groups").map { g -> (g as JsonArray).map { it.jsonPrimitive.content } }, CalendarPeople.groupWeekly(p.weekly).map { g -> listOf(CalendarLabels.weekdaysText(g.map { it.weekday }), g.joinToString(",") { it.id }) }, "$label groups")
            assertEquals(c.list("trips").map { it.jsonPrimitive.content }, p.trips.map { CalendarLabels.tripText(it.startDate, it.endDate, date) }, "$label trips")
            assertEquals(c.str("week"), CalendarLabels.weekText(CalendarZones.weekDates(date)), "$label week")
            assertEquals(c.str("ahead"), theirZone?.let { CalendarZones.aheadText(zone, it, now) }, "$label ahead")
            assertEquals(c.list("same").map { it.jsonPrimitive.boolean }, ZONES.map { CalendarZones.sameClock(it, zone, now) }, "$label same clock")
            assertEquals(c.list("dayText").map { it.jsonPrimitive.content }, DAYS.map { CalendarLabels.dateTextFrom(it, date) }, "$label day text")
        }
        assertTrue(questions > 80, "enough travel questions ($questions)")
    }

    @Test
    fun textAndNames() {
        for (o in root.list("clocks").map { it.jsonObject }) assertEquals(o.numOrNull("r"), CalendarZones.parseClock(o.str("s")), "clock ${o["s"]}")
        for (o in root.list("clockTexts").map { it.jsonObject }) assertEquals(o.str("r"), CalendarZones.clockText(o.num("m")))
        for (o in root.list("same").map { it.jsonObject }) {
            val got = listOf("Asia/Jerusalem" to "Europe/Athens", "Europe/Paris" to "Europe/Berlin", "Asia/Beirut" to "Europe/Athens").map { (a, b) -> CalendarZones.sameClock(a, b, o.ms("at")) }
            assertEquals(o.list("r").map { it.jsonPrimitive.boolean }, got, "same clock at ${o["at"]}")
            assertEquals(listOf(false, true), got.take(2), "Jerusalem and Athens never, Paris and Berlin always")
        }
        for (o in root.list("ends").map { it.jsonObject }) assertEquals(o.list("r").map { it.jsonPrimitive.content }, listOf(CalendarZones.addDays(o.str("d")!!, 1), CalendarZones.addDays(o.str("d")!!, -1)))
        for (o in root.list("dates").map { it.jsonObject }) assertEquals(o.bool("r"), CalendarZones.isDateKey(o.str("s")), "date ${o["s"]}")
        for (o in root.list("cities").map { it.jsonObject }) assertEquals(o.str("r"), CalendarZones.zoneCity(o.str("z")!!))
        for (o in root.list("canonical").map { it.jsonObject }) {
            val got = CalendarZones.canonicalZone(o.str("z"))
            assertEquals(o.bool("r") to o.bool("utc"), (got != null) to (got == "UTC"), "zone ${o["z"]}")
        }
    }

    private companion object {
        val ZONES = listOf("Europe/London", "America/New_York", "Asia/Shanghai", "Pacific/Auckland", "Asia/Kathmandu", "Australia/Lord_Howe", "Asia/Tokyo", "America/Los_Angeles", "Europe/Lisbon", "UTC", "Asia/Jerusalem", "Europe/Athens")
        val DAYS = listOf("2027-03-14", "2027-03-28", "2027-04-04", "2027-09-26", "2027-10-03", "2027-10-31", "2027-11-07", "2027-01-05", "2026-12-31", "2028-02-29")
    }
}
