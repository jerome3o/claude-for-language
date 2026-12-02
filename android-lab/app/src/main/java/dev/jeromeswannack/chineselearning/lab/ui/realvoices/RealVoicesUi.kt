package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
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
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/*
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md; web components/realVoices/RealVoices.tsx):
 * - [RealVoicesSection]: "🎧 Heard in your audio (N)" — each match with ▶ the word alone, ▶ the
 *   sentence, ＋ More context, the source line and Open ›. The explorer's Word view, the Add screen
 *   and a listening card's answer side.
 * - [RealVoiceQuestionRows]: a listening card's question side — audio only, "🎧 Real · podcast",
 *   never the text or the title.
 * Stateless content ([RealVoicesContent], [RealVoiceQuestionContent]) + hosts that load / play.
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
)

class RealVoicesActions(
    val onToggle: () -> Unit = {},
    val onPlay: (id: String, match: RealVoiceMatch, window: ClipWindow, what: String) -> Unit = { _, _, _, _ -> },
    val onMoreContext: (RealVoiceMatch) -> Unit = {},
    val onOpen: (RealVoiceMatch) -> Unit = {},
)

/** The segments shown around a match (before, after) for its context state. */
fun shownContext(m: RealVoiceMatch, ctx: RowContext?): Pair<List<RealVoiceSegment>, List<RealVoiceSegment>> {
    val c = ctx ?: return emptyList<RealVoiceSegment>() to emptyList()
    val r = RealVoices.contextRange(m.segment.i, c.state, m.segment_count)
    val all = (r.fromI..r.toI).mapNotNull { i -> if (i == m.segment.i) null else c.segments[i] }
    return all.filter { it.i < m.segment.i } to all.filter { it.i > m.segment.i }
}

@Composable
fun RealVoicesContent(ui: RealVoicesUi, actions: RealVoicesActions, modifier: Modifier = Modifier) {
    val matches = (ui.state as? RealVoicesState.Ready)?.matches.orEmpty()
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
        for (m in matches) {
            Spacer(Modifier.padding(top = 8.dp))
            RealVoiceRow(m, ui.context[m.id], ui.playing, actions)
        }
    }
}

