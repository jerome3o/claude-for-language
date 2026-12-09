package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ClipWindow
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ContextState
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealClipPlayer
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesOffline
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/*
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md; web components/realVoices/RealVoices.tsx):
 * - [RealVoicesSection]: "🎧 Heard in your audio (N)" — compact rows like the example sentences: ▶ the sentence,
 *   the text over one muted line (English · source), "Word" (the word alone) and ⋯ (＋ More context, Open in
 *   source); his own voice last, behind "Your own voice (N)".
 *   The explorer's Word view, the Add screen and every card's answer side (study + homework pass).
 * - A listening card's question side has its real rows inside "Listen in context" (ui/study/ListenContextUi.kt):
 *   audio only, never the text or the title.
 * Stateless content ([RealVoicesContent]) + hosts that load / play.
 */

sealed interface RealVoicesState {
    data object Loading : RealVoicesState
    data object Offline : RealVoicesState
    data class Error(val message: String) : RealVoicesState
    data class Ready(val matches: List<RealVoiceMatch>) : RealVoicesState
}

/** One row's "＋ More context": how far it is open and the neighbouring segments loaded so far. */
data class RowContext(
    val state: ContextState = RealVoices.NO_CONTEXT,
    val segments: Map<Int, RealVoiceSegment> = emptyMap(),
    val busy: Boolean = false,
    val error: String? = null,
)

data class RealVoicesUi(
    val state: RealVoicesState = RealVoicesState.Loading,
    val context: Map<String, RowContext> = emptyMap(),
    val playing: String? = null,
    val notice: String? = null,
    val open: Boolean = true,
    val showEmpty: Boolean = false,
    /** "Your own voice (N)" is open. */
    val ownOpen: Boolean = false,
    /** The rows the card's question played (match ids), first. */
    val firstIds: List<String> = emptyList(),
    /** Lessons first, then conversations, podcasts / uploads, videos (core RealVoices.sourceTier). */
    val byTier: Boolean = false,
    /** Rows (match ids) whose text is open in full — a tap on the text (never kept). */
    val expanded: Set<String> = emptySet(),
)

class RealVoicesActions(
    val onToggle: () -> Unit = {},
    val onToggleOwn: () -> Unit = {},
    val onPlay: (id: String, match: RealVoiceMatch, window: ClipWindow, what: String) -> Unit = { _, _, _, _ -> },
    val onMoreContext: (RealVoiceMatch) -> Unit = {},
    /** Open the source at the line; `via` = link (the row's source line) / menu (⋯) / watch (a video row's ▶). */
    val onOpen: (RealVoiceMatch, String) -> Unit = { _, _ -> },
    /** A tap on the row's text: open it in full / close it again. */
    val onToggleText: (RealVoiceMatch) -> Unit = {},
)

/** The segments shown around a match (before, after) for its context state. */
fun shownContext(m: RealVoiceMatch, ctx: RowContext?): Pair<List<RealVoiceSegment>, List<RealVoiceSegment>> {
    val c = ctx ?: return emptyList<RealVoiceSegment>() to emptyList()
    val r = RealVoices.contextRange(m.segment.i, c.state, m.segment_count)
    val all = (r.fromI..r.toI).mapNotNull { i -> if (i == m.segment.i) null else c.segments[i] }
    return all.filter { it.i < m.segment.i } to all.filter { it.i > m.segment.i }
}

/** The other voices in order (the question's rows first; by tier when asked) and his own lines (web RealVoicesSection). */
fun sectionRows(matches: List<RealVoiceMatch>, firstIds: List<String>, byTier: Boolean): Pair<List<RealVoiceMatch>, List<RealVoiceMatch>> {
    val (others, own) = RealVoices.splitOwnVoice(matches)
    fun firstRank(m: RealVoiceMatch) = firstIds.indexOf(m.id).let { if (it < 0) 1_000_000 else it }
    val sorted = others.withIndex().sortedWith(
        compareBy<IndexedValue<RealVoiceMatch>> { firstRank(it.value) }.thenBy { if (byTier) RealVoices.sourceTier(it.value) else 0 }.thenBy { it.index },
    ).map { it.value }
    return sorted to own
}

