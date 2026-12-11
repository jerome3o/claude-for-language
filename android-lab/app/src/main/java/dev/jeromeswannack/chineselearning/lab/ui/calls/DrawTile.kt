package dev.jeromeswannack.chineselearning.lab.ui.calls

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.Draw
import dev.jeromeswannack.chineselearning.lab.core.calls.DrawScene
import dev.jeromeswannack.chineselearning.lab.core.calls.DrawStroke
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/*
 * ✏️ Draw what I say (我说你画) — web components/calls/activities/DrawView.tsx; docs/VIDEO_CALLS.md "In-call activities →
 * Draw what I say". The describer (a) sees the scene (emoji + coloured shapes on a 3 × 3 grid, drawn on a Canvas) and a
 * 💡 word list (EN / 中文); the drawer (b) draws with a finger on a Canvas (8 colours, ↶ undo, 🗑 clear) — each stroke is
 * simplified (`Draw.simplify`, ≤ 64 points) before it is sent. Done (either) shows both side by side; the describer
 * ticks what came out right. Never crashes the call: bounded lookups, actions through the controller.
 */

private val GOOD = Color(0xFF22C55E)

@Composable
internal fun DrawBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val scenes = spec.scenes.orEmpty()
    val scene = scenes.getOrNull(s.round)
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    fun act(a: ActivityAction) {
        actions.feel(ActivityFeel.TICK)
        actions.act(a)
    }
    // Analytics: once a picture's score is final (it moved on), from the describer's device.
    var prev by remember { mutableStateOf<Triple<String, Int, String>?>(null) }
    LaunchedEffect(s.sessionId, s.round, s.phase) {
        val p = prev
        prev = Triple(s.sessionId, s.round, s.phase)
        if (p == null || p.first != s.sessionId || p.third != ActivityPhases.REVEAL || (p.second == s.round && s.phase == ActivityPhases.REVEAL)) return@LaunchedEffect
        if (s.roles.a != me) return@LaunchedEffect
        val r = s.results.firstOrNull { it.round == p.second } ?: return@LaunchedEffect
        Analytics.track("call.draw_end", mapOf("round" to p.second, "right" to (r.itemsRight ?: 0), "total" to (r.itemsTotal ?: 0), "role" to if (solo) "solo" else "describer"))
    }
    if (scene == null) {
        Text("No picture here.", color = Lab.colors.muted)
        return
    }
    Column(Modifier.fillMaxWidth().testTag("draw-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "✏️ Picture ${s.round + 1} of ${scenes.size}${if (solo || role == "a" || reveal) ": ${scene.title.english} · ${scene.title.hanzi}" else ""}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        if (reveal) {
            DrawResult(s, scene, wide, ::can, ::act)
            return@Column
        }
        if (solo) {
            val describer: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🗣 Describer"); DescriberPanel(s, scene) } }
            val drawer: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("✏️ Drawer"); DrawerPanel(s, ::can, ::act) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                describer(Modifier.weight(1f))
                drawer(Modifier.weight(1f))
            } else {
                describer(Modifier.fillMaxWidth())
                drawer(Modifier.fillMaxWidth())
            }
        } else if (role == "a") {
            DescriberPanel(s, scene)
            val n = s.data.strokes.orEmpty().size
            Text("✏️ ${firstName(s.names[s.roles.b] ?: "Your partner")} is drawing — $n stroke${if (n == 1) "" else "s"} so far", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("draw-status"))
            if (can(ActivityAction.Reveal)) SecondaryPill("✓ Done — compare", Modifier.testTag("draw-done")) { act(ActivityAction.Reveal) }
        } else DrawerPanel(s, ::can, ::act)
    }
}

// ------------------------------------------------------------------ drawing the scene and the strokes

