package dev.jeromeswannack.chineselearning.lab.ui.watch

import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowActions
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowPanel
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowPanelLine
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowStartChip
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowUi
import android.graphics.BitmapFactory
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ReaderWords
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch.Reveal
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.WatchLineDto
import dev.jeromeswannack.chineselearning.lab.data.api.WatchListDto
import dev.jeromeswannack.chineselearning.lab.data.api.WatchVideoDto
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChineseWords
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.RecordingCardsTags
import dev.jeromeswannack.chineselearning.lab.data.watch.WatchFileUpload
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton

/*
 * 📺 Watch (追剧, docs/WATCH.md) — the screens, stateless (ViewModels in WatchNav.kt):
 *  - /watch: paste a YouTube link, "Find on YouTube" for his shows, My videos.
 *  - /watch/:id: YouTube's player (nothing drawn over it) with, below it (folded) or beside it
 *    (unfolded / landscape), the line being said as word chips, ⏮ 🔁 ⏭, the speed chip, 拼 / EN,
 *    "Pause after each line", "Listen first", and the transcript.
 */

// ================================================================ /watch

data class WatchListUi(
    val list: Loadable<WatchListDto> = Loadable(loading = true),
    val link: String = "",
    val linkError: String? = null,
    /** A message on arrival (a share that wasn't a YouTube link). */
    val notice: String? = null,
    val online: Boolean = true,
    val busy: Set<String> = emptySet(),
    /** 📁 A video file he picked (docs/WATCH.md "Video files"), its title and series, and the upload going. */
    val picked: PickedVideo? = null,
    val fileTitle: String = "",
    val fileSeries: String = "",
    val upload: WatchFileUpload? = null,
    /** His unfinished uploads this phone can carry on (it still has the picked file). */
    val resumable: Set<String> = emptySet(),
)

/** A picked video file: [problem] = why it can't be added; [resumeId] = an unfinished upload of it. */
data class PickedVideo(val uri: android.net.Uri?, val name: String, val bytes: Long, val mime: String?, val problem: String?, val resumeId: String?)

class WatchListActions(
    val onBack: (() -> Unit)? = null,
    val onPickFile: () -> Unit = {},
    val onFileTitle: (String) -> Unit = {},
    val onFileSeries: (String) -> Unit = {},
    val onUploadFile: () -> Unit = {},
    val onCancelFile: () -> Unit = {},
    val onResumeFile: (String) -> Unit = {},
    val onLink: (String) -> Unit = {},
    val onOpenLink: () -> Unit = {},
    val onOpen: (String) -> Unit = {},
    val onShow: (Watch.Show) -> Unit = {},
    val onRetry: (String) -> Unit = {},
    val onRemove: (String) -> Unit = {},
    val onRefresh: () -> Unit = {},
    val onDismissNotice: () -> Unit = {},
)

object WatchTags {
    const val READER_VOICE = "watch-reader-voice"
    const val LINK = "watch-link"
    const val OPEN = "watch-open"
    const val TRANSCRIPT = "watch-transcript"
    const val CARD = "watch-card"
    const val VIDEO = "watch-video"
    const val PROBLEM = "watch-player-problem"
    const val FOLLOW = "watch-follow"
    const val FILE_PICK = "watch-file-pick"
    const val FILE_FORM = "watch-file-form"
    const val FILE_UPLOAD = "watch-file-upload"
    const val FILE_SOURCE = "watch-file-source"
    fun video(id: String) = "watch-video-$id"
    fun line(i: Int) = "watch-line-$i"
    fun lineTime(i: Int) = "watch-line-time-$i"
}

@Composable
fun WatchListScreen(
    ui: WatchListUi,
    actions: WatchListActions,
    /** Screenshots: drawn thumbnails (none fetched); null = YouTube's public ones, cached. */
    thumbnails: Map<String, ImageBitmap>? = null,
) {
    LabScreen(title = "📺 Watch", subtitle = "追剧 · Chinese TV with a transcript you can tap", onBack = actions.onBack) {
        ui.notice?.let { item(key = "notice") { InlineNotice(it, kind = NoticeKind.Warning, actionLabel = "OK", onAction = actions.onDismissNotice) } }
        item(key = "paste") { PasteCard(ui, actions) }
        item(key = "file") { FileCard(ui, actions) }
        val videos = ui.list.data?.videos.orEmpty()
        item(key = "mine-h") { SectionHeader("My videos") }
        when {
            videos.isNotEmpty() -> items(videos, key = { it.id }) { v ->
                VideoRow(v, busy = v.id in ui.busy, online = ui.online, actions = actions, preview = thumbnails?.get(v.id), load = thumbnails == null, resumable = v.id in ui.resumable)
            }
            ui.list.loading && !ui.list.hasData -> item(key = "loading") { LoadingState(text = "Loading your videos…") }
            else -> item(key = "empty") {
                Text(
                    "Nothing yet. Paste a link above, or Share a video from the YouTube app → “Watch (Lab)”.",
                    style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp, vertical = 8.dp),
                )
            }
        }
        if (ui.list.error != null && !ui.list.offline) item(key = "err") { InlineNotice(ui.list.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = actions.onRefresh) }
        if (ui.list.offline || !ui.online) item(key = "off") { InlineNotice("Offline — your videos' transcripts are readable; the videos need a connection.", kind = NoticeKind.Offline) }
        item(key = "shows-h") { SectionHeader("Find on YouTube") }
        items(Watch.SHOWS, key = { "show-${it.title}" }) { s -> ShowRow(s) { actions.onShow(s) } }
        item(key = "note") {
            Text(
                "Videos play in YouTube's own player. The transcript is made once per video (a few minutes for an episode) and is shared — someone else's video opens with its transcript at once.",
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
private fun PasteCard(ui: WatchListUi, actions: WatchListActions) {
    LabCard {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Paste a YouTube link", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            OutlinedTextField(
                value = ui.link,
                onValueChange = actions.onLink,
                modifier = Modifier.fillMaxWidth().testTag(WatchTags.LINK),
                placeholder = { Text("youtube.com/watch?v=… or youtu.be/…") },
                singleLine = true,
                isError = ui.linkError != null,
                textStyle = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { actions.onOpenLink() }),
            )
            ui.linkError?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Palette.Again) }
            PrimaryPill("▶ Watch", Modifier.fillMaxWidth().height(48.dp).testTag(WatchTags.OPEN), enabled = ui.link.isNotBlank(), onClick = actions.onOpenLink)
        }
    }
}

