package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Reply
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Videocam
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.zIndex
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.kit.ErrorState
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

class ChatActions(
    val onBack: () -> Unit = {},
    val onDraft: (String) -> Unit = {},
    val onSend: () -> Unit = {},
    val onReply: (ChatMessageDto?) -> Unit = {},
    val onPlay: (ChatMessageDto) -> Unit = {},
    val onOpenSheet: (ChatSheet?) -> Unit = {},
    /** "🎓 Open in Coach" (docs/CHAT.md "Chat ↔ Coach"): the chip under my bubble (source "chip"). */
    val onOpenCoach: (ChatMessageDto, source: String) -> Unit = { _, _ -> },
    val onReact: (ChatMessageDto, String) -> Unit = { _, _ -> },
    val onViewCheck: (ChatMessageDto) -> Unit = {},

    val onDismissNotice: () -> Unit = {},
    /** "Change" on a "✓ Added to From chats" notice (null = none: previews). */
    val moveAdded: dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions? = null,
    val onJoinCall: (String) -> Unit = {},
    val onRetry: () -> Unit = {},
    // ---- PR 2 ----
    val onRetryPending: (clientId: String) -> Unit = {},
    val onDiscardPending: (clientId: String) -> Unit = {},
    val onCancelEdit: () -> Unit = {},
    val onOpenSearch: () -> Unit = {},
    val onSearchQuery: (String) -> Unit = {},
    /** ↑ older = +1, ↓ newer = −1. */
    val onSearchStep: (Int) -> Unit = {},
    val onCloseSearch: () -> Unit = {},
    val onJumpTo: (String) -> Unit = {},
    val onAtBottom: (Boolean) -> Unit = {},
    val onScrollToEnd: () -> Unit = {},
    /** The top of the list is near: fetch the page before it (docs/CHAT.md "Opening a chat fast"). */
    val onLoadOlder: () -> Unit = {},
    /** Hold the mic: false when the microphone permission still has to be granted. */
    val onRecordStart: (locked: Boolean) -> Boolean = { false },
    val onRecordLock: () -> Unit = {},
    val onRecordCancel: () -> Unit = {},
    val onRecordFinish: () -> Unit = {},
    val onRecordSend: () -> Unit = {},
    /** Locked recording → ➤: stop and send in one go. */
    val onRecordSendNow: () -> Unit = {},
    /** ▶ / ⏸: (playback id, message or null, local file or null, duration ms). */
    val onToggleVoice: (String, ChatMessageDto?, String?, Long) -> Unit = { _, _, _, _ -> },
    val onToggleTranslation: (String) -> Unit = {},
    /** A photo for a bubble ([maxSide] px) — the media cache (null = not available). */
    val loadImage: suspend (ChatMessageDto, Int) -> ImageBitmap? = { _, _ -> null },
    val loadLocalImage: suspend (String, Int) -> ImageBitmap? = { _, _ -> null },
    /** The same photo when it is already in memory (a row's key — a message id, or "p-<clientId>"): drawn in the first frame. */
    val peekImage: (key: String, maxSide: Int) -> ImageBitmap? = { _, _ -> null },
    // ---- PR 3: learning tools ----
    /** A Chinese message without words came on screen (the VM asks once). */
    val onRequestWords: (ChatMessageDto) -> Unit = {},
    /** A word chip (message, index into its words). */
    val onChip: (ChatMessageDto, Int) -> Unit = { _, _ -> },
    val onTogglePinyin: (String) -> Unit = {},
    val onStartSelecting: () -> Unit = {},
    val onCancelSelecting: () -> Unit = {},
    val onToggleSelect: (String) -> Unit = {},
    val onSelectToday: () -> Unit = {},
    val onSelectLast: () -> Unit = {},
    val onPropose: () -> Unit = {},
    /** The student's "Make a card from the correction". */
    val onCorrectionCard: (ChatMessageDto) -> Unit = {},
    val onCheckDraft: () -> Unit = {},
    val onUseCheck: () -> Unit = {},
    val onSendAsIs: () -> Unit = {},
    val onDismissCheck: () -> Unit = {},
    // ---- round 2 (docs/CHAT.md "Round 2") ----
    /** A tap on a bubble shows / hides its time. */
    val onToggleTime: (String) -> Unit = {},
    /** 📹 in the header. */
    val onVideoCall: () -> Unit = {},
    /** The header's avatar + name: the person's page (core ChatPersonLinks.personPath). */
    val onOpenPerson: (path: String) -> Unit = {},
    val onOpenLink: (String) -> Unit = {},
    /** A system message's button (Join, Open card…): an app path (docs/CHAT.md "System messages"). */
    val onOpenPath: (path: String, kind: String) -> Unit = { _, _ -> },
    /** A bubble with a link came on screen (the VM fetches its preview once, cache-first). */
    val onRequestLinkPreview: (String) -> Unit = {},
    val loadLinkImage: suspend (String, Int) -> ImageBitmap? = { _, _ -> null },
    /** A voice bubble came on screen: (playback id, message or null, local file or null). */
    val onRequestWaveform: (String, ChatMessageDto?, String?) -> Unit = { _, _, _ -> },
    /** The voice speed chip. */
    val onCycleSpeed: () -> Unit = {},
    /** The selection bar's Copy. */
    val onCopySelection: () -> Unit = {},
    // ---- round 2 PR 3 ----
    /** The selection bar's Forward. */
    val onForwardSelection: () -> Unit = {},
    /** A tap on a file bubble: download (first time) and open it. */
    val onOpenFile: (ChatMessageDto) -> Unit = {},
    val onOpenPendingFile: (PendingBubble) -> Unit = {},
    /** A tap on a video bubble (id = message id or "p-<clientId>"). */
    val onToggleVideo: (String) -> Unit = {},
    /** A video's bytes on the phone (null while unavailable). */
    val loadVideo: suspend (ChatMessageDto) -> java.io.File? = { null },
    /** A video's first frame: (file path, key, max side). */
    val loadPoster: suspend (String, String, Int) -> ImageBitmap? = { _, _, _ -> null },
    // ---- listening mode (docs/CHAT.md "Listening mode") ----
    /** A tap on a hidden bubble / its ▶ ⏸: play from its restart point, pause while it plays. */
    val onListen: (ChatMessageDto) -> Unit = {},
    /** The hidden bubble's waveform: (message, ms, tap) — a tap plays from the part there, a drag scrubs. */
    val onListenSeek: (ChatMessageDto, Double, Boolean) -> Unit = { _, _, _ -> },
    /** A drag along the waveform ended. */
    val onListenSeekDone: () -> Unit = {},
    /** A long press / 👁 on a hidden bubble: reveal it. */
    val onReveal: (ChatMessageDto) -> Unit = {},
    /** The 0.75× chip. */
    val onListeningSlow: () -> Unit = {},
    // ---- photo albums (docs/CHAT.md "Photo albums") ----
    /** A long press on an album: its menu (the photos' message ids, oldest first). */
    val onOpenAlbumMenu: (List<String>) -> Unit = {},
    /** A tile tapped: the viewer opens (photo count, index) — analytics. */
    val onAlbumViewerOpen: (count: Int, index: Int) -> Unit = { _, _ -> },
    /** The viewer's per-photo actions. */
    val onSharePhoto: (ChatMessageDto) -> Unit = {},
    val onForwardPhoto: (ChatMessageDto) -> Unit = {},
    val onDeletePhoto: (ChatMessageDto) -> Unit = {},
)