@Composable
private fun Muted(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = modifier.padding(vertical = 4.dp))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RealVoiceRow(m: RealVoiceMatch, ctx: RowContext?, playing: String?, actions: RealVoicesActions) {
    val (before, after) = shownContext(m, ctx)
    val shape = RoundedCornerShape(14.dp)
    val first = before.firstOrNull() ?: m.segment
    val last = after.lastOrNull() ?: m.segment
    val hasContext = before.isNotEmpty() || after.isNotEmpty()
    val badge = RealVoices.lessonBadge(m)
    Column(
        Modifier.fillMaxWidth().clip(shape).background(if (badge != null) Lab.colors.accentSoft.copy(alpha = 0.35f) else Lab.colors.card)
            .border(1.dp, if (badge != null) Lab.colors.accent.copy(alpha = 0.55f) else Lab.colors.cardBorder, shape).padding(12.dp).testTag("real-voice-row"),
    ) {
        badge?.let { Text(it, style = MaterialTheme.typography.labelLarge, color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 4.dp).testTag("real-voice-lesson-badge")) }
        for (s in before) Text(s.text, fontSize = 15.sp, color = Lab.colors.muted, modifier = Modifier.padding(vertical = 2.dp).testTag("real-voice-context"))
        val parts = RealVoices.splitAtMatch(m.segment.text, m.char_start, m.char_end)
        Text(
            buildAnnotatedString {
                append(parts[0])
                withStyle(SpanStyle(background = Lab.colors.accentSoft, fontWeight = FontWeight.SemiBold)) { append(parts[1]) }
                append(parts[2])
            },
            fontSize = 19.sp, lineHeight = 28.sp, color = Lab.colors.ink,
        )
        m.segment.english?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(top = 2.dp)) }
        for (s in after) Text(s.text, fontSize = 15.sp, color = Lab.colors.muted, modifier = Modifier.padding(vertical = 2.dp).testTag("real-voice-context"))
        FlowRow(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val wordId = "${m.id}:word"
            val sentId = "${m.id}:sentence"
            if (RealVoices.isAudioPlayable(m.playable)) {
                PrimaryPill(
                    (if (playing == wordId) "■ " else "▶ ") + parts[1] + if (m.approx) " ≈" else "",
                    Modifier.testTag("real-voice-play-word"),
                ) { actions.onPlay(wordId, m, RealVoices.wordWindow(m), "word") }
                SecondaryPill(
                    (if (playing == sentId) "■ " else "▶ ") + if (hasContext) "With context" else "Sentence",
                    Modifier.testTag("real-voice-play-sentence"), horizontalPadding = 14.dp, fontSize = 15.sp,
                ) { actions.onPlay(sentId, m, RealVoices.sentenceWindow(first, last), if (hasContext) "context" else "sentence") }
            }
            if (m.playable == "youtube") {
                SecondaryPill("▶ Watch the line", Modifier.testTag("real-voice-watch"), horizontalPadding = 14.dp, fontSize = 15.sp) { actions.onOpen(m) }
            }
            if (RealVoices.canExpandContext(m.segment.i, ctx?.state ?: RealVoices.NO_CONTEXT, m.segment_count)) {
                SecondaryPill(if (ctx?.busy == true) "…" else "＋ More context", Modifier.testTag("real-voice-more-context"), enabled = ctx?.busy != true, horizontalPadding = 14.dp, fontSize = 15.sp) { actions.onMoreContext(m) }
            }
        }
        ctx?.error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                RealVoices.KIND_LABELS[m.kind] ?: m.kind,
                style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Lab.colors.faint).padding(horizontal = 8.dp, vertical = 2.dp),
            )
            Spacer(Modifier.width(8.dp))
            Text(
                RealVoices.sourceLine(m) + (m.segment.speaker?.takeIf { m.kind != "call" }?.let { " · speaker $it" } ?: ""),
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            Text(
                "Open ›", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                modifier = Modifier.heightIn(min = 44.dp).bouncyClickable { actions.onOpen(m) }.padding(start = 8.dp, top = 12.dp).testTag("real-voice-open"),
            )
        }
    }
}

/** The question side's rows (stateless). */
@Composable
fun RealVoiceQuestionContent(rows: List<RealVoiceMatch>, playing: String?, played: Set<String>, notice: String?, onPlay: (id: String, match: RealVoiceMatch, window: ClipWindow, what: String) -> Unit, modifier: Modifier = Modifier) {
    if (rows.isEmpty()) return
    Column(modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("real-voice-question"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (m in rows) {
            val sentId = "${m.id}:sentence"
            val wordId = "${m.id}:word"
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 8.dp).testTag("real-voice-question-row"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(RealVoices.questionRowLabel(m.kind, m.label), style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted, modifier = Modifier.weight(1f))
                SecondaryPill((if (playing == sentId) "■ " else "▶ ") + "Sentence" + if (sentId in played) " ✓" else "", Modifier.testTag("real-voice-question-sentence"), horizontalPadding = 12.dp, fontSize = 15.sp) {
                    onPlay(sentId, m, RealVoices.sentenceWindow(m.segment), "sentence")
                }
                SecondaryPill((if (playing == wordId) "■ " else "▶ ") + "Word", Modifier.testTag("real-voice-question-word"), horizontalPadding = 12.dp, fontSize = 15.sp) {
                    onPlay(wordId, m, RealVoices.wordWindow(m), "word")
                }
            }
        }
        notice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
    }
}

// ── Hosts ──────────────────────────────────────────────────────────────────

