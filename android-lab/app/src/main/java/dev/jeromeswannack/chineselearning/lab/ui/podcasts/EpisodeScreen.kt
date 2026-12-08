package dev.jeromeswannack.chineselearning.lab.ui.podcasts

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.flow.first
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ReaderWords
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts.Reveal
import dev.jeromeswannack.chineselearning.lab.data.api.PodcastEpisodeDto
import dev.jeromeswannack.chineselearning.lab.data.api.PodcastSegmentDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChineseWords
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.RecordingCardsTags

/*
 * The episode player (docs/PODCASTS.md, Lab app only for now): the transcript as segments of ≈ 3–15 s.
 * ▶ in a segment's corner plays JUST that segment and pauses at its end (tap again to hear it again);
 * ▶ on the bar plays on (EpisodeTransport; Jerome, Dec 2026). The segment playing is the current one
 * (orange, "Now playing") and the list follows it like a lyrics view — scroll by hand and it stops
 * following until "↓ Back to now" (or until playback reaches a segment on screen). 🎤 beside ▶
 * practises saying the segment. A tap anywhere else on a segment uncovers
 * one more line (the Chinese as word chips → the language explorer with its + Add as card / ⚡ Study it
 * today, then pinyin, then the English) and never changes playback; ⋯ makes a mini lesson from the
 * stretch on screen.
 */

sealed interface EpisodeAudio {
    /** Not on the phone; [bytes] = its size when known. */
    data class Missing(val bytes: Long?) : EpisodeAudio
    data class Downloading(val fraction: Double) : EpisodeAudio
    data class Saved(val bytes: Long) : EpisodeAudio
    data class Failed(val message: String) : EpisodeAudio
}

data class EpisodeUi(
    val id: String,
    val episode: PodcastEpisodeDto? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val online: Boolean = true,
    val audio: EpisodeAudio = EpisodeAudio.Missing(null),
    /** The segment playing (or last played / moved to): highlighted and followed. */
    val current: Int = 0,
    val playing: Boolean = false,
    val positionMs: Long = 0,
    val slow: Boolean = false,
    /** What a segment shows before it is tapped (the "👁" chip). */
    val mode: Reveal = Reveal.LISTEN,
    /** Segments tapped open (or covered) on this visit. */
    val reveals: Map<Int, Reveal> = emptyMap(),
    /** Hanzi already in a deck (quieter chips). */
    val known: Set<String> = emptySet(),
    val lessonBusy: Boolean = false,
    val notice: String? = null,
    /**
     * Opened at a line (🎧 Real voices' source link, `?at=`): the segment "▶ Play from a little before" plays on from
     * (core RealVoices.leadInIndex, a couple before the line); null once he plays anything, or when not opened at one.
     */
    val leadIn: Int? = null,
) {
    val segments: List<PodcastSegmentDto> get() = episode?.segments.orEmpty()
    val speakers: Int get() = segments.mapNotNull { it.speaker }.toSet().size
    fun reveal(i: Int): Reveal = reveals[i] ?: mode
    val durationMs: Long get() = episode?.duration_ms ?: segments.lastOrNull()?.end_ms ?: 0
    val canPlay: Boolean get() = audio is EpisodeAudio.Saved
}

class EpisodeActions(
    val onBack: () -> Unit = {},
    /** ▶ in segment i's corner: play just that segment (⏸ when it is the one playing). */
    val onPlay: (Int) -> Unit = {},
    val onToggle: () -> Unit = {},
    val onPrev: () -> Unit = {},
    val onNext: () -> Unit = {},
    /** ⏪ (true) / ⏩ (false) 10 s. */
    val onSkip: (Boolean) -> Unit = {},
    val onSeek: (Float) -> Unit = {},
    val onSlow: () -> Unit = {},
    val onMode: () -> Unit = {},
    val onReveal: (Int) -> Unit = {},
    val onWord: (ReaderWordDto, String) -> Unit = { _, _ -> },
    /** 🎤 started a take: the episode pauses. */
    val onPractiseStart: () -> Unit = {},
    val onDownload: () -> Unit = {},
    val onDeleteAudio: () -> Unit = {},
    val onForget: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onReload: () -> Unit = {},
    val onMakeLesson: () -> Unit = {},
    val onOpenLessons: () -> Unit = {},
    /** ✨ Make flashcards from the whole episode (docs/REAL_VOICES.md "Flashcards from a recording"). */
    val onMakeCards: () -> Unit = {},
    /** "▶ Play from a little before" (opened at a line): play on from [EpisodeUi.leadIn]. */
    val onLeadIn: () -> Unit = {},
)

