package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/arrange.ts (+ the types of Arrange the room, 摆一摆): the guide (b)
 * sees the target layout, the arranger (a) puts the round's things in the room; the call room runs
 * `step` on every move. Board units: 100 wide, `room.h` high, a piece's x / y is its CENTRE.
 * Parity-tested against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest).
 */

/** `ArrangeSpec.room`. */
@Serializable
data class ArrangeRoomSize(val h: Int = 0, val floor: String = "")

/** `ArrangeFixture`: a fixed landmark drawn on both boards (window, bed, table…). */
@Serializable
data class ArrangeFixture(
    val id: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val shape: String = "",
    val x: Int = 0,
    val y: Int = 0,
    val w: Int = 0,
    val h: Int = 0,
    val r: Int? = null,
    /** A piece may go UNDER it (top-down scenes only). */
    val under: Boolean? = null,
)

/**
 * `ArrangePiece`: a movable thing ([turns]: which way it faces is scored; [tilts]: it can also stand at 45°;
 * [symmetric]: it looks the same turned halfway round (scored r mod 180); [same]: copies of one thing — they
 * look alike and are scored as a set).
 */
@Serializable
data class ArrangePiece(
    val id: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val shape: String = "",
    val w: Int = 0,
    val h: Int = 0,
    val turns: Boolean? = null,
    val tilts: Boolean? = null,
    val symmetric: Boolean? = null,
    val same: String? = null,
)

/** `ArrangeTarget`: where a piece belongs in a round, and a sentence the guide can say. */
@Serializable
data class ArrangeTarget(
    val piece: String = "",
    val x: Int = 0,
    val y: Int = 0,
    val r: Int? = null,
    val under: Boolean? = null,
    val say: ActivityWord = ActivityWord(),
)

@Serializable
data class ArrangeRound(val title: String = "", val targets: List<ArrangeTarget> = emptyList(), val words: List<String> = emptyList())

/** `ArrangePos`: a placed piece (whole units). */
@Serializable
data class ArrangePos(val x: Int = 0, val y: Int = 0, val r: Int = 0, val under: Boolean = false)

/** `ActivitySummary.arrange`. */
@Serializable
data class ArrangeSummary(
    val scene: String = "",
    val rounds: Int = 0,
    @SerialName("items_right") val itemsRight: Int = 0,
    @SerialName("items_total") val itemsTotal: Int = 0,
    val words: List<String> = emptyList(),
)

/** `ArrangeDraw`: one drawing step in a 100 × 100 box (see arrange-scenes.ts). */
@Serializable
data class ArrangeDraw(
    val k: String = "rect",
    val x: Double? = null,
    val y: Double? = null,
    val w: Double? = null,
    val h: Double? = null,
    val rx: Double? = null,
    val pts: List<Double>? = null,
    val fill: String? = null,
    val stroke: String? = null,
    val sw: Double? = null,
)

/** `ArrangeOp`: a drawing step stretched over a thing's w × h box (board units). */
@Serializable
data class ArrangeOp(
    val k: String,
    val x: Double,
    val y: Double,
    val w: Double,
    val h: Double,
    val rx: Double,
    val pts: List<Double>,
    val fill: String,
    val stroke: String,
    val sw: Double,
)

/** One piece's verdict at Check. */
data class ArrangeVerdictOf(val piece: String, val verdict: String)

/** Port of arrange.ts. Pure. */
object ArrangeRoom {
    /** `ARRANGE_BOARD_W`. */
    const val BOARD_W = 100
    /** `ARRANGE_MAX_ID`. */
    const val MAX_ID = 40
    /** `ARRANGE_MOVES_PER_SECOND` (the room's limit). */
    const val MOVES_PER_SECOND = 10
    /** `ARRANGE_LIVE_MS`: how often a drag sends the piece's spot. */
    const val LIVE_MS = 150L
    /** `ARRANGE_ROTATIONS`. */
    val ROTATIONS = listOf(0, 90, 180, 270)
    /** `ARRANGE_TILTS`: the slanting ways a piece that tilts can also face. */
    val TILTS = listOf(45, 135, 225, 315)
    /** `ARRANGE_MAX_COPIES`. */
    const val MAX_COPIES = 4

