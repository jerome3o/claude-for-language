package dev.jeromeswannack.chineselearning.lab.ui.myaudio

import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.data.realvoices.MyAudioItemDto
import dev.jeromeswannack.chineselearning.lab.data.realvoices.MyAudioStore
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoiceSourceDto
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.realvoices.playClip
import dev.jeromeswannack.chineselearning.lab.ui.realvoices.rememberClipPlayer
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowActions
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowLine
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowPanel
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowPanelLine
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowSource
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowStartChip
import dev.jeromeswannack.chineselearning.lab.ui.shadow.ShadowUi
import dev.jeromeswannack.chineselearning.lab.ui.shadow.rememberShadowLoop
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import dev.jeromeswannack.chineselearning.lab.core.recordingcards.RecordingCards
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.RecordingCardsSheet
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.RecordingCardsTags
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.rememberRecordingCards

/*
 * 🎧 My audio (docs/REAL_VOICES.md "My audio"; web pages/MyAudioPage.tsx + RealVoicesSourcePage.tsx):
 * - `/my-audio`: his own audio files — ＋ Add (the system file picker), title + series, the upload in
 *   8 MiB parts with progress (resumes from the parts the server has), status, Open, Try again, Delete.
 * - `/real-voices/source?src=&at=`: a source's transcript around a moment, opened AT the line (scrolled to,
 *   highlighted), ▶ per sentence (a clip, or a seek into the streamed file), "▶ Play from a little before"
 *   (core RealVoices.leadInIndex) / "▶ From here" playing on — "Open ›" / the source link of a Real voices row (an
 *   upload, a lesson, a kept conversation), and a ready file's Open.
 */

fun NavGraphBuilder.myAudioGraph(nav: LabNav) {
    composable(Routes.route("/my-audio")) { MyAudioRoute(nav) }
    composable(
        Routes.route("/real-voices/source?src={src}&at={at}"),
        arguments = listOf(
            navArgument("src") { type = NavType.StringType; nullable = true; defaultValue = null },
            navArgument("at") { type = NavType.StringType; nullable = true; defaultValue = null },
        ),
    ) { entry ->
        SourceRoute(nav, entry.arguments?.getString("src").orEmpty(), entry.arguments?.getString("at")?.toLongOrNull() ?: 0L)
    }
}

data class MyAudioUi(
    val items: List<MyAudioItemDto>? = null,
    val available: Boolean = true,
    val picked: PickedFile? = null,
    val title: String = "",
    val label: String = "",
    val uploading: Float? = null,
    val error: String? = null,
)

data class PickedFile(val uri: Uri?, val name: String, val bytes: Long)

class MyAudioActions(
    val onBack: () -> Unit = {},
    val onPick: () -> Unit = {},
    val onTitle: (String) -> Unit = {},
    val onLabel: (String) -> Unit = {},
    val onUpload: () -> Unit = {},
    val onCancel: () -> Unit = {},
    val onOpen: (MyAudioItemDto) -> Unit = {},
    val onRetry: (MyAudioItemDto) -> Unit = {},
    val onDelete: (MyAudioItemDto) -> Unit = {},
    /** ✨ Make flashcards from a ready file (docs/REAL_VOICES.md "Flashcards from a recording"). */
    val onMakeCards: (MyAudioItemDto) -> Unit = {},
)

private fun megabytes(b: Long) = if (b >= 1_048_576) "%.1f MB".format(b / 1_048_576.0) else "${maxOf(1, b / 1024)} KB"

fun MyAudioItemDto.statusLine(): String = when (status) {
    "ready" -> "$segment_count sentences" + (duration_ms?.let { " · ${RealVoices.formatTime(it)}" } ?: "")
    "failed" -> error ?: "Something went wrong"
    "uploading" -> "Upload not finished — pick the file again to resume"
    else -> progress ?: "Working on it…"
}

