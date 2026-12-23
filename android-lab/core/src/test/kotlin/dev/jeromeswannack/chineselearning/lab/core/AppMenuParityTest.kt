package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** More, Settings and their search (shared/nav/menu.ts): the same entries, rules, shortcuts and results as the web. */
class AppMenuParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "app-menu.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content
    private fun JsonObject.s(k: String): String = this[k].str ?: fail("no $k in $this")
    private fun JsonObject.b(k: String): Boolean = this[k]!!.jsonPrimitive.boolean
    private fun rows(k: String) = fixture[k]!!.jsonArray.map { it.jsonObject }
    private fun strings(e: JsonElement?) = (e as JsonArray).map { it.str!! }
    private fun rule(s: String) = AppMenu.Rule.valueOf(s.uppercase())
    private fun app(s: String?) = s?.let { AppMenu.App.valueOf(it.uppercase()) }
    private fun context(o: JsonObject) = AppMenu.Context(
        layout = AppModes.Layout.parse(o.s("layout"))!!, hasStudents = o.b("hasStudents"), isAdmin = o.b("isAdmin"), hasLibrary = o.b("hasLibrary"), app = app(o.s("app"))!!,
    )

    @Test
    fun theSameEntries() {
        assertEquals(rows("groups").map { AppMenu.Group(it.s("id"), it.s("icon"), it.s("label")) }, AppMenu.GROUPS)
        assertEquals(rows("categories").map { AppMenu.Category(it.s("id"), it.s("icon"), it.s("label"), it.s("hint")) }, AppMenu.CATEGORIES)
        val items = rows("items").map {
            AppMenu.Item(
                it.s("id"), it.s("group"), it.s("icon"), it.s("label"), it.s("to"), zh = it["zh"].str, desc = it["desc"].str, external = it.b("external"),
                experiment = it.b("experiment"), show = rule(it.s("show")), app = app(it["app"].str), keywords = it.s("keywords"),
            )
        }
        items.zip(AppMenu.ITEMS).forEach { (web, lab) -> assertEquals(web, lab) }
        assertEquals(items.size, AppMenu.ITEMS.size, "an item is missing in AppMenu.ITEMS or shared/nav/menu.ts")
        val settings = rows("settings").map { AppMenu.Setting(it.s("id"), it.s("category"), it.s("label"), rule(it.s("show")), app(it["app"].str), it.s("keywords")) }
        settings.zip(AppMenu.SETTINGS).forEach { (web, lab) -> assertEquals(web, lab) }
        assertEquals(settings.size, AppMenu.SETTINGS.size, "a setting is missing in AppMenu.SETTINGS or shared/nav/menu.ts")
    }

    @Test
    fun whoSeesWhat() {
        for (v in rows("views")) {
            val c = context(v["context"]!!.jsonObject)
            assertEquals(strings(v["items"]), AppMenu.visibleItems(c).map { "${it.group}/${it.id}" }, "$c")
            assertEquals(strings(v["settings"]), AppMenu.visibleSettings(c).map { it.id }, "$c")
            val groups = AppMenu.visibleGroups(c)
            assertEquals(v["groups"]!!.jsonArray.map { it.jsonObject.s("id") to it.jsonObject.s("hint") }, groups.map { it.id to it.hint }, "$c")
            for (g in v["groups"]!!.jsonArray.map { it.jsonObject }) {
                val (main, experiments) = AppMenu.groupItems(g.s("id"), c)
                assertEquals(strings(g["main"]) to strings(g["experiments"]), main.map { it.id } to experiments.map { it.id }, "$c ${g.s("id")}")
            }
            assertEquals(
                v["categories"]!!.jsonArray.map { it.jsonObject.s("id") to strings(it.jsonObject["settings"]) },
                AppMenu.visibleCategories(c).map { cat -> cat.id to AppMenu.categorySettings(cat.id, c).map { it.id } }, "$c",
            )
        }
    }

    @Test
    fun search() {
        for (k in rows("keys")) assertEquals(k.s("key"), AppMenu.searchKey(k.s("query")), "key of “${k.s("query")}”")
        val cases = rows("searches")
        assertTrue(cases.size > 2000)
        for (r in cases) {
            val c = context(r["context"]!!.jsonObject)
            val want = r["hits"]!!.jsonArray.map { it.jsonObject }.map {
                AppMenu.Hit(it.s("kind"), it.s("id"), it.s("icon"), it.s("label"), it.s("place"), it.s("to"), it["zh"].str, it.b("external"))
            }
            assertEquals(want, AppMenu.search(r.s("query"), c), "“${r.s("query")}” for $c")
        }
    }

    private fun recents(e: JsonElement?) = (e as JsonArray).map { AppMenu.Recent(it.jsonArray[0].str!!, it.jsonArray[1].jsonPrimitive.long) }

    @Test
    fun shortcuts() {
        for (w in rows("walks")) {
            val c = context(w["context"]!!.jsonObject)
            var r = recents(w["start"])
            fun check(want: JsonObject) {
                val s = AppMenu.shortcuts(c, r)
                assertEquals(strings(want["pinned"]) to strings(want["recent"]), s.pinned.map { it.id } to s.recent.map { it.id }, "$c $r")
            }
            check(w["first"]!!.jsonObject)
            for (step in w["steps"]!!.jsonArray.map { it.jsonObject }) {
                r = AppMenu.recordUse(c, r, step.s("id"), step["at"]!!.jsonPrimitive.long)
                assertEquals(recents(step["recents"]), r, "$c after ${step.s("id")}")
                check(step)
            }
        }
    }

    @Test
    fun summaries() {
        for (r in rows("summaries")) {
            assertEquals(
                r["summary"]!!.jsonObject.mapValues { it.value.str },
                AppMenu.settingsSummary(3, 6, r.s("claudeLanguage"), AppModes.Layout.parse(r.s("layout"))!!, r.s("startOn")),
            )
        }
    }
}