@Composable
fun RealVoicesContent(ui: RealVoicesUi, actions: RealVoicesActions, modifier: Modifier = Modifier) {
    val all = (ui.state as? RealVoicesState.Ready)?.matches.orEmpty()
    val (matches, own) = sectionRows(all, ui.firstIds, ui.byTier)
    Column(modifier.fillMaxWidth().testTag("real-voices-section")) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 44.dp).bouncyClickable(onClick = actions.onToggle),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "🎧 Heard in your audio" + if (matches.isNotEmpty()) " (${matches.size})" else "",
                style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f),
            )
            Text(if (ui.open) "▾" else "▸", color = Lab.colors.muted)
        }
        if (!ui.open) return@Column
        when (val s = ui.state) {
            RealVoicesState.Loading -> Muted("Looking through your podcasts and videos…")
            RealVoicesState.Offline -> Muted("Needs a connection.")
            is RealVoicesState.Error -> Muted(s.message)
            is RealVoicesState.Ready -> if (s.matches.isEmpty()) Muted("Not in your podcasts or videos yet.", Modifier.testTag("real-voices-empty"))
        }
        ui.notice?.let { Muted(it) }
        // Compact rows with a hairline between them (like the example sentences), never a box per match.
        if (matches.isNotEmpty()) HorizontalDivider(color = Lab.colors.cardBorder, thickness = 0.5.dp)
        for (m in matches) RealVoiceRow(m, ui.context[m.id], ui.playing, actions, m.id in ui.expanded)
        if (own.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().padding(top = 8.dp).heightIn(min = 44.dp).bouncyClickable(onClick = actions.onToggleOwn).testTag("real-voices-own-toggle"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Your own voice (${own.size})", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(if (ui.ownOpen) "▾" else "▸", color = Lab.colors.muted)
            }
            if (ui.ownOpen) {
                HorizontalDivider(color = Lab.colors.cardBorder, thickness = 0.5.dp)
                for (m in own) RealVoiceRow(m, ui.context[m.id], ui.playing, actions, m.id in ui.expanded)
            }
        }
    }
}

@Composable
private fun Muted(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = modifier.padding(vertical = 4.dp))
}

/**
 * One match, compact like the example-sentence rows (web `RealVoiceRow`; Jerome, Dec 2026: "these blocks are huge …
 * like one line, basically … hide extra stuff in a dot menu"): the round ▶ plays the sentence (with its context once
 * opened), the text with the word marked (two lines at most) over ONE small muted line — the English, then the source
 * (core RealVoices.compactSourceLine; "🎓 …" on a moment of the card's own lesson) — a small "Word" chip (the word
 * alone) and ⋯ (＋ More context, Open in source). A hairline under each row, never a box; context opens inline.
 */
