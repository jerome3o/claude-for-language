package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitTouchSlopOrCancellation
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.zIndex
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySpec
import dev.jeromeswannack.chineselearning.lab.core.calls.ArrangePiece
import dev.jeromeswannack.chineselearning.lab.core.calls.ArrangePos
import dev.jeromeswannack.chineselearning.lab.core.calls.ArrangeRoom
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * Arrange the room (摆一摆) — web components/calls/activities/ArrangeView.tsx; docs/VIDEO_CALLS.md
 * "In-call activities → Arrange the room". The arranger (a) taps a thing in the tray (it lifts), then the
 * spot in the room — or drags it in; a finger carries the thing LIFT above the fingertip so it stays in sight,
 * and the tray is one row that scrolls sideways (a sideways swipe scrolls, an upward drag lifts a thing out).
 * Tapping a placed thing picks it up: tap the room to move it. While dragging, its spot goes to the room every LIVE_MS so the
 * guide (b) sees his board move next to her target and the sentences she can say. Check (either) rings
 * the wrong things on both screens with a ghost where they belong. Solo: both sides at once.
 *
 * Never crashes the call: every lookup is bounded (getOrNull / orEmpty), an unknown shape draws a plain
 * box, and every action goes through the controller (which sends it in `app.safely`).
 */

private val INK = Color(0xFF3D3A35)
private val RIGHT = Palette.Good
private val WRONG = Palette.Again
private val ACCENT = Color(0xFF4F46E5)

/** A finger carries the thing this far above the fingertip (web LIFT_PX = 56 CSS px), so it stays in sight. */
private val LIFT = 56.dp

/** A placed thing is easy to hit: this margin (board units) round its box (web `.arr-hit`, 2.5). */
private const val HIT_MARGIN = 2.5f

/** "#rrggbb" → Color (anything else: the ink). */
private fun hex(s: String): Color {
    if (s.length != 7 || s[0] != '#') return INK
    val v = s.substring(1).toLongOrNull(16) ?: return INK
    return Color(0xFF000000 or v)
}

/** `arrangeBounds`: the upright box a thing takes up facing [r] (a slant is (w + h)·√½ square). */
private fun boxOf(p: ArrangePiece, r: Int): Size = ArrangeRoom.bounds(p.w.toDouble(), p.h.toDouble(), r).let { (w, h) -> Size(w.toFloat(), h.toFloat()) }

/** Draw [shape] (w × h board units) centred at (cx, cy) board units, turned [r]°; [u] = px per unit. */
private fun DrawScope.thing(shape: String, w: Int, h: Int, cx: Float, cy: Float, r: Int, u: Float, alpha: Float = 1f) {
    val ops = ArrangeRoom.shapeOps(shape, w.toDouble(), h.toDouble())
    rotate(r.toFloat(), Offset(cx * u, cy * u)) {
        translate((cx - w / 2f) * u, (cy - h / 2f) * u) {
            for (o in ops) {
                val fill = if (o.fill == "none") null else hex(o.fill).copy(alpha = alpha)
                val stroke = if (o.stroke == "none") null else Stroke(width = (o.sw * u).toFloat(), cap = StrokeCap.Round, join = StrokeJoin.Round)
                val strokeColor = hex(o.stroke).copy(alpha = alpha)
                val tl = Offset((o.x * u).toFloat(), (o.y * u).toFloat())
                val sz = Size((o.w * u).toFloat(), (o.h * u).toFloat())
                when (o.k) {
                    "rect" -> {
                        val cr = CornerRadius((o.rx * u).toFloat())
                        fill?.let { drawRoundRect(it, tl, sz, cr) }
                        stroke?.let { drawRoundRect(strokeColor, tl, sz, cr, style = it) }
                    }
                    "ellipse" -> {
                        fill?.let { drawOval(it, tl, sz) }
                        stroke?.let { drawOval(strokeColor, tl, sz, style = it) }
                    }
                    "line", "poly" -> {
                        if (o.pts.size < 4) continue
                        val path = Path()
                        path.moveTo((o.pts[0] * u).toFloat(), (o.pts[1] * u).toFloat())
                        var i = 2
                        while (i + 1 < o.pts.size) { path.lineTo((o.pts[i] * u).toFloat(), (o.pts[i + 1] * u).toFloat()); i += 2 }
                        if (o.k == "poly") { path.close(); fill?.let { drawPath(path, it) } }
                        stroke?.let { drawPath(path, strokeColor, style = it) }
                    }
                }
            }
        }
    }
}