/**
 * The chat (web: ChatPage) — chat round 2 (docs/CHAT.md "Round 2"): a normal chat app. Header
 * ← name · call · ⋯, pinned bar, bubbles grouped by person and time with day lines and
 * the "New messages" divider, ticks inside the last bubble, the one-pill composer. Bubbles carry no
 * buttons: long-press opens the message menu (reactions + every tool), swipe right replies.
 *
 * [ui] is a new object for every letter typed and every tick of a voice message, so nothing below gets it whole:
 * the header, the thread and the box each take the part they draw ([forThread], [forComposer]) and are skipped while
 * it is equal (docs/CHAT.md "The Lab chat: look and smoothness"; counted in ChatRecompositionTest).
 */
@Composable
fun ChatScreen(ui: ChatUi, actions: ChatActions, callBanner: (@Composable () -> Unit)? = null, sheets: @Composable () -> Unit = {}) {
    var viewer by remember { mutableStateOf<ViewerTarget?>(null) }
    val onView: (ViewerTarget) -> Unit = remember { { viewer = it } }
    val scrolled = remember { mutableStateOf(false) }
    val line = Lab.colors.cardBorder
    val thread = rememberSame(ui.forThread())
    val voice = rememberUpdatedState(ui.voice)
    ChatFrame {
        Box(Modifier.fillMaxWidth().headerLine(scrolled, line)) {
            Column {
                when {
                    ui.selection != null -> SelectionHeader(thread, actions)
                    ui.search != null -> SearchBar(ui.search, actions)
                    else -> ChatHeader(rememberSame(HeaderUi.of(ui)), actions)
                }
                // Counted again only when a message changed.
                val pinned = remember(ui.messages, ui.pinnedOlder) { ui.pinned }
                AnimatedVisibility(pinned.isNotEmpty() && ui.search == null && ui.selection == null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                    pinned.firstOrNull()?.let { PinnedBar(it, pinned.size, actions) }
                }
            }
        }

        // Package J: "📹 王老师 is calling — Join" while a call is live in this relationship.
        if (callBanner != null) Box(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)) { callBanner() }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                ui.loading && ui.messages.isEmpty() && ui.pending.isEmpty() -> ThreadSkeleton()
                ui.loadError != null && ui.messages.isEmpty() && (ui.pending.isEmpty() || ui.gone) -> ErrorState(ui.loadError, Modifier.align(Alignment.Center), onRetry = actions.onRetry)
                ui.messages.isEmpty() && ui.pending.isEmpty() -> EmptyThread(ui.otherName)
                else -> MessageList(thread, ui.newBelow, voice, scrolled, actions, onView)
            }
        }
        if (ui.selection != null) SelectionFooter(ui, actions)
        else {
            EditBar(ui.editing, actions)
            ReplyBar(ui.replyingTo, ui.myId, actions)
            Composer(rememberSame(ui.forComposer()), actions)
        }
    }
    viewer?.let { v ->
        if (v.album != null) AlbumViewer(v.album, v.index, ui, actions) { viewer = null }
        else ImageViewer(v, actions) { viewer = null }
    }
    sheets()
}

