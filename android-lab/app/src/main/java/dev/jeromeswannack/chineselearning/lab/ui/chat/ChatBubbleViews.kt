package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Reply
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Videocam
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ChatBubbles
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatMediaSizing
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatWaveforms
import dev.jeromeswannack.chineselearning.lab.data.chat.LinkPreviewDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.launch

/*
 * Chat round 2 (docs/CHAT.md "Round 2"): a normal chat app. Bubbles carry no buttons — every tool
 * is in the long-press menu (ChatMenuSheet.kt). Signal-like colours and groups (ChatBubbles,
 * parity-tested; the colours and shapes are ChatLook.kt's), time + ticks inside the last bubble of a group, reactions overlapping the
 * bubble, the reply quote inside it, link previews, swipe right to reply.
 */

/** What sits in the bubble's bottom-right corner: 📌 · edited · 9:41 · ✓✓. */
data class BubbleMeta(
    val time: String,
    val tick: ChatBubbles.Tick = ChatBubbles.Tick.NONE,
    val edited: Boolean = false,
    val pinned: Boolean = false,
    /** The ✎ "could be better" mark's accessible label ([SayBetter.label]); null = no mark. */
    val sayBetter: String? = null,
    /** false = only the ✎ (a bubble that isn't the last of its group, time not tapped open). */
    val showTime: Boolean = true,
)

private val META_STYLE = TextStyle(fontSize = 11.sp, lineHeight = 13.sp)

/** The ✎ mark's colour: a soft amber, calm on the blue bubble (not red, not alarming). */
val SayBetterAmber = Color(0xFFFFD58A)

/** Annotation tag carrying the ✎ mark's label, read back by [MetaLabel] for TalkBack. */
private const val SAY_BETTER_TAG = "say_better"

fun metaText(meta: BubbleMeta, base: Color, read: Color): AnnotatedString = buildAnnotatedString {
    meta.sayBetter?.let { label ->
        pushStringAnnotation(SAY_BETTER_TAG, label)
        withStyle(SpanStyle(color = SayBetterAmber, fontWeight = FontWeight.Bold)) { append(if (meta.showTime) "✎  " else "✎") }
        pop()
    }
    if (!meta.showTime) return@buildAnnotatedString
    withStyle(SpanStyle(color = base)) {
        if (meta.pinned) append("📌 ")
        if (meta.edited) append("edited  ")
        append(meta.time)
    }
    when (meta.tick) {
        ChatBubbles.Tick.NONE -> {}
        ChatBubbles.Tick.PENDING -> withStyle(SpanStyle(color = base)) { append(" 🕓") }
        ChatBubbles.Tick.SENT -> withStyle(SpanStyle(color = base)) { append(" ✓") }
        ChatBubbles.Tick.READ -> withStyle(SpanStyle(color = read, fontWeight = FontWeight.Bold)) { append(" ✓✓") }
        ChatBubbles.Tick.FAILED -> withStyle(SpanStyle(color = Palette.Again, fontWeight = FontWeight.Bold)) { append(" !") }
    }
}

/** One text measurer for the whole thread (each keeps its own cache): the times in the corners are few and short. */
internal val LocalMetaMeasurer = androidx.compose.runtime.staticCompositionLocalOf<androidx.compose.ui.text.TextMeasurer?> { null }

/** The room the meta needs at the end of the last line. */
@Composable
internal fun rememberMetaWidth(text: AnnotatedString?): Dp {
    if (text == null) return 0.dp
    val measurer = LocalMetaMeasurer.current ?: rememberTextMeasurer()
    val density = LocalDensity.current
    return remember(text, density) { with(density) { measurer.measure(text, META_STYLE, maxLines = 1).size.width.toDp() } + 8.dp }
}

@Composable
private fun MetaLabel(text: AnnotatedString, modifier: Modifier = Modifier) {
    // With the ✎ mark, TalkBack reads its label first ("Could be better — hold to see"), then the time.
    val label = text.getStringAnnotations(SAY_BETTER_TAG, 0, text.length).firstOrNull()?.item
    val rest = if (label == null) "" else text.text.replace("✎", "").trim()
    Text(
        text, style = META_STYLE, maxLines = 1,
        modifier = modifier.testTag("chat-meta").then(
            if (label == null) Modifier else Modifier.semantics { contentDescription = if (rest.isEmpty()) label else "$label · $rest" },
        ),
    )
}

/** A long press after 450 ms (docs/CHAT.md), not the platform's default. */
@Composable
internal fun ChatLongPress(content: @Composable () -> Unit) {
    val base = LocalViewConfiguration.current
    val vc = remember(base) { object : ViewConfiguration by base { override val longPressTimeoutMillis: Long = LONG_PRESS_MS } }
    CompositionLocalProvider(LocalViewConfiguration provides vc) { content() }
}

const val LONG_PRESS_MS = 450L
val SWIPE_MAX = 72.dp
val SWIPE_THRESHOLD = 56.dp

/**
 * Swipe right on a bubble → reply: it follows the finger up to 72 dp (heavier past the threshold), a ↩ grows in
 * behind it, a haptic tick at 56 dp; let go past it and [onReply] runs. The bubble springs back either way. The
 * finger moves a layer: nothing is composed or measured again.
 */