/** What a board shows: the room, its fixtures, [board]'s things, Check's marks. */
private data class BoardView(
    val board: Map<String, ArrangePos>,
    val wrong: List<String>? = null,
    val labels: Boolean = false,
    val pinyin: Boolean = false,
    val hide: String? = null,
    val selected: String? = null,
    /** A thing being dragged (board units). */
    val ghost: Triple<String, Offset, Int>? = null,
)

@Composable
private fun ArrangeBoard(spec: ActivitySpec, round: Int, view: BoardView, modifier: Modifier = Modifier) {
    val h = (spec.room?.h ?: 70).coerceAtLeast(1)
    val measurer = rememberTextMeasurer()
    val targets = spec.rounds?.getOrNull(round)?.targets.orEmpty()
    val floor = hex(spec.room?.floor ?: "#eeeeee")
    Canvas(modifier.fillMaxWidth().aspectRatio(ArrangeRoom.BOARD_W / h.toFloat()).clip(RoundedCornerShape(10.dp))) {
        val u = size.width / ArrangeRoom.BOARD_W
        drawRect(floor)
        if (spec.view == "top") drawRect(Color(0xFF9C8F7A), topLeft = Offset(0.4f * u, 0.4f * u), size = Size(size.width - 0.8f * u, size.height - 0.8f * u), style = Stroke(0.8f * u))
        for (f in spec.fixtures.orEmpty()) thing(f.shape, f.w, f.h, f.x.toFloat(), f.y.toFloat(), f.r ?: 0, u)
        fun label(x: Float, y: Float, hanzi: String, py: String?) {
            val style = TextStyle(fontSize = (2.6f * u).toSp(), color = Color(0xFF1F2937), textAlign = TextAlign.Center, fontWeight = FontWeight.Medium)
            val t = measurer.measure(hanzi, style)
            drawRect(Color.White.copy(alpha = 0.75f), Offset(x * u - t.size.width / 2f - 2, y * u - t.size.height / 2f), Size(t.size.width + 4f, t.size.height.toFloat()))
            drawText(t, topLeft = Offset(x * u - t.size.width / 2f, y * u - t.size.height / 2f))
            if (py != null) {
                val p = measurer.measure(py, style.copy(fontSize = (1.9f * u).toSp(), color = Color(0xFF4B5563), fontWeight = FontWeight.Normal))
                drawText(p, topLeft = Offset(x * u - p.size.width / 2f, y * u + t.size.height / 2f))
            }
        }
        if (view.labels) for (f in spec.fixtures.orEmpty()) {
            val fh = if (f.r == 90 || f.r == 270) f.w else f.h
            val y = if (fh >= 14) f.y - fh / 2f + 3.4f else f.y + 1f
            label(f.x.toFloat(), y.coerceIn(2.6f, h - 3f), f.hanzi, if (view.pinyin) f.pinyin else null)
        }
        // Check: a ghost on every spot whose verdict is wrong (spot i ↔ verdict i — copies can swap spots).
        view.wrong?.let { _ ->
            val vs = ArrangeRoom.verdicts(spec, round, view.board)
            for ((i, t) in targets.withIndex()) {
                if (vs.getOrNull(i)?.verdict.let { it == null || it == ArrangeRoom.RIGHT }) continue
                val p = ArrangeRoom.piece(spec, t.piece) ?: continue
                thing(p.shape, p.w, p.h, t.x.toFloat(), t.y.toFloat(), t.r ?: 0, u, alpha = 0.35f)
                val b = boxOf(p, t.r ?: 0)
                drawRoundRect(RIGHT, Offset((t.x - b.width / 2 - 0.8f) * u, (t.y - b.height / 2 - 0.8f) * u), Size((b.width + 1.6f) * u, (b.height + 1.6f) * u), CornerRadius(1.2f * u),
                    style = Stroke(0.45f * u, pathEffect = PathEffect.dashPathEffect(floatArrayOf(1.2f * u, 0.9f * u))))
            }
        }
        for (t in targets) {
            val pos = view.board[t.piece] ?: continue
            if (t.piece == view.hide) continue
            val p = ArrangeRoom.piece(spec, t.piece) ?: continue
            val b = boxOf(p, pos.r)
            thing(p.shape, p.w, p.h, pos.x.toFloat(), pos.y.toFloat(), pos.r, u, alpha = if (pos.under) 0.55f else 1f)
            val tl = Offset((pos.x - b.width / 2 - 1) * u, (pos.y - b.height / 2 - 1) * u)
            val sz = Size((b.width + 2) * u, (b.height + 2) * u)
            if (pos.under) drawRoundRect(Color(0xFF475569), tl, sz, CornerRadius(u), style = Stroke(0.3f * u, pathEffect = PathEffect.dashPathEffect(floatArrayOf(0.8f * u, 0.6f * u))))
            if (view.selected == t.piece) drawRoundRect(ACCENT, tl, sz, CornerRadius(1.4f * u), style = Stroke(0.5f * u))
            view.wrong?.let { wrong ->
                if (t.piece in wrong) drawRoundRect(WRONG, tl, sz, CornerRadius(1.4f * u), style = Stroke(0.7f * u))
                else drawCircle(RIGHT, 1.8f * u, Offset((pos.x + b.width / 2) * u, (pos.y - b.height / 2) * u))
            }
            if (view.labels) label(pos.x.toFloat(), (pos.y + b.height / 2 + 2.4f).coerceAtMost(h - 3f), p.hanzi, if (view.pinyin) p.pinyin else null)
        }
        view.ghost?.let { (id, at, r) ->
            val p = ArrangeRoom.piece(spec, id) ?: return@let
            thing(p.shape, p.w, p.h, at.x, at.y, r, u, alpha = 0.85f)
        }
    }
}

