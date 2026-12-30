package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.Row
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
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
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
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.teaching.QrCode
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay

/** What the page is showing: the web's NameItMakerPage `body()`. MAKING, ERROR and LIVE all have the link. */
enum class NameItStage { LOADING, FAILED, OFFER, MAKING, ERROR, LIVE }

data class NameItMakerUi(
    val hunt: PictureHuntDto? = null,
    val image: ImageBitmap? = null,
    /** The game, once asked for ([shareLoaded]); null = none was ever made. */
    val share: NameItShareDto? = null,
    val shareLoaded: Boolean = false,
    /** "Something wrong? Take it out" is open on the live game; [out] = the object ids taken out. */
    val editing: Boolean = false,
    val out: Set<String> = emptySet(),
    val busy: Boolean = false,
    val problem: String? = null,
    val online: Boolean = true,
) {
    /** The picture's things that can be in the game (those with names). */
    val nameable: List<HuntObject> get() = hunt?.objects.orEmpty().filter { it.id !in share?.unnamed_ids.orEmpty() }
    val kept: List<HuntObject> get() = nameable.filter { it.id !in out }
    /** Something is being made: worth asking again. */
    val moving: Boolean get() = hunt?.status == "generating" || share?.status == "making"

    val stage: NameItStage get() = when {
        hunt == null || !shareLoaded -> if (problem != null) NameItStage.FAILED else NameItStage.LOADING
        share?.url == null || share.status == "off" -> NameItStage.OFFER
        share.status == "making" -> NameItStage.MAKING
        share.status == "ready" -> NameItStage.LIVE
        else -> NameItStage.ERROR
    }
}

data class NameItMakerActions(
    val onBack: () -> Unit = {},
    /** "Get the link", and "Try again" (the same link). */
    val onGetLink: () -> Unit = {},
    val onEdit: (Boolean) -> Unit = {},
    val onToggle: (String) -> Unit = {},
    val onSave: () -> Unit = {},
    val onTurnOff: () -> Unit = {},
    val onReload: () -> Unit = {},
    val onCopy: (String) -> Unit = {},
    val onShare: (String) -> Unit = {},
    val onOpen: (String) -> Unit = {},
)

/** `/picture-hunt/:id/game` — the link from the first moment, how it is coming along, a wrong thing taken out, the link turned off. */
@Composable
fun NameItMakerScreen(ui: NameItMakerUi, actions: NameItMakerActions) {
    var turningOff by remember { mutableStateOf(false) }
    val title = "🌍 A game for friends"
    if (ui.stage == NameItStage.LIVE && ui.editing) {
        BackHandler { actions.onEdit(false) }
        val stop = NameItMaker.reviewProblem(ui.kept.size)
        val same = ui.kept.map { it.id }.toSet() == ui.share?.kept_ids.orEmpty().toSet()
        FormScreen(
            title,
            onBack = { actions.onEdit(false) },
            footerAbove = if (ui.online) null else {
                { InlineNotice("You're offline. Saving needs a connection.", kind = NoticeKind.Offline) }
            },
            footer = {
                SecondaryPill("Cancel", enabled = !ui.busy) { actions.onEdit(false) }
                PrimaryPill(
                    if (ui.busy) "Saving…" else stop ?: if (same) "Nothing changed" else "Save: ${NameItMaker.thingsText(ui.kept.size)}",
                    Modifier.weight(1f).heightIn(min = 56.dp),
                    enabled = stop == null && !same && ui.online && !ui.busy,
                    onClick = actions.onSave,
                )
            },
        ) { TakeOut(ui, actions) }
    } else {
        LabScreen(title, onBack = actions.onBack) {
            if (ui.problem != null && ui.stage != NameItStage.FAILED) item { InlineNotice(ui.problem, kind = NoticeKind.Error) }
            when (ui.stage) {
                NameItStage.LOADING -> item { if (ui.online) LoadingState(text = "Loading…") else InlineNotice("You're offline. This page needs a connection.", kind = NoticeKind.Offline) }
                NameItStage.FAILED -> item { InlineNotice(ui.problem ?: "This picture couldn't be loaded.", kind = NoticeKind.Error, actionLabel = "Try again", onAction = actions.onReload) }
                NameItStage.OFFER -> {
                    if (ui.share?.status == "off") item { InlineNotice("🔒 The link is off. This picture is private again.", kind = NoticeKind.Info) }
                    item { Photo(ui, emptyList()) }
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(NameItMaker.publicLine(ui.source), Modifier.fillMaxWidth(), color = Lab.colors.ink, fontSize = 17.sp, textAlign = TextAlign.Center)
                            PrimaryPill(
                                if (ui.busy) "Making your link…" else if (ui.share == null) "🌍 Get the link" else "🌍 Get a new link",
                                Modifier.fillMaxWidth().heightIn(min = 58.dp),
                                enabled = ui.online && !ui.busy,
                                onClick = actions.onGetLink,
                            )
                            if (!ui.online) InlineNotice("You're offline. Getting a link needs a connection.", kind = NoticeKind.Offline)
                        }
                    }
                }
                NameItStage.MAKING, NameItStage.ERROR, NameItStage.LIVE -> {
                    if (ui.stage == NameItStage.ERROR) item {
                        InlineNotice(
                            "${ui.share?.error?.takeIf { it.isNotBlank() } ?: "The game couldn't be made."} ${NameItMaker.SAME_LINK}",
                            kind = NoticeKind.Error,
                            actionLabel = if (ui.busy) "Starting…" else "🔄 Try again",
                            onAction = { if (!ui.busy && ui.online) actions.onGetLink() },
                        )
                    }
                    item { LinkCard(ui, actions) }
                    if (ui.stage == NameItStage.MAKING) item { Making(if (ui.hunt?.status == "generating") ui.hunt.progress else ui.share?.progress) }
                    item { Photo(ui, if (ui.stage == NameItStage.LIVE) ui.nameable.filter { it.id in ui.share?.kept_ids.orEmpty() } else emptyList()) }
                    if (ui.stage == NameItStage.LIVE && ui.nameable.isNotEmpty()) item {
                        SecondaryPill("✏️ Something wrong? Take it out", Modifier.fillMaxWidth(), enabled = !ui.busy) { actions.onEdit(true) }
                    }
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("🌍 ${NameItMaker.publicLine(ui.source)}", color = Lab.colors.ink, fontSize = 15.sp)
                            SecondaryPill("Turn off the link", Modifier.fillMaxWidth(), enabled = ui.online && !ui.busy) { turningOff = true }
                            Muted("You can leave this page: the game is in your picture hunts.")
                        }
                    }
                }
            }
        }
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

