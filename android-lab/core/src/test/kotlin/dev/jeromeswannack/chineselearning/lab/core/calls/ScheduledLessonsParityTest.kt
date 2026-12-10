package dev.jeromeswannack.chineselearning.lab.core.calls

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
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** Scheduled lessons: the banner window / next lesson reproduce shared/calls/scheduledLessons.ts (parity/fixtures/scheduled-lessons.ts). */
class ScheduledLessonsParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "scheduled-lessons.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content

    @Test
    fun constants() {
        val c = root["constants"]!!.jsonObject
        assertEquals(c["LESSON_BANNER_LEAD_MS"]!!.jsonPrimitive.long, ScheduledLessons.LESSON_BANNER_LEAD_MS)
        assertEquals(c["DEFAULT_LESSON_MINUTES"]!!.jsonPrimitive.int, ScheduledLessons.DEFAULT_LESSON_MINUTES)
        assertEquals(c["MAX_WEEKLY_REPEAT"]!!.jsonPrimitive.int, ScheduledLessons.MAX_WEEKLY_REPEAT)
        for (o in root["clamp"]!!.jsonArray.map { it.jsonObject }) {
            val v = o["v"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.double }
            assertEquals(o["r"]!!.jsonPrimitive.int, ScheduledLessons.clampLessonMinutes(v), "clamp $v")
        }
        for (o in root["names"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(str(o["r"]), ScheduledLessons.lessonFirstName(str(o["n"])), "name ${o["n"]}")
        }
    }

    @Test
    fun bannerAndNextMatchTypeScript() {
        var shown = 0
        var soon = 0
        for ((i, c) in root["cases"]!!.jsonArray.withIndex()) {
            val o = c.jsonObject
            val lessons = o["lessons"]!!.jsonArray.map {
                val l = it.jsonObject
                ScheduledLessons.Lesson(str(l["id"])!!, str(l["relationship_id"])!!, str(l["starts_at"])!!, l["duration_minutes"]!!.jsonPrimitive.double, str(l["other_user_name"]))
            }
            val dismissed = o["dismissed"]!!.jsonArray.map { it.jsonPrimitive.content }
            val hidden = o["hidden"]!!.jsonArray.map { it.jsonPrimitive.content }
            val rel = str(o["relationship_id"])
            for (a in o["at"]!!.jsonArray.map { it.jsonObject }) {
                val now = a["now"]!!.jsonPrimitive.long
                val got = ScheduledLessons.pickLessonBanner(lessons, now, dismissed, hidden, rel)
                val want = a["banner"]!!
                if (want is JsonNull) {
                    assertEquals(null, got, "case $i at $now")
                } else {
                    val w = want.jsonObject
                    shown++
                    if (str(w["phase"]) == "soon") soon++
                    assertEquals(str(w["lesson_id"]), got?.lessonId, "case $i at $now id")
                    assertEquals(str(w["relationship_id"]), got?.relationshipId, "case $i rel")
                    assertEquals(str(w["phase"]), got?.phase?.wire, "case $i phase")
                    assertEquals(str(w["title"]), got?.title, "case $i title")
                    assertEquals(str(w["name"]), got?.name, "case $i name")
                    assertEquals(w["start_ms"]!!.jsonPrimitive.long, got?.startMs, "case $i start")
                    assertEquals(w["end_ms"]!!.jsonPrimitive.long, got?.endMs, "case $i end")
                }
                assertEquals(str(a["next"]), ScheduledLessons.nextLesson(lessons, now, rel)?.id, "case $i next at $now")
                assertEquals(a["upcoming"]!!.jsonArray.map { it.jsonPrimitive.content }, ScheduledLessons.upcomingLessons(lessons, now).map { it.id }, "case $i upcoming")
                assertEquals(a["open"]!!.jsonArray.map { it.jsonPrimitive.boolean }, lessons.map { ScheduledLessons.lessonBannerOpen(it, now) }, "case $i open")
            }
        }
        assertTrue(shown > 200, "enough banners shown ($shown)")
        assertTrue(soon > 20, "enough 'soon' banners ($soon)")
    }
}