/** One thing drawn on its own (the tray). */
@Composable
private fun Thumb(p: ArrangePiece, size: Int = 44) {
    Canvas(Modifier.size(size.dp)) {
        val m = maxOf(p.w, p.h) + 1.2f
        val u = this.size.width / m
        thing(p.shape, p.w, p.h, m / 2, m / 2, 0, u)
    }
}

/** The arrange body: my side (solo: both, side by side when there is room). */
@Composable
internal fun ArrangeBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean, initialSel: String? = null) {
    val spec = s.spec
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val result = s.results.firstOrNull { it.round == s.round }
    val rounds = spec.rounds.orEmpty()
    // My Check → the score, once, when the room answers.
    var checked by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, result) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && checked == key && result != null) {
            checked = null
            actions.arrangeChecked(s.round, result.itemsRight ?: 0, result.itemsTotal ?: 0, if (solo) "solo" else if (role == "a") "arranger" else "guide")
        }
    }
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null

    Column(Modifier.fillMaxWidth().testTag("arrange-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("${rounds.getOrNull(s.round)?.title.orEmpty()} · ${ArrangeRoom.roundPieces(spec, s.round).size} things", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        val mayMove = s.phase == ActivityPhases.PLAY && CallActivities.mayAct(s, me, "arrange_move")
        if (solo) {
            val arranger: @Composable (Modifier) -> Unit = { m -> Column(m.sidePanel()) { SideTitle("🧺 Arranger"); ArrangerSide(s, mayMove, ::act, initialSel) } }
            val guide: @Composable (Modifier) -> Unit = { m -> Column(m.sidePanel()) { SideTitle("🗣 Guide"); GuideSide(s, actions, live = false) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                arranger(Modifier.weight(1f))
                guide(Modifier.weight(1f))
            } else {
                arranger(Modifier.fillMaxWidth())
                guide(Modifier.fillMaxWidth())
            }
        } else if (role == "a") ArrangerSide(s, mayMove, ::act, initialSel)
        else GuideSide(s, actions, live = true)

        if (reveal && result != null) CheckResult(spec, s.round, s.data.board.orEmpty(), result.itemsRight ?: 0, result.itemsTotal ?: 0)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (can(ActivityAction.Reveal)) PrimaryPill(if (role == "a" || solo) "✓ Check — 好了" else "✓ Check", Modifier.testTag("arrange-check")) {
                checked = "${s.sessionId}:${s.round}"
                act(ActivityAction.Reveal)
            }
            if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= rounds.size) "Finish ▸" else "Next room ▸", Modifier.testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

private fun Modifier.sidePanel() = this.clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.04f)).border(1.dp, Color(0x22000000), RoundedCornerShape(14.dp)).padding(8.dp)

