package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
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

/** The feel and look of an answer reproduce shared/study/{studyFeel,rightMoment,resultState}.ts (parity/fixtures/study-feel.ts). */
class StudyFeelParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "study-feel.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content

    @Test
    fun takesAndVibration() {
        val f = fixture()
        for (c in f["takes"]!!.jsonArray) assertEquals(c.jsonObject["feel"]!!.str, StudyFeel.sentenceTake(c.jsonObject["result"]!!.str!!), c.toString())
        assertEquals(f["vibration"]!!.jsonObject.mapValues { e -> e.value.jsonArray.map { it.jsonPrimitive.long } }, StudyFeel.VIBRATION)
    }

    /** The "right" moment (shared/study/rightMoment.ts): which feel, how big, animated or not — every case. */
    @Test
    fun rightMoments() {
        val cases = fixture()["moments"]!!.jsonArray
        assertTrue(cases.size >= 12)
        for (c in cases) {
            val o = c.jsonObject
            val m = o["moment"]!!.jsonObject
            val got = RightMoment.of(o["where"]!!.str!!, o["reduceMotion"]!!.jsonPrimitive.boolean, o["celebrated"]!!.jsonPrimitive.boolean)
            assertEquals(RightMoment.Moment(m["feel"]!!.str, m["confetti"]!!.jsonPrimitive.int, m["durationMs"]!!.jsonPrimitive.int, m["animate"]!!.jsonPrimitive.boolean), got, o.toString())
        }
    }

    /** The one result state (shared/study/resultState.ts): every verdict word → its state, the icons, the surface. */
    @Test
    fun resultStates() {
        val f = fixture()["resultStates"]!!.jsonObject
        assertEquals(f["states"]!!.jsonArray.map { it.str }, ResultState.STATES)
        for (s in ResultState.STATES) assertEquals(f["icons"]!!.jsonObject[s]!!.str, ResultState.ICON[s], s)
        val surface = f["surface"]!!.jsonObject
        assertEquals(surface["border"]!!.jsonPrimitive.content.toFloat(), ResultState.SURFACE_BORDER)
        assertEquals(surface["tint"]!!.jsonPrimitive.content.toFloat(), ResultState.SURFACE_TINT)
        assertEquals(surface["borderWidth"]!!.jsonPrimitive.int, ResultState.SURFACE_BORDER_WIDTH)
        assertEquals(surface["radius"]!!.jsonPrimitive.int, ResultState.SURFACE_RADIUS)
        for (c in f["verdicts"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["state"]!!.str, ResultState.of(o["verdict"]!!.str), o.toString())
        }
    }
}