/** What the full-screen photo viewer shows. */
data class ViewerTarget(
    val message: ChatMessageDto?,
    val localPath: String?,
    /** A photo album (docs/CHAT.md "Photo albums"): the pager over its photos, opened at [index]. */
    val album: List<AlbumPhoto>? = null,
    val index: Int = 0,
)

/** What the header draws. */
@androidx.compose.runtime.Immutable
private data class HeaderUi(
    val name: String, val claude: Boolean, val personPath: String?, val typing: Boolean, val listening: Boolean, val queue: String?, val picking: Boolean, val callBusy: Boolean,
) {
    companion object {
        fun of(ui: ChatUi) = HeaderUi(
            ui.otherName, ui.otherIsClaude, ui.personPath, ui.typing, ui.listeningAvailable && ui.listening.setting.on, ui.queueLabel, ui.proposingCards, ui.callBusy,
        )
    }
}

/** ← · the person (+ "typing…" / what waits) · call · ⋯ (search, make flashcards, pinyin / translations for all, …). */
@Composable
private fun ChatHeader(ui: HeaderUi, actions: ChatActions) {
    val c = chatColors()
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp).testTag("chat-header"), verticalAlignment = Alignment.CenterVertically) {
        ChatIconButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", tint = Lab.colors.ink, onClick = dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLocks.guard(actions.onBack))
        // The avatar + name open the person's page (the learner's Tutor tab went, Nov 2026).
        val personPath = ui.personPath
        Row(
            Modifier.weight(1f).clip(RoundedCornerShape(16.dp))
                .then(if (personPath != null) Modifier.clickable(onClickLabel = "Open ${ui.name.ifEmpty { "their" }} page") { actions.onOpenPerson(personPath) }.testTag("chat-header-person") else Modifier)
                .heightIn(min = 52.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (ui.claude) dev.jeromeswannack.chineselearning.lab.ui.chats.ClaudeAvatar(38.dp)
            else dev.jeromeswannack.chineselearning.lab.ui.chats.PersonInitial(ui.name, 38.dp)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(ui.name.ifEmpty { "Chat" }, fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                // "typing…" takes the subtitle's place, like a messenger; then my sends waiting in the outbox.
                val (text, color, tag) = when {
                    ui.typing -> Triple("typing…", c.accent, null)
                    ui.picking -> Triple("Claude is picking cards…", c.accent, null)
                    ui.listening -> Triple("🎧 Listening mode", c.accent, "chat-listening-subtitle")
                    ui.queue != null -> Triple(ui.queue, Lab.colors.muted, "chat-queue-status")
                    else -> Triple(null, Lab.colors.muted, null)
                }
                AnimatedVisibility(text != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                    val shown = remember { arrayOf("") }
                    if (text != null) shown[0] = text
                    Text(shown[0], fontSize = 13.sp, lineHeight = 17.sp, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = if (tag != null) Modifier.testTag(tag) else Modifier)
                }
            }
        }
        if (!ui.claude) {
            if (ui.callBusy) Box(Modifier.size(48.dp).testTag("chat-video-call"), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = c.accent) }
            else ChatIconButton(Icons.Outlined.Videocam, "Video call", Modifier.testTag("chat-video-call"), tint = Lab.colors.ink, onClick = actions.onVideoCall)
        }
        ChatIconButton(Icons.Rounded.MoreVert, "Conversation menu", Modifier.testTag("chat-menu"), tint = Lab.colors.ink) { actions.onOpenSheet(ChatSheet.Menu) }
    }
}