private fun groundColours(g: String): Triple<Color, Color, Float> = when (g) {
    "grass" -> Triple(Color(0xFFE0F2FE), Color(0xFFBBF7D0), 0.62f)
    "table" -> Triple(Color(0xFFFEF3C7), Color(0xFFE7C9A0), 0.2f)
    "wall" -> Triple(Color(0xFFF3F4F6), Color(0xFFD6D3D1), 0.9f)
    else -> Triple(Color.White, Color.White, 1f)
}

private fun DrawScope.drawScene(scene: DrawScene) {
    val k = size.width / Draw.W
    val (sky, floor, at) = groundColours(scene.ground)
    drawRect(sky)
    if (at < 1f) drawRect(floor, topLeft = Offset(0f, size.height * at), size = androidx.compose.ui.geometry.Size(size.width, size.height * (1 - at)))
    for (t in scene.things) {
        val colour = Color(Draw.colour(t.colour)?.hex ?: 0xFF111827)
        for (spot in Draw.thingSpots(t)) {
            val cx = spot.x * k
            val cy = spot.y * k
            val sz = spot.size * k
            val emoji = t.emoji
            if (!emoji.isNullOrEmpty()) {
                drawIntoCanvas { c ->
                    val paint = Paint().apply { textSize = sz * 0.85f; textAlign = Paint.Align.CENTER; isAntiAlias = true }
                    val fm = paint.fontMetrics
                    c.nativeCanvas.drawText(emoji, cx, cy - (fm.ascent + fm.descent) / 2, paint)
                }
            } else when (t.shape) {
                "circle" -> drawCircle(colour, sz / 2, Offset(cx, cy))
                "heart" -> {
                    val h = sz / 2
                    val path = Path().apply {
                        moveTo(cx, cy + h * 0.85f)
                        cubicTo(cx - h * 1.3f, cy - h * 0.1f, cx - h * 0.6f, cy - h * 1.1f, cx, cy - h * 0.35f)
                        cubicTo(cx + h * 0.6f, cy - h * 1.1f, cx + h * 1.3f, cy - h * 0.1f, cx, cy + h * 0.85f)
                        close()
                    }
                    drawPath(path, colour)
                }
                else -> {
                    val pts = Draw.shapePoints(t.shape ?: "square", cx.toDouble(), cy.toDouble(), sz.toDouble())
                    if (pts.isNotEmpty()) drawPath(Path().apply { moveTo(pts[0].first.toFloat(), pts[0].second.toFloat()); pts.drop(1).forEach { lineTo(it.first.toFloat(), it.second.toFloat()) }; close() }, colour)
                }
            }
        }
    }
}

private fun DrawScope.drawStrokes(strokes: List<DrawStroke>, live: List<Float>? = null, liveColour: Int = 0) {
    val k = size.width / Draw.W
    val all = strokes.map { it.c to it.p.map(Int::toFloat) } + listOfNotNull(live?.let { liveColour to it })
    for ((c, p) in all) {
        if (p.size < 2) continue
        val colour = Color(Draw.COLOURS.getOrNull(c)?.hex ?: 0xFF111827)
        if (p.size < 4) {
            drawCircle(colour, 4.5f * k, Offset(p[0] * k, p[1] * k))
            continue
        }
        val path = Path().apply {
            moveTo(p[0] * k, p[1] * k)
            var i = 2
            while (i + 1 < p.size) { lineTo(p[i] * k, p[i + 1] * k); i += 2 }
        }
        drawPath(path, colour, style = Stroke(width = 9f * k, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

@Composable
private fun SceneCanvas(scene: DrawScene, tag: String) {
    Canvas(Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(14.dp)).border(1.dp, Color(0xFFE5E7EB), RoundedCornerShape(14.dp)).testTag(tag)) { drawScene(scene) }
}

@Composable
private fun StrokesCanvas(strokes: List<DrawStroke>, tag: String) {
    Canvas(Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(14.dp)).background(Color.White).border(1.dp, Color(0xFFE5E7EB), RoundedCornerShape(14.dp)).testTag(tag)) { drawStrokes(strokes) }
}

// ------------------------------------------------------------------ the describer

@Composable
private fun DescriberPanel(s: ActivitySession, scene: DrawScene) {
    var lang by rememberCardLanguage("a")
    Column(Modifier.fillMaxWidth().testTag("draw-describer"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SceneCanvas(scene, "draw-scene")
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Describe it in Chinese: what, how many, where, which colour", color = MK_INK, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                CardLangToggle(lang, "draw-lang") { lang = it }
            }
            scene.things.forEach { t ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(t.emoji ?: "◆", fontSize = 18.sp, color = Color(Draw.colour(t.colour)?.hex ?: 0xFF111827))
                    if (lang == CardLanguage.EN) Text(t.word.english, color = Lab.colors.ink, fontSize = 15.sp) else Text("${t.word.hanzi}  ${t.word.pinyin}", color = Lab.colors.ink, fontSize = 15.sp)
                    if (t.count > 1) Text("×${t.count}", color = Lab.colors.muted, fontSize = 13.sp)
                }
            }
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MK_PAPER).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp)).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text("💬 You can say", color = MK_INK, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            s.spec.describerPhrases.orEmpty().forEach { if (lang == CardLanguage.EN) Text(it.english, color = Lab.colors.ink, fontSize = 14.sp) else ZhLine(it, en = true, size = 15) }
        }
    }
}