@Composable
private fun RealVoiceRow(m: RealVoiceMatch, ctx: RowContext?, playing: String?, actions: RealVoicesActions, expanded: Boolean = false) {
    val (before, after) = shownContext(m, ctx)
    val first = before.firstOrNull() ?: m.segment
    val last = after.lastOrNull() ?: m.segment
    val hasContext = before.isNotEmpty() || after.isNotEmpty()
    val badge = RealVoices.lessonBadge(m)
    val wordId = "${m.id}:word"
    val sentId = "${m.id}:sentence"
    val audio = RealVoices.isAudioPlayable(m.playable)
    val canMore = RealVoices.canExpandContext(m.segment.i, ctx?.state ?: RealVoices.NO_CONTEXT, m.segment_count)
    var menu by remember(m.id) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().testTag("real-voice-row")) {
        for (s in before) ContextLine(s)
        Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            // ▶: the card's one round play button (a 36dp circle with a hairline in a 44dp target).
            val sentPlaying = playing == sentId
            if (audio || m.playable == "youtube") {
                val label = when {
                    !audio -> "Watch the line"
                    sentPlaying -> "Stop"
                    hasContext -> "Play with context"
                    else -> "Play the sentence"
                }
                Box(
                    Modifier.size(44.dp).clickable(onClickLabel = label) {
                        if (audio) actions.onPlay(sentId, m, RealVoices.sentenceWindow(first, last), if (hasContext) "context" else "sentence")
                        else actions.onOpen(m, "watch")
                    }.testTag(if (audio) "real-voice-play-sentence" else "real-voice-watch"),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        Modifier.size(36.dp).clip(CircleShape)
                            .background(if (sentPlaying) Lab.colors.accentSoft else Lab.colors.card)
                            .border(1.dp, if (sentPlaying) Lab.colors.accent.copy(alpha = 0.45f) else Lab.colors.cardBorder, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (sentPlaying) Text("■", color = Lab.colors.accent, fontSize = 14.sp)
                        else Icon(Icons.Filled.PlayArrow, label, tint = Lab.colors.ink, modifier = Modifier.size(20.dp))
                    }
                }
            } else Spacer(Modifier.width(44.dp))
            // Tap the text to read it all (web the same; Jerome, Dec 2026: "often it's hidden at the end of a sentence …
            // if I clicked on it … it would expand out"): collapsed, the Chinese is two lines — a window around the match
            // when it lies past them (core RealVoices.snippet, its budget from the line's width) — and the English line
            // two; open, both whole. The whole text block is the hit box (not the source link).
            val zhStyle = MaterialTheme.typography.titleMedium
            val fontPx = with(LocalDensity.current) { zhStyle.fontSize.toPx() }
            var zhWidth by remember(m.id) { mutableIntStateOf(0) }
            var zhOver by remember(m.id) { mutableStateOf(false) }
            var metaOver by remember(m.id) { mutableStateOf(false) }
            val snip = RealVoices.snippet(m.segment.text, m.char_start, m.char_end, RealVoices.snippetChars(zhWidth.toDouble(), fontPx.toDouble()))
            val canExpand = expanded || zhOver || metaOver || snip.cutStart || snip.cutEnd
            // A tap anywhere on the text block (the source link takes its own taps first); TalkBack: a button on the
            // Chinese line, with expand / collapse.
            val onToggleText = rememberUpdatedState(actions.onToggleText)
            val tapMod = if (!canExpand) Modifier else Modifier.pointerInput(m.id) { detectTapGestures(onTap = { onToggleText.value(m) }) }
            val zhSemantics = if (!canExpand) Modifier else Modifier
                .semantics(mergeDescendants = true) {
                    role = Role.Button
                    onClick(label = if (expanded) "Show less" else "Show the whole line") { actions.onToggleText(m); true }
                    stateDescription = if (expanded) "Expanded" else "Collapsed"
                    if (expanded) collapse { actions.onToggleText(m); true } else expand { actions.onToggleText(m); true }
                }
                .testTag("real-voice-expand")
            Column(Modifier.weight(1f).heightIn(min = 44.dp).then(tapMod).padding(start = 4.dp, end = 4.dp), verticalArrangement = Arrangement.Center) {
                val parts = if (expanded) RealVoices.splitAtMatch(m.segment.text, m.char_start, m.char_end)
                else RealVoices.splitAtMatch(snip.text, snip.markStart, snip.markEnd)
                Row(zhSemantics, verticalAlignment = Alignment.Bottom) {
                    Text(
                        buildAnnotatedString {
                            append(parts[0])
                            withStyle(SpanStyle(background = Lab.colors.accentSoft, fontWeight = FontWeight.SemiBold)) { append(parts[1]) }
                            append(parts[2])
                        },
                        style = zhStyle, fontWeight = FontWeight.Normal, color = Lab.colors.ink,
                        maxLines = if (expanded) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis,
                        onTextLayout = { if (!expanded) zhOver = it.hasVisualOverflow },
                        modifier = Modifier.weight(1f).onSizeChanged { zhWidth = it.width }.testTag("real-voice-zh"),
                    )
                    // The "more" chevron, small and muted, at the end of the Chinese lines.
                    if (canExpand) Text(if (expanded) "▴" else "▾", fontSize = 13.sp, color = Lab.colors.muted, modifier = Modifier.padding(start = 2.dp, bottom = 3.dp))
                }
                // The source line is the link to it, at that moment (web the same): underlined, the row stays compact.
                val canOpen = RealVoices.canOpenSource(m)
                val source = if (canOpen) RealVoices.sourceLinkText(m) else RealVoices.compactSourceLine(m)
                Text(
                    buildAnnotatedString {
                        m.segment.english?.takeIf { it.isNotBlank() }?.let {
                            withStyle(SpanStyle(color = Lab.colors.ink.copy(alpha = 0.8f))) { append(it) }
                            append(" · ")
                        }
                        val text = if (badge != null) "${if (m.kind == "call") "🎓" else "✨"} $source" else source
                        val style = if (badge != null) SpanStyle(color = Lab.colors.accent, fontWeight = FontWeight.SemiBold) else SpanStyle()
                        if (canOpen) {
                            withLink(
                                LinkAnnotation.Clickable(
                                    "source",
                                    TextLinkStyles(style.copy(textDecoration = TextDecoration.Underline)),
                                ) { actions.onOpen(m, "link") },
                            ) { append(text) }
                        } else withStyle(style) { append(text) }
                    },
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                    maxLines = if (expanded) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis,
                    onTextLayout = { if (!expanded) metaOver = it.hasVisualOverflow },
                    modifier = Modifier.padding(top = 1.dp).then(if (badge != null) Modifier.testTag("real-voice-lesson-badge") else Modifier)
                        .then(if (canOpen) Modifier.testTag("real-voice-source-link") else Modifier),
                )
            }
            if (audio) {
                val wordPlaying = playing == wordId
                Box(
                    Modifier.heightIn(min = 44.dp).clickable(onClickLabel = "Play the word alone") { actions.onPlay(wordId, m, RealVoices.wordWindow(m), "word") }
                        .testTag("real-voice-play-word"),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        (if (wordPlaying) "■" else "Word") + if (m.approx) " ≈" else "",
                        style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold,
                        color = if (wordPlaying) Lab.colors.accent else Lab.colors.muted,
                        modifier = Modifier.clip(RoundedCornerShape(50))
                            .background(if (wordPlaying) Lab.colors.accentSoft else Lab.colors.card)
                            .border(1.dp, if (wordPlaying) Lab.colors.accent.copy(alpha = 0.45f) else Lab.colors.cardBorder, RoundedCornerShape(50))
                            .padding(horizontal = 10.dp, vertical = 4.dp),
                    )
                }
            }
            Box {
                Box(
                    Modifier.size(width = 36.dp, height = 44.dp).clip(RoundedCornerShape(8.dp)).clickable(onClickLabel = "More for this line") { menu = true }
                        .testTag("real-voice-menu"),
                    contentAlignment = Alignment.Center,
                ) {
                    if (ctx?.busy == true) CircularProgressIndicator(Modifier.size(14.dp), color = Lab.colors.accent, strokeWidth = 2.dp)
                    else Text("⋯", color = Lab.colors.muted, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Lab.colors.card) {
                    if (canMore) DropdownMenuItem(
                        text = { Text("＋ More context") },
                        enabled = ctx?.busy != true,
                        onClick = { menu = false; actions.onMoreContext(m) },
                        modifier = Modifier.testTag("real-voice-more-context"),
                    )
                    if (RealVoices.canOpenSource(m)) DropdownMenuItem(
                        text = { Text("Open in source · ${RealVoices.formatTime(m.segment.start_ms)} ›") },
                        onClick = { menu = false; actions.onOpen(m, "menu") },
                        modifier = Modifier.testTag("real-voice-open"),
                    )
                    HorizontalDivider(color = Lab.colors.cardBorder, thickness = 0.5.dp)
                    Text(
                        RealVoices.sourceLine(m) + (m.segment.speaker?.takeIf { m.kind != "call" }?.let { " · speaker $it" } ?: ""),
                        style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted,
                        modifier = Modifier.widthIn(max = 260.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                }
            }
        }
        for (s in after) ContextLine(s)
        ctx?.error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(start = 48.dp, bottom = 4.dp)) }
        HorizontalDivider(color = Lab.colors.cardBorder, thickness = 0.5.dp)
    }
}