@Composable
fun MyAudioScreen(ui: MyAudioUi, actions: MyAudioActions) {
    LabScreen("🎧 My audio", onBack = actions.onBack, modifier = Modifier.testTag("my-audio")) {
        item {
            Text(
                "Add audio you have — a course, an audiobook, a recording. It is transcribed sentence by sentence (Chinese, pinyin, English), and its voices then play your words in the explorer and on listening cards. Only you can hear it.",
                style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted,
            )
        }
        if (!ui.available) item { InlineNotice("Transcription isn't set up on the server yet.") }
        item {
            LabCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val p = ui.picked
                    if (p == null) {
                        PrimaryPill("＋ Add an audio file", Modifier.fillMaxWidth().testTag("my-audio-pick"), enabled = ui.available, onClick = actions.onPick)
                    } else {
                        Text("${p.name} · ${megabytes(p.bytes)}", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
                        OutlinedTextField(ui.title, actions.onTitle, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(ui.label, actions.onLabel, label = { Text("Series or source (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        ui.uploading?.let { f -> LinearProgressIndicator(progress = { f }, modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)), color = Lab.colors.accent) }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            PrimaryPill(ui.uploading?.let { "Uploading… ${(it * 100).toInt()}%" } ?: "Upload", Modifier.weight(1f).testTag("my-audio-upload"), enabled = ui.uploading == null, onClick = actions.onUpload)
                            SecondaryPill("Cancel", enabled = ui.uploading == null, onClick = actions.onCancel)
                        }
                    }
                }
            }
        }
        ui.error?.let { e -> item { InlineNotice(e, kind = NoticeKind.Error) } }
        val items = ui.items
        if (items != null && items.isEmpty()) item { Text("No audio yet.", color = Lab.colors.muted) }
        items(items.orEmpty(), key = { it.id }) { it ->
            LabCard(Modifier.testTag("my-audio-item")) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(it.title, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, color = Lab.colors.ink)
                    Text(listOfNotNull(it.label, megabytes(it.bytes), it.statusLine()).joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (it.status == "ready") PrimaryPill("▶ Open", Modifier.testTag("my-audio-open")) { actions.onOpen(it) }
                        if (it.status == "ready") SecondaryPill("✨ Cards", Modifier.testTag(RecordingCardsTags.OPEN), horizontalPadding = 14.dp) { actions.onMakeCards(it) }
                        if (it.status == "failed") SecondaryPill("↻ Try again") { actions.onRetry(it) }
                        SecondaryPill("🗑 Delete", danger = true) { actions.onDelete(it) }
                    }
                }
            }
        }
    }
}

