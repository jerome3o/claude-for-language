package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.robolectric.annotation.Config
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.longClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.mahjong.LastEvent
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongAction
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongBot
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongEngine
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongGame
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongViews
import dev.jeromeswannack.chineselearning.lab.core.mahjong.Meld
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityActions
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityTile
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * 🀄 Mahjong in the Lab app (docs/MAHJONG.md): the lobby and rules sheet, a hand mid-game with two and four seats, a
 * claim prompt, the win screen, solo practice and the in-call tile — and the touches: tap twice to throw, hold for the
 * tile's name, the room gets a well-formed op.
 */
class MahjongScreenshots : LabScreenshotTest() {
    private fun rules(seats: Int, preset: String = "northeast") = MahjongRulesKit.fix(MahjongRulesKit.preset(preset).copy(claimMs = 0), seats)

    /** Bots play until [stop] says so (human seat 0 included), from a fixed seed. */
    private fun played(seats: Int, seed: String, preset: String = "northeast", stop: (MahjongGame) -> Boolean): MahjongGame {
        var g = MahjongEngine.newGame("g-$seed", seed, rules(seats, preset), seats)!!
        var guard = 0
        while (!stop(g) && guard++ < 600) {
            val seat = MahjongEngine.seatsToAct(g).firstOrNull() ?: break
            g = MahjongEngine.apply(g, seat, MahjongBot.action(g, seat)!!, 0) ?: break
        }
        return g
    }

    private val names2 = listOf("You", "王老师")
    private val names4 = listOf("Jerome", "王老师", "Jerome", "王老师")

    /** A full hand the strict table refuses (no 筒): no 胡 button, and the reason said right there. */
    @Test fun fullHandThatCannotWin() {
        fun game(preset: String): MahjongGame {
            val g = MahjongEngine.newGame("g", "s", rules(2, preset), 2)!!
            val mine = g.seat[0].copy(
                hand = "m8 m8 s3 s4 s5 z5 z5 z5".split(" "), drawn = "s5", flowers = emptyList(),
                melds = listOf(Meld("kong", listOf("z6", "z6", "z6", "z6"), false, 1, "z6"), Meld("chow", listOf("m7", "m8", "m9"), false, 1, "m8")),
            )
            return g.copy(phase = "play", turn = 0, claim = null, seat = listOf(mine) + g.seat.drop(1))
        }
        shoot("lab-mahjong-20-full-hand-no-win") {
            MahjongTable(MahjongViews.viewFor(game("northeast"), listOf(0)), names2, act = { _, _ -> }, nextHand = {}, now = { 0L }, inCall = true)
        }
        rule.onNodeWithTag("mj-blocked").performScrollTo().assertTextContains("A full hand, but 东北老规矩 also needs 三色全 sān sè quán: all three suits (no 筒).")
        rule.onAllNodesWithTag("mj-act-win").fetchSemanticsNodes().let { assertEquals(0, it.size) }
    }

    @Test fun lobbyInCall() = shoot("lab-mahjong-01-lobby") {
        Box(Modifier.padding(8.dp)) { MahjongLobby(2, rules(2), onChange = { _, _ -> }, onStart = {}, inCall = true) }
    }

    @Test fun rulesSheet() {
        compose.setContent { LabTheme { MahjongLobby(2, rules(2), onChange = { _, _ -> }, onStart = {}, inCall = true, initialSheet = true) } }
        compose.mainClock.advanceTimeBy(2_000)
        captureScreenRoboImage("screenshots/lab-mahjong-02-rules.png")
    }

    @Test fun twoSeatsMidGame() {
        val g = played(2, "lab-2", stop = { it.seat[0].discards.size >= 5 && it.phase == "play" && it.turn == 0 })
        shoot("lab-mahjong-03-two-seats") { MahjongTable(MahjongViews.viewFor(g, listOf(0)), names2, { _, _ -> }, {}, {}, inCall = true) }
    }

    @Test fun fourSeatsTwoHandsEach() {
        val g = played(4, "lab-4", stop = { it.seat[0].discards.size >= 3 && it.phase == "play" && (it.turn == 0 || it.turn == 2) })
        val v = MahjongViews.viewFor(g, listOf(0, 2))
        assertEquals(listOf(0, 2), v.me)
        assertEquals(null, v.seat[1].hand)
        shoot("lab-mahjong-04-four-seats") { MahjongTable(v, names4, { _, _ -> }, {}, {}, inCall = true) }
        compose.onNodeWithTag("mj-tab-0").assertIsDisplayed()
        compose.onNodeWithTag("mj-tab-2").assertIsDisplayed()
    }

