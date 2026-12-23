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
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** "Use the app as" (shared/nav/appMode.ts): the layout rule, its tabs, the landing page and the summary line. */
class AppModeParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "app-mode.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content
    private fun layout(s: String?) = AppModes.Layout.parse(s) ?: fail("unknown layout $s")

    @Test
    fun layouts() {
        val rows = fixture()["cases"]!!.jsonArray.map { it.jsonObject }
        assertTrue(rows.size > 1000)
        for (r in rows) {
            val setting = AppModes.Mode.parse(r["stored"].str)
            assertEquals(r["setting"].str, setting?.wire)
            val got = AppModes.resolveLayout(
                setting = setting,
                accountRole = r["accountRole"].str,
                hasStudents = r["hasStudents"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.boolean },
                deckCount = r["deckCount"]!!.jsonPrimitive.int,
                dueCount = r["dueCount"]!!.jsonPrimitive.int,
                countsLoading = r["countsLoading"]!!.jsonPrimitive.boolean,
                lastKnown = AppModes.Layout.parse(r["lastKnown"].str),
            )
            assertEquals(r["layout"].str, got.wire, r.toString())
            assertEquals(r["tutorApp"]!!.jsonPrimitive.boolean, AppModes.isTutorApp(r["accountRole"].str, setting), r.toString())
        }
    }

    @Test
    fun tabsLandingAndWords() {
        val f = fixture()
        val tabs = f["tabs"]!!.jsonObject
        assertEquals(tabs.keys.toList(), AppModes.Layout.entries.map { it.wire })
        for (l in AppModes.Layout.entries) assertEquals(tabs[l.wire]!!.jsonArray.map { it.str }, l.tabs)
        for (r in f["parsedLayouts"]!!.jsonArray.map { it.jsonObject }) assertEquals(r["layout"].str, AppModes.Layout.parse(r["value"].str)?.wire)
        assertEquals(
            f["options"]!!.jsonArray.map { it.jsonObject["value"].str to it.jsonObject["label"].str },
            AppModes.OPTIONS.map { (it.first?.wire ?: "") to it.second },
        )
        for (r in f["landing"]!!.jsonArray.map { it.jsonObject }) assertEquals(r["landing"].str, AppModes.landing(r["pref"].str, layout(r["layout"].str)))
        for (r in f["summaries"]!!.jsonArray.map { it.jsonObject }) assertEquals(r["summary"].str, AppModes.summary(AppModes.Mode.parse(r["stored"].str), layout(r["layout"].str)))
    }
}