@Composable
private fun SearchBar(s: ChatSearchUi, actions: ChatActions) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        ChatIconButton(Icons.AutoMirrored.Rounded.ArrowBack, "Close search", tint = Lab.colors.ink, onClick = actions.onCloseSearch)
        TextField(
            s.query, actions.onSearchQuery,
            placeholder = { Text("Search this chat") },
            singleLine = true,
            shape = RoundedCornerShape(26.dp),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = Lab.colors.card, unfocusedContainerColor = Lab.colors.card,
                focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent,
            ),
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).focusRequester(focus).testTag("chat-search"),
        )
        Text(
            s.label, style = MaterialTheme.typography.labelMedium, color = if (s.results.isEmpty()) Lab.colors.muted else Lab.colors.ink,
            modifier = Modifier.padding(horizontal = 8.dp).testTag("chat-search-count"), maxLines = 1,
        )
        ChatIconButton(Icons.Rounded.KeyboardArrowUp, "Older match", tint = Lab.colors.ink, enabled = s.results.size > 1) { actions.onSearchStep(1) }
        ChatIconButton(Icons.Rounded.KeyboardArrowDown, "Newer match", tint = Lab.colors.ink, enabled = s.results.size > 1) { actions.onSearchStep(-1) }
    }
}

@Composable
private fun PinnedBar(m: ChatMessageDto, count: Int, actions: ChatActions) {
    val c = chatColors()
    Row(
        Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 6.dp).clip(RoundedCornerShape(16.dp)).background(c.field)
            .clickable(onClickLabel = "Jump to the pinned message") { actions.onJumpTo(m.id) }.testTag("chat-pinned-bar"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.PushPin, null, Modifier.padding(start = 14.dp).size(18.dp), tint = c.accent)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 7.dp)) {
            Text(if (count > 1) "Pinned · $count" else "Pinned", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = c.accent)
            Text(previewOf(m), fontSize = 15.sp, lineHeight = 20.sp, color = Lab.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        ChatIconButton(Icons.Rounded.MoreVert, "All pinned messages") { actions.onOpenSheet(ChatSheet.Pins) }
    }
}

