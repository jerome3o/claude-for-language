package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.HuntObject
import dev.jeromeswannack.chineselearning.lab.core.NameItMaker
import dev.jeromeswannack.chineselearning.lab.core.PictureHuntGeometry
import dev.jeromeswannack.chineselearning.lab.data.api.NameItShareDto
import dev.jeromeswannack.chineselearning.lab.data.api.PictureHuntDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.FormScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.teaching.QrCode
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay

/** What the page is showing: the web's NameItMakerPage `body()`. */
enum class NameItStage { LOADING, FAILED, FINDING, HUNT_ERROR, REVIEW, MAKING, LIVE }

data class NameItMakerUi(
    val hunt: PictureHuntDto? = null,
    val image: ImageBitmap? = null,
    /** The game, once asked for ([shareLoaded]); null = none was ever made. */
    val share: NameItShareDto? = null,
    val shareLoaded: Boolean = false,
    /** Object ids the maker took out. */
    val out: Set<String> = emptySet(),
    val busy: Boolean = false,
    val problem: String? = null,
    val online: Boolean = true,
) {
    val objects: List<HuntObject> get() = hunt?.objects.orEmpty()
    val kept: List<HuntObject> get() = objects.filter { it.id !in out }

    val stage: NameItStage get() = when {
        hunt == null || !shareLoaded -> if (problem != null) NameItStage.FAILED else NameItStage.LOADING
        hunt.status == "generating" -> NameItStage.FINDING
        hunt.status == "error" -> NameItStage.HUNT_ERROR
        share?.status == "making" -> NameItStage.MAKING
        share?.status == "ready" && share.url != null -> NameItStage.LIVE
        else -> NameItStage.REVIEW
    }
}

data class NameItMakerActions(
    val onBack: () -> Unit = {},
    val onToggle: (String) -> Unit = {},
    val onPublish: () -> Unit = {},
    val onTurnOff: () -> Unit = {},
    val onReload: () -> Unit = {},
    val onRetryHunt: () -> Unit = {},
    val onCopy: (String) -> Unit = {},
    val onShare: (String) -> Unit = {},
    val onOpen: (String) -> Unit = {},
)

/** `/picture-hunt/:id/game` — check the found things, say yes to "public", pass the link on, turn it off. */
@Composable
fun NameItMakerScreen(ui: NameItMakerUi, actions: NameItMakerActions, startConfirming: Boolean = false) {
    var confirming by remember { mutableStateOf(startConfirming) }
    var turningOff by remember { mutableStateOf(false) }
    val title = "🌍 A game for friends"
    if (ui.stage == NameItStage.REVIEW) {
        val stop = NameItMaker.reviewProblem(ui.kept.size)
        FormScreen(
            title,
            onBack = actions.onBack,
            footerAbove = if (ui.online) null else {
                { InlineNotice("You're offline. Making it public needs a connection.", kind = NoticeKind.Offline) }
            },
            footer = {
                PrimaryPill(
                    if (ui.busy) "Starting…" else stop ?: "Next: share these ${NameItMaker.thingsText(ui.kept.size)}",
                    Modifier.weight(1f).heightIn(min = 56.dp),
                    enabled = stop == null && ui.online && !ui.busy,
                ) { confirming = true }
            },
        ) { Review(ui, actions) }
    } else {
        LabScreen(title, onBack = actions.onBack) {
            if (ui.problem != null && ui.stage != NameItStage.FAILED) item { InlineNotice(ui.problem, kind = NoticeKind.Error) }
            when (ui.stage) {
                NameItStage.LOADING -> item { if (ui.online) LoadingState(text = "Loading…") else InlineNotice("You're offline. Making a game needs a connection.", kind = NoticeKind.Offline) }
                NameItStage.FAILED -> item { InlineNotice(ui.problem ?: "This picture couldn't be loaded.", kind = NoticeKind.Error, actionLabel = "Try again", onAction = actions.onReload) }
                NameItStage.FINDING -> {
                    item { Photo(ui, emptyList()) }
                    item { Working("Finding the things in your picture", ui.hunt?.progress) }
                    item { Muted("This takes a minute or so. You can leave and come back: it's in your picture hunts. Nothing is public yet.") }
                }
                NameItStage.HUNT_ERROR -> item {
                    InlineNotice(ui.hunt?.error?.takeIf { it.isNotBlank() } ?: "The things in this picture couldn't be found.", kind = NoticeKind.Error, actionLabel = "🔄 Try again", onAction = actions.onRetryHunt)
                }
                NameItStage.MAKING -> {
                    item { Photo(ui, ui.kept) }
                    item { Working("Making your game", ui.share?.progress) }
                    item { SecondaryPill("Stop, keep it private", Modifier.fillMaxWidth(), enabled = ui.online && !ui.busy, onClick = actions.onTurnOff) }
                }
                NameItStage.LIVE -> {
                    item { Live(ui.share!!, actions) }
                    item { Photo(ui, emptyList()) }
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("🌍 Public now: anyone with the link can see this photo.", color = Lab.colors.ink, fontSize = 15.sp)
                            SecondaryPill(if (ui.busy) "Turning off…" else "Turn off the link", Modifier.fillMaxWidth(), enabled = ui.online && !ui.busy) { turningOff = true }
                            Muted("Want to change the things in it? Turn the link off, then share it again: that makes a new link.")
                        }
                    }
                }
                NameItStage.REVIEW -> {}
            }
        }
    }
    if (confirming) {
        LabFormSheet(onDismiss = { confirming = false }, footer = { ConfirmPublicButtons(onNo = { confirming = false }, onYes = { confirming = false; actions.onPublish() }) }) { ConfirmPublicContent(ui) }
    }
    if (turningOff) {
        ConfirmDialog(
            title = "Turn off the link?",
            text = NameItMaker.OFF_NOTE,
            confirmLabel = "Turn it off",
            dismissLabel = "Keep it on",
            danger = true,
            onConfirm = actions.onTurnOff,
            onDismiss = { turningOff = false },
        )
    }
}

