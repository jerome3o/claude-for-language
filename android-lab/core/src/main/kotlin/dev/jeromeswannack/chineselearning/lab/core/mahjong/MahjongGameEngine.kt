package dev.jeromeswannack.chineselearning.lab.core.mahjong

import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongHand.ShapeOpts
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongScoring.WinInput
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles.KINDS
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles.sortTiles
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/**
 * 🀄 Port of shared/mahjong/game.ts — the deterministic engine. Same entry points: [newGame], [apply]
 * (null = refused), [tick], [seatsToAct], [turnOptions]. Used offline for solo practice against
 * [MahjongBot]; in a call the server's engine decides and the Lab only renders [MahjongView]s.
 */
object MahjongEngine {
    data class TurnOptions(val discards: List<String>, val readyDiscards: List<String>, val kongs: List<String>, val win: Boolean)

    fun buildTiles(r: MahjongRules): List<String> {
        val present = MahjongScoring.kindsInPlay(r)
        val out = mutableListOf<String>()
        for (k in 0 until KINDS) if (present[k]) repeat(4) { out.add(MahjongTiles.tileAt(k)) }
        if (r.flowers) for (i in 34 until 42) out.add(MahjongTiles.tileAt(i))
        return out
    }

    fun seatWindOf(g: MahjongGame, seat: Int): Int = 27 + (((seat - g.dealer + g.seats) % g.seats) * (4 / g.seats))
    fun roundWindOf(g: MahjongGame): Int = 27 + ((g.rotations / g.seats) % 4)

    private fun count(hand: List<String>, t: String) = hand.count { it == t }

    private fun removeTiles(hand: List<String>, tiles: List<String>): List<String> {
        val out = hand.toMutableList()
        for (t in tiles) {
            val i = out.indexOf(t)
            if (i >= 0) out.removeAt(i)
        }
        return out
    }

    private fun nextSeat(g: MahjongGame, from: Int): Int {
        for (i in 1..g.seats) {
            val s = (from + i) % g.seats
            if (!g.seat[s].won) return s
        }
        return from
    }

    private fun activeSeats(g: MahjongGame): List<Int> = g.seat.indices.filter { !g.seat[it].won }

    fun newGame(
        id: String, seed: String, rules: MahjongRules, seats: Int, @Suppress("UNUSED_PARAMETER") now: Long = 0,
        secureWall: Boolean = false, pauseMs: Long = 0,
    ): MahjongGame? {
        if (MahjongRulesKit.rulesProblem(rules, seats) != null) return null
        val g = MahjongGame(
            id = id, seed = seed, secureWall = secureWall, pauseMs = pauseMs.coerceIn(0, 10000),
            rules = rules, seats = seats, seat = List(seats) { SeatState() }, handDeltas = List(seats) { 0 },
        )
        deal(g)
        return g
    }

    private fun deal(g: MahjongGame) {
        val wall = (if (g.secureWall) secureShuffle(buildTiles(g.rules)) else MahjongTiles.shuffle(buildTiles(g.rules), "${g.seed}:${g.handNo}")).toMutableList()
        val hands = List(g.seats) { mutableListOf<String>() }
        val flowers = List(g.seats) { mutableListOf<String>() }
        g.bao = null
        g.claim = null
        g.afterKong = false
        g.kongDiscard = false
        g.wins = emptyList()
        g.handDeltas = List(g.seats) { 0 }
        g.result = null
        repeat(13) {
            for (j in 0 until g.seats) hands[(g.dealer + j) % g.seats].add(wall.removeAt(0))
        }
        val fourteenth = wall.removeAt(0)
        hands[g.dealer].add(fourteenth)
        var drawn: String? = fourteenth
        for (j in 0 until g.seats) {
            val si = (g.dealer + j) % g.seats
            val h = hands[si]
            while (true) {
                val fi = h.indexOfFirst { MahjongTiles.isFlower(it) }
                if (fi < 0) break
                val f = h.removeAt(fi)
                flowers[si].add(f)
                val rep = wall.removeAt(wall.size - 1)
                h.add(rep)
                if (si == g.dealer && drawn == f) drawn = rep
            }
        }
        g.wall = wall
        g.seat = g.seat.mapIndexed { i, s ->
            SeatState(hand = sortTiles(hands[i]), drawn = if (i == g.dealer) drawn else null, flowers = sortTiles(flowers[i]), score = s.score)
        }
        g.turn = g.dealer
        g.phase = if (g.rules.missingSuit) "void" else "play"
        g.last = LastEvent(g.dealer, "deal", null)
    }