@Composable
fun SwipeToReply(enabled: Boolean, onReply: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val density = LocalDensity.current
    val maxPx = with(density) { SWIPE_MAX.toPx() }
    val thresholdPx = with(density) { SWIPE_THRESHOLD.toPx() }
    val offset = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val reply by androidx.compose.runtime.rememberUpdatedState(onReply)
    val accent = chatColors().accent
    // The ↩ is there from the first pixel of a swipe, not before.
    val swiping by remember { androidx.compose.runtime.derivedStateOf { offset.value > 0f } }
    Box(
        modifier.then(
            if (!enabled) Modifier else Modifier.pointerInput(Unit) {
                var pulled = 0f
                var armed = false
                fun back() {
                    armed = false
                    scope.launch { offset.animateTo(0f, spring(Spring.DampingRatioLowBouncy, Spring.StiffnessMedium)) }
                }
                detectHorizontalDragGestures(
                    onDragStart = { pulled = offset.value },
                    onDragEnd = {
                        if (offset.value >= thresholdPx) reply()
                        back()
                    },
                    onDragCancel = { back() },
                ) { change, dx ->
                    change.consume()
                    pulled += dx
                    val free = pulled.coerceAtLeast(0f)
                    val next = (if (free <= thresholdPx) free else thresholdPx + (free - thresholdPx) * 0.4f).coerceAtMost(maxPx)
                    scope.launch { offset.snapTo(next) }
                    if (!armed && next >= thresholdPx) { armed = true; haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
                    else if (armed && next < thresholdPx) armed = false
                }
            },
        ),
    ) {
        if (swiping) {
            Box(
                Modifier.align(Alignment.CenterStart).graphicsLayer {
                    val p = (offset.value / thresholdPx).coerceIn(0f, 1f)
                    alpha = p
                    scaleX = 0.6f + 0.4f * p
                    scaleY = scaleX
                    translationX = (offset.value - 40.dp.toPx()).coerceAtLeast(0f)
                }.size(32.dp).clip(CircleShape).background(accent.copy(alpha = 0.16f)),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.AutoMirrored.Rounded.Reply, null, Modifier.size(18.dp), tint = accent) }
        }
        Box(Modifier.graphicsLayer { translationX = offset.value }) { content() }
    }
}

/** The day separator: a quiet line of text in the middle (not sticky). */
@Composable
fun DayPill(label: String) {
    Box(Modifier.fillMaxWidth().padding(top = 18.dp, bottom = 6.dp).semantics { heading() }.testTag("chat-day"), contentAlignment = Alignment.Center) {
        Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = chatColors().dayText)
    }
}

/** What a bubble's own tap does. */
private fun onBubbleTap(m: ChatMessageDto, ui: RowUi, actions: ChatActions, onView: (ViewerTarget) -> Unit) {
    when {
        ui.selecting -> actions.onToggleSelect(m.id)
        ui.hidden -> actions.onListen(m)
        m.isImage -> onView(ViewerTarget(m, null))
        m.isFile -> actions.onOpenFile(m)
        m.isVideo -> actions.onToggleVideo(m.id)
        else -> actions.onToggleTime(m.id)
    }
}

