package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongGeometry
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTableEvent
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView
import kotlin.math.abs

/**
 * 🀄 The table itself — port of the web's `MahjongFelt.tsx`: a square felt table seen from above, painted on one
 * Canvas from [MahjongGeometry] (core, parity-tested): the wall two high round four sides, broken where the dice
 * say and shrinking tile by tile; each player's hand standing on its side with the melds at their right; rivers in
 * rows of 6; the dice and the seat winds in the middle. Tiles slide (wall → hand, hand → river, river → meld) and the
 * hands lie down at the end — no physics; "remove animations" turns it off. Tap a face-up tile for its name.
 */
data class FeltBatch(val n: Int, val events: List<MahjongTableEvent>, val prev: MahjongView?)

data class FeltBubble(val seat: Int, val zh: String, val pinyin: String, val key: Int)

private data class Flight(val tile: String?, val w: Double, val h: Double, val fx: Double, val fy: Double, val fr: Int, val tx: Double, val ty: Double, val tr: Int, val hide: String?, val delay: Int)

private val Rim = Brush.linearGradient(listOf(Color(0xFF8A5A2B), Color(0xFF6B4220), Color(0xFF4E2F15)))
private val FELT_WIND = listOf("东", "南", "西", "北")

private fun flightsFor(events: List<MahjongTableEvent>, before: MahjongGeometry.Geometry, after: MahjongGeometry.Geometry): List<Flight> {
    val out = mutableListOf<Flight>()
    var delay = 0
    fun tileOf(g: MahjongGeometry.Geometry, key: String) = g.tiles.firstOrNull { it.key == key }
    for (e in events) {
        when {
            e.type == "draw" -> {
                val src = (if (e.back) before.back else before.front) ?: continue
                val dst = after.hand.getOrNull(e.seat) ?: continue
                val wall = before.tiles.firstOrNull { it.kind == "wall" }
                out.add(Flight(null, wall?.w ?: 30.0, wall?.h ?: 40.0, src.x, src.y, wall?.rot ?: 0, dst.x, dst.y, 0, null, delay))
                delay += 120
            }
            e.type == "discard" && e.tile != null -> {
                val dst = tileOf(after, "r-${e.seat}-${e.index}") ?: continue
                val src = before.hand.getOrNull(e.seat) ?: continue
                out.add(Flight(e.tile, dst.w, dst.h, src.x, src.y, dst.rot, dst.x, dst.y, dst.rot, dst.key, delay))
                delay += 160
            }
            (e.type == "chow" || e.type == "pung" || e.type == "kong") && e.tile != null && e.from >= 0 && !e.added -> {
                val dst = tileOf(after, "m-${e.seat}-${e.index}-c") ?: continue
                val src = before.tiles.lastOrNull { it.kind == "river" && it.seat == e.from && it.tile == e.tile } ?: continue
                out.add(Flight(e.tile, dst.w, dst.h, src.x, src.y, src.rot, dst.x, dst.y, dst.rot, dst.key, delay))
                delay += 160
            }
            e.type == "flower" && e.tile != null -> {
                val dst = after.tiles.lastOrNull { it.kind == "flower" && it.seat == e.seat && it.tile == e.tile } ?: continue
                val src = before.hand.getOrNull(e.seat) ?: continue
                out.add(Flight(e.tile, dst.w, dst.h, src.x, src.y, dst.rot, dst.x, dst.y, dst.rot, dst.key, delay))
                delay += 140
            }
        }
    }
    return out
}