    private fun winInput(
        g: MahjongGame, seat: Int, concealed: List<String>, winTile: String,
        selfDraw: Boolean = false, robKong: Boolean = false, afterKong: Boolean = false, kongDiscard: Boolean = false,
        bao: Boolean = false, ready: Boolean? = null, lastTile: Boolean? = null, onDeal: Boolean = false,
    ): WinInput {
        val s = g.seat[seat]
        return WinInput(
            rules = g.rules, concealed = concealed, melds = s.melds, winTile = winTile, selfDraw = selfDraw, robKong = robKong,
            afterKong = afterKong, kongDiscard = kongDiscard, lastTile = lastTile ?: g.wall.isEmpty(), bao = bao, baoTile = g.bao,
            flowers = s.flowers, ready = ready ?: s.ready, dealer = seat == g.dealer, seatWind = seatWindOf(g, seat),
            roundWind = roundWindOf(g), voidSuit = s.voidSuit, onDeal = onDeal,
        )
    }

    data class SelfDraw(val score: HandScore, val bao: Boolean)

    fun selfDrawScore(g: MahjongGame, seat: Int): SelfDraw? {
        val s = g.seat[seat]
        if (g.phase != "play" || g.turn != seat || s.won || s.drawn == null) return null
        val tile = s.drawn!!
        val onDeal = seat == g.dealer && g.seat.all { it.discards.isEmpty() && it.melds.isEmpty() }
        val plain = MahjongScoring.scoreWin(winInput(g, seat, s.hand, tile, selfDraw = true, afterKong = g.afterKong, onDeal = onDeal))
        var bao: HandScore? = null
        if (g.rules.bao && s.ready && g.bao != null && s.drawn == g.bao) {
            bao = MahjongScoring.scoreWin(winInput(g, seat, s.hand, tile, selfDraw = true, afterKong = g.afterKong, bao = true))
        }
        if (bao != null && (plain == null || bao.fan > plain.fan)) return SelfDraw(bao, true)
        return plain?.let { SelfDraw(it, false) }
    }

    private fun discardWinScore(g: MahjongGame, seat: Int, tile: String, rob: Boolean): HandScore? {
        val s = g.seat[seat]
        if (s.won) return null
        return MahjongScoring.scoreWin(winInput(g, seat, sortTiles(s.hand + tile), tile, robKong = rob, kongDiscard = !rob && g.kongDiscard))
    }

    fun readyWaits(g: MahjongGame, seat: Int, hand: List<String>): List<Int> {
        val r = g.rules
        val shapes = MahjongHand.waitingKinds(MahjongTiles.countKinds(hand), MahjongScoring.kindsInPlay(r), ShapeOpts(r.sevenPairs, r.thirteenOrphans, g.seat[seat].melds.size))
        val out = mutableListOf<Int>()
        for (k in shapes) {
            val t = MahjongTiles.tileAt(k)
            val concealed = sortTiles(hand + t)
            val asDiscard = MahjongScoring.scoreWin(winInput(g, seat, concealed, t, ready = true))
            val asSelf = if (asDiscard != null) null else MahjongScoring.scoreWin(winInput(g, seat, concealed, t, ready = true, selfDraw = true))
            if (asDiscard != null || asSelf != null) out.add(k)
        }
        return out
    }