fun previewOf(m: ChatMessageDto): String = ChatRich.preview(m.content, m.attachment?.kind, m.deleted_at, max = 90, fileName = m.attachment?.name)


private const val BEHIND_AFTER_MS = 700L

/** A word about the list, over its top: nothing moves. */
@Composable
private fun BoxScope.ListPill(visible: Boolean, text: String, tag: String, spinner: Boolean) {
    AnimatedVisibility(visible, Modifier.align(Alignment.TopCenter).padding(top = 8.dp), enter = fadeIn(), exit = fadeOut()) {
        Row(
            Modifier.shadow(3.dp, CircleShape).clip(CircleShape).background(chatColors().field).padding(horizontal = 14.dp, vertical = 8.dp).testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (spinner) CircularProgressIndicator(Modifier.padding(end = 8.dp).size(14.dp), color = chatColors().accent, strokeWidth = 2.dp)
            Text(text, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted)
        }
    }
}

/** Rows from the top at which the page before them is fetched. */
private const val OLDER_AHEAD = 20
/** The room under the newest message. It is a row of its own, always first: see [MessageList]. */
private val END_ROOM = 10.dp
/** More rows than this at once are a catch-up, not something that just happened: they are simply there. */
private const val MAX_ARRIVALS = 4

/** The row objects of before wherever nothing in them changed: one new message must not make two hundred new rows. */
private class SameRows {
    private var held = emptyMap<String, ChatRow>()

    fun keep(rows: List<ChatRow>): List<ChatRow> {
        val next = rows.map { r -> held[r.key]?.takeIf { it == r } ?: r }
        held = next.associateBy { it.key }
        return next
    }
}

/** Which rows came in at the bottom since the thread was last drawn. */
private class Arrivals {
    private var newest: String? = null
    private var first = true
    private var keys: Set<String> = emptySet()

    operator fun contains(key: String) = key in keys

    /** It has come in: not again when it scrolls back into view. */
    fun done(key: String) { keys = keys - key }

    fun update(rows: List<ChatRow>) {
        val at = if (first || newest == null) -1 else rows.indexOfLast { it.key == newest }
        val fresh = if (at < 0) emptyList() else rows.subList(at + 1, rows.size)
        keys = if (fresh.size > MAX_ARRIVALS) emptySet() else fresh.mapTo(HashSet()) { it.key }
        newest = rows.lastOrNull()?.key
        first = false
    }
}

/** What a row is made of: the list reuses a scrolled-away row only for one of the same kind. */
private fun contentTypeOf(row: ChatRow): String = when (row) {
    is ChatRow.Day -> "day"
    ChatRow.Unread -> "unread"
    is ChatRow.Msg -> (if (row.layout.mine) "mine-" else "theirs-") + (row.message.attachment?.kind ?: "text")
    is ChatRow.Pending -> "pending-" + row.bubble.kind
    is ChatRow.Album -> "album"
    is ChatRow.System -> "system"
}

/**
 * The thread, laid out from the bottom up, newest first, over one small row of its own ("end"). The list keeps its
 * place by its lowest visible row, so:
 * - at the end that row is "end": a new message, a photo's picture, the keyboard, all push the older rows up and
 *   the end stays where it is, in the same frame (it used to be corrected one frame later);
 * - scrolled up, whatever arrives below or loads above leaves what is being read exactly where it was.
 */