@Composable
private fun SideTitle(t: String) = Text(t, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = 6.dp))

private data class DragState(val id: String, val fromTray: Boolean, val root: Offset, val r: Int, val under: Boolean)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ArrangerSide(s: ActivitySession, mayMove: Boolean, act: (ActivityAction, ActivityFeel?) -> Unit, initialSel: String? = null) {
    val spec = s.spec
    val reveal = s.phase == ActivityPhases.REVEAL
    val roomBoard = s.data.board.orEmpty()
    var labels by remember { mutableStateOf(false) }
    var sel by remember(s.sessionId, s.round, s.phase) { mutableStateOf(initialSel) }
    var drag by remember { mutableStateOf<DragState?>(null) }
    var boardRect by remember { mutableStateOf(Rect.Zero) }
    var sideOrigin by remember { mutableStateOf(Offset.Zero) }
    val liftPx = with(LocalDensity.current) { LIFT.toPx() }
    val thumbHalfPx = with(LocalDensity.current) { 28.dp.toPx() }
    var lastLive by remember { mutableStateOf(0L) }
    // Where I just put things, until the room's board agrees (null = I sent it back to the tray).
    val pending = remember(s.sessionId, s.round, s.phase) { mutableStateMapOf<String, ArrangePos?>() }
    LaunchedEffect(roomBoard) {
        for ((id, pos) in pending.toMap()) if (if (pos == null) id !in roomBoard else roomBoard[id] == pos) pending.remove(id)
    }
    LaunchedEffect(pending.size) {
        if (pending.isNotEmpty()) { kotlinx.coroutines.delay(2000); pending.clear() }
    }
    val board = LinkedHashMap(roomBoard).apply { for ((id, pos) in pending) if (pos == null) remove(id) else put(id, pos) }
    val h = (spec.room?.h ?: 70).toFloat()
    val pieces = ArrangeRoom.roundPieces(spec, s.round)