    @Test fun claimPrompt() {
        var found: MahjongGame? = null
        for (i in 0 until 30) {
            val g = played(2, "lab-claim-$i", stop = { it.phase == "claim" && it.claim?.options?.getOrNull(0)?.let { o -> o.pung || o.chows.isNotEmpty() } == true })
            if (g.phase == "claim") { found = g; break }
        }
        val g = assertNotNull(found)
        shoot("lab-mahjong-05-claim") { MahjongTable(MahjongViews.viewFor(g, listOf(0)), names2, { _, _ -> }, {}, {}, inCall = true) }
        compose.onNodeWithTag("mj-claim").assertExists()
        compose.onNodeWithTag("mj-act-pass").assertExists()
    }

    @Test fun winScreen() {
        var found: MahjongGame? = null
        for (i in 0 until 20) {
            val g = played(2, "lab-win-$i", stop = { it.phase == "over" })
            if (g.result?.wins?.isNotEmpty() == true) { found = g; break }
        }
        val g = assertNotNull(found)
        shoot("lab-mahjong-06-win") { MahjongTable(MahjongViews.viewFor(g, listOf(0)), names2, { _, _ -> }, {}, {}, inCall = false) }
        compose.onNodeWithTag("mj-over").assertExists()
        compose.onNodeWithTag("mj-hand-name").assertExists()
    }

    @Test fun soloPracticeTapTwiceToThrowHoldForTheName() {
        val vm = MahjongSoloViewModel(null, botDelayMs = 60_000)
        vm.start(seed = "lab-solo")
        compose.setContent { LabTheme { MahjongSoloScreen(vm, onBack = {}) } }
        compose.mainClock.advanceTimeBy(1_000)
        compose.onRoot().captureRoboImage("screenshots/lab-mahjong-07-solo.png")
        // Hold a tile: its name in Chinese, pinyin and English.
        compose.onAllNodesWithTag("mj-hand-tile")[0].performTouchInput { longClick() }
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithTag("mj-tile-name").assertExists()
        // Tap the drawn tile twice: thrown.
        val before = vm.state.game!!.seat[0].discards.size
        compose.onNodeWithTag("mj-drawn-tile").performClick()
        compose.mainClock.advanceTimeBy(100)
        compose.onNodeWithTag("mj-drawn-tile").performClick()
        compose.mainClock.advanceTimeBy(100)
        assertEquals(before + 1, vm.state.game!!.seat[0].discards.size)
        // The bots play on until it's my turn again (or a claim / the end).
        var guard = 0
        while (vm.step() && guard++ < 50) Unit
        assertTrue(vm.state.game!!.phase == "over" || 0 in MahjongEngine.seatsToAct(vm.state.game!!))
    }

    @Test fun inCallTileSendsOps() {
        val g = MahjongEngine.newGame("g1", "lab-call", rules(4), 4)!!
        val raw = """{"session_id":"s1","spec":{"id":"mahjong","kind":"mahjong","title":"Mahjong","title_zh":"麻将","level":"elementary","topic":"Games","summary":"x","role_names":{"a":"Player A","b":"Player B"},"tutor_role":"b"},
            "phase":"play","round":0,"roles":{"a":"me","b":"tutor"},"host":"tutor","names":{"me":"Jerome","tutor":"王老师"},"results":[],"v":3,"updated_at":1,
            "data":{"mahjong":{"status":"playing","seats":4,"rules":${Json.encodeToString(dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRules.serializer(), g.rules)},"game_id":"g1","hands":0,"scores":[0,0,0,0],"log":[]}}}"""
        val s = CallActivities.parseSession(Json.parseToJsonElement(raw))!!
        val sent = mutableListOf<JsonObject>()
        compose.setContent {
            LabTheme { Box(Modifier.fillMaxSize()) { ActivityTile(s, "me", ActivityActions(mahjong = { sent += it }), mahjongView = MahjongViews.viewFor(g, listOf(0, 2))) } }
        }
        compose.mainClock.advanceTimeBy(1_500)
        compose.onRoot().captureRoboImage("screenshots/lab-mahjong-08-in-call.png")
        compose.onNodeWithTag("mj-drawn-tile").performClick()
        compose.mainClock.advanceTimeBy(100)
        compose.onNodeWithTag("mj-drawn-tile").performClick()
        compose.mainClock.advanceTimeBy(100)
        val op = sent.single()
        assertEquals("\"act\"", op["op"].toString())
        assertEquals("0", op["seat"].toString())
    }