// ------------------------------------------------------------------ the drawer

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DrawerPanel(s: ActivitySession, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    val strokes = s.data.strokes.orEmpty()
    var colour by remember { mutableIntStateOf(0) }
    val live = remember { mutableStateListOf<Float>() }
    val canDraw = can(ActivityAction.DrawStrokeAct(colour.toDouble(), listOf(1.0, 1.0)))
    val currentCan by rememberUpdatedState(canDraw)
    val currentColour by rememberUpdatedState(colour)
    val currentAct by rememberUpdatedState(act)
    val currentCanFn by rememberUpdatedState(can)
    Column(Modifier.fillMaxWidth().testTag("draw-drawer"), verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("Listen and draw what you hear. You can ask: 在哪儿？几个？什么颜色？", color = Lab.colors.ink, fontSize = 15.sp, textAlign = TextAlign.Center)
        Canvas(
            Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(14.dp)).background(Color.White)
                .border(2.dp, Color(0xFFC7D2FE), RoundedCornerShape(14.dp))
                .pointerInput(Unit) {
                    fun at(o: Offset): Pair<Float, Float> = (o.x / size.width * Draw.W).coerceIn(0f, Draw.W.toFloat()) to (o.y / size.height * Draw.H).coerceIn(0f, Draw.H.toFloat())
                    fun finish() {
                        val pts = live.map { it.toDouble() }
                        live.clear()
                        if (pts.size < 2) return
                        val a = ActivityAction.DrawStrokeAct(currentColour.toDouble(), Draw.simplify(pts).map { it.toDouble() })
                        if (currentCanFn(a)) currentAct(a)
                    }
                    detectDragGestures(
                        onDragStart = { o -> if (currentCan) { live.clear(); val (x, y) = at(o); live += x; live += y } },
                        onDrag = { change, _ -> if (live.isNotEmpty()) { val (x, y) = at(change.position); live += x; live += y } },
                        onDragEnd = { finish() },
                        onDragCancel = { finish() },
                    )
                }
                .pointerInput(Unit) {
                    detectTapGestures { o ->
                        if (!currentCan) return@detectTapGestures
                        val x = (o.x / size.width * Draw.W).coerceIn(0f, Draw.W.toFloat()).toDouble()
                        val y = (o.y / size.height * Draw.H).coerceIn(0f, Draw.H.toFloat()).toDouble()
                        val a = ActivityAction.DrawStrokeAct(currentColour.toDouble(), Draw.simplify(listOf(x, y)).map { it.toDouble() })
                        if (currentCanFn(a)) currentAct(a)
                    }
                }
                .testTag("draw-canvas"),
        ) { drawStrokes(strokes, live.toList(), colour) }
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Draw.COLOURS.forEachIndexed { i, c ->
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(Color(c.hex)).border(if (colour == i) 3.dp else 1.dp, if (colour == i) Color(0xFF111827) else Color(0xFFD1D5DB), CircleShape)
                        .bouncyClickable { colour = i }.testTag("draw-colour-${c.id}"),
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            SecondaryPill("↶ Undo", Modifier.testTag("draw-undo"), enabled = can(ActivityAction.DrawUndo)) { act(ActivityAction.DrawUndo) }
            SecondaryPill("🗑 Clear", Modifier.testTag("draw-clear"), enabled = can(ActivityAction.DrawClear)) { act(ActivityAction.DrawClear) }
            if (can(ActivityAction.Reveal)) PrimaryPill("✓ Done", Modifier.heightIn(min = 48.dp).testTag("draw-done-drawer")) { act(ActivityAction.Reveal) }
        }
    }
}