/**
 * One message row: the bubble (with the reply quote inside, the meta in its corner, reactions over
 * its bottom edge), then what hangs under it (the tutor's correction, statuses). [ui] is this row's own part of
 * the screen's state ([RowUi]): while it and [m] stay equal, the row is skipped.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MessageBubbleRow(m: ChatMessageDto, layout: ChatBubbles.Layout, ui: RowUi, voice: State<VoicePlayback?>, actions: ChatActions, onView: (ViewerTarget) -> Unit) {
    val mine = layout.mine
    val c = chatColors()
    val shape = bubbleShape(mine, layout.firstInGroup, layout.lastInGroup)
    val bg = if (m.isDeleted) Color.Transparent else if (mine) c.mine else c.theirs
    val fg = if (m.isDeleted) Lab.colors.muted else if (mine) c.onMine else c.onTheirs
    val metaColor = if (mine && !m.isDeleted) c.metaMine else c.metaTheirs
    // ✎ on my own message when it could be better (auto-check) or my tutor corrected it — shown even
    // without the time; the other side never sees it (auto_check only reaches the sender).
    val showMeta = layout.lastInGroup || ui.timeShown
    val meta = if (!showMeta && ui.sayBetter == null) null else remember(m.created_at, m.edited_at, m.pinned_at, m.deleted_at, layout.tick, ui.sayBetter, showMeta, metaColor) {
        metaText(
            BubbleMeta(
                ChatLogic.formatTime(m.created_at), layout.tick, edited = !m.edited_at.isNullOrEmpty() && !m.isDeleted, pinned = !m.pinned_at.isNullOrEmpty() && !m.isDeleted,
                sayBetter = ui.sayBetter, showTime = showMeta,
            ),
            metaColor, if (mine) Color.White else c.accent,
        )
    }
    val haptic = LocalHapticFeedback.current
    // Listening mode: the text is hidden — tap plays it, a long press reveals it (never the menu).
    val hidden = ui.hidden
    val openMenu: () -> Unit = {
        if (!m.isDeleted) {
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            when {
                ui.selecting -> actions.onToggleSelect(m.id)
                hidden -> actions.onReveal(m)
                else -> actions.onOpenSheet(ChatSheet.Actions(m))
            }
        }
    }
    RequestWordsOnScreen(m, actions)
    if (ui.link != null) LaunchedEffect(ui.link) { actions.onRequestLinkPreview(ui.link) }
    if (m.isVoice) LaunchedEffect(m.id) { actions.onRequestWaveform(m.id, m, null) }

    val body: @Composable () -> Unit = {
        Column(horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
            SwipeToReply(enabled = !ui.selecting && !m.isDeleted, onReply = { actions.onReply(m) }) {
                Reactions(m, mine, ui.myId, actions) {
                    Box(
                        Modifier
                            .clip(shape)
                            .background(bg)
                            .then(if (m.isDeleted) Modifier.border(1.dp, Lab.colors.ink.copy(alpha = 0.15f), shape) else Modifier)
                            .combinedClickable(
                                onClick = { onBubbleTap(m, ui, actions, onView) },
                                onLongClick = openMenu,
                                onLongClickLabel = if (hidden) "Reveal message" else "Message actions",
                                onClickLabel = if (hidden) "Listen" else null,
                            )
                            .testTag(if (hidden) "chat-listening-bubble" else "chat-bubble"),
                    ) {
                        Column {
                            // Round 2 PR 3: "↪ Forwarded" on top of the bubble.
                            if (m.isForwarded) ForwardedLabel(mine, Modifier.padding(start = 14.dp, end = 14.dp, top = 8.dp))
                            when {
                                hidden -> ListeningContent(m, meta, ui.listening ?: ListeningUi(), actions)
                                m.isDeleted -> DeletedContent(fg, meta)
                                m.isImage -> PhotoContent(m, mine, fg, meta, ui, actions, openMenu)
                                m.isVoice -> Column(horizontalAlignment = Alignment.Start) {
                                    VoiceContent(m.id, m, null, m.attachment!!.duration_ms, mine, meta, ui.quote, ui.wave, ui.voiceSpeed, voice, actions)
                                    Transcript(m, mine, fg, ui, actions, openMenu)
                                }
                                m.isFile -> FileContent(m, mine, fg, meta, ui, actions, openMenu)
                                m.isVideo -> VideoContent(m, mine, fg, meta, ui, actions, openMenu)
                                else -> RevealIn(m.id, ui.justRevealed) { TextContent(m, mine, fg, meta, ui, actions, openMenu) }
                            }
                        }
                        if (ui.highlighted) HighlightRing(shape)
                    }
                }
            }
            m.correction?.takeIf { !m.isDeleted }?.let { cor ->
                CorrectionCard(
                    m, cor,
                    tutorView = !mine && ui.tutor && !ui.selecting,

                    learnerView = false,
                    by = ui.otherName.ifEmpty { "Your tutor" },
                    onEdit = { actions.onOpenSheet(ChatSheet.Correct(m)) },
                    onCard = { actions.onCorrectionCard(m) },
                )
            }
            // "🎓 Open in Coach" under MY bubble when the auto-check found something (the bubble stays clean).
            if (ui.coachChip) CoachChip { actions.onOpenCoach(m, "chip") }
            ui.busy?.let { Status(it) }
        }
    }

    val rowModifier = Modifier.fillMaxWidth().padding(top = groupGap(layout.firstInGroup))
    if (ui.selecting) {
        Row(
            Modifier.testTag("chat-select-row").then(rowModifier).clickable(enabled = ui.pickable, onClickLabel = "Select") { actions.onToggleSelect(m.id) },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SelectCircle(ui.selected, ui.pickable)
            Row(Modifier.weight(1f), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
                Box(Modifier.fillMaxWidth(BUBBLE_FRACTION).widthIn(max = MAX_BUBBLE), contentAlignment = if (mine) Alignment.TopEnd else Alignment.TopStart) { body() }
            }
        }
    } else {
        Row(rowModifier.testTag("chat-message"), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start, verticalAlignment = Alignment.CenterVertically) {
            if (ui.checkStatus != null) {
                // ✓ / ⚠ right beside the bubble it is about.
                Row(Modifier.fillMaxWidth(BUBBLE_FRACTION + 0.12f).widthIn(max = MAX_BUBBLE + 48.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                    CheckBadge(ui.checkStatus) { actions.onViewCheck(m) }
                    Box(Modifier.weight(1f, fill = false)) { body() }
                }
            } else if (hidden) {
                // The bubble keeps its own width; 👁 sits right beside it.
                Row(Modifier.fillMaxWidth(BUBBLE_FRACTION + 0.12f).widthIn(max = MAX_BUBBLE + 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f, fill = false)) { body() }
                    RevealButton { actions.onReveal(m) }
                }
            } else Box(Modifier.fillMaxWidth(BUBBLE_FRACTION).widthIn(max = MAX_BUBBLE), contentAlignment = if (mine) Alignment.TopEnd else Alignment.TopStart) { body() }
        }
    }
}

/** The bubble a jump landed on: a gold ring that fades in. */
@Composable
internal fun BoxScope.HighlightRing(shape: androidx.compose.ui.graphics.Shape) {
    val a = remember { Animatable(0f) }
    LaunchedEffect(Unit) { a.animateTo(1f, tween(250)) }
    Box(Modifier.matchParentSize().graphicsLayer { alpha = a.value }.border(2.5.dp, Palette.Gold, shape))
}

/** A small ✓ / ⚠ beside my checked message (tap = the check result). */
@Composable
private fun CheckBadge(status: String, onClick: () -> Unit) {
    val ok = status == "correct"
    Box(
        Modifier.size(48.dp).clip(CircleShape).clickable(onClickLabel = "Check result", onClick = onClick)
            .semantics { contentDescription = if (ok) "Checked: correct" else "Checked: could be better" }.testTag("chat-check-badge"),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(26.dp).clip(CircleShape).background((if (ok) Palette.Good else Palette.Hard).copy(alpha = 0.16f)), contentAlignment = Alignment.Center) {
            Text(if (ok) "✓" else "⚠", color = if (ok) Palette.Good else Palette.Hard, fontWeight = FontWeight.Bold, fontSize = 13.sp)
        }
    }
}