@Composable
private fun MyAudioRoute(nav: LabNav) {
    val app = nav.app
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var ui by remember { mutableStateOf(MyAudioUi()) }
    var reload by remember { mutableStateOf(0) }
    LaunchedEffect(reload) {
        runCatching { MyAudioStore.list(app) }
            .onSuccess { r -> ui = ui.copy(items = r.items, available = r.transcription_available, error = null) }
            .onFailure { e -> ui = ui.copy(error = if (!app.online.value) "My audio needs a connection." else e.userMessage()) }
    }
    // While something is being transcribed, look again every 5 s.
    val working = ui.items.orEmpty().any { it.status in setOf("queued", "transcribing", "translating") }
    LaunchedEffect(working) {
        while (working) {
            delay(5000)
            reload++
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        var name = "audio"
        var size = 0L
        context.contentResolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it) ?: name }
                c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 }?.let { size = c.getLong(it) }
            }
        }
        val resume = ui.items.orEmpty().firstOrNull { it.status == "uploading" && it.filename == name && it.bytes == size }
        ui = ui.copy(picked = PickedFile(uri, name, size), title = resume?.title ?: name.substringBeforeLast('.'), label = resume?.label.orEmpty(), error = null)
    }
    // ✨ Make flashcards from one file: its sheet (a fresh tap re-opens it).
    var cardsItem by remember { mutableStateOf<MyAudioItemDto?>(null) }
    var cardsTap by remember { mutableStateOf(0) }
    cardsItem?.let { item ->
        val cards = rememberRecordingCards(app, "upload:${item.id}", item.title, "my_audio")
        LaunchedEffect(item.id, cardsTap) { cards.show() }
        RecordingCardsSheet(cards) { deckId -> nav.open(Routes.deck(deckId)) }
    }
    MyAudioScreen(
        ui,
        MyAudioActions(
            onBack = nav::back,
            onPick = { picker.launch(arrayOf("audio/*")) },
            onTitle = { ui = ui.copy(title = it) },
            onLabel = { ui = ui.copy(label = it) },
            onCancel = { ui = ui.copy(picked = null) },
            onUpload = {
                val p = ui.picked ?: return@MyAudioActions
                val uri = p.uri ?: return@MyAudioActions
                ui = ui.copy(uploading = 0f, error = null)
                scope.launch {
                    val resume = ui.items.orEmpty().firstOrNull { it.status == "uploading" && it.filename == p.name && it.bytes == p.bytes }
                    runCatching {
                        MyAudioStore.upload(app, uri, p.name, p.bytes, ui.title.trim().ifEmpty { p.name }, ui.label.trim().ifEmpty { null }, resume) { f -> ui = ui.copy(uploading = f) }
                    }.onSuccess { ui = ui.copy(picked = null, uploading = null) }
                        .onFailure { e -> ui = ui.copy(uploading = null, error = "${e.userMessage()} — pick the file again to resume.") }
                    reload++
                }
            },
            onOpen = { item ->
                app.analytics.track("my_audio.open", mapOf("status" to item.status))
                nav.open(RealVoices.sourcePath("upload", item.id, 0.0, "lab"))
            },
            onRetry = { item -> scope.launch { runCatching { MyAudioStore.retry(app, item.id) }; reload++ } },
            onMakeCards = { item ->
                cardsItem = item
                cardsTap++
            },
            onDelete = { item ->
                scope.launch {
                    runCatching { MyAudioStore.delete(app, item.id) }.onFailure { e -> ui = ui.copy(error = e.userMessage()) }
                    app.analytics.track("my_audio.delete")
                    reload++
                }
            },
        ),
    )
}

// ── The source page ─────────────────────────────────────────────────────────

