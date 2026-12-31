package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoPhoto
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoPlaceCard
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoPlaceOutcome
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyExplore
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * 🗺️ Maps-app style (docs/GEOGRAPHY.md "Explore"; the web's components/geography/ExploreView.tsx + PlaceCard.tsx): the map
 * fills the screen under the title, a sheet over its lower part — the round's summary (or the list of places, from the
 * hub) until a place is chosen, then its card. Unfolded, the sheet stands beside the map. The buttons never move.
 *
 * The card: tap another dot and it changes in place; ‹ › or a sideways swipe steps through the places; drag up (or
 * "More") for everything; drag down, ✕, Back or a tap on the empty map closes it.
 */
private val HANDLE = 22.dp
private val PEEK = 46.dp
private val SIDE = 356.dp

/** A fact's lines: 汉字, pinyin, English. */
private const val FACT_LINES = 3
private val NEXT_LINE = listOf("Tap to reveal", "Tap for pinyin", "Tap for English")

@Composable
internal fun GeoExploreFrame(
    title: String,
    subtitle: String?,
    kind: String,
    scope: String,
    round: GeoRound?,
    marks: Map<String, String>,
    ui: GeographyUi,
    actions: GeographyActions,
    onBack: () -> Unit,
    footer: @Composable RowScope.() -> Unit,
    panel: @Composable ColumnScope.() -> Unit,
) {
    val map = remember(kind, scope) { GeographyExplore.map(kind, scope) }
    val order = remember(kind, scope, round) { GeographyExplore.order(kind, scope, round) }
    val card = remember(ui.place) { ui.place?.let { GeographyExplore.card(it) } }
    val full = card != null && ui.placeFull
    /** The summary pulled down out of the way: the whole screen is map. */
    var low by remember { mutableStateOf(false) }
    fun step(d: Int) { ui.place?.let { actions.onOpenPlace(GeographyExplore.step(order, it, d), "step") } }
    BackHandler(enabled = card != null) { if (full) actions.onPlaceFull(false) else actions.onClosePlace() }

    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle(title, subtitle = subtitle, onBack = onBack)
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                val density = LocalDensity.current
                val wide = maxWidth >= 640.dp
                val room = maxHeight
                var natural by remember { mutableStateOf(0.dp) }
                val rest = when {
                    card == null && low -> PEEK
                    full -> minOf(natural + HANDLE, room - 120.dp)
                    else -> minOf(natural + HANDLE, room * 0.54f)
                }
                val ready = natural > 0.dp
                val cover = when { wide -> 0f; else -> minOf(rest, room * 0.6f).value }
                if (ready) {
                    GeoExploreCanvas(
                        map, marks, ui.place, { id -> if (id != null) actions.onOpenPlace(id, "map") else actions.onClosePlace() },
                        coverBottom = cover, coverLeft = if (wide) SIDE.value + 12f else 0f, controls = wide || !full,
                    )
                }

                var dy by remember { mutableFloatStateOf(0f) }
                var dx by remember { mutableFloatStateOf(0f) }
                val dragging = dy != 0f
                val shown by animateDpAsState(
                    rest, if (dragging || !ready) snap() else spring(dampingRatio = 0.85f, stiffness = Spring.StiffnessMediumLow), label = "geo-sheet",
                )
                // Let go of a vertical drag: up = everything, down = less, then closed (the summary: out of the way).
                val drop by rememberUpdatedState {
                    val d = dy / density.density
                    dy = 0f
                    when {
                        card != null && d < -40 -> actions.onPlaceFull(true)
                        card != null && full && d > room.value * 0.45f -> actions.onClosePlace()
                        card != null && d > 50 -> if (full) actions.onPlaceFull(false) else actions.onClosePlace()
                        card == null && d > 40 -> low = true
                        card == null && d < -30 -> low = false
                    }
                }
                val swipe by rememberUpdatedState {
                    val d = dx / density.density
                    dx = 0f
                    if (abs(d) > 48) step(if (d < 0) 1 else -1)
                }
                val vertical = Modifier.pointerInput(Unit) {
                    detectVerticalDragGestures(onDragEnd = { drop() }, onDragCancel = { dy = 0f }) { change, d -> change.consume(); dy += d }
                }
                val scroll = rememberScrollState()
                LaunchedEffect(ui.place, full) { scroll.scrollTo(0) }
                // At half height the card doesn't scroll: a drag anywhere on it moves it.
                val scrolls = wide || card == null || full
                val height = (shown - (dy / density.density).dp).coerceIn(PEEK, maxOf(PEEK, room - 90.dp))
                val shape = if (wide) RoundedCornerShape(18.dp) else RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp)
                Box(
                    (if (wide) Modifier.padding(12.dp).width(SIDE - 12.dp).fillMaxHeight() else Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(height))
                        .shadow(if (wide) 6.dp else 14.dp, shape).clip(shape).background(Lab.colors.card)
                        .border(1.dp, Lab.colors.cardBorder, shape)
                        .then(
                            if (card == null) Modifier else Modifier.pointerInput(Unit) {
                                detectHorizontalDragGestures(onDragEnd = { swipe() }, onDragCancel = { dx = 0f }) { change, d -> change.consume(); dx += d }
                            },
                        )
                        .then(if (!wide && !scrolls) vertical else Modifier)
                        .testTag("geo-sheet"),
                ) {
                    Column(Modifier.fillMaxSize()) {
                        if (!wide) {
                            Box(
                                Modifier.fillMaxWidth().height(HANDLE).then(vertical)
                                    .bouncyClickable(pressedScale = 1f) { if (card != null) actions.onPlaceFull(!full) else low = !low }
                                    .testTag("geo-sheet-handle")
                                    .semantics { contentDescription = if (card != null) (if (full) "Show less" else "Show more") else if (low) "Show the summary" else "Full-screen map" },
                                contentAlignment = Alignment.Center,
                            ) { Box(Modifier.width(40.dp).height(4.dp).clip(CircleShape).background(lerp(Lab.colors.card, Lab.colors.ink, 0.28f))) }
                        }
                        Box(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll, enabled = scrolls)) {
                            Column(
                                Modifier.fillMaxWidth().onSizeChanged { natural = with(density) { it.height.toDp() } }
                                    .offset { IntOffset((dx * 0.55f).roundToInt(), 0) }.alpha(1f - minOf(0.5f, abs(dx) / density.density / 500f))
                                    .padding(horizontal = 16.dp).padding(top = if (wide) 14.dp else 0.dp, bottom = 14.dp),
                                verticalArrangement = Arrangement.spacedBy(9.dp),
                            ) {
                                if (card != null) PlaceCardBody(card, round, full || wide, ui, actions, ::step, if (wide || !full) Modifier else vertical) else panel()
                            }
                        }
                    }
                    if (card != null && !full && !wide && card.facts.size > 1) {
                        Box(
                            Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(62.dp)
                                .background(Brush.verticalGradient(0f to Lab.colors.card.copy(alpha = 0f), 0.5f to Lab.colors.card))
                                .bouncyClickable(pressedScale = 1f) { actions.onPlaceFull(true) }.testTag("geo-place-more"),
                            contentAlignment = Alignment.BottomCenter,
                        ) {
                            Text("More about ${card.hanzi} ⌃", Modifier.padding(bottom = 10.dp), color = ResultColors.ink(ResultState.PENDING), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) { footer() }
        }
    }
}