/** The reactions pill over the bubble's bottom edge (`❤️ 2`); a tap on an emoji toggles mine. */
@Composable
internal fun Reactions(m: ChatMessageDto, mine: Boolean, myId: String, actions: ChatActions, bubble: @Composable () -> Unit) {
    val list = if (m.isDeleted) emptyList() else m.reactions.filter { it.count > 0 || it.users.isNotEmpty() }
    if (list.isEmpty()) { bubble(); return }
    val c = chatColors()
    Box {
        Column(horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
            bubble()
            Spacer(Modifier.height(18.dp))
        }
        // A new reaction pops in; the ones there when the chat opened are simply there.
        val pop = remember { Animatable(1f) }
        var before by remember { mutableStateOf(list.size) }
        LaunchedEffect(list.size) { if (list.size > before) { pop.snapTo(0.6f); pop.animateTo(1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium)) }; before = list.size }
        Row(
            Modifier.align(if (mine) Alignment.BottomStart else Alignment.BottomEnd).padding(horizontal = 10.dp)
                .graphicsLayer { scaleX = pop.value; scaleY = pop.value }
                .clip(RoundedCornerShape(14.dp)).background(c.reactionBorder).padding(2.dp)
                .clip(RoundedCornerShape(12.dp)).background(c.reactionPill).testTag("chat-reactions"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            list.forEach { r ->
                val isMine = r.users.any { it.id == myId }
                val count = maxOf(r.count, r.users.size)
                Text(
                    r.emoji + if (count > 1) " $count" else "",
                    fontSize = 13.sp,
                    lineHeight = 18.sp,
                    color = if (isMine) c.accent else Lab.colors.ink,
                    fontWeight = if (isMine) FontWeight.SemiBold else FontWeight.Normal,
                    modifier = Modifier.clip(RoundedCornerShape(12.dp))
                        .then(if (isMine) Modifier.background(c.accent.copy(alpha = 0.16f)) else Modifier)
                        .clickable(onClickLabel = if (isMine) "Remove your ${r.emoji}" else "React ${r.emoji}") { actions.onReact(m, r.emoji) }
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                )
            }
        }
    }
}

/** The reply quote inside the bubble: a 3 dp bar, the name and one line; tap jumps to it. */
@Composable
internal fun ReplyQuote(q: Quote, mine: Boolean, onJump: (String) -> Unit) {
    val c = chatColors()
    val tint = if (mine) Color.White.copy(alpha = 0.16f) else c.accent.copy(alpha = if (c.dark) 0.14f else 0.08f)
    val bar = if (mine) Color.White else c.accent
    Column(
        Modifier.padding(bottom = 6.dp).clip(RoundedCornerShape(10.dp)).background(tint)
            // The bar is drawn, not laid out: a box beside the text needed the text measured twice.
            .drawBehind { drawRect(bar, size = Size(3.dp.toPx(), size.height)) }
            .clickable(onClickLabel = "Jump to the message") { onJump(q.id) }.testTag("chat-reply-quote")
            .padding(start = 11.dp, end = 10.dp, top = 6.dp, bottom = 6.dp),
    ) {
        Text(q.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = if (mine) Color.White else c.accent, maxLines = 1)
        Text(q.line, fontSize = 14.sp, color = (if (mine) Color.White else c.onTheirs).copy(alpha = 0.82f), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
internal fun BoxScope.MetaCorner(meta: AnnotatedString?) {
    if (meta != null) MetaLabel(meta, Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 6.dp))
}

@Composable
private fun DeletedContent(fg: Color, meta: AnnotatedString?) {
    val reserve = rememberMetaWidth(meta)
    Box {
        ReservedText(AnnotatedString("Message deleted"), reserve, color = fg, fontSize = 16.sp, lineHeight = 22.sp, fontStyle = FontStyle.Italic, modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp))
        MetaCorner(meta)
    }
}

@Composable
private fun TextContent(m: ChatMessageDto, mine: Boolean, fg: Color, meta: AnnotatedString?, ui: RowUi, actions: ChatActions, openMenu: () -> Unit) {
    val preview = ui.linkPreview
    // The meta sits at the end of the last line of text, unless a card / link ends the bubble.
    val inline = preview == null && ui.inviteCall == null
    val reserve = if (inline) rememberMetaWidth(meta) else 0.dp
    Box {
        Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 8.dp)) {
            ui.quote?.let { ReplyQuote(it, mine, actions.onJumpTo) }
            val shown = ui.inviteText ?: m.content
            ChineseText(
                shown, if (ui.inviteCall == null && ui.query == null) ui.words else null, mine, fg, ui,
                onChip = { i -> actions.onChip(m, i) },
                reserve = if (ui.translation == null) reserve else 0.dp,
                onLongPress = openMenu,
                plain = { r -> ReservedText(remember(shown, ui.query) { highlight(shown, ui.query) }, r, color = fg, fontSize = 17.sp, lineHeight = 24.sp) },
            )
            ui.translation?.let { TranslationLine(it, mine, reserve) }
            if (preview != null) LinkPreviewCard(ui.link!!, preview, mine, actions)
            ui.inviteCall?.let { callId ->
                Row(
                    Modifier.padding(top = 6.dp).heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).clickable { actions.onJoinCall(callId) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val tint = if (mine) Color.White else chatColors().accent
                    Icon(Icons.Outlined.Videocam, null, Modifier.size(22.dp), tint = tint)
                    Text("Join the call", color = tint, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 8.dp, end = 8.dp))
                }
            }
            if (!inline && meta != null) Spacer(Modifier.height(14.dp))
        }
        if (meta != null) MetaLabel(meta, Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 6.dp))
    }
}


/** A bubble's text: its links tappable ([withLinks]) and the search query marked (case-insensitive). */
fun highlight(text: String, query: String?): AnnotatedString = withLinks(highlightQuery(text, query))

private fun highlightQuery(text: String, query: String?): AnnotatedString = buildAnnotatedString {
    val q = query?.trim()?.lowercase()
    if (q.isNullOrEmpty()) { append(text); return@buildAnnotatedString }
    val lower = text.lowercase()
    var i = 0
    while (i < text.length) {
        val j = lower.indexOf(q, i)
        if (j < 0 || lower.length != text.length) { append(text.substring(i)); break }
        append(text.substring(i, j))
        withStyle(SpanStyle(background = Palette.Gold.copy(alpha = 0.55f), color = Color.Black)) { append(text.substring(j, j + q.length)) }
        i = j + q.length
    }
}