    /** Bots play on from [from] until [stop]; returns every state on the way. */
    private fun onFrom(from: MahjongGame, stop: (MahjongGame) -> Boolean): MahjongGame {
        var g = from
        var guard = 0
        while (!stop(g) && guard++ < 600) {
            val seat = MahjongEngine.seatsToAct(g).firstOrNull() ?: break
            g = MahjongEngine.apply(g, seat, MahjongBot.action(g, seat)!!, 0) ?: break
        }
        return g
    }

    @Test fun midGameMeldsAndABubble() {
        // A table with melds on it; then the other seat throws — its tile slides to the river and it says it.
        var found: Pair<MahjongGame, MahjongGame>? = null
        for (i in 0 until 40) {
            val g = played(2, "lab-meld-$i", stop = { (it.seat[0].melds.size + it.seat[1].melds.size) >= 2 && it.phase == "play" && it.turn == 1 && it.seat[1].drawn != null })
            if (g.phase != "play" || g.turn != 1) continue
            val next = MahjongEngine.apply(g, 1, MahjongBot.action(g, 1)!!, 0) ?: continue
            if (next.seat[1].discards.size > g.seat[1].discards.size) { found = g to next; break }
        }
        val (before, after) = assertNotNull(found)
        var view by mutableStateOf(MahjongViews.viewFor(before, listOf(0)))
        compose.setContent { LabTheme { MahjongTable(view, names2, { _, _ -> }, {}, {}, inCall = true) } }
        compose.mainClock.advanceTimeBy(1_000)
        view = MahjongViews.viewFor(after, listOf(0))
        compose.mainClock.advanceTimeBy(700)
        compose.onRoot().captureRoboImage("screenshots/lab-mahjong-10-mid-game-bubble.png")
        compose.onNodeWithTag("mj-felt").assertIsDisplayed()
        compose.onNodeWithTag("mj-bubble").assertExists()
        compose.onNodeWithTag("mj-last").assertTextContains("王老师:", substring = true)
    }

    @Test fun theWinningHandLaysDown() {
        var found: Pair<MahjongGame, MahjongGame>? = null
        for (i in 0 until 20) {
            val g = played(2, "lab-lay-$i", stop = { it.phase == "over" })
            if (g.result?.wins?.isNotEmpty() != true) continue
            // The state just before: replay to one step short.
            var prev = MahjongEngine.newGame("g-lab-lay-$i", "lab-lay-$i", rules(2), 2)!!
            var guard = 0
            while (guard++ < 600) {
                val seat = MahjongEngine.seatsToAct(prev).firstOrNull() ?: break
                val n = MahjongEngine.apply(prev, seat, MahjongBot.action(prev, seat)!!, 0) ?: break
                if (n.phase == "over") { found = prev to n; break }
                prev = n
            }
            if (found != null) break
        }
        val (before, after) = assertNotNull(found)
        var view by mutableStateOf(MahjongViews.viewFor(before, listOf(0)))
        compose.setContent { LabTheme { MahjongTable(view, names2, { _, _ -> }, {}, {}, inCall = false) } }
        compose.mainClock.advanceTimeBy(1_000)
        view = MahjongViews.viewFor(after, listOf(0))
        // The hands lie down on the table first; the score sheet comes up after.
        compose.mainClock.advanceTimeBy(1_300)
        compose.onRoot().captureRoboImage("screenshots/lab-mahjong-11-lay-down.png")
        compose.onNodeWithTag("mj-show-score").assertExists()
        compose.mainClock.advanceTimeBy(1_000)
        compose.onNodeWithTag("mj-over").assertExists()
        compose.onNodeWithTag("mj-peek").performClick()
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithTag("mj-over").assertDoesNotExist()
    }