object EpisodeTags {
    const val LIST = "podcast-segments"
    const val PLAY = "podcast-play"
    const val DOWNLOAD = "podcast-download"
    const val MENU = "podcast-menu"
    const val FOLLOW = "podcast-follow"
    const val SKIP_BACK = "podcast-skip-back"
    const val SKIP_FORWARD = "podcast-skip-forward"
    const val LEAD_IN = "podcast-lead-in"
    fun segment(i: Int) = "podcast-segment-$i"
    fun segmentPlay(i: Int) = "podcast-segment-play-$i"
    fun segmentMic(i: Int) = "podcast-segment-mic-$i"
    fun nowPlaying(i: Int) = "podcast-segment-now-$i"
    fun practise(i: Int) = "podcast-segment-practise-$i"
    fun practiseResult(i: Int) = "podcast-segment-practise-result-$i"
    fun practiseScore(i: Int) = "podcast-segment-practise-score-$i"
}

/**
 * [practise] = the screen's 🎤 recorder (null = the live one; screenshot tests pass [EpisodePractise.preview]);
 * [initialFollow] = whether the list starts following (tests start it scrolled away).
 */
@Composable
fun EpisodeScreen(
    ui: EpisodeUi,
    actions: EpisodeActions,
    listState: LazyListState = rememberLazyListState(),
    practise: EpisodePractise? = null,
    initialFollow: Podcasts.Follow = Podcasts.Follow(),
) {
    val ep = ui.episode
    val recorder = practise ?: rememberEpisodePractise(ui.segments, actions.onPractiseStart)
    var follow by remember { mutableStateOf(initialFollow) }
    val target = ui.current + HEADER_ITEMS
    val currentVisible by remember(target) {
        derivedStateOf {
            val info = listState.layoutInfo
            info.visibleItemsInfo.any { it.index == target && it.offset + it.size > info.viewportStartOffset && it.offset < info.viewportEndOffset }
        }
    }
    val currentAbove by remember(target) { derivedStateOf { listState.firstVisibleItemIndex > target } }
    // A drag by hand stops following (our own scrolls aren't drags).
    LaunchedEffect(listState) {
        listState.interactionSource.interactions.collect { if (it is DragInteraction.Start) follow = follow.scrolledByHand() }
    }
    // Playback moved on: follow it near the top third (or wait until it reaches a segment on screen).
    LaunchedEffect(ui.current, ui.segments.size) {
        if (ui.segments.isEmpty()) return@LaunchedEffect
        // Decide on the laid-out list (on the first frame nothing is visible yet).
        snapshotFlow { listState.layoutInfo.totalItemsCount }.first { it > 0 }
        follow = follow.currentChanged(currentVisible)
        // Opened (or moved while paused) with the segment already on screen: leave the list where it is.
        if (follow.scrolls && (ui.playing || !currentVisible)) runCatching { listState.animateScrollToItem(target, -listState.layoutInfo.viewportSize.height / 3) }
    }
    val resumeFollow = { follow = follow.resumed() }
    // "↓ Back to now": bring the segment playing back near the top third at once.
    var backToNow by remember { mutableStateOf(0) }
    LaunchedEffect(backToNow) {
        if (backToNow == 0) return@LaunchedEffect
        runCatching { listState.animateScrollToItem(target, -listState.layoutInfo.viewportSize.height / 3) }
    }
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            var menu by remember { mutableStateOf(false) }
            ScreenTitle(ep?.title ?: "Episode", subtitle = ep?.podcast_title, onBack = actions.onBack) {
                if (ep != null) Box {
                    IconButton(onClick = { menu = true }, modifier = Modifier.testTag(EpisodeTags.MENU)) { Icon(Icons.Filled.MoreVert, "More", tint = Lab.colors.ink) }
                    DropdownMenu(menu, onDismissRequest = { menu = false }) {
                        if (ep.status == "ready") {
                            val from = ui.segments.getOrNull(Podcasts.lessonFrom(ui.current, ui.segments.size))?.start_ms
                            DropdownMenuItem(text = { Text("✨ Make flashcards from this episode") }, enabled = ui.online, onClick = { menu = false; actions.onMakeCards() }, modifier = Modifier.testTag(RecordingCardsTags.OPEN))
                            DropdownMenuItem(text = { Text("🎓 Make a mini lesson ${Podcasts.lessonFromLabel(from)}") }, enabled = ui.online && !ui.lessonBusy, onClick = { menu = false; actions.onMakeLesson() })
                        }
                        if (ui.audio is EpisodeAudio.Saved) {
                            DropdownMenuItem(text = { Text("🗑 Delete the audio from this phone (${Podcasts.size(ui.audio.bytes) ?: "0 MB"})") }, onClick = { menu = false; actions.onDeleteAudio() })
                        }
                        DropdownMenuItem(text = { Text("Remove from My episodes") }, onClick = { menu = false; actions.onForget() })
                    }
                }
            }
            Box(Modifier.weight(1f)) {
                Body(ui, actions, listState, recorder, onPlayFrom = { i -> resumeFollow(); actions.onPlay(i) })
                if (follow.showChip(ui.playing, currentVisible)) {
                    FollowChip(up = currentAbove, Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp)) {
                        resumeFollow()
                        backToNow++
                    }
                }
            }
            if (ep != null && Podcasts.isListenable(ep.status) && ui.segments.isNotEmpty()) {
                // Opened at a line (🎧 Real voices): the line is highlighted; one tap plays on from a little before it.
                if (ui.leadIn != null && !ui.playing && ui.canPlay) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.Center) {
                        SecondaryPill("▶ Play from a little before", Modifier.testTag(EpisodeTags.LEAD_IN)) {
                            resumeFollow()
                            actions.onLeadIn()
                        }
                    }
                }
                PlayerBar(ui, actions, onPlay = { if (!ui.playing) resumeFollow(); actions.onToggle() })
            }
        }
    }
}