    fun turnOptions(g: MahjongGame, seat: Int): TurnOptions? {
        if (g.phase != "play" || g.turn != seat) return null
        val s = g.seat[seat]
        val distinct = sortTiles(LinkedHashSet(s.hand))
        var discards = distinct
        if (s.ready && s.drawn != null) discards = listOf(s.drawn!!)
        else if (g.rules.missingSuit && s.voidSuit != null) {
            val voidTiles = distinct.filter { it[0].toString() == s.voidSuit }
            if (voidTiles.isNotEmpty()) discards = voidTiles
        }
        val readyDiscards = mutableListOf<String>()
        if (g.rules.declareReady && !s.ready) {
            for (t in discards) {
                val rest = removeTiles(s.hand, listOf(t))
                if (readyWaits(g, seat, rest).isNotEmpty()) readyDiscards.add(t)
            }
        }
        val kongs = mutableListOf<String>()
        if (g.rules.kong && !s.ready && g.wall.isNotEmpty()) {
            for (t in distinct) {
                if (g.rules.missingSuit && s.voidSuit != null && t[0].toString() == s.voidSuit) continue
                if (count(s.hand, t) == 4) kongs.add(t)
                else if (s.melds.any { it.type == "pung" && it.tiles[0] == t }) kongs.add(t)
            }
        }
        return TurnOptions(discards, readyDiscards, kongs, selfDrawScore(g, seat) != null)
    }

    private fun claimOptions(g: MahjongGame, seat: Int, tile: String, from: Int, rob: Boolean): ClaimOption? {
        val s = g.seat[seat]
        if (s.won || seat == from) return null
        val win = discardWinScore(g, seat, tile, rob) != null
        var pung = false
        var kong = false
        val chows = mutableListOf<List<String>>()
        val voidBlocked = g.rules.missingSuit && s.voidSuit != null && tile[0].toString() == s.voidSuit
        if (!rob && !s.ready && !voidBlocked) {
            val n = count(s.hand, tile)
            pung = n >= 2
            kong = g.rules.kong && n >= 3 && g.wall.isNotEmpty()
            if (g.rules.chow && MahjongTiles.isSuited(tile) && (from + 1) % g.seats == seat) {
                val r = MahjongTiles.rank(tile)
                val su = tile[0]
                fun has(n2: Int) = n2 in 1..9 && "$su$n2" in s.hand
                for ((a, b) in listOf(r - 2 to r - 1, r - 1 to r + 1, r + 1 to r + 2)) {
                    if (has(a) && has(b)) chows.add(listOf("$su$a", "$su$b"))
                }
            }
        }
        if (!win && !pung && !kong && chows.isEmpty()) return null
        return ClaimOption(win, pung, kong, chows)
    }

    /** The seeded shuffle is 32-bit (brute-forceable): a game between people deals from SecureRandom. */
    private fun <T> secureShuffle(items: List<T>): List<T> {
        val out = items.toMutableList()
        val rnd = java.security.SecureRandom()
        for (i in out.size - 1 downTo 1) {
            val j = rnd.nextInt(i + 1)
            val t = out[i]; out[i] = out[j]; out[j] = t
        }
        return out
    }

    private fun openClaims(g: MahjongGame, from: Int, tile: String, rob: Boolean, now: Long): Boolean {
        val options = g.seat.indices.map { claimOptions(g, it, tile, from, rob) }
        val pause = g.pauseMs > 0
        if (!pause && options.all { it == null }) return false
        val until = if (pause) now + g.pauseMs else 0L
        val deadline = if (g.rules.claimMs > 0) maxOf(now + g.rules.claimMs, until) else 0L
        g.claim = ClaimWindow(tile, from, rob, options, options.map { null }, deadline, until)
        g.phase = "claim"
        return true
    }

    private fun distance(g: MahjongGame, from: Int, seat: Int) = (seat - from + g.seats) % g.seats

    private fun rankOf(r: ClaimResponse?): Int = when (r?.type) {
        "win" -> 3
        "pung", "kong" -> 2
        "chow" -> 1
        else -> 0
    }

    private fun bestPossible(o: ClaimOption): Int = when {
        o.win -> 3
        o.pung || o.kong -> 2
        o.chows.isNotEmpty() -> 1
        else -> 0
    }

    private fun pendingClaimSeats(c: ClaimWindow): List<Int> = c.options.indices.filter { c.options[it] != null && c.responses[it] == null }