    @Test fun phraseStripSaysWhatToSay() {
        val g = played(2, "lab-phr", stop = { it.phase == "play" && it.turn == 0 && it.seat[0].drawn != null && it.seat[0].discards.size >= 3 })
        val events = mutableListOf<Pair<String, Map<String, Any?>>>()
        shoot("lab-mahjong-12-phrases") { MahjongTable(MahjongViews.viewFor(g, listOf(0)), names2, { _, _ -> }, {}, {}, inCall = true, track = { e, p -> events += e to p }) }
        compose.onNodeWithTag("mj-phrases").assertExists()
        compose.onNodeWithTag("mj-phrase-my_turn").performClick()
        compose.mainClock.advanceTimeBy(100)
        assertEquals("mahjong.phrase_play", events.last().first)
        assertEquals("my_turn", events.last().second["phrase"])
        // 🔊 is off by default in a call; turning it on is tracked.
        compose.onNodeWithTag("mj-announce").performClick()
        compose.mainClock.advanceTimeBy(100)
        assertEquals("mahjong.announce_toggle" to mapOf<String, Any?>("on" to true, "in_call" to true), events.last())
    }

    @Config(qualifiers = LabScreenshotTest.UNFOLDED)
    @Test fun fourSeatsUnfolded() {
        val g = played(4, "lab-4u", stop = { it.seat[0].discards.size >= 6 && it.phase == "play" && (it.turn == 0 || it.turn == 2) })
        shoot("lab-mahjong-13-four-seats-unfolded") { MahjongTable(MahjongViews.viewFor(g, listOf(0, 2)), names4, { _, _ -> }, {}, {}, inCall = true) }
    }

    /** The money table, one tap from winning: 混一色, a flower, an open kong of East, and seat 0 deals. */
    private fun almostWon(id: String = "g-money"): MahjongGame {
        val g = MahjongEngine.newGame(id, "lab-money", rules(4, "northeast_money"), 4)!!
        val seats = g.seat.map { it.deepCopy() }
        seats[0].hand = MahjongTiles.sortTiles("m1 m2 m3 m4 m5 m6 m7 m7 m7 z5 z5".split(" "))
        seats[0].drawn = "m6"
        seats[0].flowers = listOf("f1")
        seats[0].melds = listOf(Meld("kong", listOf("z1", "z1", "z1", "z1"), false, 2, "z1"))
        for (i in 0..3) seats[i].discards = listOf(listOf("s2"), listOf("s1", "z4"), listOf("z1", "p9"), listOf("p1"))[i]
        seats[2].taken = listOf(0)
        return g.copy(seat = seats, wall = g.wall.take(60), last = LastEvent(0, "draw"))
    }

    @Test fun moneyLobby() = shoot("lab-mahjong-14-money-lobby") {
        Box(Modifier.padding(8.dp)) { MahjongLobby(2, MahjongRulesKit.preset("northeast_money"), onChange = { _, _ -> }, onStart = {}, inCall = false, seatLabels = "You + 1 bot" to "You + 3 bots") }
    }

    /** The win at the money table: (1 + 1 + 2) × 2 × 2 = 16 from each of the three. */
    private fun moneyWin(name: String, names: List<String>, me: List<Int>, inCall: Boolean, scrollTo: String? = null) {
        val g = MahjongEngine.apply(almostWon(), 0, MahjongAction("win"), 0)!!
        assertEquals(listOf(48, -16, -16, -16), g.result!!.deltas)
        compose.setContent { LabTheme { MahjongTable(MahjongViews.viewFor(g, me), names, { _, _ -> }, {}, {}, inCall = inCall) } }
        compose.mainClock.advanceTimeBy(2_000)
        if (scrollTo != null) {
            compose.onNodeWithTag(scrollTo).performScrollTo()
            compose.mainClock.advanceTimeBy(500)
        }
        compose.onRoot().captureRoboImage("screenshots/$name.png")
        for (id in listOf("base", "flower_tile", "wind_kong_open", "half_flush", "dealer")) compose.onNodeWithTag("mj-step-$id").assertExists()
        compose.onNodeWithText("每家给十六块").assertExists()
        compose.onNodeWithText("一共四十八块").assertExists()
        compose.onNodeWithTag("mj-win-item").assertDoesNotExist()
    }