/**
 * 📁 Add a video file (docs/WATCH.md "Video files"): his own downloaded episodes. Pick → title + series →
 * Upload (its sound is pulled out first — what the transcript is made from), with progress; the upload
 * carries on while he looks at other screens.
 */
@Composable
private fun FileCard(ui: WatchListUi, actions: WatchListActions) {
    val p = ui.picked
    val up = ui.upload
    val going = up != null && (up.stage == "preparing" || up.stage == "uploading")
    LabCard {
        Column(Modifier.padding(16.dp).testTag(WatchTags.FILE_FORM), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (p == null && !going) {
                SecondaryPill("📁 Add a video file", Modifier.fillMaxWidth().height(48.dp).testTag(WatchTags.FILE_PICK), enabled = ui.online && ui.list.data?.files_available != false, onClick = actions.onPickFile)
                Text(
                    "Your own downloaded episodes — mp4, mov, mkv or webm, up to 4 GB. Only you can see them. A file added from this phone plays from the phone, offline too.",
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                )
                if (up?.stage == "failed") InlineNotice("${up.error ?: "The upload stopped"} — pick the same file again to carry on.", kind = NoticeKind.Error)
                return@Column
            }
            val name = p?.name ?: up?.name ?: ""
            val bytes = p?.bytes ?: up?.bytes ?: 0L
            Text("📁 $name · ${Watch.formatFileSize(bytes)}" + (if (p?.resumeId != null) " · carrying on" else ""), style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            if (p?.problem != null) {
                InlineNotice(p.problem, kind = NoticeKind.Error)
            } else {
                OutlinedTextField(
                    value = ui.fileTitle, onValueChange = actions.onFileTitle, enabled = !going, singleLine = true,
                    label = { Text("Title") }, modifier = Modifier.fillMaxWidth(), textStyle = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp),
                )
                OutlinedTextField(
                    value = ui.fileSeries, onValueChange = actions.onFileSeries, enabled = !going, singleLine = true,
                    label = { Text("Series (optional)") }, placeholder = { Text("e.g. 小欢喜") }, modifier = Modifier.fillMaxWidth(), textStyle = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp),
                )
            }
            if (going) {
                LinearProgressIndicator(progress = { up!!.fraction }, modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)), color = Lab.colors.accent, trackColor = Lab.colors.faint)
                Text(
                    if (up!!.stage == "preparing") "Getting the sound ready for the transcript… ${(up.fraction * 100).toInt()}%"
                    else "Uploading… ${(up.fraction * 100).toInt()}% — you can use other screens meanwhile",
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                )
            }
            if (up?.stage == "failed") InlineNotice("${up.error ?: "The upload stopped"} — tap Upload to carry on from where it stopped.", kind = NoticeKind.Error)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SecondaryPill("Cancel", Modifier.weight(1f).height(48.dp), enabled = !going, onClick = actions.onCancelFile)
                PrimaryPill(
                    if (going) "Uploading…" else if (p?.resumeId != null || up?.stage == "failed") "Carry on" else "Upload",
                    Modifier.weight(1f).height(48.dp).testTag(WatchTags.FILE_UPLOAD),
                    enabled = !going && p != null && p.problem == null && ui.online,
                    onClick = actions.onUploadFile,
                )
            }
        }
    }
}

@Composable
private fun ShowRow(s: Watch.Show, onClick: () -> Unit) {
    LabCard(Modifier.bouncyClickable(pressedScale = 0.98f, onClick = onClick)) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("${s.title} · ${s.english} (${s.year})", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
                Text(s.note, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
            Text("↗", color = Lab.colors.accent, fontSize = 20.sp, modifier = Modifier.padding(start = 8.dp))
        }
    }
}