/** The link preview under the text: picture on top, site, title, two lines of description; tap opens it. */
@Composable
private fun LinkPreviewCard(url: String, p: LinkPreviewDto, mine: Boolean, actions: ChatActions) {
    val tint = if (mine) Color.White.copy(alpha = 0.16f) else Lab.colors.ink.copy(alpha = 0.06f)
    val fg = if (mine) Color.White else Lab.colors.ink
    val picture = p.image?.takeIf { it.isNotBlank() }
    // Its room is there from the start (nothing moves when it comes); a picture that can't be had gives it back.
    val image by produceState<Pair<Boolean, ImageBitmap?>>(false to null, picture) { value = true to picture?.let { runCatching { actions.loadLinkImage(it, 720) }.getOrNull() } }
    Column(
        Modifier.padding(top = 8.dp).widthIn(max = 300.dp).clip(RoundedCornerShape(10.dp)).background(tint)
            .clickable(onClickLabel = "Open the link") { actions.onOpenLink(url) }.testTag("chat-link-preview"),
    ) {
        if (picture != null && (!image.first || image.second != null)) Box(Modifier.fillMaxWidth().aspectRatio(1.91f)) {
            image.second?.let { Image(it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) }
        }
        Column(Modifier.padding(horizontal = 10.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val site = p.site_name?.takeIf { it.isNotBlank() } ?: runCatching { java.net.URI(url).host?.removePrefix("www.") }.getOrNull()
            site?.let { Text(it, fontSize = 12.sp, color = fg.copy(alpha = 0.7f), maxLines = 1, overflow = TextOverflow.Ellipsis) }
            p.title?.takeIf { it.isNotBlank() }?.let { Text(it, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = fg, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 19.sp) }
            p.description?.takeIf { it.isNotBlank() }?.let { Text(it, fontSize = 13.sp, color = fg.copy(alpha = 0.8f), maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 17.sp) }
        }
    }
}

/** A caption's text: word chips like any message's (the plain text with what was searched marked, when it was searched for). */
@Composable
internal fun CaptionText(text: String, mine: Boolean, fg: Color, meta: AnnotatedString?, ui: RowUi, onChip: (Int) -> Unit, onLongPress: () -> Unit, modifier: Modifier = Modifier) = Box(modifier) {
    val reserve = rememberMetaWidth(meta)
    val plain: @Composable (Dp) -> Unit = { r -> ReservedText(remember(text, ui.query) { highlight(text, ui.query) }, r, color = fg, fontSize = 17.sp, lineHeight = 24.sp) }
    if (ui.query != null) plain(reserve)
    else ChineseText(text, ui.words, mine, fg, ui, onChip = onChip, reserve = reserve, onLongPress = onLongPress, plain = plain)
}

/** The caption under a photo / an album / a video, the meta at the end of its last line. */
@Composable
internal fun Caption(text: String, mine: Boolean, fg: Color, meta: AnnotatedString?, ui: RowUi, onChip: (Int) -> Unit, onLongPress: () -> Unit) = Box(Modifier.fillMaxWidth()) {
    CaptionText(text, mine, fg, meta, ui, onChip, onLongPress, Modifier.padding(horizontal = 14.dp, vertical = 8.dp))
    MetaCorner(meta)
}

@Composable
private fun PhotoContent(m: ChatMessageDto, mine: Boolean, fg: Color, meta: AnnotatedString?, ui: RowUi, actions: ChatActions, openMenu: () -> Unit) {
    val a = m.attachment!!
    // The photo's width holds the quote and the caption too.
    val (w, _) = ChatMediaSizing.bubbleSize(a.width, a.height)
    Column(Modifier.width(w.dp)) {
        ui.quote?.let { Box(Modifier.padding(start = 8.dp, end = 8.dp, top = 8.dp)) { ReplyQuote(it, mine, actions.onJumpTo) } }
        Box {
            ChatPhoto(m.id, a.width, a.height, actions) { side -> actions.loadImage(m, side) }
            if (m.content.isBlank() && meta != null) PhotoMeta(meta)
        }
        if (m.content.isNotBlank()) Caption(m.content, mine, fg, meta, ui, { i -> actions.onChip(m, i) }, openMenu)
    }
}

/** A document: the reply quote, the file card, the caption, the meta in the corner. */
@Composable
private fun FileContent(m: ChatMessageDto, mine: Boolean, fg: Color, meta: AnnotatedString?, ui: RowUi, actions: ChatActions, openMenu: () -> Unit) {
    val a = m.attachment!!
    Box {
        Column(Modifier.padding(start = 10.dp, end = 14.dp, top = 10.dp, bottom = 8.dp)) {
            ui.quote?.let { ReplyQuote(it, mine, actions.onJumpTo) }
            FileCard(a.name ?: "file", a.bytes, mine, opening = ui.opening, failed = ui.fileError)
            if (m.content.isNotBlank()) CaptionText(m.content, mine, fg, meta, ui, { i -> actions.onChip(m, i) }, openMenu, Modifier.padding(top = 6.dp))
            else if (meta != null) Spacer(Modifier.height(14.dp))
        }
        MetaCorner(meta)
    }
}

/** A video clip: the reply quote, the player (first frame + ▶ until tapped), the caption, the meta. */
@Composable
private fun VideoContent(m: ChatMessageDto, mine: Boolean, fg: Color, meta: AnnotatedString?, ui: RowUi, actions: ChatActions, openMenu: () -> Unit) {
    val a = m.attachment!!
    // The clip's width holds the quote and the caption too (a tall clip never sits in a wider bubble).
    val (vw, _) = ChatMediaSizing.videoSize(a.width, a.height)
    Column(Modifier.width(vw.dp)) {
        ui.quote?.let { Box(Modifier.padding(start = 8.dp, end = 8.dp, top = 8.dp)) { ReplyQuote(it, mine, actions.onJumpTo) } }
        Box {
            ChatVideo(m.id, a.width, a.height, a.duration_ms, playing = ui.playingVideo, loadFile = { actions.loadVideo(m) }, loadPoster = actions.loadPoster)
            if (m.content.isBlank() && meta != null && !ui.playingVideo) PhotoMeta(meta)
        }
        if (m.content.isNotBlank()) Caption(m.content, mine, fg, meta, ui, { i -> actions.onChip(m, i) }, openMenu)
    }
}

/** On a photo without a caption: the time on a dark scrim. */
@Composable
internal fun BoxScope.PhotoMeta(meta: AnnotatedString) {
    val plain = AnnotatedString(meta.text)
    Text(
        plain, style = META_STYLE, color = Color.White, maxLines = 1,
        modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).clip(RoundedCornerShape(10.dp)).background(Color.Black.copy(alpha = 0.45f)).padding(horizontal = 7.dp, vertical = 2.dp).testTag("chat-meta"),
    )
}

