package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMap
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoDot
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.core.calls.GeoSpot
import kotlin.math.hypot

/**
 * 🗺️ The China map (docs/GEOGRAPHY.md) — the web's components/geography/ChinaMapView.tsx on a Canvas: the SAME
 * outlines (shared/data/geography/china-map.json, parsed as SVG path data), all of China, a national-dots stage (all
 * of China opened on the stage's frame, a dot per city — [dots]) or one province zoomed in (its neighbours faded) with
 * its cities as dots. Pinch to zoom, drag to pan once zoomed, double-tap (or ⤢) to reset.
 * marks: id → unaided | hinted | missed. The hinted place is blue, pulsing, and shakes whenever [shakeKey] changes.
 */

/** A label on the map: the name and, on the end screen, its pinyin. */
data class GeoMapLabel(val text: String, val sub: String? = null)

/** Port of focusView() in ChinaMapView.tsx: the province's box (or a stage's [frame]) padded and widened to the map's shape. */
fun geoFocusView(map: ChinaMap, focus: String?, frame: List<Double>? = null): Rect {
    val box = focus?.let { f -> map.regions.firstOrNull { it.id == f } }?.bbox ?: frame
        ?: return Rect(0f, 0f, map.width.toFloat(), map.height.toFloat())
    val (x0, y0, x1, y1) = box.map { it.toFloat() }
    val w = x1 - x0
    val h = y1 - y0
    val pad = maxOf(w, h) * 0.12f + 2f
    val aspect = (map.height / map.width).toFloat()
    var vw = w + 2 * pad
    var vh = h + 2 * pad
    if (vh / vw > aspect) vw = vh / aspect else vh = vw * aspect
    val cx = (x0 + x1) / 2
    val cy = (y0 + y1) / 2
    return Rect(cx - vw / 2, cy - vh / 2, cx + vw / 2, cy + vh / 2)
}