@Composable
private fun VideoRow(v: WatchVideoDto, busy: Boolean, online: Boolean, actions: WatchListActions, preview: ImageBitmap?, load: Boolean, resumable: Boolean = false) {
    var menu by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Delete “${v.title}”?") },
            text = { Text("The video file, its transcript and its suggestions go — on every device. Cards you made keep their words.") },
            confirmButton = { TextButton(onClick = { confirm = false; actions.onRemove(v.id) }) { Text("Delete", color = Palette.Again) } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Keep it") } },
        )
    }
    LabCard(Modifier.testTag(WatchTags.video(v.id)).bouncyClickable(pressedScale = 0.98f) { actions.onOpen(v.id) }) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(128.dp)) {
                if (v.isFile) FileThumbnail(Modifier.fillMaxWidth()) else Thumbnail(v.id, Modifier.fillMaxWidth(), preview, load)
                v.duration_ms?.let {
                    Text(
                        Watch.clock(it), color = Color.White, fontSize = 11.sp,
                        modifier = Modifier.align(Alignment.BottomEnd).padding(4.dp).clip(RoundedCornerShape(4.dp)).background(Color(0xCC000000)).padding(horizontal = 4.dp, vertical = 1.dp),
                    )
                }
            }
            Column(Modifier.weight(1f).padding(start = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(v.title.ifBlank { "YouTube video" }, style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val sub = listOfNotNull(v.channel, if (v.isFile) "📁 your file" + (v.bytes?.let { " · ${Watch.formatFileSize(it)}" } ?: "") else null).joinToString(" · ")
                if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val frac = Watch.watchedFraction(v.position_ms, v.duration_ms)
                if (frac > 0) {
                    LinearProgressIndicator(
                        progress = { frac.toFloat() },
                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                        color = Palette.Again, trackColor = Lab.colors.faint,
                    )
                }
                Text(
                    v.statusLine, style = MaterialTheme.typography.labelSmall, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    color = when (v.status) { "failed" -> Palette.Again; "ready" -> Lab.colors.muted; else -> Lab.colors.accent },
                )
                if (v.status == "failed") {
                    SecondaryPill(if (busy) "Retrying…" else "↻ Retry", Modifier.height(40.dp), enabled = online && !busy, horizontalPadding = 14.dp, fontSize = 14.sp) { actions.onRetry(v.id) }
                }
                if (v.isFile && v.status == "uploading" && resumable) {
                    SecondaryPill("↻ Carry on uploading", Modifier.height(40.dp), enabled = online, horizontalPadding = 14.dp, fontSize = 14.sp) { actions.onResumeFile(v.id) }
                }
            }
            Box {
                IconButton(onClick = { menu = true }, modifier = Modifier.size(44.dp)) { Icon(Icons.Filled.MoreVert, "More", tint = Lab.colors.muted) }
                DropdownMenu(menu, onDismissRequest = { menu = false }) {
                    if (v.isFile) DropdownMenuItem(text = { Text("Delete this video") }, enabled = online, onClick = { menu = false; confirm = true })
                    else DropdownMenuItem(text = { Text("Remove from My videos") }, enabled = online, onClick = { menu = false; actions.onRemove(v.id) })
                }
            }
        }
    }
}

/** One of his own video files on the list: a 📁 tile (no picture is made of it). */
@Composable
fun FileThumbnail(modifier: Modifier = Modifier) {
    Box(modifier.aspectRatio(16f / 9f).clip(RoundedCornerShape(10.dp)).background(Color(0xFF312E81)), contentAlignment = Alignment.Center) {
        Text("📁", fontSize = 26.sp)
    }
}