/** A photo in memory at once (no flash of the placeholder when it scrolls back), else loaded and faded in. */
@Composable
internal fun rememberPhoto(key: String, actions: ChatActions, side: Int = 720, load: suspend (Int) -> ImageBitmap?): Pair<State<ImageBitmap?>, Animatable<Float, androidx.compose.animation.core.AnimationVector1D>> {
    val ready = remember(key) { actions.peekImage(key, side) }
    val bitmap = produceState(ready, key) { if (value == null) value = runCatching { load(side) }.getOrNull() }
    val shown = remember(key) { Animatable(if (ready != null) 1f else 0f) }
    LaunchedEffect(key, bitmap.value != null) { if (bitmap.value != null && shown.value < 1f) shown.animateTo(1f, tween(180)) }
    return bitmap to shown
}

/** A photo sized by its aspect ratio; a soft placeholder until the cache / download has it. */
@Composable
fun ChatPhoto(key: String, width: Int, height: Int, actions: ChatActions, load: suspend (Int) -> ImageBitmap?) {
    val (w, h) = ChatMediaSizing.bubbleSize(width, height)
    val (bitmap, shown) = rememberPhoto(key, actions, load = load)
    Box(Modifier.size(w.dp, h.dp).background(Lab.colors.faint), contentAlignment = Alignment.Center) {
        val b = bitmap.value
        if (b == null) Icon(Icons.Outlined.Image, null, Modifier.size(28.dp), tint = Lab.colors.muted.copy(alpha = 0.5f))
        else Image(b, contentDescription = "Photo", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().graphicsLayer { alpha = shown.value })
    }
}

/**
 * A voice message: ▶/⏸, the real waveform (40 bars from the decoded clip, seeded until then),
 * elapsed / total, the speed chip (1× → 1.5× → 2×, remembered) and the meta. [voice] is read here, by the bubble
 * that plays: twenty ticks a second reach no other row.
 */
@Composable
fun VoiceContent(
    playId: String, m: ChatMessageDto?, localPath: String?, durationMs: Long, mine: Boolean, meta: AnnotatedString?,
    quote: Quote?, wave: List<Float>?, speed: Float, voice: State<VoicePlayback?>, actions: ChatActions, width: Dp = 264.dp,
) {
    val c = chatColors()
    val v by remember(playId, voice) { androidx.compose.runtime.derivedStateOf { voice.value?.takeIf { it.id == playId } } }
    val fg = if (mine) Color.White else c.accent
    val track = if (mine) Color.White.copy(alpha = 0.38f) else c.onTheirs.copy(alpha = 0.2f)
    val total = (v?.durationMs ?: durationMs).coerceAtLeast(1)
    val progress = animateFloatAsState(((v?.positionMs ?: 0).toFloat() / total).coerceIn(0f, 1f), tween(80), label = "voice")
    val bars = wave ?: remember(playId) { ChatWaveforms.seeded(playId) }
    val playing = v?.playing == true
    Column(Modifier.width(width).padding(start = 8.dp, end = 12.dp, top = 8.dp, bottom = 7.dp)) {
        quote?.let { ReplyQuote(it, mine, actions.onJumpTo) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(48.dp).clip(CircleShape)
                    .clickable(onClickLabel = if (playing) "Pause" else "Play") { actions.onToggleVoice(playId, m, localPath, durationMs) }
                    .semantics { contentDescription = if (playing) "Pause the voice message" else "Play the voice message" }.testTag("chat-voice-play"),
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.size(42.dp).clip(CircleShape).background(if (mine) Color.White else c.accent), contentAlignment = Alignment.Center) {
                    val on = if (mine) c.mine else if (c.dark) c.screen else Color.White
                    if (v?.loading == true) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = on)
                    else Icon(if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, null, Modifier.size(26.dp), tint = on)
                }
            }
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Waveform(bars, { progress.value }, fg, track, Modifier.fillMaxWidth().height(28.dp).testTag(if (wave != null) "chat-wave-real" else "chat-wave-seeded"))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val p = v
                    Text(
                        if (p != null && (p.playing || p.positionMs > 0)) ChatRich.duration(p.positionMs) + " / " + ChatRich.duration(total) else ChatRich.duration(durationMs),
                        fontSize = 12.sp, color = if (mine) c.metaMine else c.metaTheirs,
                    )
                    Spacer(Modifier.width(6.dp))
                    SpeedChip(speed, mine, actions.onCycleSpeed)
                    Spacer(Modifier.weight(1f))
                    meta?.let { MetaLabel(it) }
                }
            }
        }
    }
}