/** One tile at (x, y) in table units, turned, [k] px per unit. */
private fun DrawScope.tableTile(
    tile: String?, standing: Boolean, x: Double, y: Double, w: Double, h: Double, rot: Int, k: Float, glyphs: GlyphCache,
    ring: Color? = null, scaleY: Float = 1f,
) {
    val unitsH = if (standing) 48f else 80f
    withTransform({
        translate((x * k).toFloat(), (y * k).toFloat())
        rotate(rot.toFloat(), Offset.Zero)
        scale((w * k / 60.0).toFloat(), (h * k / unitsH).toFloat() * scaleY, Offset.Zero)
        translate(-30f, -unitsH / 2)
    }) {
        when {
            tile != null -> {
                tileBodyUnits(TileBody.Up, ring)
                tileFaceUnits(tile)
                glyphs.face(this, tile)
            }
            standing -> tileBodyUnits(TileBody.Stand)
            else -> tileBodyUnits(TileBody.Down)
        }
    }
}

private val PIPS: Map<Int, List<Pair<Float, Float>>> = mapOf(
    1 to listOf(0f to 0f),
    2 to listOf(-0.25f to -0.25f, 0.25f to 0.25f),
    3 to listOf(-0.27f to -0.27f, 0f to 0f, 0.27f to 0.27f),
    4 to listOf(-0.25f to -0.25f, 0.25f to -0.25f, -0.25f to 0.25f, 0.25f to 0.25f),
    5 to listOf(-0.26f to -0.26f, 0.26f to -0.26f, 0f to 0f, -0.26f to 0.26f, 0.26f to 0.26f),
    6 to listOf(-0.25f to -0.28f, 0.25f to -0.28f, -0.25f to 0f, 0.25f to 0f, -0.25f to 0.28f, 0.25f to 0.28f),
)

private fun DrawScope.die(x: Float, y: Float, size: Float, n: Int, rot: Float) {
    withTransform({ translate(x, y); rotate(rot, Offset.Zero) }) {
        drawRoundRect(Color(0xFFB9B2A2), Offset(-size / 2, -size / 2 + size * 0.1f), Size(size, size), CornerRadius(size * 0.2f))
        drawRoundRect(Color(0xFFFDFBF5), Offset(-size / 2, -size / 2), Size(size, size), CornerRadius(size * 0.2f))
        for ((px, py) in PIPS[n] ?: emptyList()) drawCircle(if (n == 1 || n == 4) TileRed else TileInk, size * (if (n == 1) 0.13f else 0.09f), Offset(px * size, py * size))
    }
}