/** YouTube's public thumbnail (the only picture of a video we show), kept in the cache for offline. */
@Composable
fun Thumbnail(videoId: String, modifier: Modifier = Modifier, preview: ImageBitmap? = null, load: Boolean = true) {
    val app = LocalContext.current.applicationContext as? LabApp
    val loaded by produceState<ImageBitmap?>(null, videoId, preview) {
        if (preview != null || app == null || !load) return@produceState
        value = withContext(Dispatchers.IO) {
            runCatching {
                val dir = File(app.cacheDir, "watch-thumbs").apply { mkdirs() }
                val file = File(dir, "${videoId.replace(Regex("[^A-Za-z0-9_-]"), "_")}.jpg")
                if (!file.exists() || file.length() == 0L) app.repo.api.download(Watch.youtubeThumbnailUrl(videoId), file)
                BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap()
            }.getOrNull()
        }
    }
    val bitmap = preview ?: loaded
    Box(modifier.aspectRatio(16f / 9f).clip(RoundedCornerShape(10.dp)).background(Color(0xFF1F2937)), contentAlignment = Alignment.Center) {
        if (bitmap != null) Image(bitmap, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Text("▶", color = Color.White.copy(alpha = 0.7f), fontSize = 20.sp)
    }
}

// ================================================================ /watch/:id

data class WatchPlayerUi(
    val id: String,
    val video: WatchVideoDto? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val online: Boolean = true,
    /** Where the player starts (null until known — the cached / fetched position). */
    val startMs: Long? = null,
    val ready: Boolean = false,
    val playing: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val playerTitle: String = "",
    /** The player failed (an onError code, no onReady in 10 s, the API script): shown in the player's place. */
    val playerProblem: Watch.PlayerProblem? = null,
    /** Bumped by "Try again": the player is made afresh. */
    val playerKey: Int = 0,
    /** The video drawn into the WebView's own hardware layer (true) or the system's usual overlay (false, the default). */
    val videoLayer: Boolean = false,
    /** The transcript follows the line on screen; false once he drags it by hand (shared/watch "following"). */
    val following: Boolean = true,
    /** The line jumped to or paused after (lines.ts `focus`). */
    val focus: Int? = null,
    val pinyin: Boolean = true,
    val english: Boolean = true,
    val pauseEachLine: Boolean = false,
    val listenFirst: Boolean = false,
    val speed: Double = 1.0,
    /** Listen first: how much of each line he tapped open (line index → reveal); a line never opens by itself. */
    val revealed: Map<Int, Reveal> = emptyMap(),
    val known: Set<String> = emptySet(),
    val retrying: Boolean = false,
    /** The reader (embedding off): the app voice is reading a line / reading on. */
    val readerPlaying: Boolean = false,
    /** His own video file: where it plays from (the picked document, the kept copy, or the stream). */
    val fileSource: FileVideoSource? = null,
    /** ⬇ Keep on this phone: downloading (fraction), done (kept), and whether the picked file is readable here. */
    val keepFraction: Float? = null,
    val kept: Boolean = false,
    val hasLocal: Boolean = false,
) {
    /** One of his own video files (docs/WATCH.md "Video files"), not YouTube. */
    val isFile: Boolean get() = Watch.isFileId(id)

    /** The video can play now: YouTube and a streamed file need the connection; a file on the phone doesn't. */
    val videoCanPlay: Boolean get() = if (isFile) fileSource != null && (online || fileSource.kind != "stream") else online

    /** Embedding off (101 / 150): no video here — the transcript read with the app voice + 🗣 Shadow (docs/WATCH.md). */
    val reader: Boolean get() = playerProblem?.reader == true
    val lines: List<WatchLineDto> get() = video?.lines.orEmpty()
    val spans: List<Watch.Span> get() = lines.map { Watch.Span(it.start_ms, it.end_ms) }
    val active: Int get() = Watch.activeLineIndex(spans, positionMs, focus, playing)
    /** The reveal of line [i] (Watch.lineReveal: listen first shows only what was tapped open). */
    fun lineReveal(i: Int): Reveal = Watch.lineReveal(listenFirst, revealed[i])
    /** The reveal of the line on screen. */
    val cardReveal: Reveal get() = lineReveal(active)
    val title: String get() = video?.title?.takeIf { it.isNotBlank() } ?: playerTitle.ifBlank { "Watch" }
}

class WatchPlayerActions(
    val onBack: () -> Unit = {},
    val onPrev: () -> Unit = {},
    val onReplay: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onToggle: () -> Unit = {},
    val onTapLine: (Int) -> Unit = {},
    val onSpeed: () -> Unit = {},
    val onPinyin: () -> Unit = {},
    val onEnglish: () -> Unit = {},
    val onPauseMode: () -> Unit = {},
    val onListenFirst: () -> Unit = {},
    val onReveal: () -> Unit = {},
    val onWord: (ReaderWordDto, String) -> Unit = { _, _ -> },
    val onRetry: () -> Unit = {},
    val onReload: () -> Unit = {},
    val onOpenOnYouTube: () -> Unit = {},
    val onRemove: () -> Unit = {},
    /** Listen first: a tap on a transcript row uncovers one more step of it. */
    val onRevealLine: (Int) -> Unit = {},
    /** He started dragging the transcript by hand. */
    val onTranscriptDrag: () -> Unit = {},
    /** Follow the line on screen again ("↓ Back to now", or the line caught up with a visible row). */
    val onFollow: () -> Unit = {},
    /** The player failed: make it afresh. */
    val onRetryPlayer: () -> Unit = {},
    /** ⋮ → "Picture black? Try the other video display". */
    val onVideoMode: () -> Unit = {},
    /** 🗣 Shadow: start the loop at the line on screen. */
    val onShadow: () -> Unit = {},
    /** The reader's "🎧 My audio" (the channel's own MP3s = the real voices). */
    val onOpenMyAudio: () -> Unit = {},
    /** ✨ Make flashcards from the whole video (its transcript is ready). */
    val onMakeCards: () -> Unit = {},
    /** His video file: ⬇ Keep on this phone / remove the kept copy. */
    val onKeep: () -> Unit = {},
    val onRemoveKept: () -> Unit = {},
)

/**
 * The player screen. [video] draws YouTube's player in the box it's given (a stand-in box in
 * screenshot tests — no YouTube frame is ever in the repo).
 */
@Composable
fun WatchPlayerScreen(
    ui: WatchPlayerUi,
    actions: WatchPlayerActions,
    listState: LazyListState = rememberLazyListState(),
    shadow: ShadowUi = ShadowUi(),
    shadowActions: ShadowActions = ShadowActions(),
    video: @Composable (Modifier) -> Unit = { m -> VideoStandIn(m) },
) {
    LabScreenFrame {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val wide = maxWidth >= 640.dp || maxWidth > maxHeight
            Column(Modifier.fillMaxSize()) {
                var menu by remember { mutableStateOf(false) }
                var confirmDelete by remember { mutableStateOf(false) }
                if (confirmDelete) {
                    AlertDialog(
                        onDismissRequest = { confirmDelete = false },
                        title = { Text("Delete “${ui.title}”?") },
                        text = { Text("The video file, its transcript and its suggestions go — on every device. Cards you made keep their words.") },
                        confirmButton = { TextButton(onClick = { confirmDelete = false; actions.onRemove() }) { Text("Delete", color = Palette.Again) } },
                        dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Keep it") } },
                    )
                }
                ScreenTitle(ui.title, subtitle = ui.video?.channel, onBack = actions.onBack) {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, "More", tint = Lab.colors.ink) }
                        if (ui.isFile) DropdownMenu(menu, onDismissRequest = { menu = false }) {
                            // His own file (docs/WATCH.md "Video files"): keep it on the phone for the train, or delete it.
                            if (ui.hasLocal) DropdownMenuItem(text = { Text("📱 Plays from this phone") }, enabled = false, onClick = {})
                            else if (ui.kept) DropdownMenuItem(text = { Text("Remove the copy on this phone") }, onClick = { menu = false; actions.onRemoveKept() })
                            else DropdownMenuItem(
                                text = { Text("⬇ Keep on this phone" + (ui.video?.bytes?.let { " (${Watch.formatFileSize(it)})" } ?: "")) },
                                enabled = ui.online && ui.keepFraction == null && ui.video?.media_path != null,
                                onClick = { menu = false; actions.onKeep() },
                            )
                            if (ui.video != null) DropdownMenuItem(text = { Text("Delete this video") }, enabled = ui.online, onClick = { menu = false; confirmDelete = true })
                        } else DropdownMenu(menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text("Open on YouTube ↗") }, onClick = { menu = false; actions.onOpenOnYouTube() })
                            DropdownMenuItem(
                                text = { Text(if (ui.videoLayer) "Picture black? Switch back to the usual display" else "Picture black? Try the other video display") },
                                onClick = { menu = false; actions.onVideoMode() },
                            )
                            if (ui.video != null) DropdownMenuItem(text = { Text("Remove from My videos") }, enabled = ui.online, onClick = { menu = false; actions.onRemove() })
                        }
                    }
                }
                if (wide) {
                    Row(Modifier.fillMaxSize()) {
                        Column(Modifier.weight(0.58f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(start = 12.dp, end = 6.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            VideoArea(ui, actions, video)
                            Controls(ui, actions, shadow, shadowActions)
                        }
                        Column(Modifier.weight(0.42f).fillMaxHeight().padding(start = 6.dp, end = 12.dp)) {
                            TranscriptWithFollow(ui, actions, listState, Modifier.fillMaxSize(), header = false)
                        }
                    }
                } else {
                    // Phone: the video, then the line card + controls (always in view), then the transcript scrolls.
                    Column(Modifier.fillMaxSize()) {
                        VideoArea(ui, actions, video)
                        Column(Modifier.padding(start = 12.dp, end = 12.dp, top = 10.dp)) { Controls(ui, actions, shadow, shadowActions) }
                        TranscriptWithFollow(ui, actions, listState, Modifier.weight(1f).fillMaxWidth(), header = true)
                    }
                }
            }
        }
    }
    // Keep the line on screen in view while following (a drag by hand stops that until ▶ / a jump /
    // "↓ Back to now", or until the line on screen reaches a row he can see).
    val active = ui.active
    LaunchedEffect(active, ui.lines.size, ui.following) {
        if (active < 0) return@LaunchedEffect
        val target = itemIndexOfLine(ui, active) ?: return@LaunchedEffect
        val shown = rowShown(listState, target)
        if (!ui.following) {
            if (Watch.followOnLineChange(false, shown)) actions.onFollow()
            return@LaunchedEffect
        }
        if (!shown) runCatching { listState.animateScrollToItem(target, -160) }
    }
    // A drag on the transcript by hand (never the scrolling above).
    LaunchedEffect(listState) {
        listState.interactionSource.interactions.collect { if (it is DragInteraction.Start) actions.onTranscriptDrag() }
    }
}