/** 1× / 1.5× / 2×. */
@Composable
private fun SpeedChip(speed: Float, mine: Boolean, onClick: () -> Unit) {
    val label = when (speed) { 1.5f -> "1.5×"; 2f -> "2×"; else -> "1×" }
    Box(
        Modifier.heightIn(min = 32.dp).widthIn(min = 40.dp).clip(RoundedCornerShape(10.dp)).clickable(onClickLabel = "Playback speed", onClick = onClick).testTag("chat-voice-speed"),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label, fontSize = 11.sp, fontWeight = FontWeight.Bold,
            color = if (mine) Color.White else Lab.colors.ink.copy(alpha = 0.75f),
            modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(if (mine) Color.White.copy(alpha = 0.22f) else Lab.colors.ink.copy(alpha = 0.09f)).padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

/** Bars (0..1) filled up to [progress]. */
@Composable
fun Waveform(bars: List<Float>, progress: () -> Float, fg: Color, track: Color, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        if (bars.isEmpty()) return@Canvas
        val n = bars.size
        val gap = 2.dp.toPx()
        val w = ((size.width - gap * (n - 1)) / n).coerceAtLeast(1f)
        val r = CornerRadius(w / 2, w / 2)
        val at = progress()
        bars.forEachIndexed { i, f ->
            val h = (size.height * (0.12f + 0.88f * f.coerceIn(0f, 1f))).coerceAtLeast(w)
            val x = i * (w + gap)
            val on = (i + 0.5f) / n <= at
            drawRoundRect(if (on) fg else track, Offset(x, (size.height - h) / 2), Size(w, h), r)
        }
    }
}

/** In the voice bubble, under a hairline: "Transcribing…", the transcript (word chips), then its translation once toggled. */
@Composable
@OptIn(ExperimentalFoundationApi::class)
private fun Transcript(m: ChatMessageDto, mine: Boolean, fg: Color, ui: RowUi, actions: ChatActions, openMenu: () -> Unit) {
    val a = m.attachment ?: return
    val c = chatColors()
    val quiet = if (mine) c.metaMine else c.metaTheirs
    Column(
        Modifier.widthIn(min = 264.dp, max = 320.dp).combinedClickable(onClick = { actions.onToggleTime(m.id) }, onLongClick = openMenu)
            .drawBehind { drawRect(fg.copy(alpha = if (mine) 0.22f else 0.1f), Offset(14.dp.toPx(), 0f), Size(size.width - 28.dp.toPx(), 1.dp.toPx())) }
            .padding(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 9.dp).testTag("chat-transcript"),
    ) {
        when (a.transcript_status) {
            "done" -> {
                val t = a.transcript?.trim().orEmpty()
                if (t.isEmpty()) Text("No speech heard", style = MaterialTheme.typography.bodySmall, color = quiet, fontStyle = FontStyle.Italic)
                else ChineseText(
                    t, if (ui.query == null && m.words_source == "transcript") ui.words else null, mine, fg, ui,
                    onChip = { i -> actions.onChip(m, i) },
                    onLongPress = openMenu,
                    plain = { r -> ReservedText(remember(t, ui.query) { highlight(t, ui.query) }, r, color = fg, fontSize = 17.sp, lineHeight = 24.sp) },
                )
                ui.translation?.let { TranslationLine(it, mine) }
            }
            "failed" -> Text("Couldn't transcribe this one", style = MaterialTheme.typography.bodySmall, color = quiet, fontStyle = FontStyle.Italic)
            else -> Row(verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 1.5.dp, color = quiet)
                Text("  Transcribing…", style = MaterialTheme.typography.bodySmall, color = quiet)
            }
        }
    }
}

@Composable
private fun Status(text: String) {
    Row(Modifier.padding(top = 3.dp, start = 4.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(11.dp), strokeWidth = 1.5.dp, color = Lab.colors.accent)
        Text(" $text", style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
    }
}

/** "Not sent · Tap to retry" under what the outbox gave up on. */
@Composable
internal fun NotSent(onRetry: () -> Unit) {
    Row(
        Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).clickable(onClick = onRetry).padding(horizontal = 6.dp).testTag("chat-not-sent"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.ErrorOutline, null, Modifier.size(18.dp), tint = Palette.Again)
        Text("Not sent · Tap to retry", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Palette.Again, modifier = Modifier.padding(start = 6.dp))
    }
}