/** ＋ More context: a neighbouring line, inline at the text edge. */
@Composable
private fun ContextLine(s: RealVoiceSegment) {
    Text(s.text, fontSize = 15.sp, lineHeight = 21.sp, color = Lab.colors.muted, modifier = Modifier.padding(start = 48.dp, top = 2.dp, bottom = 2.dp).testTag("real-voice-context"))
}

// ── Hosts ──────────────────────────────────────────────────────────────────

/** Loads the search cache-first (fresh within 6 h, else the server) for [query]. */
@Composable
private fun rememberRealVoiceSearch(app: LabApp?, query: String, enabled: Boolean, where: String, noteId: String? = null): RealVoicesState {
    var state by remember(query, noteId) { mutableStateOf<RealVoicesState>(RealVoicesState.Loading) }
    LaunchedEffect(query, enabled, noteId) {
        if (!enabled || query.isBlank()) return@LaunchedEffect
        val cached = RealVoicesStore.cached(app, query, noteId)
        if (cached != null) state = RealVoicesState.Ready(cached.first.matches)
        if (cached?.second == true) {
            Analytics.track("real_voices.search", mapOf("where" to where, "results" to cached.first.matches.size, "cached" to true))
            return@LaunchedEffect
        }
        if (app == null) {
            if (cached == null) state = RealVoicesState.Offline
            return@LaunchedEffect
        }
        try {
            val r = RealVoicesStore.search(app, query, noteId = noteId)
            state = RealVoicesState.Ready(r.matches)
            Analytics.track("real_voices.search", mapOf("where" to where, "results" to r.matches.size, "cached" to false))
        } catch (e: Throwable) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            if (cached == null) state = if (e is RealVoicesOffline) RealVoicesState.Offline else RealVoicesState.Error(e.message ?: "Search failed")
        }
    }
    return state
}