@Composable
private fun MessageList(ui: ChatUi, newBelow: Int, voice: State<VoicePlayback?>, scrolled: MutableState<Boolean>, actions: ChatActions, onView: (ViewerTarget) -> Unit) {
    val sameRows = remember { SameRows() }
    val rows = remember(ui.messages, ui.pending, ui.unreadId, ui.otherReadAt, ui.myId) { sameRows.keep(ui.rows()) }
    val arrivals = remember { Arrivals() }
    remember(rows) { arrivals.update(rows) }
    val byId = remember(ui.messages) { lazy(LazyThreadSafetyMode.NONE) { ui.messages.associateBy { it.id } } }
    val head = if (ui.typing) 2 else 1 // "end", then the typing dots
    val density = LocalDensity.current
    val config = LocalConfiguration.current

    /** The list's index of a message, or -1. */
    fun indexOf(id: String): Int {
        if (id == ChatViewModel.END) return 0
        val i = rows.indexOfFirst {
            when (it) {
                is ChatRow.Msg -> it.message.id == id
                is ChatRow.System -> it.message.id == id
                is ChatRow.Pending -> it.bubble.clientId == id
                is ChatRow.Album -> it.photos.any { p -> p.id == id || p.pending?.clientId == id }
                else -> false
            }
        }
        return if (i < 0) -1 else head + rows.size - 1 - i
    }
    // Open at the "New messages" divider when there is one (the VM asks), else at the end. The unread start high
    // on the screen, with a little of what came before.
    val start = remember {
        val i = ui.scrollTo?.let { indexOf(it.id) } ?: 0
        if (i <= 0) 0 to 0 else i to -with(density) { (config.screenHeightDp * 0.55f).dp.roundToPx() }
    }
    // (Asked for before the first frame: placed already.)
    val placed = remember { ui.scrollTo.takeIf { start.first > 0 } }
    val state = rememberLazyListState(start.first, start.second)
    val atEnd by remember { derivedStateOf { state.firstVisibleItemIndex == 0 } }
    val onAtBottom by rememberUpdatedState(actions.onAtBottom)
    LaunchedEffect(state) { snapshotFlow { atEnd }.collect { onAtBottom(it) } }
    LaunchedEffect(state) { snapshotFlow { state.canScrollForward }.collect { scrolled.value = it } }
    DisposableEffect(Unit) { onDispose { scrolled.value = false } }
    LaunchedEffect(ui.scrollTo) {
        val r = ui.scrollTo?.takeIf { it != placed } ?: return@LaunchedEffect
        val i = indexOf(r.id)
        if (i < 0) return@LaunchedEffect
        // Above the middle, where the eye is; the end is the end.
        val offset = if (i == 0) 0 else -(state.layoutInfo.viewportSize.height * 0.55f).toInt()
        if (r.animate) state.animateScrollToItem(i, offset) else state.scrollToItem(i, offset)
    }
    // Something of mine that didn't come from the box (a forward into this chat) is followed too.
    val mineOnItsWay = (rows.lastOrNull() as? ChatRow.Pending)?.key
    var lastMine by remember { mutableStateOf(mineOnItsWay) }
    LaunchedEffect(mineOnItsWay) {
        if (mineOnItsWay != null && mineOnItsWay != lastMine && !atEnd) state.animateScrollToItem(0)
        lastMine = mineOnItsWay
    }
    // Older messages on their way before the top is reached.
    val onLoadOlder by rememberUpdatedState(actions.onLoadOlder)
    LaunchedEffect(state, ui.hasOlder, ui.messages.firstOrNull()?.id) {
        if (ui.hasOlder) snapshotFlow { state.isScrollInProgress && (state.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= state.layoutInfo.totalItemsCount - OLDER_AHEAD }
            .collect { near -> if (near) onLoadOlder() }
    }
    // The newest messages' words are cut on a worker thread, before a scroll needs them.
    LaunchedEffect(rows) { DeviceWords.warm(rows.asReversed().asSequence().filterIsInstance<ChatRow.Msg>().map { it.message.attachment?.transcript ?: it.message.content }) }

    Box(Modifier.fillMaxSize()) {
        ChatLongPress {
            CompositionLocalProvider(LocalMetaMeasurer provides rememberTextMeasurer(cacheSize = 64)) {
                LazyColumn(
                    Modifier.fillMaxSize().testTag("chat-messages"), state = state, reverseLayout = true,
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 4.dp),
                ) {
                    item(key = "end", contentType = "end") { Spacer(Modifier.fillMaxWidth().height(END_ROOM)) }
                    if (ui.typing) item(key = "typing", contentType = "typing") { Box(Modifier.arriving(true)) { TypingBubble() } }
                    items(rows.size, key = { rows[rows.size - 1 - it].key }, contentType = { contentTypeOf(rows[rows.size - 1 - it]) }) { n ->
                        val row = rows[rows.size - 1 - n]
                        val own = ui.rowUi(row) { byId.value[it] }
                        // (zIndex: read aloud and drawn oldest first, though laid out newest first.)
                        Box(Modifier.zIndex((rows.size - 1 - n).toFloat()).arriving(row.key in arrivals) { arrivals.done(row.key) }) {
                            when (row) {
                                is ChatRow.Day -> DayPill(row.label)
                                ChatRow.Unread -> UnreadDivider()
                                is ChatRow.Msg -> MessageBubbleRow(row.message, row.layout, own, voice, actions, onView)
                                is ChatRow.Pending -> PendingBubbleRow(row.bubble, row.layout, own, voice, actions, onView)
                                is ChatRow.Album -> AlbumBubbleRow(row, own, actions, onView)
                                is ChatRow.System -> own.system?.let { SystemMessageRow(row.message, it, actions) }
                            }
                        }
                    }
                }
            }
        }
        // What is on screen may miss messages. A quick open is over before this shows.
        var behind by remember { mutableStateOf(false) }
        LaunchedEffect(ui.behind) { if (ui.behind) kotlinx.coroutines.delay(BEHIND_AFTER_MS); behind = ui.behind }
        ListPill(ui.loadingOlder, "Older messages", "chat-loading-older", spinner = true)
        // Offline, the line over the box says it already.
        ListPill(behind && ui.online && !ui.loadingOlder && ui.messages.isNotEmpty(), "Not up to date yet", "chat-behind", spinner = false)
        AnimatedVisibility(
            newBelow > 0 || !atEnd,
            modifier = Modifier.align(Alignment.BottomEnd).padding(12.dp),
            enter = scaleIn(spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium), initialScale = 0.7f) + fadeIn(),
            exit = scaleOut(targetScale = 0.7f) + fadeOut(),
        ) {
            JumpToLatest(newBelow, actions.onScrollToEnd)
        }
    }
}