    /**
     * The board spot under the finger ([root], root px; null off the room), the thing held [lift] px above
     * it — kept on the board while the finger is on it, so lifting never drops a thing off the top edge.
     */
    fun toBoard(root: Offset, lift: Float = 0f): Offset? {
        if (boardRect.width <= 0f || !boardRect.contains(root)) return null
        val y = maxOf(boardRect.top, root.y - lift)
        return Offset(((root.x - boardRect.left) / boardRect.width * ArrangeRoom.BOARD_W).coerceIn(0f, 100f), ((y - boardRect.top) / boardRect.height * h).coerceIn(0f, h))
    }
    fun place(id: String, at: Offset, r: Int, wantUnder: Boolean) {
        val x = ArrangeRoom.unit(at.x.toDouble())
        val y = ArrangeRoom.unit(at.y.toDouble())
        val under = wantUnder && ArrangeRoom.underFixtureAt(spec, x, y) != null
        pending[id] = ArrangePos(x, y, r, under)
        act(ActivityAction.ArrangeMove(id, x.toDouble(), y.toDouble(), r.toDouble(), under), ActivityFeel.TICK)
    }
    fun remove(id: String) {
        pending[id] = null
        act(ActivityAction.ArrangeRemove(id), ActivityFeel.TICK)
    }
    fun live(d: DragState) {
        val at = toBoard(d.root, liftPx) ?: return
        val now = System.currentTimeMillis()
        if (now - lastLive < ArrangeRoom.LIVE_MS) return
        lastLive = now
        val x = ArrangeRoom.unit(at.x.toDouble())
        val y = ArrangeRoom.unit(at.y.toDouble())
        act(ActivityAction.ArrangeMove(d.id, x.toDouble(), y.toDouble(), d.r.toDouble(), d.under && ArrangeRoom.underFixtureAt(spec, x, y) != null), null)
    }
    fun drop(d: DragState) {
        val at = toBoard(d.root, liftPx)
        if (at != null) place(d.id, at, d.r, d.under) else if (!d.fromTray) remove(d.id)
        sel = null
    }
    val curBoard by rememberUpdatedState(board)
    val curSel by rememberUpdatedState(sel)