// ------------------------------------------------------------------ the reveal

@Composable
private fun DrawResult(s: ActivitySession, scene: DrawScene, wide: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    val list = remember(scene) { Draw.checklist(scene) }
    val ticks = s.data.ticks.orEmpty()
    val r = s.results.firstOrNull { it.round == s.round }
    val last = s.round + 1 >= s.spec.scenes.orEmpty().size
    Column(Modifier.fillMaxWidth().testTag("draw-result"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val pic: @Composable (Modifier) -> Unit = { m -> Column(m, horizontalAlignment = Alignment.CenterHorizontally) { SceneCanvas(scene, "draw-result-scene"); Text("The picture", color = Lab.colors.muted, fontSize = 12.sp) } }
        val drawing: @Composable (Modifier) -> Unit = { m -> Column(m, horizontalAlignment = Alignment.CenterHorizontally) { StrokesCanvas(s.data.strokes.orEmpty(), "draw-result-drawing"); Text("The drawing", color = Lab.colors.muted, fontSize = 12.sp) } }
        if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) { pic(Modifier.weight(1f)); drawing(Modifier.weight(1f)) }
        else { pic(Modifier.fillMaxWidth()); drawing(Modifier.fillMaxWidth()) }
        Text("${r?.itemsRight ?: 0} / ${r?.itemsTotal ?: list.size} right", color = Color(0xFF14532D), fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.CenterHorizontally).testTag("draw-score"))
        list.forEach { c ->
            val on = c.id in ticks
            val t = scene.things.firstOrNull { it.id == c.thing }
            val a = ActivityAction.DrawTick(c.id, !on)
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(if (on) Color(0xFFF0FDF4) else Color.White)
                    .border(1.dp, if (on) GOOD else Color(0xFFE5E7EB), RoundedCornerShape(12.dp)).bouncyClickable(can(a)) { act(a) }.padding(8.dp).testTag("draw-tick-${c.id}"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(Modifier.size(26.dp).clip(RoundedCornerShape(6.dp)).background(if (on) GOOD else Color.Transparent).border(2.dp, if (on) GOOD else Color(0xFF9CA3AF), RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
                    if (on) Text("✓", color = Color.White, fontWeight = FontWeight.Bold)
                }
                Text(t?.emoji ?: "◆", fontSize = 18.sp)
                Text(
                    if (c.kind == "what") "${c.label.hanzi} ${c.label.pinyin} · ${c.label.english}" else "${t?.word?.hanzi.orEmpty()} — ${c.label.hanzi} ${c.label.pinyin} · ${c.label.english}",
                    color = Lab.colors.ink, fontSize = 15.sp, modifier = Modifier.weight(1f),
                )
            }
        }
        Text("How to say it", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        scene.things.forEach { ZhLine(it.say, en = true, size = 16) }
        if (can(ActivityAction.Next)) PrimaryPill(if (last) "Finish ▸" else "Next picture ▸", Modifier.heightIn(min = 52.dp).align(Alignment.CenterHorizontally).testTag("activity-next")) { act(ActivityAction.Next) }
    }
}