@Composable
private fun UnreadDivider() {
    val c = chatColors()
    Row(Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 2.dp).testTag("chat-unread-divider"), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).height(1.dp).background(c.accent.copy(alpha = 0.35f)))
        Text(
            "New messages", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = c.accent,
            modifier = Modifier.padding(horizontal = 10.dp).clip(CircleShape).background(c.accent.copy(alpha = 0.1f)).padding(horizontal = 12.dp, vertical = 4.dp),
        )
        Box(Modifier.weight(1f).height(1.dp).background(c.accent.copy(alpha = 0.35f)))
    }
}

/** Nothing said yet. */
@Composable
private fun EmptyThread(name: String) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 32.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        dev.jeromeswannack.chineselearning.lab.ui.chats.PersonInitial(name, 80.dp)
        Spacer(Modifier.height(16.dp))
        Text(name.ifEmpty { "A new chat" }, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text("Start the conversation!", fontSize = 16.sp, color = Lab.colors.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}

/** While a chat this phone has nothing of loads: where the bubbles will be. */
@Composable
private fun ThreadSkeleton() {
    val c = chatColors()
    val still = dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion()
    val glow = if (still) null else rememberInfiniteTransition(label = "skeleton").animateFloat(0.45f, 0.9f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "glow")
    Column(
        Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 10.dp).graphicsLayer { alpha = glow?.value ?: 0.7f }
            .semantics { contentDescription = "Loading the messages" }.testTag("chat-skeleton"),
        verticalArrangement = Arrangement.Bottom,
    ) {
        // Mine or theirs, how wide, how many lines.
        for ((mine, width, lines) in SKELETON) {
            Box(Modifier.fillMaxWidth().padding(top = 12.dp), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                Box(Modifier.fillMaxWidth(width).widthIn(max = MAX_BUBBLE).height((18 + 24 * lines).dp).clip(bubbleShape(mine, true, true)).background(if (mine) c.mine.copy(alpha = 0.22f) else c.theirs))
            }
        }
    }
}