private fun rowShown(listState: LazyListState, index: Int): Boolean {
    val info = listState.layoutInfo
    return info.visibleItemsInfo.any { it.index == index && it.offset >= 0 && it.offset + it.size <= info.viewportEndOffset }
}

/** The transcript, with "↓ Back to now" over its bottom while he has scrolled away from the line on screen. */
@Composable
private fun TranscriptWithFollow(ui: WatchPlayerUi, actions: WatchPlayerActions, listState: LazyListState, modifier: Modifier, header: Boolean) {
    Box(modifier) {
        Transcript(ui, actions, listState, Modifier.fillMaxSize(), header)
        val target = if (ui.active >= 0) itemIndexOfLine(ui, ui.active) else null
        val visible by remember(target) { derivedStateOf { target != null && rowShown(listState, target) } }
        if (Watch.showFollowChip(ui.following, visible, target != null)) {
            Box(
                Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp).heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp))
                    .background(Lab.colors.accent).bouncyClickable(pressedScale = 0.95f, onClick = actions.onFollow)
                    .padding(horizontal = 18.dp).testTag(WatchTags.FOLLOW),
                contentAlignment = Alignment.Center,
            ) {
                Text("↓ Back to now", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/** The video's box: 16:9, ≥ 200 dp tall, nothing on top of it. Offline → says it needs a connection. */
@Composable
private fun VideoArea(ui: WatchPlayerUi, actions: WatchPlayerActions, video: @Composable (Modifier) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // The reader (embedding off): no player — the box shrinks to its message.
        val box = if (ui.reader) Modifier.fillMaxWidth().background(Color.Black).testTag(WatchTags.VIDEO)
        else Modifier.fillMaxWidth().aspectRatio(16f / 9f).heightIn(min = 200.dp).background(Color.Black).testTag(WatchTags.VIDEO)
        when {
            ui.isFile && ui.fileSource == null && ui.video?.status == "uploading" -> Box(box, contentAlignment = Alignment.Center) {
                BoxMessage("📁", "The upload isn’t finished", "Carry on from 📺 Watch (or pick the same file again) — only the missing parts are sent.")
            }
            ui.isFile && ui.fileSource == null && ui.error != null -> Box(box, contentAlignment = Alignment.Center) { BoxMessage("📁", "This video isn’t here", ui.error) }
            ui.isFile && !ui.videoCanPlay && ui.fileSource != null -> Box(box, contentAlignment = Alignment.Center) {
                BoxMessage("📴", "This video streams from your account", "It needs a connection here. ⬇ Keep on this phone (⋮) to watch it on the train — the transcript below is on this phone.")
            }
            !ui.isFile && !ui.online -> Box(box, contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Text("📴", fontSize = 32.sp)
                    Text("The video needs a connection", color = Color.White, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
                    Text("The transcript below is on this phone.", color = Color.White.copy(alpha = 0.7f), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                }
            }
            ui.playerProblem != null -> PlayerProblemBox(ui.playerProblem, actions, box)
            ui.startMs == null -> Box(box)
            else -> androidx.compose.runtime.key(ui.playerKey) { video(box) }
        }
        if (ui.isFile) FileSourceLine(ui, actions)
    }
}

@Composable
private fun BoxMessage(icon: String, headline: String, detail: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
        Text(icon, fontSize = 32.sp)
        Text(headline, color = Color.White, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
        Text(detail, color = Color.White.copy(alpha = 0.7f), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
    }
}

/** Under one of his video files: where it plays from, and ⬇ Keep on this phone (with its progress). */
@Composable
private fun FileSourceLine(ui: WatchPlayerUi, actions: WatchPlayerActions) {
    val keep = ui.keepFraction
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp).testTag(WatchTags.FILE_SOURCE), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                when {
                    keep != null -> "⬇ Keeping it on this phone… ${(keep * 100).toInt()}%"
                    ui.fileSource?.kind == "local" -> "📱 Playing from this phone — works offline"
                    ui.fileSource?.kind == "kept" || ui.kept -> "⬇ Kept on this phone — works offline"
                    else -> "☁ Streaming from your account"
                },
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.weight(1f),
            )
            if (keep == null && !ui.hasLocal && !ui.kept && ui.video?.media_path != null) {
                SecondaryPill("⬇ Keep", Modifier.height(40.dp), enabled = ui.online, horizontalPadding = 14.dp, fontSize = 14.sp, onClick = actions.onKeep)
            }
        }
        if (keep != null) LinearProgressIndicator(progress = { keep }, modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)), color = Lab.colors.accent, trackColor = Lab.colors.faint)
    }
}