    private fun claimSettled(g: MahjongGame, now: Long): Boolean {
        val c = g.claim!!
        if (c.until > 0 && now < c.until) return false
        val pending = pendingClaimSeats(c)
        if (pending.isEmpty()) return true
        var bestRank = 0
        var bestDist = g.seats
        c.responses.forEachIndexed { i, r ->
            val k = rankOf(r)
            if (k > bestRank || (k == bestRank && k == 3 && distance(g, c.from, i) < bestDist)) {
                bestRank = k
                bestDist = distance(g, c.from, i)
            }
        }
        for (p in pending) {
            val k = bestPossible(c.options[p]!!)
            if (k > bestRank) return false
            if (k == 3 && bestRank == 3 && (g.rules.multiWin || distance(g, c.from, p) < bestDist)) return false
        }
        return true
    }

    private fun draw(g: MahjongGame, seat: Int, replacementIn: Boolean) {
        var replacement = replacementIn
        val s = g.seat[seat]
        while (true) {
            if (g.wall.isEmpty()) {
                endHand(g, "draw")
                return
            }
            val t: String
            if (replacement) {
                t = g.wall.last(); g.wall = g.wall.dropLast(1)
            } else {
                t = g.wall.first(); g.wall = g.wall.drop(1)
            }
            if (MahjongTiles.isFlower(t)) {
                s.flowers = sortTiles(s.flowers + t)
                replacement = true
                continue
            }
            s.hand = sortTiles(s.hand + t)
            s.drawn = t
            g.turn = seat
            g.phase = "play"
            g.claim = null
            g.afterKong = replacement && g.last?.type == "kong"
            g.last = LastEvent(seat, "draw", null)
            return
        }
    }

    private fun visibleCount(g: MahjongGame, t: String): Int {
        var n = 0
        for (s in g.seat) {
            s.discards.forEachIndexed { i, d -> if (d == t && i !in s.taken) n++ }
            for (m in s.melds) if (!m.concealed) n += m.tiles.count { it == t }
        }
        return n
    }

    private fun refreshBao(g: MahjongGame) {
        var guard = 0
        while (g.bao != null && visibleCount(g, g.bao!!) >= 3 && g.wall.size > 1 && guard++ < 8) {
            g.bao = g.wall.last()
            g.wall = g.wall.dropLast(1)
        }
    }

    private fun addDelta(g: MahjongGame, p: Int, amount: Int) {
        g.handDeltas = g.handDeltas.toMutableList().also { it[p] += amount }
        g.seat[p].score += amount
    }

    private fun payKong(g: MahjongGame, seat: Int, kind: String, from: Int) {
        if (!g.rules.kongPay) return
        fun add(p: Int, amount: Int) {
            addDelta(g, p, -amount)
            addDelta(g, seat, amount)
        }
        if (kind == "exposed") add(from, 2)
        else for (p in activeSeats(g)) if (p != seat) add(p, if (kind == "concealed") 2 else 1)
    }

    private fun recordWin(g: MahjongGame, seat: Int, from: Int, tile: String, score: HandScore, selfDraw: Boolean) {
        val payers = activeSeats(g).filter { it != seat }
        val deltas = MahjongScoring.settleWin(g.rules, g.seats, seat, payers, if (selfDraw) -1 else from, score, g.dealer)
        for (i in 0 until g.seats) addDelta(g, i, deltas[i])
        g.wins = g.wins + WinRecord(seat, if (selfDraw) -1 else from, tile, selfDraw, score, deltas)
    }

    private fun afterWins(g: MahjongGame, lastWinner: Int) {
        val active = activeSeats(g)
        if (g.rules.afterWin == "bloody" && active.size >= 2 && g.wall.isNotEmpty()) {
            draw(g, nextSeat(g, lastWinner), false)
            return
        }
        endHand(g, "win")
    }