/** Items before the first segment in the list (the status / download / lesson cards). */
private const val HEADER_ITEMS = 1

@Composable
private fun FollowChip(up: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp)).background(Lab.colors.accent)
            .bouncyClickable(pressedScale = 0.95f, onClick = onClick)
            .semantics { contentDescription = "Back to the segment playing" }
            .testTag(EpisodeTags.FOLLOW)
            .padding(horizontal = 18.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(if (up) "↑ Back to now" else "↓ Back to now", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
    }
}

@Composable
private fun Body(ui: EpisodeUi, actions: EpisodeActions, listState: LazyListState, practise: EpisodePractise, onPlayFrom: (Int) -> Unit) {
    val ep = ui.episode
    if (ep == null) {
        if (ui.loading) LoadingState(text = "Opening the episode…")
        else Column(Modifier.padding(20.dp)) { InlineNotice(ui.error ?: "Couldn't open this episode.", kind = if (ui.online) NoticeKind.Error else NoticeKind.Offline, actionLabel = "Retry", onAction = actions.onReload) }
        return
    }
    LazyColumn(
        Modifier.fillMaxSize().testTag(EpisodeTags.LIST),
        state = listState,
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 72.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item(key = "head") { Header(ui, ep, actions) }
        itemsIndexed(ui.segments, key = { _, s -> "s${s.i}" }) { i, s ->
            SegmentCard(i, s, ui, actions, practise, onPlayFrom)
        }
    }
}