    const val RIGHT = "right"
    const val MISSING = "missing"
    const val FAR = "far"
    const val NOT_UNDER = "not_under"
    const val NOT_ON = "not_on"
    const val TURNED = "turned"

    /** `ARRANGE_REASON`. */
    val REASON: Map<String, String> = linkedMapOf(
        MISSING to "not placed",
        FAR to "in the wrong place",
        NOT_UNDER to "on it, not under it",
        NOT_ON to "under it, not on it",
        TURNED to "facing the wrong way",
    )

    /** `arrangeUnit`: whole board units, half up. */
    fun unit(v: Double): Int = Math.floor(v + 0.5).toInt()

    fun piece(spec: ActivitySpec, id: String): ArrangePiece? = spec.pieces.orEmpty().firstOrNull { it.id == id }

    /** `arrangeRotationOk`: 0 always; 90 / 180 / 270 if it turns; 45° steps too if it also tilts. */
    fun rotationOk(p: ArrangePiece?, r: Int): Boolean {
        if (r == 0) return true
        if (p?.turns != true) return false
        return r in ROTATIONS || (p.tilts == true && r in TILTS)
    }

    /** `arrangeTurnStep`: how far ⟳ Turn turns it. */
    fun turnStep(p: ArrangePiece?): Int = if (p?.tilts == true) 45 else 90

    /** `arrangeNextTurn`: where ⟳ Turn takes a piece facing [r] (a symmetric one goes round half a turn). */
    fun nextTurn(p: ArrangePiece?, r: Int): Int = (r + turnStep(p)) % (if (p?.symmetric == true) 180 else 360)

    /** `arrangeBounds`: the upright box a w × h thing takes up facing [r]. */
    fun bounds(w: Double, h: Double, r: Int): Pair<Double, Double> = when {
        r == 90 || r == 270 -> Pair(h, w)
        r % 90 != 0 -> { val s = (w + h) * Math.sqrt(0.5); Pair(s, s) }
        else -> Pair(w, h)
    }

    /** `arrangeRoundPieces`: the round's pieces, in target order. */
    fun roundPieces(spec: ActivitySpec, round: Int): List<ArrangePiece> =
        spec.rounds?.getOrNull(round)?.targets.orEmpty().mapNotNull { piece(spec, it.piece) }

    /** `fixtureContains` (edges included; turned 90 / 270 swaps w and h). */
    fun contains(f: ArrangeFixture, x: Int, y: Int): Boolean {
        val sideways = f.r == 90 || f.r == 270
        val w = if (sideways) f.h else f.w
        val h = if (sideways) f.w else f.h
        return 2 * Math.abs(x - f.x) <= w && 2 * Math.abs(y - f.y) <= h
    }

    /** `underFixtureAt`: the fixture a piece at (x, y) could go under (top view only; topmost wins). */
    fun underFixtureAt(spec: ActivitySpec, x: Int, y: Int): ArrangeFixture? {
        if (spec.view != "top") return null
        return spec.fixtures.orEmpty().lastOrNull { it.under == true && contains(it, x, y) }
    }

    /** `arrangeVerdict`. */
    fun verdict(spec: ActivitySpec, t: ArrangeTarget, pos: ArrangePos?): String {
        if (pos == null) return MISSING
        val dx = pos.x - t.x
        val dy = pos.y - t.y
        val tol = spec.tolerance ?: 0
        if (dx * dx + dy * dy > tol * tol) return FAR
        val wantUnder = t.under == true
        if (wantUnder && !pos.under) return NOT_UNDER
        if (!wantUnder && pos.under) return NOT_ON
        val pc = piece(spec, t.piece)
        if (pc?.turns == true) {
            val d = pos.r - (t.r ?: 0)
            if (if (pc.symmetric == true) d % 180 != 0 else d != 0) return TURNED
        }
        return RIGHT
    }

