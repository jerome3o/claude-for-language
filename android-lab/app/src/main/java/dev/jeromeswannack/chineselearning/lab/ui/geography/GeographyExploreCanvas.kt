package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoCamera
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoExploreMap
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoLabelBox
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoViewport
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyExplore
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.hypot

/** A name on the map, measured. */
private class MapName(val box: GeoLabelBox, val main: TextLayoutResult, val sub: TextLayoutResult?, val area: Boolean)

/**
 * 🗺️ The explorable map (docs/GEOGRAPHY.md "Explore") — the web's components/geography/ExploreMap.tsx on a Canvas: fills
 * its room; drag to pan (it glides on), pinch / double-tap (hold and slide: down = in, up = out, as in
 * Google Maps) / ＋ − to zoom, tap a dot (the nearest within reach) or a
 * province. Names appear as they fit, more as he zooms in; the chosen place glides to the middle of what the card leaves
 * open. The maths is core [GeographyExplore] (parity-tested with the web), in dp.
 *
 * [coverBottom] / [coverLeft]: what the sheet / side panel covers, in dp.
 */
@Composable
fun GeoExploreCanvas(
    map: GeoExploreMap,
    marks: Map<String, String>,
    selected: String?,
    onSelect: (String?) -> Unit,
    coverBottom: Float,
    coverLeft: Float,
    controls: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current.density
    var size by remember { mutableStateOf<Pair<Float, Float>?>(null) }
    val view = remember(size, coverBottom, coverLeft) {
        GeoViewport((size?.first ?: 412f).toDouble(), (size?.second ?: 600f).toDouble(), bottom = coverBottom.toDouble(), left = coverLeft.toDouble())
    }
    val range = remember(map, view) { GeographyExplore.zoomRange(map, view) }
    val home = remember(map, view) { GeographyExplore.home(map, view) }
    var cam by remember(map) { mutableStateOf(home) }
    var touched by remember(map) { mutableStateOf(false) }
    var shown by remember(map) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val job = remember { arrayOfNulls<Job>(1) }

    fun glide(to: GeoCamera, ms: Int = 460) {
        job[0]?.cancel()
        val from = cam
        job[0] = scope.launch {
            animate(0f, 1f, animationSpec = tween(ms, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f))) { t, _ ->
                cam = if (t >= 1f) to else GeographyExplore.between(from, to, t.toDouble())
            }
        }
    }

    // The first look, and again when the room changes before he has touched it; a chosen place comes into the open part.
    LaunchedEffect(size, selected, map, view) {
        if (size == null) return@LaunchedEffect
        if (selected != null) {
            touched = true
            val to = GeographyExplore.cameraFor(map, selected, if (shown) cam else home, view, range)
            if (shown) glide(to) else cam = to
        } else if (!shown) cam = home
        else if (!touched) glide(home)
        shown = true
    }

    val now by rememberUpdatedState(Triple(view, range, onSelect))
    val chosen by rememberUpdatedState(selected)
    val measurer = rememberTextMeasurer(cacheSize = 256)
    val halo by animateFloatAsState(if (selected != null) 1f else 0f, spring(dampingRatio = 0.55f, stiffness = 500f), label = "geo-halo")

    val card = Lab.colors.card
    val ink = Lab.colors.ink
    val dark = (card.red + card.green + card.blue) / 3f < 0.5f
    val land = lerp(card, ink, 0.07f)
    val line = lerp(card, ink, 0.34f)
    val sea = lerp(card, ResultColors.tone(ResultState.PENDING), if (dark) 0.08f else 0.06f)
    val right = ResultColors.tone(ResultState.RIGHT)
    val close = ResultColors.tone(ResultState.CLOSE)
    val wrong = ResultColors.tone(ResultState.WRONG)
    val blue = ResultColors.tone(ResultState.PENDING)
    val wrongInk = ResultColors.ink(ResultState.WRONG)
    val regions = remember(map, selected) { ChinaMapData.map.regions.sortedBy { if (it.id == selected || it.id == map.scope) 1 else 0 } }

    Box(modifier.fillMaxSize().clipToBounds().background(sea)) {
        Canvas(
            Modifier.fillMaxSize()
                .onSizeChanged { size = it.width / density to it.height / density }
                .testTag("geo-explore-map")
                .semantics {
                    contentDescription = "Map — tap a place"
                    stateDescription = "zoom %.2f".format(java.util.Locale.ROOT, cam.scale / home.scale)
                }
                .pointerInput(map) {
                    var lastTap: Pair<Offset, Long>? = null
                    var emptyTap: Job? = null
                    // The first tap opened a card where none was: a double tap is for zooming, so it closes again.
                    var opened = false
                    fun doubled() {
                        lastTap = null
                        touched = true
                        if (opened) now.third(null)
                        opened = false
                    }
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        job[0]?.cancel()
                        val velocity = VelocityTracker()
                        velocity.addPosition(down.uptimeMillis, down.position)
                        var moved = false
                        var travelled = Offset.Zero
                        var fingers = 1
                        var end = down
                        // The second press of a double tap: let go = zoom in, slide = zoom about where it went down.
                        var second = lastTap?.let { (at, t) -> down.uptimeMillis - t < DOUBLE_MS && (down.position - at).getDistance() < DOUBLE_DP * density } == true
                        if (second) emptyTap?.cancel()
                        while (true) {
                            val event = awaitPointerEvent()
                            val pressed = event.changes.filter { it.pressed }
                            end = event.changes.first()
                            if (pressed.isEmpty()) break
                            if (pressed.size != fingers) { velocity.resetTracking(); fingers = pressed.size }
                            val pan = event.calculatePan()
                            val zoom = event.calculateZoom()
                            travelled += pan
                            if (pressed.size > 1) second = false
                            if (!moved && (pressed.size > 1 || travelled.getDistance() > 8f * density)) {
                                moved = true
                                if (second) doubled()
                            }
                            if (moved && second) {
                                job[0]?.cancel()
                                val (v, r) = now
                                cam = GeographyExplore.zoomAbout(cam, v, (down.position.x / density).toDouble(), (down.position.y / density).toDouble(), GeographyExplore.slideZoom((pan.y / density).toDouble()), r)
                                event.changes.forEach { if (it.positionChanged()) it.consume() }
                            } else if (moved) {
                                val from = event.calculateCentroid(useCurrent = false)
                                if (from != Offset.Unspecified && (zoom != 1f || pan != Offset.Zero)) {
                                    touched = true
                                    val (v, r) = now
                                    val to = from + pan
                                    cam = GeographyExplore.zoomAbout(
                                        cam, v, (from.x / density).toDouble(), (from.y / density).toDouble(), zoom.toDouble(), r,
                                        (to.x / density).toDouble(), (to.y / density).toDouble(),
                                    )
                                }
                                if (pressed.size == 1) velocity.addPosition(pressed[0].uptimeMillis, pressed[0].position)
                                event.changes.forEach { if (it.positionChanged()) it.consume() }
                            }
                        }
                        val (v, r, select) = now
                        if (moved && second) return@awaitEachGesture
                        if (moved) {
                            // Let go while moving: it glides on.
                            val vel = velocity.calculateVelocity()
                            val vx = vel.x / density / 1000.0
                            val vy = vel.y / density / 1000.0
                            if (fingers == 1 && hypot(vx, vy) > 0.25) {
                                glide(GeographyExplore.clamp(cam.copy(cx = cam.cx - vx * 170 / cam.scale, cy = cam.cy - vy * 170 / cam.scale), v, r), 520)
                            }
                            return@awaitEachGesture
                        }
                        val at = end.position
                        val x = (at.x / density).toDouble()
                        val y = (at.y / density).toDouble()
                        emptyTap?.cancel()
                        if (second) {
                            doubled()
                            glide(GeographyExplore.zoomAbout(cam, v, x, y, GeographyExplore.ZOOM_STEP, r), 300)
                            return@awaitEachGesture
                        }
                        lastTap = at to end.uptimeMillis
                        val id = GeographyExplore.tap(map, x, y, cam, v)
                        opened = id != null && chosen == null
                        if (id != null) select(id)
                        // The empty map closes the card — unless it is the first half of a double-tap.
                        else emptyTap = scope.launch { delay(280); select(null) }
                    }
                },
        ) {
            val w = this.size.width / density
            val h = this.size.height / density
            val s = (cam.scale * density).toFloat()
            withTransform({
                translate(this@Canvas.size.width / 2 - cam.cx.toFloat() * s, this@Canvas.size.height / 2 - cam.cy.toFloat() * s)
                scale(s, s, pivot = Offset.Zero)
            }) {
                for (reg in regions) {
                    val path = GeoPaths.byId[reg.id] ?: continue
                    val focus = !map.areas && map.kind == "cities"
                    val fill = when {
                        map.areas -> when (marks[reg.id]) { "unaided" -> lerp(card, right, 0.45f); "hinted" -> lerp(card, close, 0.55f); "missed" -> lerp(card, wrong, 0.38f); else -> land }
                        focus && reg.id == map.scope -> lerp(card, ink, 0.09f)
                        focus -> lerp(card, ink, 0.04f)
                        else -> land
                    }
                    val chosen = map.areas && reg.id == selected
                    val stroke = if (chosen) blue else if (focus && reg.id == map.scope) lerp(card, ink, 0.6f) else if (focus) lerp(card, ink, 0.18f) else line
                    drawPath(path, fill, style = Fill)
                    drawPath(path, stroke, style = Stroke(width = (if (chosen) 3f else 1f) * density / s, join = StrokeJoin.Round))
                }
            }
            val closeIn = cam.scale > GeographyExplore.fitScale(map.home, view, map.pad) * 2
            fun rank(id: String) = if (id == selected) 0 else when (marks[id]) { "missed" -> 1; "hinted" -> 2; else -> 3 }
            val names = mutableListOf<MapName>()
            fun name(id: String, x: Double, y: Double, r: Double, centre: Boolean) {
                if (x < -40 || y < -40 || x > w + 40 || y > h + 40) return
                val p = Geography.place(id) ?: return
                val missed = marks[id] == "missed"
                val color = if (missed) wrongInk else ink
                val main = measurer.measure(p.hanzi, TextStyle(color = color, fontSize = (if (id == selected) 15 else 13).sp, fontWeight = if (id == selected) FontWeight.Bold else FontWeight.SemiBold))
                val sub = if (id == selected || missed || closeIn) measurer.measure(p.pinyin, TextStyle(color = color, fontSize = 10.5.sp, fontWeight = FontWeight.Medium)) else null
                val bw = maxOf(main.size.width, sub?.size?.width ?: 0) / density
                // The lines sit closer than their boxes (Compose leaves room above and below the letters).
                val bh = (main.size.height * LINE + (sub?.size?.height ?: 0) * LINE) / density
                names += MapName(GeoLabelBox(id, x, y, r, bw.toDouble(), bh.toDouble(), rank(id), centre), main, sub, area = false)
            }
            for (p in map.points) {
                val at = GeographyExplore.toScreen(p.x, p.y, cam, view)
                name(p.id, at.x, at.y, if (p.id == selected) 15.0 else if (map.areas) 7.0 else if (marks[p.id] != null) 5.5 else 5.0, false)
            }
            for (reg in ChinaMapData.map.regions) {
                if (reg.dot || (!map.areas && (!closeIn || reg.id == map.scope))) continue
                val at = GeographyExplore.toScreen(reg.label[0], reg.label[1], cam, view)
                if (map.areas) name(reg.id, at.x, at.y, 0.0, true)
                // Close in on the dots: the provinces' names, faintly, so he knows where he is.
                else if (at.x > 0 && at.y > 0 && at.x < w && at.y < h) {
                    val main = measurer.measure(reg.hanzi, TextStyle(color = lerp(card, ink, 0.42f), fontSize = 15.sp, letterSpacing = 4.sp, fontWeight = FontWeight.Medium))
                    names += MapName(GeoLabelBox("area:${reg.id}", at.x, at.y, 0.0, (main.size.width / density).toDouble(), 20.0, 9, true), main, null, area = true)
                }
            }
            val sides = GeographyExplore.placeLabels(names.map { it.box })
            for (p in map.points.sortedByDescending { rank(it.id) }) {
                val at = GeographyExplore.toScreen(p.x, p.y, cam, view)
                val c = Offset(at.x.toFloat() * density, at.y.toFloat() * density)
                val m = marks[p.id]
                val chosen = p.id == selected
                if (chosen) {
                    drawCircle(blue.copy(alpha = 0.28f), 15f * density * halo, c)
                    drawCircle(blue, 15f * density * halo, c, style = Stroke(2f * density))
                }
                val tone = when (m) { "unaided" -> right; "hinted" -> close; "missed" -> wrong; else -> null }
                if (map.areas) {
                    drawCircle(tone ?: line, 7f * density, c, style = Stroke(1.5f * density))
                } else {
                    val radius = (if (chosen) 8f else if (m != null) 5.5f else 5f) * density
                    drawCircle(tone ?: if (chosen) blue else card, radius, c)
                    drawCircle(if (chosen) card else tone?.let { lerp(it, ink, 0.35f) } ?: line, radius, c, style = Stroke((if (chosen) 2.5f else 1.5f) * density))
                }
            }
            for (n in names) {
                val side = sides[n.box.id] ?: continue
                val at = GeographyExplore.labelCorner(n.box, side)
                val left = at.x.toFloat() * density
                val wide = n.box.w.toFloat() * density
                fun x(t: TextLayoutResult) = when {
                    side.endsWith("ight") -> left
                    side.endsWith("eft") -> left + wide - t.size.width
                    else -> left + (wide - t.size.width) / 2
                }
                val top = at.y.toFloat() * density - n.main.size.height * (1 - LINE) / 2
                haloText(n.main, Offset(x(n.main), top), card)
                drawText(n.main, topLeft = Offset(x(n.main), top))
                n.sub?.let {
                    val y = top + n.main.size.height * LINE
                    haloText(it, Offset(x(it), y), card)
                    drawText(it, topLeft = Offset(x(it), y))
                }
            }
        }
        if (controls) {
            // Top left: beyond China's edge on the whole map (top right they'd sit on 黑龙江 and 吉林) — unless the card is there.
            Column(Modifier.align(if (coverLeft > 0f) Alignment.TopEnd else Alignment.TopStart).padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                fun zoom(f: Double) {
                    touched = true
                    glide(GeographyExplore.zoomAbout(cam, view, view.left + (view.w - view.left) / 2, (view.h - view.bottom) / 2, f, range), 260)
                }
                MapButton("＋", "Zoom in", "geo-zoom-in", cam.scale < range.max * 0.999) { zoom(GeographyExplore.ZOOM_STEP) }
                MapButton("−", "Zoom out", "geo-zoom-out", cam.scale > range.min * 1.001) { zoom(1 / GeographyExplore.ZOOM_STEP) }
                val away = abs(cam.scale / home.scale - 1) > 0.02 || hypot(cam.cx - home.cx, cam.cy - home.cy) * cam.scale > 12
                if (away && selected == null) MapButton("⤢", "Show the whole map", "geo-zoom-reset", true) { touched = false; glide(home) }
            }
        }
    }
}

/** A second tap this soon and this near makes it a double tap. */
private const val DOUBLE_MS = 300L
private const val DOUBLE_DP = 36f

/** The part of a line's box its letters take up. */
private const val LINE = 0.84f

@Composable
private fun MapButton(text: String, label: String, tag: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).shadow(3.dp, RoundedCornerShape(12.dp)).clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
            .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).bouncyClickable(enabled = enabled, onClick = onClick)
            .alpha(if (enabled) 1f else 0.35f).testTag(tag).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Text(text, color = Lab.colors.ink, fontSize = 20.sp) }
}