    private fun endHand(g: MahjongGame, outcomeIn: String) {
        var outcome = outcomeIn
        val readyAtDraw = MutableList(g.seats) { false }
        if (g.wins.isEmpty()) outcome = "draw"
        if (outcome == "draw" || (g.rules.afterWin == "bloody" && g.wall.isEmpty())) {
            if (g.rules.scoring == "sichuan") {
                val active = activeSeats(g)
                val best = MutableList(g.seats) { -1 }
                for (p in active) {
                    val s = g.seat[p]
                    for (k in readyWaits(g, p, s.hand)) {
                        val t = MahjongTiles.tileAt(k)
                        val sc = MahjongScoring.scoreWin(winInput(g, p, sortTiles(s.hand + t), t, lastTile = false))
                        if (sc != null && sc.fan > best[p]) best[p] = sc.fan
                    }
                    readyAtDraw[p] = best[p] >= 0
                }
                for (q in active) {
                    if (best[q] < 0) continue
                    for (p in active) {
                        if (best[p] >= 0) continue
                        val amount = 1 shl best[q]
                        addDelta(g, p, -amount)
                        addDelta(g, q, amount)
                    }
                }
            }
        }
        g.phase = "over"
        g.claim = null
        g.result = HandResult(outcome, g.wins, g.handDeltas.toList(), g.seat.map { it.hand.toList() }, readyAtDraw.toList())
        if (outcome == "draw") g.last = LastEvent(g.turn, "draw_game", null)
    }

    private fun afterDiscard(g: MahjongGame, seat: Int, tile: String, now: Long) {
        if (!openClaims(g, seat, tile, false, now)) {
            g.claim = null
            draw(g, nextSeat(g, seat), false)
        }
    }

    private fun completeAddedKong(g: MahjongGame, seat: Int, tile: String) {
        val s = g.seat[seat]
        val m = s.melds.first { it.type == "pung" && it.tiles[0] == tile }
        m.type = "kong"
        m.tiles = listOf(tile, tile, tile, tile)
        payKong(g, seat, "added", -1)
        g.last = LastEvent(seat, "kong", tile)
        draw(g, seat, true)
    }

    private fun resolveClaims(g: MahjongGame) {
        val c = g.claim!!
        val from = c.from
        val order = c.responses.indices.filter { c.responses[it] != null }.sortedBy { distance(g, from, it) }
        val winners = order.filter { c.responses[it]?.type == "win" }
        g.claim = null
        if (winners.isNotEmpty()) {
            val taking = if (g.rules.multiWin) winners else listOf(winners[0])
            val src = g.seat[from]
            if (!c.rob) src.taken = src.taken + (src.discards.size - 1)
            val scores = taking.map { discardWinScore(g, it, c.tile, c.rob)!! }
            for (w in taking) {
                val s = g.seat[w]
                s.hand = sortTiles(s.hand + c.tile)
                s.drawn = null
                s.won = true
            }
            taking.forEachIndexed { i, w -> recordWin(g, w, from, c.tile, scores[i], false) }
            val last = taking.last()
            g.last = LastEvent(last, "win", c.tile)
            g.kongDiscard = false
            afterWins(g, last)
            return
        }
        val taker = order.firstOrNull { rankOf(c.responses[it]) == 2 } ?: order.firstOrNull { rankOf(c.responses[it]) == 1 }
        if (taker == null) {
            if (c.rob) {
                completeAddedKong(g, from, c.tile)
                return
            }
            g.kongDiscard = false
            draw(g, nextSeat(g, from), false)
            return
        }
        val r = c.responses[taker]!!
        val s = g.seat[taker]
        val src = g.seat[from]
        src.taken = src.taken + (src.discards.size - 1)
        g.kongDiscard = false
        when (r.type) {
            "chow" -> {
                val two = r.tiles!!
                s.hand = removeTiles(s.hand, two)
                s.melds = s.melds + Meld("chow", sortTiles(two + c.tile), false, from, c.tile)
            }
            "pung" -> {
                s.hand = removeTiles(s.hand, listOf(c.tile, c.tile))
                s.melds = s.melds + Meld("pung", listOf(c.tile, c.tile, c.tile), false, from, c.tile)
            }
            else -> {
                s.hand = removeTiles(s.hand, listOf(c.tile, c.tile, c.tile))
                s.melds = s.melds + Meld("kong", listOf(c.tile, c.tile, c.tile, c.tile), false, from, c.tile)
                payKong(g, taker, "exposed", from)
            }
        }
        s.drawn = null
        g.turn = taker
        g.phase = "play"
        g.afterKong = false
        g.last = LastEvent(taker, if (r.type == "chow") "chow" else if (r.type == "pung") "pung" else "kong", c.tile)
        refreshBao(g)
        if (r.type == "kong") draw(g, taker, true)
    }