    @Test fun moneyWinScreen() = moneyWin("lab-mahjong-15-money-win", listOf("You") + MAHJONG_BOTS, listOf(0), inCall = false)

    @Test fun moneyWinInACallTwoHandsEach() {
        moneyWin("lab-mahjong-16-money-win-in-call", listOf("You", "王老师", "You", "王老师"), listOf(0, 2), inCall = true, scrollTo = "mj-totals")
        // My other hand pays my winning one: +48 − 16 against her −32.
        compose.onNodeWithText("You +32 块").assertExists()
        compose.onNodeWithText("王老师 -32 块").assertExists()
    }

    private fun guide(name: String, tab: String, dark: Boolean = false, scrollTo: String? = null, n: Int = 0, act: () -> Unit = {}): List<Pair<String, Map<String, Any?>>> {
        val events = mutableListOf<Pair<String, Map<String, Any?>>>()
        val place = MoneyPlace(org.robolectric.RuntimeEnvironment.getApplication()).also { it.n = n }
        compose.setContent { LabTheme(dark = dark) { MahjongGuideSheet(onClose = {}, inCall = false, from = "table", voice = null, track = { e, p -> events += e to p }, initialTab = tab, myMove = tab == "hands", place = place) } }
        compose.mainClock.advanceTimeBy(2_000)
        act()
        if (scrollTo != null) compose.onNodeWithTag(scrollTo).performScrollTo()
        compose.mainClock.advanceTimeBy(1_500)
        captureScreenRoboImage("screenshots/$name.png")
        return events
    }

    @Test fun guideHands() {
        val events = guide("lab-mahjong-17-guide-hands", "hands")
        assertEquals("mahjong.guide_open" to mapOf<String, Any?>("tab" to "hands", "from" to "table", "in_call" to false), events.first())
        compose.onNodeWithText("七小对儿").assertExists()
        compose.onNodeWithText("Seven pairs. Seven pairs win too, with no chow and no pung.").assertDoesNotExist()
        compose.onAllNodesWithTag("mj-en")[0].performClick()
        compose.mainClock.advanceTimeBy(200)
        compose.onNodeWithText("Seven pairs. Seven pairs win too, with no chow and no pung.").assertExists()
        compose.onNodeWithTag("mj-guide-move").assertExists()
    }

    @Test fun guideHandsDark() { guide("lab-mahjong-18-guide-hands-dark", "hands", dark = true, scrollTo = "mj-guide-thirteen_orphans") }

    @Test fun guideWays() { guide("lab-mahjong-19-guide-ways", "ways") }

    @Test fun guideMoney() { guide("lab-mahjong-20-guide-money", "money") }

    /** 上家点炮，你胡清一色，还有两张花儿 → (1 + 2) × 2 = 6; a wrong tap shows the right one and the working. */
    private fun practice(name: String, dark: Boolean) {
        val events = guide(name, "practice", dark = dark, n = 13) {
            compose.onNodeWithTag("mj-question").assertTextContains("上家点炮，你胡清一色，还有两张花儿。")
            compose.onNodeWithTag("mj-option-7").performScrollTo().performClick()
            compose.mainClock.advanceTimeBy(1_000)
        }
        assertEquals("mahjong.money_answer" to mapOf<String, Any?>("set" to "flowers", "ask" to "each", "right" to false, "in_call" to false), events.last())
        compose.onNodeWithTag("mj-answer").assertTextContains("一加二是三，翻倍是六，上家给我六块。")
        compose.onNodeWithTag("mj-practice-next").performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithTag("mj-question").assertTextContains("你暗杠了北风，上家点炮，你胡了平胡。")
    }

    @Test fun practiceWorking() = practice("lab-mahjong-22-practice-working", dark = false)

    @Test fun practiceWorkingDark() = practice("lab-mahjong-23-practice-working-dark", dark = true)

    @Test fun practiceQuestion() { guide("lab-mahjong-21-practice", "practice", n = 4) }

    @Test fun lobbyDark() = shoot("lab-mahjong-09-lobby-dark", dark = true) {
        Box(Modifier.padding(8.dp)) { MahjongLobby(4, rules(4, "harbin"), onChange = { _, _ -> }, onStart = {}, inCall = false, seatLabels = "You + 1 bot" to "You + 3 bots") }
    }
}