    Box(Modifier.fillMaxWidth().onGloballyPositioned { sideOrigin = it.positionInRoot() }) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                when {
                    reveal -> "Checked — see what moved."
                    !mayMove -> "Their room, live."
                    sel != null && board[sel] == null -> "Now tap the room where it goes."
                    sel != null -> "Tap the room to move it there — or turn it, or send it back."
                    else -> "Tap a thing, then tap the room — or drag it in."
                },
                color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.weight(1f).testTag("arrange-hint"),
            )
            Box(
                Modifier.heightIn(min = 40.dp).clip(RoundedCornerShape(20.dp)).background(if (labels) ACCENT else Lab.colors.faint)
                    .bouncyClickable { labels = !labels }.padding(horizontal = 12.dp).testTag("arrange-labels"),
                contentAlignment = Alignment.Center,
            ) { Text("字 Labels", color = if (labels) Color.White else Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        }
        val dragging = drag
        val ghostAt = dragging?.let { toBoard(it.root, liftPx) }
        ArrangeBoard(
            spec, s.round,
            BoardView(
                board = board, wrong = if (reveal) s.data.wrong.orEmpty() else null, labels = labels,
                hide = dragging?.id, // its live copy on the room would double the ghost selected = sel,
                ghost = if (dragging != null && ghostAt != null) Triple(dragging.id, ghostAt, dragging.r) else null,
            ),
            Modifier
                .onGloballyPositioned { boardRect = it.boundsInRoot() }
                .testTag("arrange-board")
                .pointerInput(mayMove, s.sessionId, s.round) {
                    if (!mayMove) return@pointerInput
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        val u = size.width / ArrangeRoom.BOARD_W.toFloat()
                        val bx = down.position.x / u
                        val by = down.position.y / u
                        // The topmost thing under the finger (drawn last = on top).
                        val hit = ArrangeRoom.roundPieces(spec, s.round).lastOrNull { p ->
                            val pos = curBoard[p.id] ?: return@lastOrNull false
                            val b = boxOf(p, pos.r)
                            Math.abs(bx - pos.x) <= b.width / 2 + HIT_MARGIN && Math.abs(by - pos.y) <= b.height / 2 + HIT_MARGIN
                        }
                        if (hit == null) {
                            // The room: with a thing selected, a tap puts it here; a drag scrolls the tile.
                            val up = waitForUpOrCancellation() ?: return@awaitEachGesture
                            val id = curSel ?: return@awaitEachGesture
                            place(id, Offset(up.position.x / u, (up.position.y / u).coerceAtMost(h)), curBoard[id]?.r ?: 0, false)
                            sel = null
                            return@awaitEachGesture
                        }
                        down.consume()
                        val start = curBoard[hit.id] ?: return@awaitEachGesture
                        val slop = awaitTouchSlopOrCancellation(down.id) { c, _ -> c.consume() }
                        if (slop == null) {
                            sel = if (curSel == hit.id) null else hit.id
                            return@awaitEachGesture
                        }
                        var d = DragState(hit.id, false, boardRect.topLeft + slop.position, start.r, start.under)
                        drag = d
                        live(d)
                        drag(slop.id) { c ->
                            c.consume()
                            d = d.copy(root = boardRect.topLeft + c.position)
                            drag = d
                            live(d)
                        }
                        drag = null
                        drop(d)
                    }
                },
        )
        val selPiece = sel?.let { ArrangeRoom.piece(spec, it) }
        val selPos = sel?.let { board[it] }
        if (selPiece != null && selPos != null && !reveal && mayMove) {
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (selPiece.turns == true) SecondaryPill("⟳ Turn", Modifier.testTag("arrange-turn")) { place(selPiece.id, Offset(selPos.x.toFloat(), selPos.y.toFloat()), ArrangeRoom.nextTurn(selPiece, selPos.r), selPos.under) }
                if (ArrangeRoom.underFixtureAt(spec, selPos.x, selPos.y) != null) {
                    SecondaryPill(if (selPos.under) "⬆ On top" else "⬇ Under it", Modifier.testTag("arrange-under")) { place(selPiece.id, Offset(selPos.x.toFloat(), selPos.y.toFloat()), selPos.r, !selPos.under) }
                }
                SecondaryPill("↩ Tray", Modifier.testTag("arrange-to-tray")) { remove(selPiece.id); sel = null }
            }
        }
        if (!reveal) {
            val tray = pieces.filter { board[it.id] == null || (drag?.id == it.id && drag?.fromTray == true) }
            // One row that scrolls sideways (a sideways swipe scrolls it; an upward drag lifts a thing out),
            // centred while it fits.
            BoxWithConstraints(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFFFAF7F1)).border(2.dp, Color(0xFFD6CFC2), RoundedCornerShape(14.dp)).testTag("arrange-tray"),
            ) {
            val viewport = maxWidth
            Row(
                Modifier.horizontalScroll(rememberScrollState()).widthIn(min = viewport).padding(start = 8.dp, end = 8.dp, top = 12.dp, bottom = 8.dp).heightIn(min = 72.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (tray.isEmpty()) Text(if (mayMove) "Everything is in the room — say 好了 and Check." else "Everything is in the room.", color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.padding(8.dp))
                for (p in tray) TrayPiece(
                    p, labels, selected = sel == p.id, lifting = drag?.id == p.id, enabled = mayMove,
                    onTap = { sel = if (sel == p.id) null else p.id },
                    onDrag = { root, end ->
                        val d = DragState(p.id, true, root, 0, false)
                        if (end) { drag = null; drop(d) } else { drag = d; live(d) }
                    },
                )
            }
            }
        }
    }
        // Off the room, the thing being dragged floats above the finger (on the room the board draws it).
        val floating = drag
        if (floating != null && toBoard(floating.root, liftPx) == null) {
            val p = ArrangeRoom.piece(spec, floating.id)
            if (p != null) Box(
                Modifier.zIndex(5f).offset {
                    IntOffset((floating.root.x - sideOrigin.x - thumbHalfPx).roundToInt(), (floating.root.y - sideOrigin.y - liftPx - thumbHalfPx).roundToInt())
                }.alpha(0.9f),
            ) { Thumb(p, 56) }
        }
    }
}