    private fun respond(g: MahjongGame, seat: Int, rIn: ClaimResponse, now: Long): Boolean {
        var r = rIn
        val c = g.claim ?: return false
        if (g.phase != "claim") return false
        if (c.deadline > 0 && now >= c.deadline) return false
        val o = c.options.getOrNull(seat) ?: return false
        if (c.responses[seat] != null) return false
        when (r.type) {
            "pass" -> {}
            "win" -> if (!o.win) return false
            "pung" -> if (!o.pung) return false
            "kong" -> if (!o.kong) return false
            "chow" -> {
                val t = r.tiles
                if (t == null || t.size != 2) return false
                val want = sortTiles(t).joinToString(",")
                if (o.chows.none { sortTiles(it).joinToString(",") == want }) return false
                r = ClaimResponse("chow", sortTiles(t))
            }
            else -> return false
        }
        c.responses = c.responses.toMutableList().also { it[seat] = r }
        if (claimSettled(g, now)) resolveClaims(g)
        return true
    }

    private fun passAll(g: MahjongGame) {
        val c = g.claim!!
        c.responses = c.responses.mapIndexed { i, r -> if (c.options[i] != null && r == null) ClaimResponse("pass") else r }
        resolveClaims(g)
    }

    /** `applyMahjong`: the next state, or null when refused. */
    fun apply(game: MahjongGame, seat: Int, action: MahjongAction, now: Long): MahjongGame? {
        if (seat < 0 || seat >= game.seats) return null
        val g = game.deepCopy()
        val s = g.seat[seat]
        val ok: Boolean
        when (action.type) {
            "void" -> {
                if (g.phase != "void" || s.voidSuit != null || action.suit !in MahjongTiles.SUITS) return null
                s.voidSuit = action.suit
                if (g.seat.all { it.voidSuit != null }) {
                    g.phase = "play"
                    g.last = LastEvent(seat, "void", null)
                }
                ok = true
            }
            "discard" -> {
                val opts = turnOptions(g, seat) ?: return null
                val tile = action.tile
                if (tile == null || !MahjongTiles.isTile(tile) || tile !in opts.discards) return null
                if (action.ready == true && tile !in opts.readyDiscards) return null
                s.hand = removeTiles(s.hand, listOf(tile))
                s.discards = s.discards + tile
                s.drawn = null
                g.kongDiscard = g.afterKong
                g.afterKong = false
                g.last = LastEvent(seat, "discard", tile)
                if (action.ready == true) {
                    s.ready = true
                    g.last = LastEvent(seat, "ready", tile)
                    if (g.rules.bao && g.bao == null && g.wall.size > 1) {
                        g.bao = g.wall.last(); g.wall = g.wall.dropLast(1)
                    }
                }
                refreshBao(g)
                afterDiscard(g, seat, tile, now)
                ok = true
            }
            "kong" -> {
                if (g.phase == "claim") {
                    ok = respond(g, seat, ClaimResponse("kong"), now)
                } else {
                    val opts = turnOptions(g, seat) ?: return null
                    val t = action.tile
                    if (t == null || t !in opts.kongs) return null
                    g.kongDiscard = false
                    if (count(s.hand, t) == 4) {
                        s.hand = removeTiles(s.hand, listOf(t, t, t, t))
                        s.melds = s.melds + Meld("kong", listOf(t, t, t, t), true, -1, null)
                        s.drawn = null
                        payKong(g, seat, "concealed", -1)
                        g.last = LastEvent(seat, "kong", null)
                        draw(g, seat, true)
                    } else {
                        s.hand = removeTiles(s.hand, listOf(t))
                        s.drawn = null
                        g.last = LastEvent(seat, "kong", t)
                        refreshBao(g)
                        if (!(g.rules.robKong && openClaims(g, seat, t, true, now))) completeAddedKong(g, seat, t)
                    }
                    ok = true
                }
            }
            "win" -> {
                if (g.phase == "claim") {
                    ok = respond(g, seat, ClaimResponse("win"), now)
                } else {
                    val w = selfDrawScore(g, seat) ?: return null
                    val tile = s.drawn!!
                    s.won = true
                    recordWin(g, seat, -1, tile, w.score, true)
                    s.drawn = null
                    g.last = LastEvent(seat, "win", tile)
                    afterWins(g, seat)
                    ok = true
                }
            }
            "pung" -> ok = respond(g, seat, ClaimResponse("pung"), now)
            "chow" -> ok = action.tiles != null && respond(g, seat, ClaimResponse("chow", action.tiles.take(2)), now)
            "pass" -> ok = respond(g, seat, ClaimResponse("pass"), now)
            "next_hand" -> {
                if (g.phase != "over") return null
                nextHand(g)
                ok = true
            }
            else -> return null
        }
        if (!ok) return null
        g.v = game.v + 1
        return g
    }