/**
 * The player failed: what happened IN THE PLAYER'S PLACE (the WebView is gone — nothing is ever drawn
 * over a working player), with Open on YouTube ↗ and, when it may help, Try again.
 */
@Composable
fun PlayerProblemBox(problem: Watch.PlayerProblem, actions: WatchPlayerActions, modifier: Modifier) {
    Box(modifier.background(Color(0xFF1F2937)), contentAlignment = Alignment.Center) {
        Column(
            Modifier.fillMaxWidth().testTag(WatchTags.PROBLEM).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(problem.headline, color = Color.White, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
            Text(problem.detail, color = Color.White.copy(alpha = 0.75f), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
            if (problem.reader) Text(Watch.READER_REAL_VOICES, color = Color(0xFFFDE68A), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 4.dp)) {
                if (problem.retry) SecondaryPill("Try again", Modifier.height(44.dp), horizontalPadding = 16.dp, fontSize = 15.sp, onClick = actions.onRetryPlayer)
                if (problem.openOnYouTube) PrimaryPill(if (problem.reader) "▶ Watch on YouTube ↗" else "Open on YouTube ↗", Modifier.height(44.dp), onClick = actions.onOpenOnYouTube)
                if (problem.reader) SecondaryPill("🎧 My audio", Modifier.height(44.dp), horizontalPadding = 14.dp, fontSize = 15.sp, onClick = actions.onOpenMyAudio)
            }
        }
    }
}

/** A drawn stand-in for the player (screenshots / previews): a colour field with a clock. */
@Composable
fun VideoStandIn(modifier: Modifier, clock: String = "") {
    Box(modifier.background(Color(0xFF334155)), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("▶ YouTube player", color = Color.White.copy(alpha = 0.85f), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            if (clock.isNotEmpty()) Text(clock, color = Color.White.copy(alpha = 0.6f), fontSize = 13.sp)
        }
    }
}

@Composable
private fun Controls(ui: WatchPlayerUi, actions: WatchPlayerActions, shadow: ShadowUi, shadowActions: ShadowActions) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        StatusNotices(ui, actions)
        if (shadow.active) {
            // 🗣 Shadow replaces the line card and the bar (the transcript stays below).
            val l = ui.lines.getOrNull(shadow.index)
            ShadowPanel(
                shadow, shadowActions,
                l?.let { ShadowPanelLine(it.zh, it.pinyin, it.english, Watch.clock(it.start_ms), it.speaker) },
                chinese = { _ -> if (l != null) LineChinese(l, false, ui.known, 22, actions.onWord) },
                voiceNote = if (ui.reader) Watch.READER_VOICE else null,
                speedLabel = Watch.speedLabel(ui.speed),
                onSpeed = actions.onSpeed,
            )
            return@Column
        }
        LineCard(ui, actions)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceEvenly) {
            val has = ui.lines.isNotEmpty()
            BarButton(Icons.Filled.SkipPrevious, "Previous line", has, actions.onPrev)
            BarButton(Icons.Filled.Replay, "Replay this line", has && ui.active >= 0, actions.onReplay)
            // The reader: ▶ reads on with the app voice.
            val canPlay = if (ui.reader) has else ui.ready && ui.videoCanPlay
            val busy = if (ui.reader) ui.readerPlaying else ui.playing
            Box(
                Modifier.size(56.dp).clip(CircleShape).background(if (canPlay) Lab.colors.accent else Lab.colors.faint)
                    .bouncyClickable(enabled = canPlay, pressedScale = 0.9f, onClick = actions.onToggle)
                    .semantics { contentDescription = if (busy) "Pause" else if (ui.reader) "Read on with the app voice" else "Play" },
                contentAlignment = Alignment.Center,
            ) { Icon(if (busy) Icons.Filled.Pause else Icons.Filled.PlayArrow, null, tint = Color.White, modifier = Modifier.size(30.dp)) }
            BarButton(Icons.Filled.SkipNext, "Next line", has, actions.onNext)
            Chip(Watch.speedLabel(ui.speed), ui.speed != 1.0, Modifier.width(64.dp), actions.onSpeed)
        }
        Toggles(ui, actions)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Toggles(ui: WatchPlayerUi, actions: WatchPlayerActions) {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ShadowStartChip(enabled = ui.lines.isNotEmpty() && (ui.reader || ui.ready || !ui.online), onClick = actions.onShadow)
        Chip("拼", ui.pinyin, Modifier.width(52.dp), actions.onPinyin)
        Chip("EN", ui.english, Modifier.width(52.dp), actions.onEnglish)
        Chip("⏸ Pause after each line", ui.pauseEachLine, Modifier, actions.onPauseMode)
        Chip("👂 Listen first", ui.listenFirst, Modifier, actions.onListenFirst)
        // ✨ Cards from the whole video (docs/REAL_VOICES.md "Flashcards from a recording"), once its transcript is ready.
        if (ui.video?.status == "ready" && ui.lines.isNotEmpty()) Chip("✨ Make flashcards", false, Modifier.testTag(RecordingCardsTags.OPEN), actions.onMakeCards)
    }
}