/** My unconfirmed send (the outbox row): 🕓 while it goes, a red "!" and "Not sent · Tap to retry" when it gave up. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun PendingBubbleRow(p: PendingBubble, layout: ChatBubbles.Layout, ui: RowUi, voice: State<VoicePlayback?>, actions: ChatActions, onView: (ViewerTarget) -> Unit) {
    val c = chatColors()
    val id = "p-" + p.clientId
    val shape = bubbleShape(true, layout.firstInGroup, layout.lastInGroup)
    // Offline each waiting one says so, not only the last of its group.
    val showMeta = layout.lastInGroup || p.failed || ui.timeShown || (ui.offline && !p.delivered)
    val meta = if (!showMeta) null else remember(p.createdAtMs, layout.tick) {
        metaText(BubbleMeta(ChatLogic.formatTime(dev.jeromeswannack.chineselearning.lab.core.Js.toIsoString(p.createdAtMs)), layout.tick), c.metaMine, Color.White)
    }
    if (p.kind == "voice") LaunchedEffect(p.clientId) { actions.onRequestWaveform(id, null, p.filePath) }
    Row(Modifier.fillMaxWidth().padding(top = groupGap(layout.firstInGroup)).testTag("chat-message"), horizontalArrangement = Arrangement.End) {
        Column(Modifier.fillMaxWidth(BUBBLE_FRACTION).widthIn(max = MAX_BUBBLE), horizontalAlignment = Alignment.End) {
            val tap: () -> Unit = {
                when {
                    p.failed -> actions.onRetryPending(p.clientId)
                    p.kind == "image" -> onView(ViewerTarget(null, p.filePath))
                    p.kind == "file" -> actions.onOpenPendingFile(p)
                    p.kind == "video" -> actions.onToggleVideo(id)
                    else -> actions.onToggleTime(id)
                }
            }
            val hold: () -> Unit = { if (p.failed) actions.onDiscardPending(p.clientId) }
            Box(
                Modifier.clip(shape).background(c.mine.copy(alpha = if (p.failed) 0.6f else if (p.delivered) 1f else 0.88f))
                    .combinedClickable(onClick = tap, onLongClick = hold, onLongClickLabel = if (p.failed) "Delete the message" else null)
                    .testTag("chat-pending"),
            ) {
                when (p.kind) {
                    "image" -> Column(Modifier.width(ChatMediaSizing.bubbleSize(p.width, p.height).first.dp)) {
                        Box {
                            ChatPhoto(id, p.width, p.height, actions) { side -> p.filePath?.let { actions.loadLocalImage(it, side) } }
                            if (p.content.isBlank() && meta != null) PhotoMeta(meta)
                        }
                        if (p.content.isNotBlank()) Caption(p.content, true, c.onMine, meta, ui, { tap() }, hold)
                    }
                    "voice" -> VoiceContent(id, null, p.filePath, p.durationMs ?: 0, true, meta, null, ui.wave, ui.voiceSpeed, voice, actions)
                    "file" -> Box {
                        Column(Modifier.padding(start = 10.dp, end = 14.dp, top = 10.dp, bottom = 8.dp)) {
                            ui.quote?.let { ReplyQuote(it, true, actions.onJumpTo) }
                            FileCard(p.name ?: "file", p.bytes, mine = true, opening = false, failed = false)
                            if (meta != null) Spacer(Modifier.height(14.dp))
                        }
                        MetaCorner(meta)
                    }
                    "video" -> Box {
                        ChatVideo(
                            id, p.width, p.height, p.durationMs ?: 0, playing = ui.playingVideo,
                            loadFile = { p.filePath?.let { java.io.File(it) }?.takeIf { it.exists() } }, loadPoster = actions.loadPoster,
                        )
                        if (meta != null && !ui.playingVideo) PhotoMeta(meta)
                    }
                    else -> Box {
                        val reserve = rememberMetaWidth(meta)
                        Column(Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                            ui.quote?.let { ReplyQuote(it, true, actions.onJumpTo) }
                            // Drawn as it will be once sent: nothing changes shape when the server has it.
                            ChineseText(
                                p.content, null, true, c.onMine, ui, onChip = { tap() }, reserve = reserve, onLongPress = hold,
                                plain = { r -> ReservedText(remember(p.content) { highlight(p.content, null) }, r, color = c.onMine, fontSize = 17.sp, lineHeight = 24.sp) },
                            )
                        }
                        MetaCorner(meta)
                    }
                }
            }
            if (p.failed) NotSent { actions.onRetryPending(p.clientId) }
        }
    }
}

/** Three breathing dots in their bubble (the other person typing). Only drawing moves; still with "Remove animations". */
@Composable
fun TypingBubble() {
    val c = chatColors()
    val still = dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion()
    val t = if (still) null else rememberInfiniteTransition(label = "typing").animateFloat(0f, 1f, infiniteRepeatable(tween(1_100, easing = LinearEasing), RepeatMode.Restart), label = "dots")
    Row(Modifier.fillMaxWidth().padding(top = groupGap(true)).semantics { contentDescription = "Typing" }.testTag("chat-typing")) {
        androidx.compose.foundation.Canvas(Modifier.clip(bubbleShape(false, true, true)).background(c.theirs).padding(horizontal = 16.dp, vertical = 15.dp).size(34.dp, 10.dp)) {
            val r = 4.dp.toPx()
            repeat(3) { i ->
                val wave = t?.let { ((kotlin.math.sin((it.value - i * 0.16f) * 2 * Math.PI) + 1) / 2).toFloat() } ?: 0.5f
                drawCircle(c.onTheirs.copy(alpha = 0.3f + 0.45f * wave), r, Offset(r + i * 13.dp.toPx(), size.height / 2 + (0.5f - wave) * 4.dp.toPx()))
            }
        }
    }
}

/**
 * Back to the newest: a round ↓ while scrolled up; new messages below turn it into a blue pill that says how many —
 * the thread itself never moves under the reader.
 */
@Composable
fun JumpToLatest(count: Int, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = chatColors()
    val news = count > 0
    val bg by animateColorAsState(if (news) c.mine else c.field, label = "jump")
    val fg = if (news) c.onMine else Lab.colors.ink
    Row(
        modifier.testTag("chat-new-pill").shadow(6.dp, CircleShape).clip(CircleShape).background(bg)
            .then(if (news) Modifier else Modifier.border(1.dp, Lab.colors.outline.copy(alpha = 0.5f), CircleShape))
            .clickable(onClick = onClick)
            .semantics { contentDescription = if (news) "$count new messages — jump to the latest" else "Jump to the latest" }
            .heightIn(min = 48.dp).widthIn(min = 48.dp).animateContentSize(spring(stiffness = Spring.StiffnessMedium)).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center,
    ) {
        Icon(Icons.Rounded.KeyboardArrowDown, null, Modifier.size(24.dp), tint = fg)
        if (news) Text(if (count == 1) "1 new message" else "${if (count > 99) "99+" else count} new messages", color = fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 4.dp, end = 6.dp))
    }
}


/** Test tag on the "🎓 Open in Coach" chip under a bubble. */
const val CHAT_COACH_CHIP_TAG = "chat-open-in-coach"

/** The small "🎓 Open in Coach" chip under my bubble (docs/CHAT.md "Chat ↔ Coach"): quiet, 48 dp tall to tap. Also Ask Claude's (ui/study/AskClaudeSheet). */
@Composable
fun CoachChip(onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(50))
            .bouncyClickable(onClick = onClick).testTag(CHAT_COACH_CHIP_TAG),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            "🎓 Open in Coach",
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = chatColors().accent,
            modifier = Modifier.clip(RoundedCornerShape(50)).background(chatColors().accent.copy(alpha = 0.1f)).padding(horizontal = 12.dp, vertical = 6.dp),
        )
    }
}