    private fun nextHand(g: MahjongGame) {
        val winners = g.wins.map { it.seat }
        val next = when (g.rules.dealer) {
            "rotate" -> (g.dealer + 1) % g.seats
            "keeps" -> if (winners.isEmpty() || g.dealer in winners) g.dealer else (g.dealer + 1) % g.seats
            "winner" -> if (winners.isNotEmpty()) winners[0] else g.dealer
            else -> g.dealer
        }
        if (next != g.dealer) {
            g.rotations++
            g.streak = 0
        } else g.streak++
        g.dealer = next
        g.handNo++
        deal(g)
    }

    fun tick(game: MahjongGame, now: Long): MahjongGame? {
        val c = game.claim
        if (game.phase != "claim" || c == null) return null
        if (c.deadline > 0 && now >= c.deadline) {
            val g = game.deepCopy()
            passAll(g)
            g.v = game.v + 1
            return g
        }
        if (c.until > 0 && now >= c.until && claimSettled(game, now)) {
            val g = game.deepCopy()
            resolveClaims(g)
            g.v = game.v + 1
            return g
        }
        return null
    }

    fun seatsToAct(g: MahjongGame): List<Int> = when (g.phase) {
        "void" -> g.seat.indices.filter { g.seat[it].voidSuit == null }
        "play" -> listOf(g.turn)
        "claim" -> g.claim?.let { pendingClaimSeats(it) } ?: emptyList()
        else -> emptyList()
    }

    /** `parseMahjongAction`. */
    fun parseAction(x: JsonElement?): MahjongAction? {
        val o = x as? JsonObject ?: return null
        fun str(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
        return when (val type = str("type")) {
            "void" -> str("suit")?.takeIf { it in MahjongTiles.SUITS }?.let { MahjongAction("void", suit = it) }
            "discard" -> {
                val t = str("tile")?.takeIf { MahjongTiles.isTile(it) } ?: return null
                val ready = (o["ready"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
                if (ready) MahjongAction("discard", tile = t, ready = true) else MahjongAction("discard", tile = t)
            }
            "kong" -> {
                val raw = o["tile"]
                if (raw == null || raw is kotlinx.serialization.json.JsonNull) MahjongAction("kong")
                else str("tile")?.takeIf { MahjongTiles.isTile(it) }?.let { MahjongAction("kong", tile = it) }
            }
            "chow" -> {
                val arr = o["tiles"] as? JsonArray ?: return null
                val ts = arr.map { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }
                if (ts.size != 2 || ts.any { it == null || !MahjongTiles.isTile(it) }) null else MahjongAction("chow", tiles = ts.map { it!! })
            }
            "win", "pung", "pass", "next_hand" -> MahjongAction(type)
            else -> null
        }
    }
}