// ------------------------------------------------------------------------------------------- a place's card

@Composable
private fun RoundButton(text: String, label: String, tag: String, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(lerp(Lab.colors.card, Lab.colors.ink, 0.05f)).border(1.dp, Lab.colors.cardBorder, CircleShape)
            .bouncyClickable(onClick = onClick).testTag(tag).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Text(text, color = Lab.colors.ink, fontSize = 17.sp) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PlaceCardBody(card: GeoPlaceCard, round: GeoRound?, full: Boolean, ui: GeographyUi, actions: GeographyActions, step: (Int) -> Unit, head: Modifier) {
    Row(head.fillMaxWidth().testTag("geo-place"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        FlowRow(
            Modifier.weight(1f).bouncyClickable { actions.onPlace(card.id) }.testTag("geo-place-characters")
                .semantics(mergeDescendants = true) { contentDescription = "${card.hanzi} — look at its characters" },
            horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.Bottom,
        ) {
            Text(card.hanzi, color = Lab.colors.ink, fontSize = 28.sp, fontWeight = FontWeight.Bold, textDecoration = TextDecoration.Underline)
            Text(card.pinyin, Modifier.align(Alignment.CenterVertically), color = Lab.colors.muted, fontSize = 17.sp)
        }
        RoundButton("▶", "Play ${card.hanzi}", "geo-place-play") { actions.onSpeak(card.hanzi) }
        RoundButton("‹", "The place before", "geo-place-prev") { step(-1) }
        RoundButton("›", "The next place", "geo-place-next") { step(1) }
        RoundButton("✕", "Close the card", "geo-place-close", actions.onClosePlace)
    }
    Text(
        androidx.compose.ui.text.buildAnnotatedString {
            pushStyle(androidx.compose.ui.text.SpanStyle(color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)); append(card.english); pop()
            card.where?.let { append(" · $it") }
        },
        Modifier.testTag("geo-place-where"), color = Lab.colors.muted, fontSize = 16.sp, lineHeight = 21.sp,
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        round?.let { GeographyExplore.outcome(it, card.id) }?.let { Outcome(it) }
        Box(
            Modifier.heightIn(min = 36.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape).bouncyClickable { actions.onPlace(card.id) }.padding(horizontal = 13.dp),
            contentAlignment = Alignment.Center,
        ) { Text("字 Characters", color = Lab.colors.ink, fontSize = 15.sp) }
    }
    card.photo?.let { Picture(it, full, ui.photo) }
    val facts = if (full) card.facts else GeographyExplore.brief(card.facts)
    // Listened to first: each tap adds a line, one more hides them again. Kept while the card is up, whichever place it shows.
    val lines = remember { mutableStateMapOf<String, Int>() }
    if (full && facts.isNotEmpty()) {
        val allOpen = facts.all { lines[it.id] == FACT_LINES }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Listen first, then tap", Modifier.weight(1f), color = Lab.colors.muted, fontSize = 15.sp)
            Box(
                Modifier.heightIn(min = 40.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape)
                    .bouncyClickable {
                        val to = if (allOpen) 0 else FACT_LINES
                        for (f in facts) lines[f.id] = to
                        if (to > 0) actions.onFactReveal(to, true)
                    }.testTag("geo-facts-all").padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) { Text(if (allOpen) "Hide all" else "Show all", color = Lab.colors.ink, fontSize = 15.sp) }
        }
    }
    Column(Modifier.testTag("geo-place-facts")) {
        for ((i, f) in facts.withIndex()) {
            val n = lines[f.id] ?: 0
            if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(Lab.colors.cardBorder))
            Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(lerp(Lab.colors.card, ResultColors.tone(ResultState.PENDING), 0.14f)).bouncyClickable { actions.onSpeak(f.zh) }
                        .testTag("geo-place-fact-play-${f.id}").semantics { contentDescription = "Play fact ${i + 1}" },
                    contentAlignment = Alignment.Center,
                ) { Text("▶", color = ResultColors.ink(ResultState.PENDING), fontSize = 15.sp) }
                Column(
                    Modifier.weight(1f).heightIn(min = 44.dp)
                        .bouncyClickable(pressedScale = 1f) {
                            val next = (n + 1) % (FACT_LINES + 1)
                            lines[f.id] = next
                            if (next > 0) actions.onFactReveal(next, false)
                        }
                        .testTag("geo-place-fact-${f.id}").semantics(mergeDescendants = true) {}.animateContentSize(),
                    verticalArrangement = Arrangement.Center,
                ) {
                    if (full) Text((GeographyFacts.TOPIC_LABEL[f.topic] ?: f.topic).uppercase(), color = Lab.colors.muted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
                    if (n >= 1) Text(f.zh, color = Lab.colors.ink, fontSize = 18.sp, lineHeight = 26.sp)
                    if (n >= 2) Text(f.pinyin, color = Lab.colors.muted, fontSize = 14.sp, lineHeight = 19.sp)
                    if (n >= 3) Text(f.en, color = Lab.colors.ink, fontSize = 15.sp, lineHeight = 21.sp)
                    NEXT_LINE.getOrNull(n)?.let { Text(it, color = Lab.colors.muted.copy(alpha = 0.8f), fontSize = if (n == 0) 15.sp else 13.sp) }
                }
            }
        }
    }
    // Room for "More" over the half-open card.
    if (!full && card.facts.size > 1) Spacer(Modifier.height(36.dp))
}