/** Loads the search cache-first (fresh within 6 h, else the server) for [query]. */
@Composable
private fun rememberRealVoiceSearch(app: LabApp, query: String, enabled: Boolean, where: String, noteId: String? = null): RealVoicesState {
    var state by remember(query, noteId) { mutableStateOf<RealVoicesState>(RealVoicesState.Loading) }
    LaunchedEffect(query, enabled, noteId) {
        if (!enabled || query.isBlank()) return@LaunchedEffect
        val cached = RealVoicesStore.cached(app, query, noteId)
        if (cached != null) state = RealVoicesState.Ready(cached.first.matches)
        if (cached?.second == true) {
            Analytics.track("real_voices.search", mapOf("where" to where, "results" to cached.first.matches.size, "cached" to true))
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
@Composable
fun RealVoicesSection(app: LabApp, query: String, where: String, onOpen: (String) -> Unit, modifier: Modifier = Modifier, collapsed: Boolean = false, showEmpty: Boolean = false, noteId: String? = null) {
    val enabled by RealVoicesStore.enabled.collectAsState()
    if (!enabled || query.isBlank()) return
    val state = rememberRealVoiceSearch(app, query, true, where, noteId)
    val player = rememberClipPlayer()
    val playing by player.playing.collectAsState()
    val scope = rememberCoroutineScope()
    var open by remember(query) { mutableStateOf(!collapsed) }
    var context by remember(query) { mutableStateOf(mapOf<String, RowContext>()) }
    var notice by remember(query) { mutableStateOf<String?>(null) }
    val ready = state as? RealVoicesState.Ready
    if (!showEmpty && (state is RealVoicesState.Offline || state is RealVoicesState.Error || (ready != null && ready.matches.isEmpty()))) return
    RealVoicesContent(
        RealVoicesUi(state, context, playing, notice, open, showEmpty),
        RealVoicesActions(
            onToggle = { open = !open },
            onPlay = { id, m, w, what -> playClip(app, scope, player, id, m, w, what, where) { notice = it } },
            onMoreContext = { m ->
                val cur = context[m.id] ?: RowContext()
                val next = RealVoices.expandContext(cur.state)
                val r = RealVoices.contextRange(m.segment.i, next, m.segment_count)
                context = context + (m.id to cur.copy(busy = true, error = null))
                scope.launch {
                    val updated = try {
                        val have = cur.segments + (m.segment.i to m.segment)
                        val segs = if (r.fromI in have && r.toI in have) have else have + RealVoicesStore.segments(app, m.src, r.fromI, r.toI).segments.associateBy { it.i }
                        Analytics.track("real_voices.context", mapOf("steps" to next.before, "kind" to m.kind))
                        cur.copy(state = next, segments = segs, busy = false)
                    } catch (e: Throwable) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        cur.copy(busy = false, error = if (e is RealVoicesOffline) "More context needs a connection." else (e.message ?: "Couldn't load more"))
                    }
                    context = context + (m.id to updated)
                }
            },
            onOpen = { m ->
                Analytics.track("real_voices.open_source", mapOf("kind" to m.kind, "where" to where))
                onOpen(RealVoices.sourcePath(m.kind, m.source_id, m.segment.start_ms.toDouble(), "lab"))
            },
        ),
        modifier,
    )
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

/** A listening card's question side: up to two real clips, audio only (nothing while the setting is off). */
@Composable
fun RealVoiceQuestionRows(app: LabApp, word: String, modifier: Modifier = Modifier, noteId: String? = null) {
    val enabled by RealVoicesStore.enabled.collectAsState()
    if (!enabled || word.isBlank()) return
    val state = rememberRealVoiceSearch(app, word, true, "question", noteId)
    val player = rememberClipPlayer()
    val playing by player.playing.collectAsState()
    val scope = rememberCoroutineScope()
    var played by remember(word) { mutableStateOf(setOf<String>()) }
    var notice by remember(word) { mutableStateOf<String?>(null) }
    val rows = RealVoices.questionSide((state as? RealVoicesState.Ready)?.matches.orEmpty(), 2)
    RealVoiceQuestionContent(rows, playing, played, notice, { id, m, w, what ->
        played = played + id
        playClip(app, scope, player, id, m, w, what, "question") { notice = it }
    }, modifier)
}