@Composable
private fun Header(ui: EpisodeUi, ep: PodcastEpisodeDto, actions: EpisodeActions) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        ui.notice?.let { InlineNotice(it, kind = NoticeKind.Info) }
        ui.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
        if (!Podcasts.isListenable(ep.status)) {
            LabCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(if (ep.status == "failed") "😕" else "🎧", fontSize = 36.sp)
                    Text(Podcasts.statusLine(ep.status, ep.progress, ep.progress_done, ep.progress_total, ep.error), style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
                    if (Podcasts.isWorking(ep.status)) {
                        Text(
                            "The episode is downloaded, transcribed and translated on the server — usually a few minutes. You can leave this screen; it carries on.",
                            style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted,
                        )
                        LinearProgressIndicator(Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)), color = Lab.colors.accent, trackColor = Lab.colors.faint)
                    }
                    if (ep.status == "failed") PrimaryPill("↻ Try again", Modifier.height(48.dp), enabled = ui.online, onClick = actions.onRetry)
                }
            }
            return
        }
        if (ep.status == "translating") {
            InlineNotice(Podcasts.statusLine(ep.status, ep.progress, ep.progress_done, ep.progress_total, null), kind = NoticeKind.Info)
        }
        when (val a = ui.audio) {
            is EpisodeAudio.Missing -> LabCard {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Save the audio on this phone", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
                        Text(
                            listOfNotNull(Podcasts.size(a.bytes ?: ep.audio_bytes), "then it plays offline").joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                        )
                    }
                    PrimaryPill("⬇ Download", Modifier.height(44.dp).testTag(EpisodeTags.DOWNLOAD), enabled = ui.online, onClick = actions.onDownload)
                }
            }
            is EpisodeAudio.Downloading -> LabCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Downloading the audio… ${(a.fraction * 100).toInt()}%" + (Podcasts.size(ep.audio_bytes)?.let { " of $it" } ?: ""),
                        style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink,
                    )
                    LinearProgressIndicator(progress = { a.fraction.toFloat() }, modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)), color = Lab.colors.accent, trackColor = Lab.colors.faint)
                    Text("You can read and reveal the transcript meanwhile.", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                }
            }
            is EpisodeAudio.Failed -> InlineNotice(a.message, kind = NoticeKind.Error, actionLabel = if (ui.online) "Retry" else null, onAction = actions.onDownload)
            is EpisodeAudio.Saved -> Unit
        }
        ep.lesson?.let { l ->
            when (l.status) {
                "generating" -> InlineNotice("Writing a mini lesson from this episode… it will be in Mini Lessons.", kind = NoticeKind.Info)
                "ready" -> InlineNotice("✓ Your mini lesson is ready.", kind = NoticeKind.Success, actionLabel = "Mini Lessons", onAction = actions.onOpenLessons)
                "failed" -> InlineNotice("The mini lesson couldn't be written: ${l.error ?: "unknown error"}", kind = NoticeKind.Error, actionLabel = if (ui.online) "Try again" else null, onAction = actions.onMakeLesson)
            }
        }
        Text(
            hint(ui.mode),
            style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp),
        )
    }
}

/** The line above the segments. */
internal fun hint(mode: Reveal): String = when (mode) {
    Reveal.LISTEN -> "Listen first: the segment playing lights up. ▶ on a segment plays just that line; ▶ at the bottom plays on. Tap anywhere on a segment to show the Chinese, then pinyin, then English. 🎤 to practise saying it."
    else -> "▶ on a segment plays just that line; ▶ at the bottom plays on. Tap a segment to show more (or cover it again); tap a word to look it up or add it as a card. 🎤 to practise saying it."
}

/** What a tap on a segment's card does next (its accessible action). */
internal fun revealLabel(reveal: Reveal): String = when (reveal) {
    Reveal.LISTEN -> "Show the Chinese"
    Reveal.HANZI -> "Show the pinyin"
    Reveal.PINYIN -> "Show the English"
    Reveal.ENGLISH -> "Cover it again"
}