@Composable
private fun TrayPiece(p: ArrangePiece, labels: Boolean, selected: Boolean, lifting: Boolean, enabled: Boolean, onTap: () -> Unit, onDrag: (root: Offset, end: Boolean) -> Unit) {
    var origin by remember { mutableStateOf(Offset.Zero) }
    Column(
        Modifier
            // Selected = lifted: up a little, a touch bigger, a shadow.
            .offset(y = if (selected) (-6).dp else 0.dp)
            .graphicsLayer { val k = if (selected) 1.06f else 1f; scaleX = k; scaleY = k }
            .shadow(if (selected) 8.dp else 0.dp, RoundedCornerShape(12.dp))
            .widthIn(min = 64.dp).heightIn(min = 64.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) Color(0xFFEEF2FF) else Color.White)
            .border(if (selected) 2.dp else 1.dp, if (selected) ACCENT else Color(0xFFD1D5DB), RoundedCornerShape(12.dp))
            .alpha(if (lifting) 0.35f else 1f)
            .onGloballyPositioned { origin = it.positionInRoot() }
            .pointerInput(enabled, p.id) {
                if (!enabled) return@pointerInput
                awaitEachGesture {
                    // Not consumed until it's clearly a drag up / down: a sideways swipe is the tray's scroll.
                    val down = awaitFirstDown(requireUnconsumed = false)
                    var total = Offset.Zero
                    var last = down
                    while (true) {
                        val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: return@awaitEachGesture
                        if (c.changedToUp()) {
                            if (!c.isConsumed && total.getDistance() <= viewConfiguration.touchSlop) { c.consume(); onTap() }
                            return@awaitEachGesture
                        }
                        if (c.isConsumed) return@awaitEachGesture
                        total += c.positionChange()
                        last = c
                        if (total.getDistance() > viewConfiguration.touchSlop) {
                            if (abs(total.x) > abs(total.y)) return@awaitEachGesture // sideways: let the tray scroll
                            c.consume()
                            break
                        }
                    }
                    var at = origin + last.position
                    onDrag(at, false)
                    drag(down.id) { c ->
                        c.consume()
                        at = origin + c.position
                        onDrag(at, false)
                    }
                    onDrag(at, true)
                }
            }
            .padding(4.dp)
            .testTag("arrange-tray-piece-${p.id}"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Thumb(p)
        if (labels) Text(p.hanzi, color = Lab.colors.ink, fontSize = 14.sp)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GuideSide(s: ActivitySession, actions: ActivityActions, live: Boolean) {
    val spec = s.spec
    val rd = spec.rounds?.getOrNull(s.round)
    val board = s.data.board.orEmpty()
    val reveal = s.phase == ActivityPhases.REVEAL
    val verdicts = ArrangeRoom.verdicts(spec, s.round, board)
    val target = rd?.targets.orEmpty().associate { it.piece to ArrangePos(it.x, it.y, it.r ?: 0, it.under == true) }
    // One row per sentence: copies said together ("把两把椅子…") share a row, scored by all their spots.
    val rows = LinkedHashMap<String, MutableList<Int>>()
    rd?.targets.orEmpty().forEachIndexed { i, t -> rows.getOrPut(t.say.hanzi) { ArrayList() } += i }
    val name = s.names[s.roles.a]?.trim()?.substringBefore(' ') ?: "Their"
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("🎯 The room should look like this", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        ArrangeBoard(spec, s.round, BoardView(board = target, labels = true, pinyin = true), Modifier.testTag("arrange-target-board"))
        if (live) {
            Text("👀 $name’s room, live", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            ArrangeBoard(spec, s.round, BoardView(board = board, wrong = if (reveal) s.data.wrong.orEmpty() else null), Modifier.testTag("arrange-live-board"))
        }
        Text("Say it in Chinese — one thing at a time:", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        val targets = rd?.targets.orEmpty()
        for (idx in rows.values) {
            val t = targets[idx.first()]
            val right = idx.all { verdicts.getOrNull(it)?.verdict == ArrangeRoom.RIGHT }
            val placed = idx.all { board.containsKey(targets[it].piece) }
            val state = if (reveal) (if (right) "right" else "wrong") else if (placed) "placed" else "tray"
            val tint = when (state) { "right" -> RIGHT; "wrong" -> WRONG; "placed" -> ACCENT; else -> Lab.colors.muted }
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, if (state == "right" || state == "wrong") tint.copy(alpha = 0.5f) else Lab.colors.cardBorder, RoundedCornerShape(12.dp))
                    .padding(horizontal = 6.dp, vertical = 6.dp).testTag("arrange-say-${t.piece}"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(44.dp).clip(RoundedCornerShape(22.dp)).bouncyClickable { actions.speak(t.say.hanzi) }, contentAlignment = Alignment.Center) {
                    Text("▶", color = ACCENT, fontSize = 16.sp)
                }
                Column(Modifier.weight(1f)) {
                    Text(t.say.hanzi, color = Lab.colors.ink, fontSize = 18.sp)
                    Text(t.say.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                    Text(t.say.english, color = Lab.colors.muted, fontSize = 12.sp)
                }
                Text(when (state) { "right" -> "✓"; "wrong" -> "✗"; "placed" -> "●"; else -> "○" }, color = tint, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(24.dp), textAlign = TextAlign.Center)
            }
        }
        // Words for this game.
        val now = rd?.words.orEmpty().toSet()
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFFFFFBEB)).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp)).padding(10.dp).testTag("arrange-words"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text("Words for this game", color = Color(0xFF78350F), fontSize = 14.sp, fontWeight = FontWeight.Bold)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (w in spec.words.orEmpty()) {
                    val on = w.hanzi in now
                    Column(Modifier.clip(RoundedCornerShape(8.dp)).background(if (on) Color(0xFFFEF3C7) else Color.Transparent).alpha(if (on) 1f else 0.7f).padding(horizontal = 6.dp, vertical = 3.dp)) {
                        Text(w.hanzi, color = Color(0xFF78350F), fontSize = 16.sp)
                        Text(w.pinyin, color = Color(0xFF92400E), fontSize = 12.sp)
                        Text(w.english, color = Color(0xFFA16207), fontSize = 11.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun CheckResult(spec: ActivitySpec, round: Int, board: Map<String, ArrangePos>, right: Int, total: Int) {
    val targets = spec.rounds?.getOrNull(round)?.targets.orEmpty()
    // One line per distinct miss (two copies wrong the same way read once).
    val missed = ArrangeRoom.verdicts(spec, round, board).mapIndexed { i, v -> Triple(v, targets.getOrNull(i), ArrangeRoom.piece(spec, v.piece)) }
        .filter { it.first.verdict != ArrangeRoom.RIGHT }
        .distinctBy { Triple(it.first.verdict, it.second?.say?.hanzi, it.third?.hanzi) }
    val all = right == total
    Column(Modifier.fillMaxWidth().testTag("arrange-result"), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.clip(RoundedCornerShape(20.dp)).background((if (all) RIGHT else WRONG).copy(alpha = 0.14f)).padding(horizontal = 14.dp, vertical = 6.dp)) {
            Text(if (all) "🎉 $right / $total — all in the right place!" else "$right / $total in the right place", color = if (all) RIGHT else WRONG, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("arrange-score"))
        }
        for ((v, t, p) in missed) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Lab.colors.card).border(1.dp, WRONG.copy(alpha = 0.35f), RoundedCornerShape(10.dp)).padding(8.dp)) {
                Text("${p?.hanzi.orEmpty()}  ${p?.pinyin.orEmpty()}", color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("✗ ${ArrangeRoom.REASON[v.verdict].orEmpty()}", color = WRONG, fontSize = 13.sp)
                if (t != null) Text("${t.say.hanzi}  ${t.say.pinyin}", color = Lab.colors.ink, fontSize = 14.sp)
            }
        }
        Text("Dashed green outlines show where the ringed things belong.", color = Lab.colors.muted, fontSize = 12.sp, textAlign = TextAlign.Center)
    }
}
