package dev.jeromeswannack.chineselearning.lab.core.calls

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

/** 🎲 CallGames reproduces shared/call-activities/games.ts (parity/fixtures/call-games.ts). */
class CallGamesParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "call-games.json").readText()).jsonObject
    }
    private val j = Json { ignoreUnknownKeys = true }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun int(e: JsonElement?): Int? = if (e == null || e is JsonNull) null else e.jsonPrimitive.int
    private fun ids(e: JsonElement?) = e!!.jsonArray.map { it.jsonPrimitive.content }
    private fun result(o: JsonObject) = j.decodeFromJsonElement(ActivityRoundResult.serializer(), o)
    private fun score(e: JsonElement?): CallGames.Score? = if (e == null || e is JsonNull) null else e.jsonObject.let {
        CallGames.Score(int(it["stars"])!!, int(it["pct"])!!, int(it["right"])!!, int(it["total"])!!, int(it["english"])!!, int(it["penalty"])!!)
    }

    @Test fun categoriesAndMenu() {
        assertEquals(
            root["categories"]!!.jsonArray.map { val o = it.jsonObject; CallGames.Category(str(o["id"])!!, str(o["emoji"])!!, str(o["name"])!!, str(o["zh"])!!, str(o["group"])!!) },
            CallGames.CATEGORIES,
        )
        assertEquals(root["groups"]!!.jsonArray.map { val o = it.jsonObject; CallGames.Group(str(o["id"])!!, str(o["name"])!!, str(o["zh"])!!) }, CallGames.GROUPS)
        assertEquals(ids(root["catalogue_ids"]), ActivityCatalogue.ALL.map { it.id })
        val games = CallGames.menuGames()
        assertEquals(
            root["games"]!!.jsonArray.map {
                val o = it.jsonObject
                CallGames.MenuGame(str(o["id"])!!, str(o["kind"])!!, str(o["emoji"])!!, str(o["title"])!!, str(o["title_zh"]), str(o["level"])!!, str(o["summary"])!!, str(o["category"])!!, int(o["travel_step"]))
            },
            games,
        )
        for (c in root["category_of"]!!.jsonArray) {
            val o = c.jsonObject
            val out = o["out"]!!.jsonObject
            assertEquals(str(out["category"])!! to int(out["travel_step"]), CallGames.categoryOf(str(o["id"])!!, str(o["kind"])!!, str(o["category"]), int(o["travel_step"])), "categoryOf $o")
        }
        for (c in root["in_category"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(ids(o["games"]), CallGames.gamesIn(games, str(o["id"])!!).map { it.id }, "gamesIn $o")
        }
        for (c in root["search"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(ids(o["out"]), CallGames.search(games, str(o["q"])!!).map { it.id }, "search $o")
        }
    }

    @Test fun stars() {
        root["stars_for"]!!.jsonArray.forEachIndexed { total, row ->
            row.jsonArray.forEachIndexed { right, v -> assertEquals(v.jsonPrimitive.int, CallGames.starsFor(right, total), "starsFor($right, $total)") }
        }
        assertEquals(ids(root["star_text"]), listOf(-1, 0, 1, 2, 3, 4).map { CallGames.starText(it) })
        val sessions = root["sessions"]!!.jsonArray
        assertTrue(sessions.size >= 300)
        for (s in sessions) {
            val o = s.jsonObject
            val kind = str(o["kind"])!!
            val results = o["results"]!!.jsonArray.map { result(it.jsonObject) }
            val round = int(o["round"])!!
            val english = o["english"]!!.jsonArray.map { j.decodeFromJsonElement(GameEnglishFlag.serializer(), it) }
            assertEquals(o["round_stars"]!!.jsonArray.map { int(it) }, results.map { CallGames.roundStars(kind, it) }, "roundStars $o")
            assertEquals(score(o["best"]), CallGames.sessionBest(kind, results, english), "sessionBest $o")
            assertEquals(score(o["play"]), CallGames.playScore(kind, results, round, english), "playScore $o")
            assertEquals(o["new_best"]!!.jsonPrimitive.boolean, CallGames.isNewBest(int(o["before"]), kind, results, round, english), "isNewBest $o")
            assertEquals(int(o["lost"]), CallGames.englishStarsLost(kind, results, english), "englishStarsLost $o")
        }
    }

    @Test fun menuTotals() {
        val games = CallGames.menuGames()
        for (c in root["bests_cases"]!!.jsonArray) {
            val o = c.jsonObject
            val bests = o["bests"]!!.jsonArray.map { j.decodeFromJsonElement(CallGames.GameBest.serializer(), it) }.associateBy { it.activityId }
            for (cat in o["categories"]!!.jsonArray) {
                val k = cat.jsonObject
                assertEquals(CallGames.CategoryStars(int(k["count"])!!, int(k["stars"])!!, int(k["possible"])!!), CallGames.categoryStars(games, str(k["id"])!!, bests), "categoryStars $k")
            }
            assertEquals(ids(o["recent"]), CallGames.recentGames(games, bests).map { it.id })
            assertEquals(ids(o["recent3"]), CallGames.recentGames(games, bests, 3).map { it.id })
        }
    }
}