/** One clip player for a host, released when it leaves the screen. */
@Composable
internal fun rememberClipPlayer(): RealClipPlayer {
    val player = remember { RealClipPlayer() }
    DisposableEffect(player) { onDispose { player.release() } }
    return player
}

/**
 * "🎧 Heard in your audio" for [query] (nothing while the setting is off; nothing when there is no
 * match unless [showEmpty]). [onOpen] opens a match in its source (the Lab app's podcast player /
 * Watch, `RealVoices.sourcePath`).
 */
/**
 * …[collapsed] null = a card's answer side: always starts collapsed with its count (Dec 2026: the example sentences
 * come first for him); a tap opens it; [firstIds] = the rows the card's question played,
 * first; [byTier] = lessons first.
 */
@Composable
fun RealVoicesSection(app: LabApp?, query: String, where: String, onOpen: (String) -> Unit, modifier: Modifier = Modifier, collapsed: Boolean? = false, showEmpty: Boolean = false, noteId: String? = null, firstIds: List<String> = emptyList(), byTier: Boolean = false) {
    val enabled by RealVoicesStore.enabled.collectAsState()
    if (!enabled || query.isBlank()) return
    val state = rememberRealVoiceSearch(app, query, true, where, noteId)
    val player = rememberClipPlayer()
    val playing by player.playing.collectAsState()
    val scope = rememberCoroutineScope()
    var openChoice by remember(query) { mutableStateOf(collapsed?.let { !it }) }
    var ownOpen by remember(query) { mutableStateOf(false) }
    var context by remember(query) { mutableStateOf(mapOf<String, RowContext>()) }
    var notice by remember(query) { mutableStateOf<String?>(null) }
    var expanded by remember(query) { mutableStateOf(setOf<String>()) }
    val ready = state as? RealVoicesState.Ready
    if (!showEmpty && (state is RealVoicesState.Offline || state is RealVoicesState.Error || (ready != null && ready.matches.isEmpty()))) return
    val open = openChoice ?: false
    RealVoicesContent(
        RealVoicesUi(state, context, playing, notice, open, showEmpty, ownOpen, firstIds, byTier, expanded),
        RealVoicesActions(
            onToggle = { openChoice = !open },
            onToggleOwn = { ownOpen = !ownOpen },
            onPlay = { id, m, w, what -> if (app != null) playClip(app, scope, player, id, m, w, what, where) { notice = it } },
            onMoreContext = { m ->
                val cur = context[m.id] ?: RowContext()
                val next = RealVoices.expandContext(cur.state)
                val r = RealVoices.contextRange(m.segment.i, next, m.segment_count)
                context = context + (m.id to cur.copy(busy = true, error = null))
                scope.launch {
                    val updated = try {
                        val have = cur.segments + (m.segment.i to m.segment)
                        val segs = if (r.fromI in have && r.toI in have) have else have + RealVoicesStore.segments(app ?: throw RealVoicesOffline(), m.src, r.fromI, r.toI).segments.associateBy { it.i }
                        Analytics.track("real_voices.context", mapOf("steps" to next.before, "kind" to m.kind))
                        cur.copy(state = next, segments = segs, busy = false)
                    } catch (e: Throwable) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        cur.copy(busy = false, error = if (e is RealVoicesOffline) "More context needs a connection." else (e.message ?: "Couldn't load more"))
                    }
                    context = context + (m.id to updated)
                }
            },
            onOpen = { m, via ->
                Analytics.track("real_voices.open_source", mapOf("kind" to m.kind, "where" to where, "via" to via))
                onOpen(RealVoices.sourcePath(m.kind, m.source_id, m.segment.start_ms.toDouble(), "lab"))
            },
            onToggleText = { m ->
                if (m.id in expanded) expanded = expanded - m.id
                else {
                    expanded = expanded + m.id
                    Analytics.track("real_voices.row_expand", mapOf("where" to where))
                }
            },
        ),
        modifier,
    )
}