@Composable
private fun Muted(text: String) = Text(text, color = Lab.colors.muted, fontSize = 14.sp, lineHeight = 20.sp)

@Composable
private fun Review(ui: NameItMakerUi, actions: NameItMakerActions) {
    ui.problem?.let { InlineNotice(it, kind = NoticeKind.Error) }
    ui.share?.takeIf { it.status == "error" }?.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
    if (ui.share?.status == "off") InlineNotice("🔒 The link is off. This picture is private again.", kind = NoticeKind.Info)
    Text("These are the things your friends will try to name. Is anything wrong? Tap it to take it out.", color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 22.sp)
    Photo(ui, ui.objects, onTap = actions.onToggle)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = if (maxWidth > 560.dp) 3 else 2
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (row in ui.objects.chunked(columns)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (o in row) Thing(o, gone = o.id in ui.out, Modifier.weight(1f)) { actions.onToggle(o.id) }
                    repeat(columns - row.size) { Box(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun Thing(o: HuntObject, gone: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Row(
        modifier.heightIn(min = 60.dp).clip(RoundedCornerShape(16.dp)).background(if (gone) Lab.colors.faint else Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp))
            .bouncyClickable { onClick() }.semantics { stateDescription = if (gone) "taken out" else "in the game" }.padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).alpha(if (gone) 0.5f else 1f)) {
            Text(o.english, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, textDecoration = if (gone) TextDecoration.LineThrough else null)
            Text("${o.hanzi} · ${o.pinyin}", color = Lab.colors.muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(if (gone) "Put back" else "✕", color = if (gone) Lab.colors.accent else Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** The picture with the things on it; a tap finds the smallest thing under the finger (the cup, not the table). */
@Composable
private fun Photo(ui: NameItMakerUi, objects: List<HuntObject>, onTap: ((String) -> Unit)? = null) {
    val w = ui.hunt?.image_width ?: 0
    val h = ui.hunt?.image_height ?: 0
    val aspect = if (w > 0 && h > 0) w.toFloat() / h else ui.image?.let { it.width.toFloat() / it.height } ?: (4f / 3f)
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        BoxWithConstraints(
            Modifier.widthIn(max = 420.dp * aspect).fillMaxWidth().aspectRatio(aspect).clip(RoundedCornerShape(18.dp)).background(Lab.colors.faint)
                .then(if (onTap == null) Modifier else Modifier.pointerInput(objects) {
                    detectTapGestures { p -> PictureHuntGeometry.objectAt(objects, p.x.toDouble() / size.width, p.y.toDouble() / size.height)?.let { onTap(it.id) } }
                }),
        ) {
            ui.image?.let { Image(it, "Your picture", Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds) }
            Canvas(Modifier.fillMaxSize()) {
                for (o in objects) {
                    val gone = o.id in ui.out
                    val style = if (gone) ShapeStyle(Color(0xFF9CA3AF), Color(0x8C111827), 2f, PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx()))) else ShapeStyle(Color(0xFF16A34A), Color(0x2922C55E), 2.5f, null)
                    for (r in o.regions) drawRegion(r, style, 1f)
                }
            }
            if (onTap != null) {
                for (o in objects) {
                    if (o.id in ui.out) continue
                    val b = o.regions.firstOrNull()?.box ?: continue
                    Text(
                        o.english,
                        Modifier.layout { m, c ->
                            val p = m.measure(c.copy(minWidth = 0, minHeight = 0))
                            val x = ((b.x + b.w / 2) * constraints.maxWidth).toInt().coerceIn(p.width / 2, maxOf(p.width / 2, constraints.maxWidth - p.width / 2))
                            layout(0, 0) { p.place(x - p.width / 2, ((b.y + b.h / 2) * constraints.maxHeight).toInt() - p.height / 2) }
                        }.clip(RoundedCornerShape(6.dp)).background(Color.White.copy(alpha = 0.94f)).padding(horizontal = 6.dp, vertical = 1.dp),
                        color = Color(0xFF111827),
                        fontSize = 12.sp,
                        lineHeight = 15.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun Working(title: String, detail: String?) {
    Row(
        Modifier.fillMaxWidth().animateContentSize().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(18.dp)).padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        CircularProgressIndicator(Modifier.size(26.dp), color = Lab.colors.accent, strokeWidth = 3.dp)
        Column {
            Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            if (!detail.isNullOrBlank()) Text(detail, color = Lab.colors.muted, fontSize = 14.sp)
        }
    }
}

/** The question before anything is public (NAME_IT_CONFIRM), over the photo itself. */
@Composable
fun ColumnScope.ConfirmPublicContent(ui: NameItMakerUi) {
    Text("🌍 ${NameItMaker.CONFIRM_TITLE}", color = Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
    ui.image?.let {
        Image(it, "The photo that will be public", Modifier.align(Alignment.CenterHorizontally).heightIn(max = 230.dp).aspectRatio(it.width.toFloat() / it.height, matchHeightConstraintsFirst = true).clip(RoundedCornerShape(16.dp)))
    }
    NameItMaker.CONFIRM_POINTS.forEachIndexed { i, p ->
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("•", color = Lab.colors.accent, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
            Text(p, color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = if (i == 0) FontWeight.Bold else FontWeight.Normal)
        }
    }
}

@Composable
fun RowScope.ConfirmPublicButtons(onNo: () -> Unit, onYes: () -> Unit) {
    SecondaryPill("Not now", onClick = onNo)
    PrimaryPill(NameItMaker.CONFIRM_YES, Modifier.weight(1f), onClick = onYes)
}

@Composable
private fun Live(share: NameItShareDto, actions: NameItMakerActions) {
    val url = share.url ?: return
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) { if (copied) { delay(2500); copied = false } }
    val ink = Color(0xFF2A2140)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Brush.linearGradient(listOf(Color(0xFFFFE3A3), Color(0xFFFFC9AD)))).padding(18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("🎉 Your game is ready", color = ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text(NameItMaker.liveText(share.object_count, share.left_out), color = ink, fontSize = 15.sp, textAlign = TextAlign.Center)
        QrCode(url, Modifier.semantics { contentDescription = "QR code for the game's link" }, sizeDp = 190.dp)
        Text(url.removePrefix("https://"), color = ink.copy(alpha = 0.8f), fontSize = 13.sp, textAlign = TextAlign.Center)
        PrimaryPill(if (copied) "✓ Copied" else "📋 Copy link", Modifier.fillMaxWidth()) { actions.onCopy(url); copied = true }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill("📤 Share", Modifier.weight(1f), color = ink) { actions.onShare(url) }
            PrimaryPill("↗ Play it", Modifier.weight(1f), color = ink) { actions.onOpen(url) }
        }
    }
}