data class SourceUi(val source: RealVoiceSourceDto? = null, val segments: List<RealVoiceSegment> = emptyList(), val at: Long = 0, val error: String? = null)

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun SourceScreen(
    ui: SourceUi,
    playing: String?,
    onBack: () -> Unit,
    onPlay: (RealVoiceSegment) -> Unit,
    notice: String? = null,
    /** 🗣 Shadow: say each sentence after the real speaker (docs/REAL_VOICES.md "Shadow"). */
    shadow: ShadowUi = ShadowUi(),
    shadowActions: ShadowActions = ShadowActions(),
    onShadow: (() -> Unit)? = null,
    onMakeCards: (() -> Unit)? = null,
    /** ▶ Play on from a line (from = before / here); null = no play-on row. */
    onPlayOn: ((RealVoiceSegment, String) -> Unit)? = null,
    playingOn: Boolean = false,
    onStop: () -> Unit = {},
    listState: LazyListState = rememberLazyListState(),
) {
    val src = ui.source
    val atIndex = ui.segments.lastOrNull { it.start_ms <= ui.at }?.i ?: ui.segments.firstOrNull()?.i
    val shadowSeg = if (shadow.active) ui.segments.getOrNull(shadow.index) else null
    // Opened at the line: scrolled to it once (a third down the screen), highlighted.
    var scrolled by remember { mutableStateOf(false) }
    LaunchedEffect(ui.segments.isNotEmpty()) {
        if (scrolled || ui.segments.isEmpty()) return@LaunchedEffect
        val total = snapshotFlow { listState.layoutInfo.totalItemsCount }.first { it >= ui.segments.size && it > 0 }
        val k = ui.segments.indexOfFirst { it.i == atIndex }
        if (k > 0) runCatching { listState.scrollToItem(total - ui.segments.size + k, -listState.layoutInfo.viewportSize.height / 3) }
        scrolled = true
    }
    val first = ui.segments.firstOrNull { it.i == atIndex }
    val lead = atIndex?.let { a -> ui.segments.firstOrNull { it.i == RealVoices.leadInIndex(a, ui.segments.first().i) } }
    LabScreen(src?.title ?: "🎧 Real voices", onBack = onBack, subtitle = src?.let { s -> listOfNotNull(RealVoices.KIND_LABELS[s.kind], s.label, "from ${RealVoices.formatTime(ui.at)}").joinToString(" · ") }, modifier = Modifier.testTag("real-voices-source"), listState = listState) {
        ui.error?.let { e -> item { InlineNotice(e, kind = NoticeKind.Error) } }
        notice?.let { n -> item { InlineNotice(n) } }
        // ✨ Cards from the whole recording (an upload, a podcast episode — docs/REAL_VOICES.md "Flashcards from a recording").
        if (src != null && onMakeCards != null && RecordingCards.parseRef(src.src) != null && !shadow.active) item {
            SecondaryPill("✨ Make flashcards from this recording", Modifier.testTag(RecordingCardsTags.OPEN), onClick = onMakeCards)
        }
        if (shadow.active) {
            item(key = "shadow") {
                ShadowPanel(
                    shadow, shadowActions,
                    shadowSeg?.let { ShadowPanelLine(it.text, it.pinyin, it.english, RealVoices.formatTime(it.start_ms), it.speaker) },
                )
            }
        } else if (onShadow != null && src != null && RealVoices.isAudioPlayable(src.playable) && ui.segments.isNotEmpty()) {
            item(key = "shadow-start") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    ShadowStartChip(enabled = true, onClick = onShadow)
                    Text("Say each sentence after the speaker", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                }
            }
        }
        // ▶ Play on: from a couple of lines before (the line heard in its context, one tap) or from the line itself.
        if (onPlayOn != null && !shadow.active && first != null && src != null && RealVoices.isAudioPlayable(src.playable)) {
            item(key = "play-on") {
                androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (playingOn) SecondaryPill("■ Stop", Modifier.testTag(SourceTags.STOP), onClick = onStop)
                    else {
                        if (lead != null && lead.i != first.i) SecondaryPill("▶ Play from a little before", Modifier.testTag(SourceTags.LEAD_IN)) { onPlayOn(lead, "before") }
                        SecondaryPill(if (lead != null && lead.i != first.i) "▶ From here" else "▶ Play on from here", Modifier.testTag(SourceTags.PLAY_ON)) { onPlayOn(first, "here") }
                    }
                }
            }
        }
        items(ui.segments, key = { it.i }) { s ->
            val at = s.i == atIndex || s.i == shadowSeg?.i
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (at) Lab.colors.accentSoft else Lab.colors.card).padding(12.dp)
                    .testTag(if (s.i == atIndex) SourceTags.AT else SourceTags.SEGMENT),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(RealVoices.formatTime(s.start_ms), style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted, modifier = Modifier.width(52.dp))
                Column(Modifier.weight(1f)) {
                    Text(s.text, fontSize = 18.sp, lineHeight = 26.sp, color = Lab.colors.ink)
                    s.english?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
                }
                Spacer(Modifier.width(8.dp))
                if (src != null && RealVoices.isAudioPlayable(src.playable)) {
                    SecondaryPill(if (playing == "seg:${s.i}") "■" else "▶", horizontalPadding = 14.dp) { onPlay(s) }
                }
            }
        }
    }
}

object SourceTags {
    const val AT = "real-voices-source-at"
    const val SEGMENT = "real-voices-source-seg"
    const val LEAD_IN = "real-voices-source-lead-in"
    const val PLAY_ON = "real-voices-source-play-on"
    const val STOP = "real-voices-source-stop"
}