private val NameItMakerUi.source: String get() = hunt?.source ?: "upload"

@Composable
private fun Muted(text: String) = Text(text, color = Lab.colors.muted, fontSize = 14.sp, lineHeight = 20.sp)

@Composable
private fun TakeOut(ui: NameItMakerUi, actions: NameItMakerActions) {
    ui.problem?.let { InlineNotice(it, kind = NoticeKind.Error) }
    Text("Tap what's wrong to take it out. The link stays the same.", color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 22.sp)
    Photo(ui, ui.nameable, onTap = actions.onToggle)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = if (maxWidth > 560.dp) 3 else 2
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (row in ui.nameable.chunked(columns)) {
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
                for (o in PictureHuntGeometry.backToFront(objects)) {
                    val gone = o.id in ui.out
                    val style = if (gone) ShapeStyle(Color(0xFF9CA3AF), Color(0x8C111827), 2f, PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx()))) else ShapeStyle(Color(0xFF16A34A), Color(0x2922C55E), 2.5f, null)
                    for (r in o.regions) drawRegion(r, style, 1f)
                }
            }
            if (onTap != null) {
                HuntLabels(
                    objects.filter { it.id !in ui.out && it.regions.isNotEmpty() }.map { HuntLabel(it.id, it.regions, it.english, Color.White.copy(alpha = 0.94f), Color(0xFF111827)) },
                    Size(constraints.maxWidth.toFloat(), constraints.maxHeight.toFloat()),
                )
            }
        }
    }
}

@Composable
private fun Making(progress: String?) {
    Row(
        Modifier.fillMaxWidth().animateContentSize().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(18.dp)).padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        CircularProgressIndicator(Modifier.size(26.dp), color = Lab.colors.accent, strokeWidth = 3.dp)
        Column {
            Text(NameItMaker.MAKING, color = Lab.colors.ink, fontSize = 15.sp, lineHeight = 21.sp)
            Text(progress?.takeIf { it.isNotBlank() } ?: "starting", color = Lab.colors.muted, fontSize = 14.sp)
        }
    }
}

/** The link and everything to pass it on with; the QR code big enough to hold the phone out with. */
@Composable
private fun LinkCard(ui: NameItMakerUi, actions: NameItMakerActions) {
    val share = ui.share ?: return
    val url = share.url ?: return
    val live = ui.stage == NameItStage.LIVE
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) { if (copied) { delay(2500); copied = false } }
    val ink = Color(0xFF2A2140)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Brush.linearGradient(listOf(Color(0xFFFFE3A3), Color(0xFFFFC9AD)))).padding(18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(if (live) "🎉 Your game is ready" else if (ui.stage == NameItStage.MAKING) "🔗 Here's your link" else "🔗 Your link", color = ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        if (live) Text(NameItMaker.liveText(share.object_count, share.left_out), color = ink, fontSize = 15.sp, textAlign = TextAlign.Center)
        PrimaryPill("📤 Share", Modifier.fillMaxWidth()) { actions.onShare(url) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill(if (copied) "✓ Copied" else "📋 Copy link", Modifier.weight(1f), color = ink, horizontalPadding = 8.dp) { actions.onCopy(url); copied = true }
            PrimaryPill(if (live) "↗ Play it" else "↗ Open", Modifier.weight(1f), color = ink, horizontalPadding = 8.dp) { actions.onOpen(url) }
        }
        QrCode(url, Modifier.semantics { contentDescription = "QR code for the game's link" }, sizeDp = 170.dp)
        Text(url.removePrefix("https://"), color = ink.copy(alpha = 0.8f), fontSize = 13.sp, textAlign = TextAlign.Center)
    }
}