@Composable
private fun Outcome(o: GeoPlaceOutcome) {
    val state = when (o.mark) { "missed" -> ResultState.WRONG; "hinted" -> ResultState.CLOSE; else -> ResultState.RIGHT }
    Box(
        Modifier.heightIn(min = 36.dp).clip(CircleShape).background(lerp(Lab.colors.card, ResultColors.tone(state), 0.16f)).padding(horizontal = 13.dp, vertical = 5.dp).testTag("geo-place-outcome"),
        contentAlignment = Alignment.Center,
    ) { Text(o.text, color = ResultColors.ink(state), fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
}

/** The picture: a fixed frame while it loads, nothing at all when it can't (offline and never seen). */
@Composable
private fun Picture(photo: GeoPhoto, full: Boolean, load: suspend (String) -> ImageBitmap?) {
    // null = loading; an empty Result = it can't be shown.
    val loaded by produceState<Result<ImageBitmap?>?>(null, photo.file) { value = null; value = runCatching { load(photo.file) } }
    val image = loaded?.getOrNull()
    if (loaded != null && image == null) return
    val uri = LocalUriHandler.current
    val h by androidx.compose.animation.core.animateDpAsState(if (full) 208.dp else 150.dp, label = "geo-photo")
    Box(Modifier.fillMaxWidth().height(h).clip(RoundedCornerShape(12.dp)).background(lerp(Lab.colors.card, Lab.colors.ink, 0.08f)).testTag("geo-photo")) {
        if (image != null) Image(image, contentDescription = photo.shows, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alignment = BiasAlignment(0f, -0.44f))
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.72f))))
                .padding(start = 11.dp, end = 11.dp, top = 24.dp, bottom = 7.dp),
        ) {
            Text(photo.shows, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            Text(
                GeographyExplore.credit(photo), Modifier.bouncyClickable { runCatching { uri.openUri(photo.source) } }.testTag("geo-photo-credit"),
                color = Color.White.copy(alpha = 0.88f), fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

// ------------------------------------------------------------------------------------------- the end of a round

@Composable
private fun PlaceChip(id: String, mark: String?, onOpen: (String) -> Unit) {
    val p = Geography.place(id) ?: return
    val state = when (mark) { "missed" -> ResultState.WRONG; "hinted" -> ResultState.CLOSE; else -> null }
    val shape = RoundedCornerShape(12.dp)
    Column(
        Modifier.heightIn(min = 46.dp).clip(shape).background(state?.let { lerp(Lab.colors.card, ResultColors.tone(it), 0.1f) } ?: Lab.colors.card)
            .border(1.dp, state?.let { ResultColors.tone(it).copy(alpha = 0.5f) } ?: Lab.colors.cardBorder, shape)
            .bouncyClickable { onOpen(id) }.padding(horizontal = 12.dp, vertical = 4.dp).testTag("geo-${mark ?: "place"}-$id")
            .semantics(mergeDescendants = true) { contentDescription = "${p.hanzi} ${p.pinyin}" },
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Text(p.hanzi, color = state?.let { ResultColors.ink(it) } ?: Lab.colors.ink, fontSize = 17.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold)
        Text(p.pinyin, color = Lab.colors.muted, fontSize = 12.sp, lineHeight = 15.sp)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PlaceGroup(title: String?, ids: List<String>, mark: String?, tag: String, onOpen: (String) -> Unit) {
    if (title != null) Text(title, color = Lab.colors.muted, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    FlowRow(Modifier.fillMaxWidth().testTag(tag), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
        for (id in ids) PlaceChip(id, mark, onOpen)
    }
}

/** The summary on the sheet: the score, "Practise these N", what he needed help with, what the round counted for. */
@Composable
internal fun GeoEnd(ui: GeographyUi, actions: GeographyActions) {
    val round = ui.round!!
    val s = remember(round) { Geography.summary(round) }
    val practice = round.practice == true
    // The stage as of the day this round counted for, before and after it (a practice round counts for nothing).
    val day = ui.results.firstOrNull { it.started_at == round.startedAt && it.kind == round.kind && it.scope == round.scope }?.study_day ?: ui.today
    val after = Geography.stageStatus(ui.results, round.kind, round.scope, day)
    val before = ui.before ?: after
    val next = if (practice) null else Geography.suggested(ui.results, ui.today)?.takeIf { !(it.kind == round.kind && it.scope == round.scope) }
    val help = Geography.practiceIds(s)
    val open = { id: String -> actions.onOpenPlace(id, "chip") }
    GeoExploreFrame(
        title = scopeTitle(round), subtitle = null, kind = round.kind, scope = round.scope, round = round, marks = remember(round) { Geography.marks(round, end = true) },
        ui = ui, actions = actions, onBack = actions.onDone,
        footer = {
            SecondaryPill("Done", Modifier.weight(if (next != null) 0.85f else 1f).height(52.dp).testTag("geo-done"), horizontalPadding = 8.dp, onClick = actions.onDone)
            val again = { if (practice) actions.onPractise(round.required) else actions.onStart(round.kind, round.scope, false) }
            if (practice) {
                SecondaryPill("↻ Again", Modifier.weight(1f).height(52.dp).testTag("geo-again"), horizontalPadding = 8.dp, onClick = again)
                PrimaryPill("▶ All ${Geography.stageLabel(round.kind, round.scope).count}", Modifier.weight(1.3f).height(52.dp).testTag("geo-whole"), onClick = { actions.onStart(round.kind, round.scope, false) })
            } else if (next != null) {
                SecondaryPill("↻ Again", Modifier.weight(1f).height(52.dp).testTag("geo-again"), horizontalPadding = 8.dp, onClick = again)
                PrimaryPill(
                    "Next: ${Geography.stageLabel(next.kind, next.scope).title} →", Modifier.weight(1.75f).height(52.dp).testTag("geo-next"), horizontalPadding = 12.dp,
                    onClick = { actions.onStart(next.kind, next.scope, true) },
                )
            } else {
                PrimaryPill("↻ Again", Modifier.weight(1f).height(52.dp).testTag("geo-again"), horizontalPadding = 8.dp, onClick = again)
            }
        },
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.weight(1f).testTag("geo-score").semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Text("${s.unaided.size + s.hinted.size}", color = Lab.colors.ink, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                Text("/ ${s.total}", Modifier.padding(bottom = 5.dp), color = Lab.colors.muted, fontSize = 18.sp)
                Text(Geography.endHeadline(round), Modifier.padding(bottom = 6.dp), color = Lab.colors.ink, fontSize = 15.sp, lineHeight = 18.sp)
            }
            if (help.isNotEmpty()) {
                // Blue, not a second filled button like the footer's: that one leads on.
                Box(
                    Modifier.heightIn(min = 46.dp).clip(CircleShape).background(ResultColors.tone(ResultState.PENDING)).bouncyClickable { actions.onPractise(help) }
                        .padding(horizontal = 16.dp).testTag("geo-practise").semantics(mergeDescendants = true) {},
                    contentAlignment = Alignment.Center,
                ) { Text(if (help.size == 1) "Practise this one" else "Practise these ${help.size}", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }
            }
        }
        Row(Modifier.testTag("geo-stats").semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Swatch(ResultState.RIGHT, "${s.unaided.size} unaided")
            Swatch(ResultState.CLOSE, "${s.hinted.size} with a hint")
            Swatch(ResultState.WRONG, "${s.missed.size} missed")
        }
        if (s.missed.isNotEmpty()) PlaceGroup("To learn", s.missed, "missed", "geo-missed", open)
        if (s.hinted.isNotEmpty()) PlaceGroup("With a hint", s.hinted, "hinted", "geo-hinted", open)
        if (practice) {
            Text("Practice — it isn’t kept, so it doesn’t change your perfect days.", Modifier.testTag("geo-practice-note"), color = Lab.colors.muted, fontSize = 14.sp, lineHeight = 20.sp)
        } else {
            Mastery(after, Geography.endLine(before, after, s.perfect, day))
        }
        Text("Tap any place on the map to see what’s there.", color = Lab.colors.muted, fontSize = 14.sp)
    }
    if (s.perfect) ConfettiRain(key = "geo-${round.startedAt}", colors = Palette.Confetti)
}

/** 🔎 The same map without playing: every name showing, nothing counted. */
@Composable
internal fun GeoExploreScreen(ui: GeographyUi, actions: GeographyActions) {
    val (kind, scope) = ui.explore!!
    val label = Geography.stageLabel(kind, scope)
    GeoExploreFrame(
        title = "🔎 ${label.title}", subtitle = label.sub, kind = kind, scope = scope, round = null, marks = emptyMap(), ui = ui, actions = actions, onBack = actions.onDone,
        footer = {
            SecondaryPill("Done", Modifier.weight(1f).height(52.dp).testTag("geo-done"), onClick = actions.onDone)
            PrimaryPill("▶ Play this stage", Modifier.weight(1.5f).height(52.dp).testTag("geo-explore-play"), onClick = { actions.onStart(kind, scope, false) })
        },
    ) {
        Text("Tap a place on the map, or pick one here.", color = Lab.colors.muted, fontSize = 14.sp)
        PlaceGroup(null, remember(kind, scope) { GeographyExplore.order(kind, scope) }, null, "geo-places") { actions.onOpenPlace(it, "chip") }
    }
}