@Composable
private fun SegmentCard(i: Int, s: PodcastSegmentDto, ui: EpisodeUi, actions: EpisodeActions, practise: EpisodePractise, onPlayFrom: (Int) -> Unit) {
    val current = i == ui.current
    val playingThis = current && ui.playing
    val reveal = ui.reveal(i)
    val shown = reveal != Reveal.LISTEN
    val take = practise.ui(i)
    val border by animateColorAsState(if (current) Lab.colors.accent else Color.Transparent, label = "segBorder")
    val scale by animateFloatAsState(if (current) 1f else 0.985f, spring(dampingRatio = 0.6f), label = "segScale")
    // The WHOLE card is the reveal target (header, gaps, the English, the open space at the bottom); ▶, 🎤
    // and the word chips are their own buttons and take their taps first. A tap while 🎤 records stops it.
    Column(
        Modifier.fillMaxWidth().scale(scale).clip(RoundedCornerShape(18.dp)).background(Lab.colors.card)
            .border(2.dp, border, RoundedCornerShape(18.dp))
            .clickable(onClickLabel = revealLabel(reveal)) { if (!practise.stopIfListening(i)) actions.onReveal(i) }
            .heightIn(min = 128.dp)
            .padding(bottom = 22.dp)
            .testTag(EpisodeTags.segment(i)),
    ) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    listOfNotNull("${i + 1}", Podcasts.clock(s.start_ms), Podcasts.speakerLabel(s.speaker, ui.speakers)).joinToString(" · "),
                    style = MaterialTheme.typography.labelMedium, color = if (current) Lab.colors.accent else Lab.colors.muted,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false),
                )
                if (playingThis) {
                    Text(
                        "  ● Now playing",
                        style = MaterialTheme.typography.labelMedium, color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, maxLines = 1,
                        modifier = Modifier.testTag(EpisodeTags.nowPlaying(i)),
                    )
                }
            }
            // 🎤 then ▶, the same round buttons: practise saying it (once the Chinese shows), play just this segment.
            if (shown && s.lang != "en") {
                SegmentMicButton(i, take, onClick = { practise.onMic(i) })
                Spacer(Modifier.width(8.dp))
            }
            Box(
                Modifier.size(44.dp).clip(CircleShape).background(if (playingThis) Lab.colors.accent else Lab.colors.accentSoft)
                    .bouncyClickable(enabled = ui.canPlay, pressedScale = 0.9f) { onPlayFrom(i) }
                    .semantics { contentDescription = if (playingThis) "Pause" else "Play segment ${i + 1}" }
                    .testTag(EpisodeTags.segmentPlay(i)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(if (playingThis) Icons.Filled.Pause else Icons.Filled.PlayArrow, null, tint = if (playingThis) Color.White else Lab.colors.accent)
            }
        }
        Column(
            Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 2.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (!shown) {
                CoveredLines(s.text.length)
                Text("Tap to see the Chinese", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            } else {
                SegmentChinese(s, showPinyin = reveal == Reveal.PINYIN || reveal == Reveal.ENGLISH, known = ui.known, onWord = actions.onWord)
                AnimatedVisibility(reveal == Reveal.ENGLISH, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                    Column {
                        HorizontalDivider(color = Lab.colors.faint, modifier = Modifier.padding(vertical = 4.dp))
                        Text(
                            s.english ?: "Translation coming…",
                            style = MaterialTheme.typography.bodyMedium, color = if (s.english == null) Lab.colors.muted else Lab.colors.ink,
                        )
                    }
                }
                if (s.lang != "en") SegmentPractiseResult(i, s.text, take, practise.onRetryUpload)
            }
        }
    }
}

/** A covered segment: soft bars about as long as its text (listen first, read later). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CoveredLines(chars: Int) {
    val bars = remember(chars) {
        val n = chars.coerceIn(4, 60)
        val widths = mutableListOf<Int>()
        var left = n
        var k = 0
        while (left > 0) {
            val w = minOf(left, listOf(3, 5, 2, 4, 6, 3)[k % 6])
            widths += w
            left -= w
            k++
        }
        widths
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (w in bars) Box(Modifier.width((w * 17).dp).height(16.dp).clip(RoundedCornerShape(8.dp)).background(Lab.colors.faint))
    }
}

/** The Chinese as word chips (made on the phone, data/text/DeviceWords) — a word → the explorer. */
@Composable
private fun SegmentChinese(s: PodcastSegmentDto, showPinyin: Boolean, known: Set<String>, onWord: (ReaderWordDto, String) -> Unit) {
    val words = remember(s.text) { DeviceWords.of(s.text) }
    ChineseWords(
        text = s.text,
        words = words,
        isMe = false,
        color = Lab.colors.ink,
        showPinyin = showPinyin,
        known = known,
        onChip = { k ->
            val ws = words ?: return@ChineseWords
            val offsets = ReaderWords.offsets(ws.map { it.text })
            onWord(ws[k], ReaderWords.sentenceAround(s.text, offsets[k], offsets[k] + ws[k].text.length))
        },
        fontSize = 21.sp,
        plain = {
            Column {
                Text(s.text, color = Lab.colors.ink, fontSize = 21.sp, lineHeight = 30.sp)
                if (showPinyin && s.pinyin != null) Text(s.pinyin, color = Lab.colors.accent, fontSize = 14.sp)
            }
        },
    )
}