@Composable
private fun SourceRoute(nav: LabNav, src: String, at: Long) {
    val app = nav.app
    var ui by remember { mutableStateOf(SourceUi(at = at)) }
    var notice by remember { mutableStateOf<String?>(null) }
    val player = rememberClipPlayer()
    val playing by player.playing.collectAsState()
    val scope = rememberCoroutineScope()
    LaunchedEffect(src, at) {
        runCatching { RealVoicesStore.segmentsAt(app, src, at) }
            .onSuccess { r -> ui = ui.copy(source = r.source, segments = r.segments, error = null) }
            .onFailure { e -> ui = ui.copy(error = e.userMessage()) }
    }
    val cards = rememberRecordingCards(app, src, ui.source?.title.orEmpty(), "source")
    RecordingCardsSheet(cards) { deckId -> nav.open(Routes.deck(deckId)) }
    fun play(s: RealVoiceSegment) {
        val source = ui.source ?: return
        val m = RealVoiceMatch(id = "seg", src = source.src, kind = source.kind, source_id = source.source_id, playable = source.playable, media_path = source.media_path, segment = s, segment_count = source.segment_count)
        playClip(app, scope, player, "seg:${s.i}", m, RealVoices.sentenceWindow(s), "sentence", "source") { notice = it }
    }
    // ▶ Play on: line after line until the end of the page, a tap on ■ Stop, or something else playing.
    var playOnJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    fun stopPlayOn() {
        playOnJob?.cancel()
        playOnJob = null
        player.stop()
    }
    fun playOn(start: RealVoiceSegment, from: String) {
        val source = ui.source ?: return
        app.analytics.track("real_voices.play_on", mapOf("kind" to source.kind, "from" to from, "where" to "source"))
        playOnJob?.cancel()
        playOnJob = scope.launch {
            var k = ui.segments.indexOfFirst { it.i == start.i }
            while (k in ui.segments.indices) {
                val s = ui.segments[k]
                val id = "seg:${s.i}"
                if (player.playing.value == id) player.stop()
                play(s)
                if (withTimeoutOrNull(8000) { player.playing.first { it == id } } == null) break
                player.playing.first { it != id }
                if (player.lastCompleted != id) break
                k++
            }
            playOnJob = null
        }
    }
    var loadingMore by remember { mutableStateOf(false) }
    // 🗣 Shadow over the sentences on the page (the next 40 are fetched as it nears the last one).
    val shadow = rememberShadowLoop(
        ShadowSource(
            surface = "my_audio",
            count = ui.segments.size,
            line = { k -> ui.segments.getOrNull(k)?.let { ShadowLine(it.text, maxOf(0L, it.end_ms - it.start_ms)) } },
            playLine = { k, done ->
                val s = ui.segments.getOrNull(k)
                if (s == null) done()
                else {
                    val id = "seg:${s.i}"
                    if (player.playing.value == id) player.stop()
                    play(s)
                    // Its end: the clip playing, then not (or it never started — offline, a failure: 4 s).
                    scope.launch {
                        val started = withTimeoutOrNull(4000) { player.playing.first { it == id } } != null
                        if (started) player.playing.first { it != id }
                        done()
                    }
                }
            },
            stopAudio = { player.stop() },
            onLineChange = { k ->
                val last = ui.segments.lastOrNull()
                if (k >= ui.segments.size - 3 && last != null && !loadingMore) {
                    loadingMore = true
                    scope.launch {
                        runCatching { RealVoicesStore.segments(app, src, last.i + 1, last.i + 40) }
                            .onSuccess { r -> ui = ui.copy(segments = ui.segments + r.segments.filter { n -> n.i > last.i && ui.segments.none { o -> o.i == n.i } }) }
                        loadingMore = false
                    }
                }
            },
        ),
    )
    SourceScreen(
        ui, playing, nav::back,
        { s ->
            if (shadow.ui.active) shadow.goTo(ui.segments.indexOfFirst { it.i == s.i })
            else {
                playOnJob?.cancel()
                playOnJob = null
                play(s)
            }
        },
        notice,
        shadow = shadow.ui,
        shadowActions = shadow.actions,
        onPlayOn = { s, from -> playOn(s, from) },
        playingOn = playOnJob != null,
        onStop = { stopPlayOn() },
        onShadow = {
            stopPlayOn()
            player.stop()
            val atIndex = ui.segments.lastOrNull { it.start_ms <= ui.at }?.i ?: ui.segments.firstOrNull()?.i
            shadow.start(maxOf(0, ui.segments.indexOfFirst { it.i == atIndex }))
        },
        onMakeCards = cards::show,
    )
}