@Composable
private fun StatusNotices(ui: WatchPlayerUi, actions: WatchPlayerActions) {
    val v = ui.video
    if (v == null) {
        if (ui.error != null) InlineNotice(ui.error, kind = if (ui.online) NoticeKind.Error else NoticeKind.Offline, actionLabel = if (ui.online) "Retry" else null, onAction = actions.onReload)
        else if (ui.loading) InlineNotice("Opening the transcript…", kind = NoticeKind.Info)
        else if (ui.online) InlineNotice("Getting the video ready… the transcript starts once it has loaded.", kind = NoticeKind.Info)
        return
    }
    when {
        v.status == "failed" -> InlineNotice(v.statusLine, kind = NoticeKind.Error, actionLabel = if (ui.online && !ui.retrying) "Retry" else null, onAction = actions.onRetry)
        v.working -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(v.statusLine, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.accent, fontWeight = FontWeight.SemiBold)
            LinearProgressIndicator(Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)), color = Lab.colors.accent, trackColor = Lab.colors.faint)
            Text("Watch meanwhile — lines appear as each part is done.", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
    }
}

/** The line on screen: word chips (→ the language explorer), pinyin, English; covered in listen-first mode. */
@Composable
private fun LineCard(ui: WatchPlayerUi, actions: WatchPlayerActions) {
    val i = ui.active
    val line = ui.lines.getOrNull(i)
    val reveal = ui.cardReveal
    LabCard(Modifier.testTag(WatchTags.CARD)) {
        Column(
            Modifier.fillMaxWidth().heightIn(min = 120.dp)
                .then(if (line != null && ui.listenFirst) Modifier.clickable(onClick = actions.onReveal) else Modifier)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (line == null) {
                Text(
                    when {
                        ui.lines.isEmpty() && ui.video?.working == true -> "The lines appear here as the transcript is made."
                        ui.lines.isEmpty() -> "No transcript lines yet."
                        else -> "The first line is at ${Watch.clock(ui.lines.first().start_ms)} — ⏭ jumps there."
                    },
                    style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted,
                )
                return@Column
            }
            Text(
                listOfNotNull("Line ${i + 1} of ${ui.lines.size}", Watch.clock(line.start_ms), line.speaker).joinToString(" · "),
                style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted,
            )
            if (ui.reader) Text(Watch.READER_VOICE, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, modifier = Modifier.testTag(WatchTags.READER_VOICE))
            if (reveal == Reveal.LISTEN) {
                CoveredBars(line.zh.length)
                Text("👂 Listen — tap to see the Chinese", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                return@Column
            }
            val showPinyin = if (ui.listenFirst) reveal == Reveal.PINYIN || reveal == Reveal.ENGLISH else ui.pinyin
            val showEnglish = if (ui.listenFirst) reveal == Reveal.ENGLISH else ui.english
            LineChinese(line, showPinyin, ui.known, 22, actions.onWord)
            if (showEnglish) {
                HorizontalDivider(color = Lab.colors.faint)
                Text(line.english ?: "Translation coming…", style = MaterialTheme.typography.bodyLarge, color = if (line.english == null) Lab.colors.muted else Lab.colors.ink)
            }
            if (ui.listenFirst && reveal != Reveal.ENGLISH) Text("Tap for more", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
    }
}

@Composable
private fun LineChinese(line: WatchLineDto, showPinyin: Boolean, known: Set<String>, size: Int, onWord: (ReaderWordDto, String) -> Unit) {
    val words = remember(line.zh) { DeviceWords.of(line.zh) }
    ChineseWords(
        text = line.zh,
        words = words,
        isMe = false,
        color = Lab.colors.ink,
        showPinyin = showPinyin,
        known = known,
        onChip = { k ->
            val ws = words ?: return@ChineseWords
            val offsets = ReaderWords.offsets(ws.map { it.text })
            onWord(ws[k], ReaderWords.sentenceAround(line.zh, offsets[k], offsets[k] + ws[k].text.length))
        },
        fontSize = size.sp,
        plain = {
            Column {
                Text(line.zh, color = Lab.colors.ink, fontSize = size.sp, lineHeight = (size * 1.4).sp)
                if (showPinyin && line.pinyin != null) Text(line.pinyin, color = Lab.colors.accent, fontSize = 14.sp)
            }
        },
    )
}

/** A covered line: soft bars about as long as its text (listen first, read later). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CoveredBars(chars: Int) {
    val bars = remember(chars) {
        val widths = mutableListOf<Int>()
        var left = chars.coerceIn(3, 40)
        var k = 0
        while (left > 0) {
            val w = minOf(left, listOf(2, 4, 3, 5, 2, 3)[k % 6])
            widths += w; left -= w; k++
        }
        widths
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (w in bars) Box(Modifier.width((w * 18).dp).height(18.dp).clip(RoundedCornerShape(9.dp)).background(Lab.colors.faint))
    }
}

private sealed interface Row_ {
    data class Line(val i: Int, val line: WatchLineDto) : Row_
    data class Gap(val startMs: Long, val endMs: Long) : Row_
}

private fun rows(ui: WatchPlayerUi): List<Row_> {
    val out = ui.lines.mapIndexed { i, l -> Row_.Line(i, l) as Row_ } + ui.video?.gaps.orEmpty().map { Row_.Gap(it.start_ms, it.end_ms) }
    return out.sortedBy { when (it) { is Row_.Line -> it.line.start_ms; is Row_.Gap -> it.startMs } }
}

/** The list index of line [i] (header + gaps before it). */
private fun itemIndexOfLine(ui: WatchPlayerUi, i: Int): Int? {
    val k = rows(ui).indexOfFirst { it is Row_.Line && it.i == i }
    return if (k < 0) null else k + 1
}

@Composable
private fun Transcript(ui: WatchPlayerUi, actions: WatchPlayerActions, listState: LazyListState, modifier: Modifier, header: Boolean) {
    val active = ui.active
    val items = remember(ui.video) { rows(ui) }
    LazyColumn(
        modifier.testTag(WatchTags.TRANSCRIPT),
        state = listState,
        contentPadding = PaddingValues(start = if (header) 12.dp else 0.dp, end = if (header) 12.dp else 0.dp, top = 10.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // One item before the lines (keeps itemIndexOfLine simple).
        item(key = "head") { Spacer(Modifier.height(1.dp)) }
        items(items, key = { when (it) { is Row_.Line -> "l${it.i}"; is Row_.Gap -> "g${it.startMs}" } }) { r ->
            when (r) {
                is Row_.Gap -> Text(
                    "No transcript for ${Watch.clock(r.startMs)}–${Watch.clock(r.endMs)}",
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint.copy(alpha = 0.5f)).padding(12.dp),
                )
                is Row_.Line -> LineRow(r.i, r.line, ui, current = r.i == active, reveal = ui.lineReveal(r.i), onSeek = { actions.onTapLine(r.i) }, onReveal = { actions.onRevealLine(r.i) })
            }
        }
        if (ui.lines.isEmpty() && ui.video?.gaps.isNullOrEmpty()) item(key = "none") {
            Text(
                if (ui.video?.working == true || ui.video == null) "The transcript shows up here, part by part." else "No transcript.",
                style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(12.dp),
            )
        }
    }
}

/**
 * One transcript row. Outside listen first a tap anywhere plays from it. In listen first the row stays
 * covered after it has played (nothing opens by itself): a tap on its text uncovers the Chinese, then
 * the pinyin, then the English; the time on the left plays from it.
 */
@Composable
private fun LineRow(i: Int, line: WatchLineDto, ui: WatchPlayerUi, current: Boolean, reveal: Reveal, onSeek: () -> Unit, onReveal: () -> Unit) {
    val border by animateColorAsState(if (current) Lab.colors.accent else Color.Transparent, label = "watchLine")
    val listen = ui.listenFirst
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (current) Lab.colors.accentSoft else Lab.colors.card)
            .border(2.dp, border, RoundedCornerShape(14.dp))
            .then(if (listen) Modifier else Modifier.clickable(onClick = onSeek))
            .heightIn(min = 48.dp)
            .testTag(WatchTags.line(i)),
        verticalAlignment = Alignment.Top,
    ) {
        val timeColor = if (current) Lab.colors.accent else Lab.colors.muted
        Box(
            Modifier.width(if (listen) 60.dp else 56.dp).heightIn(min = 48.dp)
                .then(if (listen) Modifier.clickable(onClick = onSeek).semantics { contentDescription = "Play from ${Watch.clock(line.start_ms)}" } else Modifier)
                .padding(start = 12.dp, top = 12.dp)
                .testTag(WatchTags.lineTime(i)),
        ) {
            Text(if (listen) "▶ ${Watch.clock(line.start_ms)}" else Watch.clock(line.start_ms), style = MaterialTheme.typography.labelSmall, color = timeColor)
        }
        Column(
            Modifier.weight(1f).heightIn(min = 48.dp)
                .then(if (listen) Modifier.clickable(onClick = onReveal) else Modifier)
                .padding(end = 12.dp, top = 8.dp, bottom = 8.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            if (reveal == Reveal.LISTEN) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.padding(vertical = 4.dp).width((line.zh.length.coerceIn(3, 12) * 14).dp).height(16.dp).clip(RoundedCornerShape(8.dp)).background(Lab.colors.faint))
                    Text("tap to see", style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
                }
            } else {
                val showPinyin = if (listen) reveal == Reveal.PINYIN || reveal == Reveal.ENGLISH else ui.pinyin
                val showEnglish = if (listen) reveal == Reveal.ENGLISH else ui.english
                Text(line.zh, color = Lab.colors.ink, fontSize = 18.sp, lineHeight = 26.sp)
                if (showPinyin && line.pinyin != null) Text(line.pinyin, color = Lab.colors.accent, fontSize = 13.sp)
                if (showEnglish && line.english != null) Text(line.english, color = Lab.colors.muted, fontSize = 14.sp)
            }
        }
    }
}

@Composable
private fun BarButton(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(48.dp)) {
        Icon(icon, label, tint = if (enabled) Lab.colors.ink else Lab.colors.faint, modifier = Modifier.size(28.dp))
    }
}

@Composable
private fun Chip(label: String, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(14.dp)).background(if (on) Lab.colors.accent else Lab.colors.faint)
            .bouncyClickable(pressedScale = 0.96f, onClick = onClick).padding(horizontal = 12.dp)
            .semantics { contentDescription = "$label ${if (on) "on" else "off"}" },
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}
