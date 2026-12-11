package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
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

/** 🕘 GameHistory reproduces shared/call-activities/gameHistory.ts (parity/fixtures/game-history.ts). */
class GameHistoryParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "game-history.json").readText()).jsonObject
    }
    private val j = Json { ignoreUnknownKeys = true }

    @Test fun everyCase() {
        val cases = root["cases"]!!.jsonArray
        assertTrue(cases.size >= 100)
        val games = CallGames.menuGames()
        var some = 0
        for (c in cases) {
            val o = c.jsonObject
            val plays = o["plays"]!!.jsonArray.map { j.decodeFromJsonElement(GameHistory.Play.serializer(), it) }
            val items = o["feedback"]!!.jsonArray.map { j.decodeFromJsonElement(GameHistory.Item.serializer(), it) }
            val h = GameHistory.History(plays, items)
            assertEquals(o["to_go_over"]!!.jsonArray.map { it.jsonPrimitive.boolean }, items.map(GameHistory::isToGoOver), "toGoOver $o")
            assertEquals(o["go_over"]!!.jsonArray.map { it.jsonPrimitive.content }, GameHistory.goOverItems(items).map { it.id }, "goOverItems $o")
            val counts = GameHistory.goOverCounts(items)
            assertEquals(o["counts"]!!.jsonObject.mapValues { it.value.jsonPrimitive.int }, counts, "counts $o")
            for ((cat, n) in o["categories"]!!.jsonObject) assertEquals(n.jsonPrimitive.int, GameHistory.categoryGoOver(games, counts, cat), "category $cat $o")
            for ((game, list) in o["history"]!!.jsonObject) {
                val want = list.jsonArray.map { e -> e.jsonObject["session"]!!.jsonPrimitive.content to e.jsonObject["items"]!!.jsonArray.map { it.jsonPrimitive.content } }
                assertEquals(want, GameHistory.historyOf(h, game).map { it.play.sessionId to it.items.map { i -> i.id } }, "history $game $o")
                if (want.isNotEmpty()) some++
            }
            val played = o["played"]!!.jsonArray.map {
                val p = it.jsonObject
                GameHistory.PlayedGame(p["activity_id"]!!.jsonPrimitive.content, p["title"]!!.jsonPrimitive.content, p["plays"]!!.jsonPrimitive.int, p["last_played_at"]!!.jsonPrimitive.long, p["to_go_over"]!!.jsonPrimitive.int)
            }
            assertEquals(played, GameHistory.playedGames(h), "played $o")
            assertEquals(o["where"]!!.jsonArray.map { it.jsonPrimitive.content }, plays.map(GameHistory::playWhere), "where $o")
            assertEquals(o["stars"]!!.jsonArray.map { it.jsonPrimitive.content }, plays.map(GameHistory::playStars), "stars $o")
            val marks = o["marks"]!!.jsonObject.mapValues { it.value.jsonPrimitive.boolean }
            assertEquals(o["resolved"]!!.jsonArray.map { it.jsonPrimitive.boolean }, GameHistory.withResolved(items, marks).map { it.resolved }, "resolved $o")
        }
        assertTrue(some > 50, "some $some")
    }
}
