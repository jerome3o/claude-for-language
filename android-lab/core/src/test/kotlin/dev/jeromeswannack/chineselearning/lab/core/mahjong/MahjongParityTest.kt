package dev.jeromeswannack.chineselearning.lab.core.mahjong

import kotlinx.serialization.json.Json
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

/** 🀄 The Kotlin mahjong engine reproduces shared/mahjong exactly (parity/fixtures/mahjong.ts). */
class MahjongParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "mahjong.json").readText()).jsonObject
    }
    private val strict = Json { ignoreUnknownKeys = false }
    private val lax = Json { ignoreUnknownKeys = true }

    private fun u32(i: Int): Long = i.toLong() and 0xffffffffL

    @Test fun tilesAndWall() {
        for (e in root["tiles"]!!.jsonArray) {
            val o = e.jsonObject
            val t = o["t"]!!.jsonPrimitive.content
            val n = o["name"]!!.jsonObject
            val k = MahjongTiles.tileName(t)
            assertEquals(n["zh"]!!.jsonPrimitive.content, k.zh, t)
            assertEquals(n["pinyin"]!!.jsonPrimitive.content, k.pinyin, t)
            assertEquals(n["en"]!!.jsonPrimitive.content, k.en, t)
            assertEquals((n["alt"] as? kotlinx.serialization.json.JsonPrimitive)?.content, k.alt, t)
            assertEquals(o["glyph"]!!.jsonPrimitive.content, MahjongTiles.tileGlyph(t), t)
        }
        for (e in root["walls"]!!.jsonArray) {
            val o = e.jsonObject
            val seed = o["seed"]!!.jsonPrimitive.content
            assertEquals(o["hash"]!!.jsonPrimitive.long, u32(MahjongTiles.hash32(seed)), seed)
            assertEquals(o["wall"]!!.jsonPrimitive.content, MahjongTiles.shuffle(MahjongEngine.buildTiles(MahjongRulesKit.preset("cantonese")), seed).joinToString(""), seed)
        }
    }

    @Test fun normalizeRules() {
        val cases = root["normalize"]!!.jsonArray
        assertTrue(cases.size >= 300)
        for (e in cases) {
            val o = e.jsonObject
            val seats = o["seats"]!!.jsonPrimitive.int
            val got = MahjongRulesKit.normalize(o["input"], seats)
            assertEquals(strict.decodeFromJsonElement(MahjongRules.serializer(), o["out"]!!), got, "normalize $o")
            val problem = o["problem"]
            assertEquals(if (problem is JsonNull || problem == null) null else problem.jsonPrimitive.content, MahjongRulesKit.rulesProblem(got, seats), "problem $o")
            assertEquals(o["key"]!!.jsonPrimitive.content, MahjongRulesKit.presetKey(got), "key $o")
            assertEquals(o["name"]!!.jsonPrimitive.content, MahjongRulesKit.presetName(got).zh, "name $o")
            assertEquals(o["changed"]!!.jsonArray.map { it.jsonPrimitive.content }, MahjongRulesKit.changedFromPreset(got), "changed $o")
            assertEquals(o["fields"]!!.jsonPrimitive.int, MahjongRulesKit.fieldsFor(got).size, "fields $o")
        }
    }

    @Test fun handShapes() {
        for (e in root["hands"]!!.jsonArray) {
            val o = e.jsonObject
            val tiles = o["tiles"]!!.jsonArray.map { it.jsonPrimitive.content }
            val op = o["opts"]!!.jsonObject
            val opts = MahjongHand.ShapeOpts(op["sevenPairs"]!!.jsonPrimitive.boolean, op["orphans"]!!.jsonPrimitive.boolean, op["melded"]!!.jsonPrimitive.int)
            val c14 = MahjongTiles.countKinds(tiles)
            val c13 = MahjongTiles.countKinds(tiles.dropLast(1))
            val decomps = MahjongHand.decompositions(c14, opts).map { d -> "${d.shape}:${d.pair}:" + d.sets.joinToString(",") { "${it.type[0]}${it.k}" } }
            assertEquals(o["decomps"]!!.jsonArray.map { it.jsonPrimitive.content }, decomps, "decomps $o")
            assertEquals(o["shanten14"]!!.jsonPrimitive.int, MahjongHand.shanten(c14, opts), "shanten14 $o")
            assertEquals(o["shanten13"]!!.jsonPrimitive.int, MahjongHand.shanten(c13, opts), "shanten13 $o")
            val present = MahjongScoring.kindsInPlay(MahjongRulesKit.preset(o["present"]!!.jsonPrimitive.content))
            assertEquals(o["waits"]!!.jsonArray.map { it.jsonPrimitive.int }, MahjongHand.waitingKinds(c13, present, opts), "waits $o")
        }
    }

    @Test fun scoring() {
        var wins = 0
        for (e in root["scores"]!!.jsonArray) {
            val o = e.jsonObject
            val i = o["input"]!!.jsonObject
            fun b(k: String) = i[k]!!.jsonPrimitive.boolean
            val rules = strict.decodeFromJsonElement(MahjongRules.serializer(), i["rules"]!!)
            val input = MahjongScoring.WinInput(
                rules = rules,
                concealed = i["concealed"]!!.jsonArray.map { it.jsonPrimitive.content },
                melds = i["melds"]!!.jsonArray.map { strict.decodeFromJsonElement(Meld.serializer(), it) },
                winTile = i["winTile"]!!.jsonPrimitive.content,
                selfDraw = b("selfDraw"), robKong = b("robKong"), afterKong = b("afterKong"), kongDiscard = b("kongDiscard"), lastTile = b("lastTile"),
                bao = b("bao"), baoTile = (i["baoTile"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content,
                flowers = i["flowers"]!!.jsonArray.map { it.jsonPrimitive.content }, ready = b("ready"), dealer = b("dealer"),
                seatWind = i["seatWind"]!!.jsonPrimitive.int, roundWind = i["roundWind"]!!.jsonPrimitive.int,
                voidSuit = (i["voidSuit"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content,
                onDeal = b("onDeal"),
            )
            val want = o["score"]!!.let { if (it is JsonNull) null else strict.decodeFromJsonElement(HandScore.serializer(), it) }
            val got = MahjongScoring.scoreWin(input)
            assertEquals(want, got, "score $o")
            // What the table asks for, for the full hand and one tile short of it, and the reason there is no 胡 button.
            val asked = MahjongNeeds.Hand(rules, input.concealed, input.melds, input.ready, input.voidSuit)
            fun needs(key: String) = o[key]!!.jsonArray.map { n -> listOf("id", "ok", "zh", "pinyin", "en", "detail").map { n.jsonObject[it]!!.jsonPrimitive.content } }
            fun text(l: List<MahjongNeeds.Need>) = l.map { listOf(it.id, "${it.ok}", it.zh, it.pinyin, it.en, it.detail) }
            assertEquals(needs("needs"), text(MahjongNeeds.winNeeds(asked)), "needs $o")
            assertEquals(needs("short"), text(MahjongNeeds.winNeeds(asked.copy(hand = asked.hand.drop(1)))), "short $o")
            val why = MahjongNeeds.whyNoWin(asked)?.let { MahjongNeeds.whyNoWinText(rules, it) }
            assertEquals((o["why"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content, why, "why $o")
            // A full hand is refused exactly when there is a reason to give (a 宝 win stands in for another tile).
            if (got == null && !input.bao && want == null && why == null) assertTrue(MahjongHand.decompositions(MahjongTiles.countKinds(input.concealed), MahjongHand.ShapeOpts(rules.sevenPairs, rules.thirteenOrphans, input.melds.size)).isEmpty(), "no reason $o")
            if (got != null) {
                wins++
                val settle = MahjongScoring.settleWin(rules, 4, o["winner"]!!.jsonPrimitive.int, o["payers"]!!.jsonArray.map { it.jsonPrimitive.int }, o["discarder"]!!.jsonPrimitive.int, got, o["dealer"]!!.jsonPrimitive.int)
                assertEquals(o["settle"]!!.jsonArray.map { it.jsonPrimitive.int }, settle, "settle $o")
            }
        }
        assertTrue(wins > 200, "wins $wins")
    }

    @Test fun moneyWorking() {
        val cases = root["moneyScores"]!!.jsonArray
        assertTrue(cases.size >= 200)
        for (e in cases) {
            val o = e.jsonObject
            val score = strict.decodeFromJsonElement(HandScore.serializer(), o["score"]!!)
            val w = o["working"]!!.jsonObject
            val k = MahjongMoney.working(score)!!
            fun ids(key: String) = w[key]!!.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(ids("adds"), k.adds.map { it.id }, "adds $o")
            assertEquals(ids("extra"), k.extra.map { it.id }, "extra $o")
            assertEquals(w["doubles"]!!.jsonArray.map { it.jsonArray[0].jsonPrimitive.content to it.jsonArray[1].jsonPrimitive.int }, k.doubles.map { it.item.id to it.after }, "doubles $o")
            assertEquals(w["sum"]!!.jsonPrimitive.int, k.sum)
            assertEquals(w["each"]!!.jsonPrimitive.int, k.each)
            assertEquals(w["capped"]!!.jsonPrimitive.boolean, k.capped)
            assertEquals(o["sum"]!!.jsonPrimitive.content, MahjongMoney.sum(score.money!!))
            val s = MahjongMoney.sentence(score.money!!)
            assertEquals(o["sentence"]!!.jsonObject["zh"]!!.jsonPrimitive.content, s.zh)
            assertEquals(o["sentence"]!!.jsonObject["pinyin"]!!.jsonPrimitive.content, s.pinyin)
        }
        for (e in root["numbers"]!!.jsonArray) {
            val o = e.jsonObject
            val n = o["n"]!!.jsonPrimitive.int
            for ((key, got) in listOf("zh" to MahjongMoney.number(n), "kuai" to MahjongMoney.kuai(n))) {
                assertEquals(o[key]!!.jsonObject["zh"]!!.jsonPrimitive.content, got.zh, "$key $n")
                assertEquals(o[key]!!.jsonObject["pinyin"]!!.jsonPrimitive.content, got.pinyin, "$key $n")
            }
        }
    }

    /** 算一算: her sixteen questions come out at the numbers on her slides, and every made question is the web's. */
    @Test fun moneyPractice() {
        val cases = root["practice"]!!.jsonArray
        assertTrue(cases.size >= 400)
        for (e in cases) {
            val o = e.jsonObject
            val n = o["n"]!!.jsonPrimitive.int
            val q = strict.decodeFromJsonElement(MoneyQuestion.serializer(), o["q"]!!)
            assertEquals(q, MahjongGuide.question("parity", n), "question $n")
            val h = MahjongGuide.situationHand(q.situation)
            val hw = o["hand"]!!.jsonObject
            assertEquals(hw["concealed"]!!.jsonArray.map { it.jsonPrimitive.content }, h.concealed)
            assertEquals(hw["melds"]!!.jsonArray.map { strict.decodeFromJsonElement(Meld.serializer(), it) }, h.melds)
            assertEquals(hw["win"]!!.jsonPrimitive.content, h.win)
            assertEquals(hw["flowers"]!!.jsonArray.map { it.jsonPrimitive.content }, h.flowers)
            val r = MahjongGuide.play(q.situation)
            val want = o["result"]!!.jsonObject
            assertEquals(want["deltas"]!!.jsonArray.map { it.jsonPrimitive.int }, r.deltas, "deltas ${q.zh}")
            assertEquals(listOf("each", "total", "pay").map { want[it]!!.jsonPrimitive.int }, listOf(r.each, r.total, r.pay), q.zh)
            q.want?.let { assertEquals(it, MoneyWant(r.each, r.total), "slide ${q.id}") }
            assertEquals(o["who"]!!.jsonPrimitive.content, MahjongGuide.whoAnswer(q.situation))
            assertEquals(strict.decodeFromJsonElement(GuideText.serializer(), o["answer"]!!), MahjongGuide.answerText(q.situation, r))
            for (a in o["asks"]!!.jsonArray.map { it.jsonObject }) {
                val ask = a["ask"]!!.jsonPrimitive.content
                assertEquals(strict.decodeFromJsonElement(GuideText.serializer(), a["text"]!!), MahjongGuide.askText(ask, q.situation))
                if (ask != "who") assertEquals(a["choices"]!!.jsonArray.map { it.jsonPrimitive.int }, MahjongGuide.choices(ask, r), "choices ${q.zh}")
            }
        }
        assertEquals(16, MahjongGuide.data.questions.count { it.want != null })
        assertEquals(root["parts"]!!.jsonArray.map { it.jsonObject["id"]!!.jsonPrimitive.content to it.jsonObject["start"]!!.jsonPrimitive.int }, MahjongGuide.parts())
        assertEquals(root["guideSpoken"]!!.jsonArray.map { it.jsonPrimitive.content }, MahjongGuide.spokenTexts())
    }

    /** A lobby saved before the money table existed: the untouched old default moves on, a choice stays. */
    @Test fun savedLobby() {
        val old = MahjongRulesKit.preset("northeast")
        fun key(r: MahjongRules, before: Boolean) = MahjongRulesKit.presetKey(MahjongRulesKit.savedLobbyRules(r, 2, before))
        assertEquals("northeast_money", key(old, true))
        assertEquals("northeast", key(old, false))
        assertEquals("northeast", key(old.copy(sevenPairs = true), true))
        assertEquals("sichuan", key(MahjongRulesKit.preset("sichuan"), true))
        assertEquals("麻将", MahjongRulesKit.presetName(old.copy(preset = "from_the_future")).zh)
    }

    @Test fun gamesReplay() {
        val games = root["games"]!!.jsonArray
        assertTrue(games.size >= 56)
        assertTrue(games.any { it.jsonObject["preset"]!!.jsonPrimitive.content == "northeast_money" }, "the money table is replayed")
        assertTrue(games.count { (it.jsonObject["pause_ms"]?.jsonPrimitive?.long ?: 0L) > 0 } >= 12, "paused (call) games")
        var botMoves = 0
        for (ge in games) {
            val o = ge.jsonObject
            val rules = strict.decodeFromJsonElement(MahjongRules.serializer(), o["rules"]!!)
            val seats = o["seats"]!!.jsonPrimitive.int
            val pauseMs = o["pause_ms"]?.jsonPrimitive?.long ?: 0L
            var g = MahjongEngine.newGame(o["id"]!!.jsonPrimitive.content, o["seed"]!!.jsonPrimitive.content, rules, seats, pauseMs = pauseMs)!!
            assertEquals(o["start"]!!.jsonPrimitive.content, MahjongViews.digest(g), "start ${o["id"]}")
            val steps = o["steps"]!!.jsonArray
            val views = o["views"]!!.jsonArray.map { it.jsonObject }
            val ends = o["ends"]!!.jsonArray.map { it.jsonObject }
            var endIdx = 0
            steps.forEachIndexed { idx, se ->
                val s = se.jsonObject
                val now = s["now"]!!.jsonPrimitive.long
                val okWant = s["ok"]!!.jsonPrimitive.boolean
                if (s["kind"]!!.jsonPrimitive.content == "tick") {
                    val t = MahjongEngine.tick(g, now)
                    assertEquals(okWant, t != null, "tick ${o["id"]} #$idx")
                    if (t != null) g = t
                } else {
                    val seat = s["seat"]!!.jsonPrimitive.int
                    val action = lax.decodeFromJsonElement(MahjongAction.serializer(), s["action"]!!)
                    if (action.type == "next_hand" && g.phase == "over") {
                        val end = ends[endIdx++]
                        assertEquals(strict.decodeFromJsonElement(MahjongGame.serializer(), end["game"]!!), g, "end ${o["id"]} #$idx")
                        val ev = end["views"]!!.jsonArray
                        assertEquals(strict.decodeFromJsonElement(MahjongView.serializer(), ev[0]), MahjongViews.viewFor(g, listOf(0)), "end view 0 ${o["id"]}")
                        assertEquals(strict.decodeFromJsonElement(MahjongView.serializer(), ev[1]), MahjongViews.viewFor(g, listOf(1)), "end view 1 ${o["id"]}")
                    }
                    if (s["bot"]!!.jsonPrimitive.boolean) {
                        assertEquals(action, MahjongBot.action(g, seat), "bot ${o["id"]} #$idx\n${MahjongViews.digest(g)}")
                        botMoves++
                    }
                    val n = MahjongEngine.apply(g, seat, action, now)
                    assertEquals(okWant, n != null, "apply ${o["id"]} #$idx $action\n${MahjongViews.digest(g)}")
                    if (n != null) g = n
                }
                assertEquals(s["digest"]!!.jsonPrimitive.long, u32(MahjongTiles.hash32(MahjongViews.digest(g))), "digest ${o["id"]} #$idx\n${MahjongViews.digest(g)}")
                for (v in views) if (v["at"]!!.jsonPrimitive.int == idx + 1) {
                    val me = v["me"]!!.jsonArray.map { it.jsonPrimitive.int }
                    assertEquals(strict.decodeFromJsonElement(MahjongView.serializer(), v["view"]!!), MahjongViews.viewFor(g, me), "view ${o["id"]} #$idx $me")
                }
            }
            if (endIdx < ends.size) {
                assertEquals(strict.decodeFromJsonElement(MahjongGame.serializer(), ends[endIdx]["game"]!!), g, "last end ${o["id"]}")
            }
        }
        assertTrue(botMoves > 2000, "bot moves $botMoves")
    }
}