internal object GeoPaths {
    /** Parsed once per process (34 paths). */
    val byId: Map<String, Path> by lazy {
        ChinaMapData.map.regions.associate { r -> r.id to runCatching { PathParser().parsePathString(r.path).toPath() }.getOrElse { Path() } }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun ChinaMapCanvas(
    focus: String?,
    marks: Map<String, String>,
    labels: Map<String, GeoMapLabel>,
    modifier: Modifier = Modifier,
    hintId: String? = null,
    shakeKey: Int = 0,
    zoomable: Boolean = true,
    testTag: String = "geo-map",
    /** Places can be tapped (in a call: the guide's pick, the reveal's look-up); [geoPlaceAt] finds which. */
    onPlaceTap: ((String) -> Unit)? = null,
    /**
     * 🗺️ In a call, the namer's hint: where the hinted place is, without its id (an outline or a point — the room never
     * sends him its name), highlighted and shaken like [hintId].
     */
    spot: GeoSpot? = null,
    /** In a call, the "neighbours" clue: places outlined (named ones by id; [nearSpots] the others, as outlines). */
    near: List<String> = emptyList(),
    nearSpots: List<GeoSpot> = emptyList(),
    /**
     * A national-dots stage: a dot per place (a city, or a municipality's centre), not split by province. The regions
     * are only the background then (never marked); marks, labels, the hint and taps go to the dots.
     */
    dots: List<GeoDot>? = null,
    /** Where the map opens (a stage's box: [minX, minY, maxX, maxY]). */
    frame: List<Double>? = null,
    /** A practice round: only these places are asked for — the others are drawn faint. */
    only: List<String>? = null,
) {
    val map = ChinaMapData.map
    fun other(id: String) = only != null && id !in only
    val dotMode = dots != null
    val base = remember(focus, frame) { geoFocusView(map, focus, frame) }
    var view by remember(focus, frame) { mutableStateOf(base) }
    val zoomed = view.width < base.width * 0.999f

    val shake = remember { Animatable(0f) }
    LaunchedEffect(shakeKey, hintId, spot) {
        if ((hintId == null && spot == null) || shakeKey == 0) return@LaunchedEffect
        shake.snapTo(0f)
        shake.animateTo(0f, keyframes {
            durationMillis = 900
            -1f at 90
            1f at 180
            -0.8f at 270
            0.6f at 360
            -1f at 540
            1f at 630
            -0.5f at 720
        })
    }
    val pulse by rememberInfiniteTransition(label = "geo-pulse").animateFloat(
        initialValue = 1f, targetValue = 0.35f, animationSpec = infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "geo-pulse",
    )

    val dark = Lab.colors.card.let { (it.red + it.green + it.blue) / 3f < 0.5f }
    val card = Lab.colors.card
    val ink = Lab.colors.ink
    val land = lerp(card, ink, 0.07f)
    val line = lerp(card, ink, 0.38f)
    val faded = lerp(card, ink, 0.04f)
    val fadedLine = lerp(card, ink, 0.18f)
    val focusFill = lerp(card, ink, 0.09f)
    val focusLine = lerp(card, ink, 0.6f)
    val sea = lerp(card, ResultColors.tone(ResultState.PENDING), if (dark) 0.08f else 0.06f)
    val right = ResultColors.tone(ResultState.RIGHT)
    val close = ResultColors.tone(ResultState.CLOSE)
    val wrong = ResultColors.tone(ResultState.WRONG)
    val blue = ResultColors.tone(ResultState.PENDING)
    val wrongInk = ResultColors.ink(ResultState.WRONG)
    val fillFor = { mark: String? ->
        when (mark) {
            "unaided" -> lerp(card, right, 0.45f)
            "hinted" -> lerp(card, close, 0.55f)
            "missed" -> lerp(card, wrong, 0.38f)
            else -> null
        }
    }
    val measurer = rememberTextMeasurer()
    val regions = remember(hintId, focus) {
        map.regions.sortedBy { if (it.id == hintId) 2 else if (it.id == focus) 1 else 0 }
    }
    // A province's cities, or a stage's dots (the named on top, the hinted last).
    val cities: List<MapDot> = remember(focus, dots, marks, hintId) {
        if (dots != null) {
            dots.map { MapDot(it.id, it.x, it.y, false) }.sortedBy { if (it.id == hintId) 2 else if (marks[it.id] != null) 1 else 0 }
        } else {
            focus?.let { f -> map.regions.firstOrNull { it.id == f }?.cities }.orEmpty().map { MapDot(it.id, it.x, it.y, it.bonus) }
        }
    }
    val spotPath = remember(spot?.path) { spot?.path?.let { p -> runCatching { PathParser().parsePathString(p).toPath() }.getOrNull() } }
    val nearPaths = remember(nearSpots) { nearSpots.mapNotNull { n -> n.path?.let { p -> runCatching { PathParser().parsePathString(p).toPath() }.getOrNull() } } }

    // The canvas's width in pixels (the pan converts pixels to map units with it); not state — read only in gestures.
    val canvasPx = remember { FloatArray(1) { 1000f } }
    val transform = rememberTransformableState { zoom, pan, _ ->
        val w = (view.width / zoom).coerceIn(base.width / 8f, base.width)
        val h = w * base.height / base.width
        val scale = w / view.width
        val cx = view.center.x
        val cy = view.center.y
        // Zoom about the centre; pan in map units (pan is in pixels, so divide by the current scale).
        val px = pan.x * view.width / maxOf(1f, canvasPx[0])
        val py = pan.y * view.width / maxOf(1f, canvasPx[0])
        var x = cx - w / 2 - px * scale
        var y = cy - h / 2 - py * scale
        x = x.coerceIn(minOf(base.left, 0f) - w * 0.1f, maxOf(base.right, map.width.toFloat()) - w * 0.9f)
        y = y.coerceIn(minOf(base.top, 0f) - h * 0.1f, maxOf(base.bottom, map.height.toFloat()) - h * 0.9f)
        view = Rect(x, y, x + w, y + h)
    }

    Box(modifier.fillMaxWidth().aspectRatio((map.width / map.height).toFloat())) {
        Canvas(
            Modifier
                .fillMaxWidth()
                .aspectRatio((map.width / map.height).toFloat())
                .clip(RoundedCornerShape(12.dp))
                .background(sea)
                .testTag(testTag)
                .semantics { contentDescription = if (focus == null) "Map of China" else "Map of ${map.regions.firstOrNull { it.id == focus }?.hanzi}" }
                .then(
                    if (zoomable) {
                        Modifier
                            .transformable(transform, canPan = { zoomed })
                            .pointerInput(base, onPlaceTap) {
                                detectTapGestures(
                                    onDoubleTap = { view = base },
                                    onTap = { pos ->
                                        val tap = onPlaceTap ?: return@detectTapGestures
                                        val s = size.width / view.width
                                        geoPlaceAt(map, focus, view.left + pos.x / s, view.top + pos.y / s, 18f * density / s, dots)?.let(tap)
                                    },
                                )
                            }
                    } else Modifier,
                ),
        ) {
            canvasPx[0] = size.width
            val s = size.width / view.width
            val unit = 1f / s // map units per pixel
            withTransform({
                translate(-view.left * s, -view.top * s)
                scale(s, s, pivot = Offset.Zero)
            }) {
                for (r in regions) {
                    val path = GeoPaths.byId[r.id] ?: continue
                    val isHint = !dotMode && r.id == hintId
                    val isFaded = (focus != null && r.id != focus) || (focus == null && !dotMode && other(r.id))
                    val fill = when {
                        isHint -> lerp(card, blue, 0.4f)
                        dotMode -> land
                        else -> fillFor(marks[r.id]) ?: if (isFaded) faded else if (focus == r.id) focusFill else land
                    }
                    val stroke = when {
                        isHint -> blue.copy(alpha = pulse)
                        isFaded -> fadedLine
                        focus == r.id -> focusLine
                        else -> line
                    }
                    val dx = if (isHint) shake.value * (r.bbox[2] - r.bbox[0]).toFloat() * 0.04f else 0f
                    translate(dx, 0f) {
                        drawPath(path, fill, style = Fill)
                        drawPath(path, stroke, style = Stroke(width = (if (isHint) 2f else 0.8f) * density * unit, join = StrokeJoin.Round))
                    }
                }
                // 🗺️ In a call: the neighbours clue (dashed), then the namer's hinted place from its outline alone.
                val dash = PathEffect.dashPathEffect(floatArrayOf(4f * density * unit, 3f * density * unit))
                for (id in near) GeoPaths.byId[id]?.let { drawPath(it, blue, style = Stroke(width = 1.6f * density * unit, pathEffect = dash)) }
                for (p in nearPaths) {
                    drawPath(p, blue.copy(alpha = 0.12f), style = Fill)
                    drawPath(p, blue, style = Stroke(width = 1.6f * density * unit, pathEffect = dash))
                }
                if (spotPath != null && spot?.dot != true) {
                    val b = spotPath.getBounds()
                    translate(shake.value * b.width * 0.04f, 0f) {
                        drawPath(spotPath, lerp(card, blue, 0.4f), style = Fill)
                        drawPath(spotPath, blue.copy(alpha = pulse), style = Stroke(width = 2f * density * unit, join = StrokeJoin.Round))
                    }
                    if (focus == null && hypot(b.width, b.height) * s < 48f * density) {
                        val radius = 18f * density * unit
                        drawCircle(blue.copy(alpha = pulse), radius, b.center + Offset(shake.value * radius * 0.3f, 0f), style = Stroke(width = 2f * density * unit))
                    }
                } else if (spot != null) {
                    val radius = (if (spot.dot == true) 18f else 7f) * density * unit
                    val c = Offset(spot.x.toFloat() + shake.value * radius * 0.5f, spot.y.toFloat())
                    if (spot.dot != true) drawCircle(blue, radius, c)
                    drawCircle(blue.copy(alpha = pulse), radius, c, style = Stroke(width = 2f * density * unit))
                    // A stage's dots sit close together: a pulsing ring around the namer's hinted point.
                    if (dotMode) drawCircle(blue.copy(alpha = pulse), 15f * density * unit, c, style = Stroke(width = 2f * density * unit))
                }
                if (focus == null && !dotMode) {
                    // Tiny places get a ring; a small hinted place a pulsing one, so the highlight can be seen.
                    for (r in map.regions) {
                        val isHint = r.id == hintId
                        val bw = (r.bbox[2] - r.bbox[0]).toFloat()
                        val bh = (r.bbox[3] - r.bbox[1]).toFloat()
                        val small = hypot(bw, bh) * s < 48f * density
                        if (other(r.id) || !(r.dot || (isHint && small))) continue
                        val c = if (r.dot) Offset(r.label[0].toFloat(), r.label[1].toFloat()) else Offset((r.bbox[0] + r.bbox[2]).toFloat() / 2, (r.bbox[1] + r.bbox[3]).toFloat() / 2)
                        val color = when {
                            isHint -> blue.copy(alpha = pulse)
                            marks[r.id] == "unaided" -> right
                            marks[r.id] == "hinted" -> close
                            marks[r.id] == "missed" -> wrong
                            else -> line
                        }
                        val radius = (if (r.dot && !isHint) 7f else 18f) * density * unit
                        drawCircle(color, radius, c + Offset(if (isHint) shake.value * radius * 0.3f else 0f, 0f), style = Stroke(width = (if (isHint) 2f else 1.4f) * density * unit))
                    }
                }
                for (c in cities) {
                    if (other(c.id)) {
                        drawCircle(lerp(card, ink, 0.25f), 2f * density * unit, Offset(c.x.toFloat(), c.y.toFloat()))
                        continue
                    }
                    val m = marks[c.id]
                    val isHint = c.id == hintId
                    val r = (if (isHint) 7f else if (dotMode) (if (m != null) 4.5f else 3.6f) else if (m != null) 5.5f else 4.5f) * density * unit
                    val center = Offset(c.x.toFloat() + if (isHint) shake.value * r * 0.8f else 0f, c.y.toFloat())
                    val (fill, stroke) = when {
                        isHint -> blue to blue.copy(alpha = pulse)
                        m == "unaided" -> right to right
                        m == "hinted" -> close to close
                        m == "missed" -> wrong to wrong
                        else -> card to line
                    }
                    drawCircle(fill, r, center)
                    drawCircle(
                        stroke, r, center,
                        style = Stroke(width = 1.4f * density * unit, pathEffect = if (c.bonus && m == null) PathEffect.dashPathEffect(floatArrayOf(2f * density * unit, 2f * density * unit)) else null),
                    )
                    if (isHint && dotMode) drawCircle(blue.copy(alpha = pulse), 15f * density * unit, center, style = Stroke(width = 2f * density * unit))
                }
            }
            // Labels in screen pixels (a readable size at any zoom).
            val style = TextStyle(color = ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            fun label(text: GeoMapLabel, x: Float, y: Float, centred: Boolean, missed: Boolean) {
                val px = (x - view.left) * s
                val py = (y - view.top) * s
                val color = if (missed) wrongInk else ink
                val main = measurer.measure(text.text, style.copy(color = color))
                val sub = text.sub?.let { measurer.measure(it, style.copy(color = color, fontSize = 9.5.sp, fontWeight = FontWeight.Medium)) }
                val total = main.size.height + (sub?.size?.height ?: 0)
                var top = py - total / 2f
                for (layout in listOfNotNull(main, sub)) {
                    val left = if (centred) px - layout.size.width / 2f else px
                    haloText(layout, Offset(left, top), card)
                    drawText(layout, topLeft = Offset(left, top))
                    top += layout.size.height
                }
            }
            if (focus == null && !dotMode) {
                for (r in map.regions) {
                    val l = labels[r.id] ?: continue
                    if (r.dot) label(l, r.label[0].toFloat() + 9f * density / s, r.label[1].toFloat(), false, marks[r.id] == "missed")
                    else label(l, r.label[0].toFloat(), r.label[1].toFloat(), true, marks[r.id] == "missed")
                }
            }
            if (!dotMode) {
                for (c in cities) {
                    val l = labels[c.id] ?: continue
                    label(l, c.x.toFloat() + 8f * density / s, c.y.toFloat(), false, marks[c.id] == "missed")
                }
            } else {
                // A national stage (the web's placeDotLabels): a name that would cover another name or dot goes to the
                // dot's left, else it is left out (the dot keeps its colour; pinch-zoom shows it). The missed first.
                val placed = mutableListOf<Rect>()
                val dotRects = cities.map { c -> val px = (c.x.toFloat() - view.left) * s; val py = (c.y.toFloat() - view.top) * s; c.id to Rect(px - 4 * density, py - 4 * density, px + 4 * density, py + 4 * density) }
                fun free(r: Rect, self: String) = placed.none { it.overlaps(r) } && dotRects.none { (id, d) -> id != self && d.overlaps(r) }
                for (c in cities.filter { labels[it.id] != null }.sortedByDescending { marks[it.id] == "missed" }) {
                    val l = labels[c.id]!!
                    val missed = marks[c.id] == "missed"
                    val main = measurer.measure(l.text, style)
                    val sub = l.sub?.let { measurer.measure(it, style.copy(fontSize = 9.5.sp, fontWeight = FontWeight.Medium)) }
                    val w = maxOf(main.size.width, sub?.size?.width ?: 0).toFloat()
                    val h = (main.size.height + (sub?.size?.height ?: 0)).toFloat()
                    val px = (c.x.toFloat() - view.left) * s
                    val py = (c.y.toFloat() - view.top) * s
                    val right = Rect(px + 7 * density, py - h / 2, px + 7 * density + w, py + h / 2)
                    val left = Rect(px - 7 * density - w, py - h / 2, px - 7 * density, py + h / 2)
                    val at = when {
                        free(right, c.id) -> right
                        free(left, c.id) -> left
                        else -> null
                    } ?: continue
                    placed += at
                    label(l, view.left + at.left / s, c.y.toFloat(), false, missed)
                }
            }
        }
        if (zoomed) {
            Box(
                Modifier.align(Alignment.BottomEnd).padding(6.dp).size(44.dp).clip(CircleShape).background(Lab.colors.card)
                    .bouncyClickable { view = base }.testTag("$testTag-reset"),
                contentAlignment = Alignment.Center,
            ) { Text("⤢", color = Lab.colors.ink, fontSize = 20.sp) }
        }
    }
}

/** A dot on the map: a province's city or a national stage's place. */
private data class MapDot(val id: String, val x: Double, val y: Double, val bonus: Boolean)

/** A soft halo behind a label (the web's paint-order stroke), so names read over any fill. */
internal fun DrawScope.haloText(layout: androidx.compose.ui.text.TextLayoutResult, topLeft: Offset, halo: Color) {
    val d = 1.2f * density
    for ((ox, oy) in listOf(-d to 0f, d to 0f, 0f to -d, 0f to d, -d to -d, d to d, -d to d, d to -d)) {
        drawText(layout, color = halo, topLeft = topLeft + Offset(ox, oy))
    }
}

/** A region's outline as polygon rings (the path data is "M x y l dx dy … z" per ring; see build-china-map.ts). */
private object GeoRings {
    val byId: Map<String, List<List<Offset>>> by lazy { ChinaMapData.map.regions.associate { it.id to parseGeoRings(it.path) } }
}

/** Parses the map's path data (absolute M, relative l pairs, z) into rings. */
fun parseGeoRings(path: String): List<List<Offset>> {
    val rings = mutableListOf<List<Offset>>()
    for (m in Regex("M(-?[\\d.]+) (-?[\\d.]+)l([^z]*)z").findAll(path)) {
        var x = m.groupValues[1].toFloat()
        var y = m.groupValues[2].toFloat()
        val pts = mutableListOf(Offset(x, y))
        val nums = Regex("-?\\d+(?:\\.\\d+)?").findAll(m.groupValues[3]).map { it.value.toFloat() }.toList()
        var i = 0
        while (i + 1 < nums.size) {
            x += nums[i]; y += nums[i + 1]
            pts += Offset(x, y)
            i += 2
        }
        rings += pts
    }
    return rings
}

private fun insideRings(x: Float, y: Float, rings: List<List<Offset>>): Boolean {
    var n = 0
    for (r in rings) {
        var inside = false
        var j = r.size - 1
        for (i in r.indices) {
            val a = r[i]
            val b = r[j]
            if ((a.y > y) != (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
            j = i
        }
        if (inside) n++
    }
    return n % 2 == 1
}

/**
 * The place at map point ([x], [y]): in a city round ([focus] = a province) the nearest city within [slop] map units;
 * on all of China a tiny place's ring (香港, 澳门) within [slop], else the region whose outline holds the point.
 */
fun geoPlaceAt(map: ChinaMap, focus: String?, x: Float, y: Float, slop: Float, dots: List<GeoDot>? = null): String? {
    // A national stage: the nearest dot, else the province under the finger.
    dots?.minByOrNull { hypot(it.x.toFloat() - x, it.y.toFloat() - y) }
        ?.takeIf { hypot(it.x.toFloat() - x, it.y.toFloat() - y) <= slop }?.let { return it.id }
    if (focus != null) {
        val cities = map.regions.firstOrNull { it.id == focus }?.cities.orEmpty()
        return cities.minByOrNull { hypot(it.x.toFloat() - x, it.y.toFloat() - y) }
            ?.takeIf { hypot(it.x.toFloat() - x, it.y.toFloat() - y) <= slop }?.id
    }
    map.regions.filter { it.dot }.minByOrNull { hypot(it.label[0].toFloat() - x, it.label[1].toFloat() - y) }
        ?.takeIf { hypot(it.label[0].toFloat() - x, it.label[1].toFloat() - y) <= slop * 0.6f }?.let { return it.id }
    return map.regions.firstOrNull { r -> insideRings(x, y, GeoRings.byId[r.id].orEmpty()) }?.id
}