@Composable
fun MahjongFelt(
    v: MahjongView,
    viewer: Int,
    names: List<String>,
    batch: FeltBatch?,
    bubbles: List<FeltBubble>,
    onTileName: (String) -> Unit,
    reduceMotion: Boolean,
    modifier: Modifier = Modifier,
) {
    val geo = remember(v, viewer) { MahjongGeometry.geometry(v, viewer) }
    val measurer = rememberTextMeasurer(cacheSize = 64)
    val density = LocalDensity.current
    val glyphs = remember(measurer, density) { GlyphCache(measurer, density) }
    var flights by remember { mutableStateOf<List<Flight>>(emptyList()) }
    val fly = remember { Animatable(1f) }
    val roll = remember { Animatable(1f) }
    val lay = remember { Animatable(1f) }
    LaunchedEffect(batch?.n) {
        val b = batch ?: return@LaunchedEffect
        if (reduceMotion) return@LaunchedEffect
        if (b.events.any { it.type == "deal" }) {
            roll.snapTo(0f)
            roll.animateTo(1f, tween(800, easing = FastOutSlowInEasing))
            return@LaunchedEffect
        }
        if (v.phase == "over" && b.events.any { it.type == "win" || it.type == "draw_game" }) {
            lay.snapTo(0f)
            lay.animateTo(1f, tween(1200, easing = LinearEasing))
        }
        val prev = b.prev ?: return@LaunchedEffect
        val f = flightsFor(b.events, MahjongGeometry.geometry(prev, viewer), geo)
        if (f.isEmpty()) return@LaunchedEffect
        flights = f
        fly.snapTo(0f)
        fly.animateTo(1f, tween(420 + (f.maxOf { it.delay }), easing = LinearEasing))
        flights = emptyList()
    }
    val hidden = flights.mapNotNull { it.hide }.toSet()
    val turnSeat = if (v.phase == "play" || v.phase == "void") v.turn else -1

    BoxWithConstraints(modifier.fillMaxWidth().widthIn(max = 720.dp).aspectRatio(1f).testTag("mj-felt").semantics { contentDescription = "The table: ${v.wallCount} tiles left in the wall" }) {
        val boxW = maxWidth
        Canvas(Modifier.fillMaxSize().pointerInput(geo) {
            detectTapGestures { pos ->
                val k = size.width / MahjongGeometry.SIZE
                val ux = pos.x / k
                val uy = pos.y / k
                val hit = geo.tiles.lastOrNull { t ->
                    t.tile != null && run {
                        val side = abs(t.rot) % 180 == 90
                        val hw = (if (side) t.h else t.w) / 2
                        val hh = (if (side) t.w else t.h) / 2
                        abs(ux - t.x) <= hw && abs(uy - t.y) <= hh
                    }
                }
                hit?.tile?.let(onTileName)
            }
        }) {
            val k = (size.width / MahjongGeometry.SIZE).toFloat()
            val s = size.width
            drawRoundRect(Rim, Offset.Zero, Size(s, s), CornerRadius(34f * k))
            drawRoundRect(Brush.radialGradient(listOf(Color(0xFF2A7656), Felt, FeltDark), center = Offset(s / 2, s * 0.46f), radius = s * 0.7f), Offset(12f * k, 12f * k), Size(s - 24f * k, s - 24f * k), CornerRadius(26f * k))
            drawRoundRect(Color(0x59000000), Offset(12f * k, 12f * k), Size(s - 24f * k, s - 24f * k), CornerRadius(26f * k), style = Stroke(width = 4f * k))
            // The wall: the lower tile shows a little below the upper one.
            for (t in geo.tiles) if (t.kind == "wall") tableTile(null, false, t.x, t.y + if (t.layer == 0) 4 else -3, t.w, t.h, t.rot, k, glyphs)
            for (t in geo.tiles) if (t.kind == "bao") tableTile(t.tile, false, t.x, t.y, t.w, t.h, t.rot, k, glyphs)
            for (l in geo.labels) {
                val c = Offset((l.disc.x * k).toFloat(), (l.disc.y * k).toFloat())
                drawCircle(if (l.seat == turnSeat) Gold else Color(0xE0FFFFFF), 17f * k, c)
                drawCircle(if (v.dealer == l.seat) TileRed else Color(0x4D000000), 17f * k, c, style = Stroke(width = (if (v.dealer == l.seat) 4f else 1.5f) * k))
                withTransform({ translate(c.x, c.y); scale(k, k, Offset.Zero) }) {
                    glyphs.draw(this, FELT_WIND.getOrElse(v.seat[l.seat].wind - 27) { "" }, Color(0xFF12352A), 20f, 0f, 0f)
                }
            }
            val r = roll.value
            val sum = geo.dice[0] + geo.dice[1]
            val ds = (geo.diceSize * k).toFloat()
            die((geo.diceX * k).toFloat() - ds * 0.62f - (1 - r) * 60f * k, (geo.diceY * k).toFloat() + (1 - r) * 40f * k, ds, geo.dice[0], -12f + sum - (1 - r) * 260f)
            die((geo.diceX * k).toFloat() + ds * 0.62f - (1 - r) * 40f * k, (geo.diceY * k).toFloat() + 4f * k + (1 - r) * 50f * k, ds, geo.dice[1], 9f - sum + (1 - r) * 200f)
            val order = listOf("river", "flower", "meld", "hand")
            for (kind in order) for (t in geo.tiles) {
                if (t.kind != kind || t.key in hidden) continue
                var sy = 1f
                if (kind == "hand" && lay.value < 1f) {
                    val i = t.key.substringAfterLast('-').toIntOrNull() ?: 0
                    val local = ((lay.value * 1200f - i * 45f - t.seat * 60f) / 350f).coerceIn(0f, 1f)
                    sy = 0.25f + 0.75f * local
                }
                tableTile(t.tile, t.standing, t.x, t.y, t.w, t.h, t.rot, k, glyphs, ring = if (t.highlight) Gold else null, scaleY = sy)
            }
            if (flights.isNotEmpty()) {
                val total = 420f + flights.maxOf { it.delay }
                val now = fly.value * total
                for (f in flights) {
                    val p = ((now - f.delay) / 420f).coerceIn(0f, 1f)
                    val e = 1 - (1 - p) * (1 - p) * (1 - p)
                    val x = f.fx + (f.tx - f.fx) * e
                    val y = f.fy + (f.ty - f.fy) * e
                    val rot = (f.fr + (f.tr - f.fr) * e).toInt()
                    tableTile(f.tile, false, x, y, f.w, f.h, rot, k, glyphs)
                }
            }
        }
        for (l in geo.labels) {
            val seat = v.seat[l.seat]
            val turn = l.seat == turnSeat
            val align = when (l.side) { 0 -> Alignment.BottomStart; 1 -> Alignment.BottomEnd; 2 -> Alignment.TopEnd; else -> Alignment.TopStart }
            Column(
                Modifier.align(align).padding(boxW * 0.025f).widthIn(max = boxW * 0.3f)
                    .background(Color(0xB8081E16), RoundedCornerShape(8.dp))
                    .then(if (turn) Modifier.border(2.dp, Gold, RoundedCornerShape(8.dp)) else Modifier)
                    .padding(horizontal = 6.dp, vertical = 2.dp).testTag("mj-seat-${l.seat}"),
                horizontalAlignment = if (l.side == 1 || l.side == 2) Alignment.End else Alignment.Start,
            ) {
                Text(names.getOrElse(l.seat) { "" } + if (v.dealer == l.seat) " 庄" else "", color = Color(0xFFF4F1E8), fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (seat.won) "胡了" else "${seat.handCount}张", color = Color(0xFFB9D1C4), fontSize = 11.sp, modifier = Modifier.testTag("mj-count-${l.seat}"))
                    if (seat.ready) Text("听", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.background(TileRed, RoundedCornerShape(4.dp)).padding(horizontal = 3.dp))
                    seat.voidSuit?.let { Text("缺" + when (it) { "m" -> "万"; "p" -> "筒"; else -> "条" }, color = Color(0xFFF4F1E8), fontSize = 11.sp) }
                    Text((if (seat.score > 0) "+" else "") + seat.score, color = if (seat.score < 0) Color(0xFFFFB3A7) else Color(0xFF8FF0B8), fontWeight = FontWeight.Bold, fontSize = 11.sp)
                }
            }
        }
        for (b in bubbles) {
            val l = geo.labels.firstOrNull { it.seat == b.seat } ?: continue
            val m = when (l.side) {
                0 -> Modifier.align(Alignment.BottomCenter).padding(bottom = boxW * 0.13f)
                2 -> Modifier.align(Alignment.TopCenter).padding(top = boxW * 0.09f)
                1 -> Modifier.align(Alignment.CenterEnd).padding(end = boxW * 0.09f)
                else -> Modifier.align(Alignment.CenterStart).padding(start = boxW * 0.09f)
            }
            Column(
                m.widthIn(max = boxW * 0.46f).background(Color(0xFFFFFAF0), RoundedCornerShape(14.dp)).padding(horizontal = 9.dp, vertical = 3.dp).testTag("mj-bubble"),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (l.side != 0) Text(names.getOrElse(b.seat) { "" }, color = Color(0xFF6B6B80), fontSize = 10.sp, maxLines = 1)
                Text(b.zh, color = TileInk, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                Text(b.pinyin, color = Color(0xFFB07400), fontSize = 12.sp)
            }
        }
    }
}