@Composable
private fun PlayerBar(ui: EpisodeUi, actions: EpisodeActions, onPlay: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(Lab.colors.card).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Timeline(ui, actions)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceEvenly) {
            BarButton(Icons.Filled.SkipPrevious, "Previous segment", ui.current > 0, actions.onPrev)
            BarButton(Icons.Filled.Replay10, "Back 10 seconds", ui.canPlay, { actions.onSkip(true) }, Modifier.testTag(EpisodeTags.SKIP_BACK))
            Box(
                Modifier.size(64.dp).clip(CircleShape).background(if (ui.canPlay) Lab.colors.accent else Lab.colors.faint)
                    .bouncyClickable(enabled = ui.canPlay, pressedScale = 0.9f, onClick = onPlay)
                    .semantics { contentDescription = if (ui.playing) "Pause" else "Play" }
                    .testTag(EpisodeTags.PLAY),
                contentAlignment = Alignment.Center,
            ) {
                Icon(if (ui.playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, null, tint = Color.White, modifier = Modifier.size(34.dp))
            }
            BarButton(Icons.Filled.Forward10, "Forward 10 seconds", ui.canPlay, { actions.onSkip(false) }, Modifier.testTag(EpisodeTags.SKIP_FORWARD))
            BarButton(Icons.Filled.SkipNext, "Next segment", ui.current < ui.segments.lastIndex, actions.onNext)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ToggleChip("🐢 0.75×", ui.slow, Modifier.weight(1f), actions.onSlow)
            ToggleChip("👁 ${ui.mode.label}", ui.mode != Reveal.LISTEN, Modifier.weight(1.4f), actions.onMode)
        }
    }
}

@Composable
private fun BarButton(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, enabled: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    IconButton(onClick = onClick, enabled = enabled, modifier = modifier.size(48.dp)) {
        Icon(icon, label, tint = if (enabled) Lab.colors.ink else Lab.colors.faint, modifier = Modifier.size(28.dp))
    }
}

@Composable
private fun ToggleChip(label: String, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(14.dp)).background(if (on) Lab.colors.accent else Lab.colors.faint)
            .bouncyClickable(pressedScale = 0.96f, onClick = onClick).padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** The whole episode as a bar with a tick at the current segment; tap or drag to go to that moment. */
@Composable
private fun Timeline(ui: EpisodeUi, actions: EpisodeActions) {
    val total = ui.durationMs.coerceAtLeast(1)
    val segs = ui.segments
    val pos = ui.positionMs.takeIf { ui.playing || it > 0 } ?: segs.getOrNull(ui.current)?.start_ms ?: 0
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(Podcasts.clock(pos), style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted, modifier = Modifier.width(52.dp))
        Box(
            Modifier.weight(1f).height(28.dp)
                .pointerInput(total) { detectTapGestures { o -> actions.onSeek((o.x / size.width).coerceIn(0f, 1f)) } }
                .pointerInput(total) { detectHorizontalDragGestures { change, _ -> actions.onSeek((change.position.x / size.width).coerceIn(0f, 1f)) } },
            contentAlignment = Alignment.CenterStart,
        ) {
            Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Lab.colors.faint))
            Box(Modifier.fillMaxWidth((pos.toFloat() / total).coerceIn(0f, 1f)).height(6.dp).clip(RoundedCornerShape(3.dp)).background(Lab.colors.accent))
            segs.getOrNull(ui.current)?.let { s ->
                val from = (s.start_ms.toFloat() / total).coerceIn(0f, 1f)
                Row(Modifier.fillMaxWidth()) {
                    if (from > 0f) Spacer(Modifier.weight(from))
                    Box(Modifier.width(4.dp).height(18.dp).clip(RoundedCornerShape(2.dp)).background(Palette.Gold))
                    if (from < 1f) Spacer(Modifier.weight((1f - from).coerceAtLeast(0.0001f)))
                }
            }
        }
        Text(Podcasts.clock(total), style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted, modifier = Modifier.width(52.dp).padding(start = 8.dp))
    }
}