    /** Every order of 0 … n-1, lexicographic (the identity first) — `orders` in arrange.ts. */
    private fun orders(n: Int): List<List<Int>> {
        val out = ArrayList<List<Int>>()
        val cur = ArrayList<Int>()
        val used = BooleanArray(n)
        fun walk() {
            if (cur.size == n) { out += cur.toList(); return }
            for (i in 0 until n) {
                if (used[i]) continue
                used[i] = true
                cur += i
                walk()
                cur.removeAt(cur.size - 1)
                used[i] = false
            }
        }
        walk()
        return out
    }

    /** `copyScore`: right MAX_COPIES + 1 (always beats any number of nearly-right ones), on the spot but turned / on / under 1, else 0. */
    private fun copyScore(v: String): Int = if (v == RIGHT) MAX_COPIES + 1 else if (v == MISSING || v == FAR) 0 else 1

    /**
     * `arrangeVerdicts`: every spot of the round, in target order; copies (`same`) are matched to their spots
     * the way that scores best (`copyScore`; ties: the first order).
     */
    fun verdicts(spec: ActivitySpec, round: Int, board: Map<String, ArrangePos>?): List<ArrangeVerdictOf> {
        val targets = spec.rounds?.getOrNull(round)?.targets.orEmpty()
        val out = targets.map { ArrangeVerdictOf(it.piece, verdict(spec, it, board?.get(it.piece))) }.toMutableList()
        val groups = LinkedHashMap<String, MutableList<Int>>()
        targets.forEachIndexed { i, t -> piece(spec, t.piece)?.same?.takeIf { it.isNotEmpty() }?.let { groups.getOrPut(it) { ArrayList() } += i } }
        for (idx in groups.values) {
            if (idx.size < 2 || idx.size > MAX_COPIES) continue
            var best: List<ArrangeVerdictOf> = emptyList()
            var bestScore = -1
            for (order in orders(idx.size)) {
                val vs = idx.mapIndexed { k, ti ->
                    val id = targets[idx[order[k]]].piece
                    ArrangeVerdictOf(id, verdict(spec, targets[ti], board?.get(id)))
                }
                val score = vs.sumOf { copyScore(it.verdict) }
                if (score > bestScore) { best = vs; bestScore = score }
            }
            idx.forEachIndexed { k, ti -> out[ti] = best[k] }
        }
        return out
    }

    /** `arrangeDetail`. */
    fun detail(spec: ActivitySpec, round: Int, verdicts: List<ArrangeVerdictOf>): List<String> {
        val targets = spec.rounds?.getOrNull(round)?.targets.orEmpty()
        return verdicts.mapIndexed { i, v ->
            val p = piece(spec, v.piece)
            val name = if (p != null) "${p.hanzi} (${p.pinyin})" else v.piece
            if (v.verdict == RIGHT) "$name ✓"
            else {
                val say = targets.getOrNull(i)?.say?.hanzi.orEmpty()
                "$name ✗ ${REASON[v.verdict]}${if (say.isNotEmpty()) " — $say" else ""}"
            }
        }
    }

    data class Tally(val right: Int, val total: Int)

    /** `arrangeTally`: pieces right / checked over the scored rounds. */
    fun tally(results: List<ActivityRoundResult>): Tally {
        var right = 0
        var total = 0
        for (r in results) {
            if (r.skipped == true || r.itemsTotal == null) continue
            right += r.itemsRight ?: 0
            total += r.itemsTotal
        }
        return Tally(right, total)
    }