private val SKELETON = listOf(
    Triple(false, 0.62f, 2), Triple(false, 0.4f, 1), Triple(true, 0.5f, 1), Triple(false, 0.7f, 2), Triple(true, 0.66f, 2), Triple(true, 0.34f, 1), Triple(false, 0.48f, 1),
)

/** What the box is about, above it: a bar in the chat's blue, two lines, ✕. */
@Composable
private fun AboutBar(title: String, text: String, close: String, icon: androidx.compose.ui.graphics.vector.ImageVector, onClose: () -> Unit) {
    val c = chatColors()
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(20.dp), tint = c.accent)
        Column(
            Modifier.weight(1f).padding(start = 12.dp).drawBehind { drawRoundRect(c.accent, size = Size(3.dp.toPx(), size.height), cornerRadius = CornerRadius(2.dp.toPx())) }
                .padding(start = 12.dp, top = 2.dp, bottom = 2.dp),
        ) {
            Text(title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = c.accent, maxLines = 1)
            Text(text, fontSize = 14.sp, lineHeight = 19.sp, color = Lab.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        ChatIconButton(Icons.Rounded.Close, close, onClick = onClose)
    }
}

@Composable
private fun EditBar(editing: ChatMessageDto?, actions: ChatActions) {
    AnimatedVisibility(editing != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
        val last = remember { arrayOfNulls<ChatMessageDto>(1) }
        if (editing != null) last[0] = editing
        last[0]?.let { e -> AboutBar("Editing message", ChatLogic.truncate(previewOf(e), 80), "Cancel edit", Icons.Outlined.Edit, actions.onCancelEdit) }
    }
}

@Composable
private fun ReplyBar(replyingTo: ChatMessageDto?, myId: String?, actions: ChatActions) {
    AnimatedVisibility(replyingTo != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
        val last = remember { arrayOfNulls<ChatMessageDto>(1) }
        if (replyingTo != null) last[0] = replyingTo
        last[0]?.let { r ->
            AboutBar(if (r.sender_id == myId) "You" else r.sender.name ?: "Unknown", ChatLogic.truncate(previewOf(r), 80), "Cancel reply", Icons.AutoMirrored.Rounded.Reply) { actions.onReply(null) }
        }
    }
}

/** Tap a photo: full screen, pinch to zoom, drag when zoomed, double-tap to reset. */
@Composable
private fun ImageViewer(target: ViewerTarget, actions: ChatActions, onClose: () -> Unit) {
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        // The bubble's own picture at once, the full one when it is read.
        val small = remember(target) { target.message?.let { actions.peekImage(it.id, 720) } }
        val bitmap by produceState(small, target) {
            value = runCatching { target.message?.let { actions.loadImage(it, 2400) } ?: target.localPath?.let { actions.loadLocalImage(it, 2400) } }.getOrNull() ?: small
        }
        var zoom by remember { mutableFloatStateOf(1f) }
        var offsetX by remember { mutableFloatStateOf(0f) }
        var offsetY by remember { mutableFloatStateOf(0f) }
        Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            val b = bitmap
            if (b == null) CircularProgressIndicator(color = Color.White)
            else Image(
                b, contentDescription = "Photo",
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxSize()
                    .pointerInput(Unit) {
                        detectTransformGestures { _, pan, z, _ ->
                            zoom = (zoom * z).coerceIn(1f, 5f)
                            if (zoom > 1f) { offsetX += pan.x; offsetY += pan.y } else { offsetX = 0f; offsetY = 0f }
                        }
                    }
                    .pointerInput(Unit) { detectTapGestures(onDoubleTap = { zoom = if (zoom > 1f) 1f else 2.5f; offsetX = 0f; offsetY = 0f }) }
                    .graphicsLayer { scaleX = zoom; scaleY = zoom; translationX = offsetX; translationY = offsetY },
            )
            target.message?.content?.takeIf { it.isNotBlank() }?.let {
                Text(it, color = Color.White, fontSize = 16.sp, modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Color.Black.copy(alpha = 0.55f)).padding(16.dp))
            }
            ChatIconButton(Icons.Rounded.Close, "Close", Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(8.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.4f)), tint = Color.White, onClick = onClose)
        }
    }
}