/**
 * "⟲ Hear around it" (a listening card's question side, core RealVoices.hearAroundRun): the line with the segment
 * before and after as ONE clip, audio only — the window worked out from the server's segments and kept on the phone,
 * the clip kept like any (so it plays again offline); never fetched and offline: "Needs a connection". A `seek` source
 * streams (online only). On the playback bus; never while the microphone is open.
 */
internal fun playAround(app: LabApp, scope: kotlinx.coroutines.CoroutineScope, player: RealClipPlayer, id: String, m: RealVoiceMatch, question: Boolean, where: String, notice: (String?) -> Unit) {
    notice(null)
    if (player.playing.value == id) {
        player.stop()
        return
    }
    PlaybackBus.stopAll()
    if (!PlaybackBus.mayPlay()) return
    scope.launch {
        try {
            val around = RealVoicesStore.aroundWindow(app, m, question)
            if (m.playable == "seek" && m.media_path != null) {
                if (!app.online.value) throw RealVoicesOffline()
                val url = app.repo.api.baseUrl + m.media_path
                if (!player.playStream(id, app, url, app.repo.api.mediaHeaders(url), around.from, around.to)) notice("The audio couldn't play")
                else Analytics.track("real_voices.hear_around", mapOf("kind" to m.kind, "where" to where, "segments" to around.segments, "cached" to false))
                return@launch
            }
            val (file, cached) = RealVoicesStore.clip(app, m.src, around.window)
            if (!player.play(id, file)) notice("The clip couldn't play")
            else Analytics.track("real_voices.hear_around", mapOf("kind" to m.kind, "where" to where, "segments" to around.segments, "cached" to cached))
        } catch (e: Throwable) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            notice(if (e is RealVoicesOffline) "Needs a connection — the lines around it aren't on the phone yet." else (e.message ?: "It didn't play"))
        }
    }
}

internal fun playClip(app: LabApp, scope: kotlinx.coroutines.CoroutineScope, player: RealClipPlayer, id: String, m: RealVoiceMatch, w: ClipWindow, what: String, where: String, notice: (String?) -> Unit) {
    notice(null)
    if (player.playing.value == id) {
        player.stop()
        return
    }
    // One sound at a time: whatever else plays stops first.
    PlaybackBus.stopAll()
    if (!PlaybackBus.mayPlay()) return
    // A file that can't be cut (an .m4a upload): streamed and played by seeking (needs a connection).
    if (m.playable == "seek" && m.media_path != null) {
        if (!app.online.value) { notice("Needs a connection — this audio plays from the server."); return }
        val url = app.repo.api.baseUrl + m.media_path
        if (!player.playStream(id, app, url, app.repo.api.mediaHeaders(url), w.from, w.to)) notice("The audio couldn't play")
        else Analytics.track("real_voices.play", mapOf("what" to what, "kind" to m.kind, "where" to where, "cached" to false))
        return
    }
    scope.launch {
        try {
            val (file, cached) = RealVoicesStore.clip(app, m.src, w)
            if (!player.play(id, file)) notice("The clip couldn't play")
            else Analytics.track("real_voices.play", mapOf("what" to what, "kind" to m.kind, "where" to where, "cached" to cached))
        } catch (e: Throwable) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            notice(if (e is RealVoicesOffline) "Needs a connection — this clip isn't on the phone yet." else (e.message ?: "The clip didn't play"))
        }
    }
}