    /** `arrangeWordsUsed`. */
    fun wordsUsed(spec: ActivitySpec, results: List<ActivityRoundResult>): List<String> {
        val out = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true) continue
            for (w in spec.rounds?.getOrNull(r.round)?.words.orEmpty()) if (w !in out) out += w
        }
        return out
    }

    /** `arrangeSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): ArrangeSummary {
        val t = tally(results)
        return ArrangeSummary(
            scene = spec.scene.orEmpty(),
            rounds = results.count { it.skipped != true && it.itemsTotal != null },
            itemsRight = t.right,
            itemsTotal = t.total,
            words = wordsUsed(spec, results),
        )
    }

    /** `stepArrange`: moves / back to the tray by the arranger while playing; Check (`reveal`) by either. */
    fun step(s: ActivitySession, action: ActivityAction): ActivitySession? {
        val spec = s.spec
        val d = s.data
        val board = d.board.orEmpty()
        fun inRound(id: String) = id.length <= MAX_ID && spec.rounds?.getOrNull(s.round)?.targets.orEmpty().any { it.piece == id }
        return when (action) {
            is ActivityAction.ArrangeMove -> {
                if (s.phase != ActivityPhases.PLAY || !inRound(action.item)) return null
                val x = action.x
                val y = action.y
                if (x.isNaN() || y.isNaN() || x.isInfinite() || y.isInfinite()) return null
                val h = (spec.room?.h ?: 0).toDouble()
                if (x < 0 || x > BOARD_W || y < 0 || y > h) return null
                val rd: Double = action.r ?: 0.0
                if (rd.isNaN() || rd.isInfinite() || rd != Math.floor(rd)) return null
                if (Math.abs(rd) > 1000) return null
                val r = rd.toInt()
                if (!rotationOk(piece(spec, action.item), r)) return null
                val under = action.under ?: false
                val pos = ArrangePos(unit(x), unit(y), r, under)
                if (under && underFixtureAt(spec, pos.x, pos.y) == null) return null
                if (board[action.item] == pos) return null
                val next = LinkedHashMap(board)
                next[action.item] = pos
                s.copy(data = d.copy(board = next))
            }
            is ActivityAction.ArrangeRemove -> {
                if (s.phase != ActivityPhases.PLAY || !inRound(action.item) || !board.containsKey(action.item)) return null
                s.copy(data = d.copy(board = board.filterKeys { it != action.item }))
            }
            ActivityAction.Reveal -> {
                if (s.phase != ActivityPhases.PLAY) return null
                val vs = verdicts(spec, s.round, board)
                val right = vs.count { it.verdict == RIGHT }
                val result = ActivityRoundResult(
                    round = s.round,
                    correct = right == vs.size,
                    answer = "$right/${vs.size}",
                    detail = detail(spec, s.round, vs),
                    by = s.roles.a,
                    itemsRight = right,
                    itemsTotal = vs.size,
                )
                s.copy(
                    phase = ActivityPhases.REVEAL,
                    data = d.copy(wrong = vs.filter { it.verdict != RIGHT }.map { it.piece }),
                    results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round },
                )
            }
            else -> null
        }
    }

    /** `validateArrangeSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        val h = spec.room?.h
        if (h == null || h <= 0) p += "room.h must be a positive number"
        if ((spec.tolerance ?: 0) <= 0) p += "tolerance must be positive"
        if (spec.view != "top" && spec.view != "front") p += "view must be top or front"
        val ids = HashSet<String>()
        for (f in spec.fixtures.orEmpty()) {
            if (f.id.isEmpty() || f.id in ids) p += "fixture id \"${f.id}\" is empty or repeated"
            ids += f.id
            if (f.under == true && spec.view != "top") p += "fixture ${f.id}: nothing goes under things in a front view"
        }
        val pieceIds = HashSet<String>()
        val firstCopy = HashMap<String, ArrangePiece>()
        for (pc in spec.pieces.orEmpty()) {
            if (pc.id.isEmpty() || pc.id.length > MAX_ID || pc.id in pieceIds || pc.id in ids) p += "piece id \"${pc.id}\" is empty, too long or repeated"
            pieceIds += pc.id
            if (pc.tilts == true && pc.turns != true) p += "piece ${pc.id}: only a piece that turns can tilt"
            if (pc.symmetric == true && pc.turns != true) p += "piece ${pc.id}: only a piece that turns can be symmetric"
            val key = pc.same
            if (!key.isNullOrEmpty()) {
                val first = firstCopy[key]
                if (first == null) firstCopy[key] = pc
                else if (first.hanzi != pc.hanzi || first.shape != pc.shape || first.w != pc.w || first.h != pc.h || (first.turns == true) != (pc.turns == true) || (first.tilts == true) != (pc.tilts == true) || (first.symmetric == true) != (pc.symmetric == true)) {
                    p += "piece ${pc.id}: copies of $key must look alike (hanzi, shape, size, turns, tilts, symmetric)"
                }
            }
        }
        val rounds = spec.rounds.orEmpty()
        if (rounds.isEmpty()) p += "arrange needs rounds"
        val words = spec.words.orEmpty().map { it.hanzi }.toSet()
        rounds.forEachIndexed { ri, rd ->
            val seen = HashSet<String>()
            val copies = LinkedHashMap<String, Int>()
            if (rd.targets.isEmpty()) p += "round ${ri + 1} has no pieces"
            for (t in rd.targets) {
                val where = "round ${ri + 1} ${t.piece}"
                val pc = piece(spec, t.piece)
                if (pc == null) p += "$where: no such piece"
                if (t.piece in seen) p += "$where: twice in one round"
                seen += t.piece
                if (t.x < 0 || t.x > BOARD_W || t.y < 0 || (h != null && t.y > h)) p += "$where: spot off the board"
                val r = t.r ?: 0
                if (r !in ROTATIONS && r !in TILTS) p += "$where: r must be a multiple of 45 from 0 to 315"
                else if (r != 0 && pc != null && pc.turns != true) p += "$where: only a piece that turns can face another way"
                else if (pc != null && !rotationOk(pc, r)) p += "$where: only a piece that tilts can stand slanting"
                pc?.same?.takeIf { it.isNotEmpty() }?.let { copies[it] = (copies[it] ?: 0) + 1 }
                if (t.under == true && underFixtureAt(spec, t.x, t.y) == null) p += "$where: under, but nothing there to be under"
                if (t.say.hanzi.isEmpty()) p += "$where: needs a sentence to say"
            }
            for ((key, n) in copies) if (n > MAX_COPIES) p += "round ${ri + 1}: more than $MAX_COPIES copies of $key"
            for (w in rd.words) if (w !in words) p += "round ${ri + 1}: word $w is not in the word list"
        }
        return p
    }

    /** `arrangeShapeOps`: the steps that draw [shape] in a [w] × [h] box (an unknown shape = a plain box). */
    fun shapeOps(shape: String, w: Double, h: Double): List<ArrangeOp> {
        val steps = ArrangeScenes.SHAPES[shape] ?: listOf(ArrangeDraw("rect", 0.0, 0.0, 100.0, 100.0, 8.0, fill = "#e5e1d8"))
        val sx = w / 100
        val sy = h / 100
        return steps.map { d ->
            ArrangeOp(
                k = d.k,
                x = (d.x ?: 0.0) * sx,
                y = (d.y ?: 0.0) * sy,
                w = (d.w ?: 0.0) * sx,
                h = (d.h ?: 0.0) * sy,
                rx = (d.rx ?: 0.0) * Math.min(sx, sy),
                pts = d.pts.orEmpty().mapIndexed { i, v -> v * (if (i % 2 == 0) sx else sy) },
                fill = if (d.k == "line") "none" else d.fill ?: "none",
                stroke = d.stroke ?: ArrangeScenes.INK,
                sw = d.sw ?: (if (d.k == "line") 0.8 else 0.3),
            )
        }
    }
}
