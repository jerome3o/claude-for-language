package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardField
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGloss
import dev.jeromeswannack.chineselearning.lab.core.calls.CallTextDoc
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private val HAN = Regex("[\\u3400-\\u9fff\\uf900-\\ufaff]")

private fun parseColor(hex: String): Color = Color(0xFF000000 or hex.removePrefix("#").toLong(16))

/**
 * The board's tab-complete answer (web: POST /api/calls/:id/gloss): pinyin + a short meaning for
 * Chinese on the board, or — when [chinese] is set — the Chinese for English typed, with its pinyin.
 */
data class BoardGloss(
    val pinyin: String,
    val english: String,
    val chinese: String? = null,
    /** The device's own (segmenter pinyin + a dictionary meaning), shown until the server's comes. */
    val local: Boolean = false,
) {
    val direction: String get() = if (chinese != null) CallGloss.EN else CallGloss.ZH
    /** What Tab / the chip inserts: " - pīnyīn - meaning", or " - 中文 - pīnyīn" after English. */
    val text: String get() = if (chinese != null) CallGloss.formatEn(chinese, pinyin) else CallGloss.format(pinyin, english)
    /** "⇥ pīnyīn - meaning" / "⇥ 中文 - pīnyīn". */
    val chip: String get() = if (chinese != null) CallGloss.chipLabelEn(chinese, pinyin) else CallGloss.chipLabel(pinyin, english)
}

/** The offer shown after the caret: [segment] ends at character index [end]. */
data class GlossSuggestion(val segment: String, val end: Int, val gloss: BoardGloss) {
    val text: String get() = gloss.text
}

/** One settled lookup, for the `call.board_gloss_lookup` analytics event (web: GlossLookupReport) — no text in it. */
data class GlossLookupReport(val direction: String, val outcome: String, val status: Int, val ms: Long, val shown: String)

/** The running wait + lookup of the board's tab-complete (outlives the effect that started it). */
private class GlossLookupState {
    var key: String? = null
    var job: kotlinx.coroutines.Job? = null
    fun cancel() {
        job?.cancel()
        job = null
        key = null
    }
}

private fun glossKey(c: CallGloss.Check.Ok) = "${c.direction}:${c.segment}"
private fun glossKey(s: GlossSuggestion) = "${s.gloss.direction}:${s.segment}"

/**
 * Glosses fetched this run of the app (a lesson repeats words): a repeat is instant and free. Keyed by
 * the server rules' version + direction + text (CallGloss.storeKey), like the web's LRU.
 */
object BoardGlossCache {
    private val lru = object : LinkedHashMap<String, BoardGloss>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, BoardGloss>?) = size > 300
    }
    private fun key(segment: String) = CallGloss.storeKey(segment, CallGloss.directionOf(segment))
    @Synchronized fun get(segment: String): BoardGloss? = lru[key(segment)]
    @Synchronized fun put(segment: String, g: BoardGloss) { lru[key(segment)] = g }
}

private fun checkAt(v: TextFieldValue): CallGloss.Check = CallGloss.findSegment(
    v.text,
    CallTextDoc.codeUnitToCharIndex(v.text, v.selection.min),
    CallTextDoc.codeUnitToCharIndex(v.text, v.selection.max),
    v.composition != null,
)

/**
 * The call's shared text board (web: components/calls/TextBoard.tsx): both people type into one
 * document; the other person's selection shows in their colour and their caret as a thin line in
 * their colour with a small dot on top — nothing is ever drawn over the text (an opaque name flag
 * hid what the tutor had just typed). Their name sits in the people row under the board ("● Minghui
 * is here", or "● Minghui · 你hao" while they compose); a tap near their dot lights that chip up in
 * their colour for a few seconds.
 *
 * While an IME composition is open (pinyin) the field is never rewritten under it: the text outside
 * the composition goes out at once, the other person's edits wait in the document and come in when
 * the composition ends — or, since Gboard keeps a composing span on the last word, after
 * CallController.COMPOSE_IDLE_MS idle, rebuilt with my composition spliced back in (the controller
 * sends a `rewrite` whose field carries the composition range). Select Chinese text for its pinyin,
 * and (online) a word-by-word meaning.
 *
 * Tab-complete (web: useBoardGloss): after typing Chinese and pausing CallGloss.DEBOUNCE_MS with no
 * composition open, " - pīnyīn - meaning" shows grey after the caret with a "⇥ …" chip under it
 * (after an English word or short phrase: " - 中文 - pīnyīn"). Reliable first (23 Oct 2026): a
 * change that leaves MY segment as it was (the other person typing, my line moving) keeps the wait,
 * the answer on its way and the offer shown; for Chinese the device's own gloss ([localGloss]) shows
 * at once with a dictionary meaning, else after CallGloss.LOCAL_AFTER_MS or when the server can't
 * help, and the server's replaces it;
 * a tap on the chip (or Tab on a hardware keyboard) types it in like any edit, so the other person
 * gets it through the CRDT. Typing on moves past it; Esc dismisses. Only I see the offer.
 *
 * While I compose (pinyin IME), the composing text goes to the other person as a preview beside my
 * name in their people row; theirs shows beside their name in mine, and their caret's dot pulses.
 * The board is always light paper ([BoardPaper]) in both themes.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TextBoardPanel(
    board: TextBoardUi,
    onChange: (text: String, start: Int, end: Int, composition: TextRange?) -> Unit,
    onSelect: (start: Int, end: Int) -> Unit,
    onBlur: () -> Unit,
    modifier: Modifier = Modifier,
    explain: (suspend (String) -> String?)? = null,
    pinyinOf: (String) -> String = { dev.jeromeswannack.chineselearning.lab.core.ToneChange.autoPinyin(it) },
    /** The tab-complete lookup (BoardGlossFetcher); null = the feature is off for this board. */
    gloss: (suspend (String) -> BoardGlossFetcher.Result)? = null,
    /** The device's own gloss of Chinese, shown while the server's is on its way (LocalBoardGloss). */
    localGloss: (suspend (String) -> BoardGloss?)? = null,
    /** Each settled lookup (analytics). */
    onGlossLookup: (GlossLookupReport) -> Unit = {},
    glossOn: Boolean = true,
    onGlossOn: (Boolean) -> Unit = {},
    /** Screenshots: an offer already on screen (caret at the end of the text). */
    previewSuggestion: GlossSuggestion? = null,
    /** Screenshots: this person's chip already lit up (as after a tap near their caret). */
    previewHighlight: String? = null,
    /**
     * Room left at the top for the faces box floating in a top corner over the board (core
     * `layoutRects(…).textInsetTop`, round 4), so it never covers the first lines.
     */
    topInset: androidx.compose.ui.unit.Dp = 0.dp,
    /** 🖼 The page's pictures and link cards (web BoardItems.tsx). */
    items: BoardItemsUi = BoardItemsUi(),
    /** What they can do here (null: shown, never changed — a read-only board). */
    itemActions: BoardItemActions? = null,
    /** The field gained (true) / lost focus — the unfurl rule's caret only counts while it has it. */
    onFocus: (Boolean) -> Unit = {},
    /** Screenshots: this picture already selected (its frame, handles and ✕). */
    previewSelected: String? = null,
) {
    var value by remember { mutableStateOf(TextFieldValue(board.text, TextRange(if (previewSuggestion != null) board.text.length else 0))) }
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    var focused by remember { mutableStateOf(false) }
    var suggestion by remember { mutableStateOf(previewSuggestion) }
    var dismissed by remember { mutableStateOf<String?>(null) }
    var fieldWidth by remember { mutableStateOf(0) }
    var chipWidth by remember { mutableStateOf(0) }
    val measurer = rememberTextMeasurer()
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val currentValue by rememberUpdatedState(value)
    // Their caret dot pulses while they compose (only then is the animation running).
    val pulse = if (board.remote.any { !it.compose.isNullOrEmpty() }) {
        rememberInfiniteTransition(label = "caret-pulse").animateFloat(
            1f, 1.5f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "caret-pulse-scale",
        ).value
    } else 1f
    var shownPage by remember { mutableStateOf(board.page) }
    var appliedRewrite by remember { mutableStateOf(board.rewrite) }
    // The person whose chip is lit up (a tap near their caret dot), for a few seconds.
    var highlighted by remember { mutableStateOf(previewHighlight) }
    LaunchedEffect(highlighted) {
        if (highlighted != null && previewHighlight == null) { delay(HIGHLIGHT_MS); highlighted = null }
    }
    val composeChars = remember(value.text, value.composition) {
        value.composition?.let { c -> CallTextDoc.splitChars(value.text.substring(c.min.coerceIn(0, value.text.length), c.max.coerceIn(0, value.text.length))).size } ?: 0
    }
    /** A character index in the board's text → in the field (my open composition sits in the field but not in the board's text). */
    fun fieldIndex(i: Int): Int {
        val at = board.compIndex
        return if (value.composition != null && at != null && i > at) i + composeChars else i
    }
    // The other person's edit (or a load / a catch-up) rewrites the field, my caret moved along with it —
    // never under an open composition unless the rewrite carries it (a catch-up splices it back in).
    LaunchedEffect(board.version, board.rewrite, value.composition == null) {
        if (board.page != shownPage) {
            // Another board page: its text, from the top; a composition on the old page is dropped with it.
            shownPage = board.page
            suggestion = null
            appliedRewrite = board.rewrite
            value = TextFieldValue(board.text, TextRange(0))
            return@LaunchedEffect
        }
        if (board.rewrite == appliedRewrite) return@LaunchedEffect
        val f = board.field ?: BoardField(board.text, board.mySelection.first, board.mySelection.second)
        if (value.composition != null && !f.composing) return@LaunchedEffect // after the composition
        appliedRewrite = board.rewrite
        if (f.text == value.text && !f.composing) return@LaunchedEffect
        val len = f.text.length
        value = TextFieldValue(
            f.text, TextRange(f.selStart.coerceIn(0, len), f.selEnd.coerceIn(0, len)),
            if (f.composing) TextRange(f.compStart, f.compEnd) else null,
        )
    }
    // Tab-complete: a change that leaves my segment as it was keeps the offer (at its new place) and
    // any wait / lookup for it; another segment drops them and, after a quiet pause, asks. The lookup
    // runs in [glossScope], not in this effect, so the effect restarting never cancels it.
    val glossScope = rememberCoroutineScope()
    val lookup = remember { GlossLookupState() }
    val currentFocused by rememberUpdatedState(focused)
    val currentGlossOn by rememberUpdatedState(glossOn)
    val currentGloss by rememberUpdatedState(gloss)
    val currentLocal by rememberUpdatedState(localGloss)
    val currentOnLookup by rememberUpdatedState(onGlossLookup)
    DisposableEffect(Unit) { onDispose { lookup.cancel() } }
    LaunchedEffect(value.text, value.selection, value.composition, focused, glossOn) {
        if (previewSuggestion != null) return@LaunchedEffect
        val c = checkAt(value)
        val cur = suggestion
        if (cur != null && c is CallGloss.Check.Ok && glossKey(c) == glossKey(cur) && glossOn && focused) {
            if (c.end != cur.end) suggestion = cur.copy(end = c.end)
            return@LaunchedEffect
        }
        if (cur == null && c is CallGloss.Check.Ok && glossOn && focused && lookup.key == glossKey(c) && lookup.job?.isActive == true) return@LaunchedEffect
        lookup.cancel()
        suggestion = null
        val fetch = gloss
        if (!glossOn || fetch == null || !focused || c !is CallGloss.Check.Ok) return@LaunchedEffect
        val key = glossKey(c)
        if (dismissed != null && dismissed != key) dismissed = null
        if (dismissed == key) return@LaunchedEffect
        lookup.key = key
        lookup.job = glossScope.launch {
            delay(CallGloss.DEBOUNCE_MS)
            val segment = c.segment
            val direction = c.direction
            val started = System.currentTimeMillis()
            fun show(g: BoardGloss): Boolean {
                val now = checkAt(currentValue)
                if (!currentFocused || !currentGlossOn || now !is CallGloss.Check.Ok || glossKey(now) != key) return false
                suggestion = GlossSuggestion(segment, now.end, g)
                return true
            }
            var serverDone = false
            var localShown = false
            val local = currentLocal
            val localAsk = if (direction == CallGloss.ZH && local != null) async { runCatching { local(segment) }.getOrNull() } else null
            val localShow = localAsk?.let { ask ->
                launch {
                    val lg = ask.await() ?: return@launch
                    val wait = (if (lg.english.isNotEmpty()) 0L else CallGloss.LOCAL_AFTER_MS) - (System.currentTimeMillis() - started)
                    if (wait > 0) delay(wait)
                    if (!serverDone && show(lg)) localShown = true
                }
            }
            var r = BoardGlossFetcher.Result(null, "failed")
            try {
                r = (currentGloss ?: fetch).invoke(segment)
                serverDone = true
                localShow?.cancel()
                val shown = if (r.gloss != null && show(r.gloss!!)) "server" else {
                    val lg = if (localShown) null else localAsk?.await()
                    if (lg != null && show(lg)) localShown = true
                    if (localShown) "local" else "none"
                }
                currentOnLookup(GlossLookupReport(direction, r.outcome, r.status, System.currentTimeMillis() - started, shown))
            } catch (e: kotlinx.coroutines.CancellationException) {
                // My segment changed: the request itself goes on (BoardGlossFetcher) and is cached.
                if (!serverDone) currentOnLookup(GlossLookupReport(direction, "superseded", 0, System.currentTimeMillis() - started, "none"))
                throw e
            } finally {
                localAsk?.cancel()
                if (lookup.key == key) lookup.key = null
            }
        }
    }
    /** [via] "tab" (hardware keyboard) | "chip" — analytics only. */
    fun accept(via: String) {
        val s = suggestion ?: return
        val c = checkAt(value)
        suggestion = null
        lookup.cancel()
        if (c !is CallGloss.Check.Ok || glossKey(c) != glossKey(s)) return
        val ins = s.text
        val pos = CallTextDoc.charToCodeUnitIndex(value.text, c.end)
        val next = value.text.substring(0, pos) + ins + value.text.substring(pos)
        val v = TextFieldValue(next, TextRange(pos + ins.length))
        value = v
        onChange(v.text, v.selection.min, v.selection.max, null)
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.board_gloss", mapOf("direction" to s.gloss.direction, "via" to via, "source" to (if (s.gloss.local) "local" else "server")),
        )
    }
    val padX = 16.dp
    val padY = 14.dp
    // The grey offer laid out here (not while drawing) so the chip can sit below all of it.
    val ghostStyle = TextStyle(fontSize = 19.sp, lineHeight = 30.sp, color = BoardPaper.Ghost)
    val ghost: GhostLayout? = run {
        val s = suggestion ?: return@run null
        val l = layout ?: return@run null
        val inner = fieldWidth - with(density) { (padX * 2).toPx() }.toInt()
        if (inner <= 0) return@run null
        val at = CallTextDoc.charToCodeUnitIndex(value.text, s.end).coerceIn(0, value.text.length)
        val r = l.getCursorRect(at)
        val (first, rest) = ghostSplit(s.text, (inner - r.left).toInt(), inner) { t, w ->
            measurer.measure(t, ghostStyle, maxLines = 1, softWrap = false).size.width <= w
        }
        GhostLayout(
            r,
            first.takeIf { it.isNotEmpty() }?.let { measurer.measure(it, ghostStyle, maxLines = 1, softWrap = false) },
            rest.takeIf { it.isNotEmpty() }?.let { measurer.measure(it, ghostStyle, constraints = androidx.compose.ui.unit.Constraints(maxWidth = inner)) },
        )
    }
    val selected = value.text.substring(value.selection.min.coerceAtMost(value.text.length), value.selection.max.coerceAtMost(value.text.length))
    val showHelper = selected.isNotEmpty() && selected.length <= 60 && HAN.containsMatchIn(selected)
    // 🔗 The caret in a link: "Open" under the board (a link in the text is never a live link while typing).
    val caretLink = if (focused && value.selection.collapsed) remember(value.text, value.selection.end) {
        dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.linkAt(value.text, value.selection.end)
    } else null
    val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
    // 🖼 Pictures and cards: placed in dp from the field's top-left; anchored ones under their character's line.
    var selectedItem by remember { mutableStateOf(previewSelected) }
    var overrides by remember { mutableStateOf<Map<String, dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.Rect>>(emptyMap()) }
    val lastSent = remember { HashMap<String, Long>() }
    LaunchedEffect(board.page) { selectedItem = previewSelected; overrides = emptyMap() }
    val dpPerPx = 1f / density.density
    val paperWidthDp = (fieldWidth * dpPerPx).toDouble().takeIf { it > 0 } ?: 400.0
    fun topOf(id: String): Double {
        val l = layout ?: return 0.0
        val idx = items.anchors[id] ?: return 0.0
        val cu = CallTextDoc.charToCodeUnitIndex(value.text, fieldIndex(idx)).coerceIn(0, value.text.length)
        val line = l.getLineForOffset(cu)
        return ((l.getLineBottom(line) + with(density) { padY.toPx() }) * dpPerPx).toDouble()
    }
    val bi = dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems
    val placed = bi.shownItems(items.items).map { it ->
        val top = if (it.anchor != null) topOf(it.id) else 0.0
        val base = overrides[it.id] ?: when (it) {
            is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Image -> dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.Rect(it.x, top + it.y, it.w, it.h)
            is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Link -> dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.Rect(it.x, top + it.y, it.w, bi.LINK_CARD_H)
        }
        PlacedItem(it, bi.fitItemRect(base.x, base.y, base.w, base.h, paperWidthDp, 14.0))
    }
    val pendingPlaced = items.pending.map { p ->
        val top = if (p.anchor != null) topOf(p.id) else 0.0
        p to bi.fitItemRect(p.x, top + p.y, p.w, p.h, paperWidthDp, 14.0)
    }
    fun onItemDrag(id: String, rect: dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.Rect?, final: Boolean) {
        val acts = itemActions ?: return
        val item = items.items.firstOrNull { it.id == id } ?: return
        overrides = if (final || rect == null) overrides - id else overrides + (id to rect)
        if (rect == null) return
        val now = System.currentTimeMillis()
        if (!final && now - (lastSent[id] ?: 0L) < 120) return
        lastSent[id] = now
        val top = if (item.anchor != null) topOf(id) else 0.0
        when (item) {
            is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Image ->
                acts.onPut(item.copy(x = rect.x, y = rect.y - top, w = rect.w, h = rect.h), if (rect.w != item.w || rect.h != item.h) "resized" else "moved", final)
            is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Link -> acts.onMove(id, rect.x, rect.y - top)
        }
    }

    Column(modifier.background(BoardPaper.Paper)) {
        Box(Modifier.fillMaxWidth().weight(1f).padding(top = topInset).testTag("board-text-area").verticalScroll(remember(board.page) { androidx.compose.foundation.ScrollState(0) }).onSizeChanged { fieldWidth = it.width }) {
            // 🖼 Under the text: the pictures and cards (the writing always reads on top); the paper scrolls far enough for them.
            Spacer(Modifier.height(placedBottom(placed, pendingPlaced)))
            BoardItemsBack(placed, pendingPlaced, itemActions)
            val tapSlop = with(density) { 16.dp.toPx() }
            BasicTextField(
                value = value,
                onValueChange = { v ->
                    val wasComposing = value.composition != null
                    val textChanged = v.text != value.text
                    val selChanged = v.selection != value.selection
                    value = v
                    when {
                        textChanged || v.composition != null || wasComposing -> onChange(v.text, v.selection.min, v.selection.max, v.composition)
                        selChanged -> onSelect(v.selection.min, v.selection.max)
                    }
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 320.dp)
                    // A tap near someone's caret dot lights their name up below (observed, never consumed: the tap still places my caret).
                    .pointerInput(board.remote) {
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                            val l = layout ?: return@awaitEachGesture
                            val text = currentValue.text
                            val pad = Offset(padX.toPx(), padY.toPx())
                            val hit = board.remote.minByOrNull { c ->
                                val r = l.getCursorRect(CallTextDoc.charToCodeUnitIndex(text, fieldIndex(c.head)).coerceIn(0, text.length))
                                (Offset(r.left, r.top) + pad - down.position).getDistance()
                            }?.takeIf { c ->
                                val r = l.getCursorRect(CallTextDoc.charToCodeUnitIndex(text, fieldIndex(c.head)).coerceIn(0, text.length))
                                (Offset(r.left, r.top) + pad - down.position).getDistance() <= tapSlop
                            }
                            if (hit != null) highlighted = hit.clientId
                        }
                    }
                    // A tap on the text lets go of a selected picture.
                    .pointerInput(Unit) { awaitEachGesture { awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial); if (previewSelected == null) selectedItem = null } }
                    .onFocusChanged { focused = it.isFocused; onFocus(it.isFocused); if (!it.isFocused) onBlur() }
                    .onPreviewKeyEvent { e ->
                        if (e.type != KeyEventType.KeyDown || suggestion == null || value.composition != null) false
                        else when (e.key) {
                            Key.Tab -> { accept("tab"); true }
                            Key.Escape -> { dismissed = suggestion?.let { glossKey(it) }; suggestion = null; lookup.cancel(); true }
                            else -> false
                        }
                    },
                textStyle = TextStyle(fontSize = 19.sp, lineHeight = 30.sp, color = BoardPaper.Ink),
                cursorBrush = SolidColor(BoardPaper.Caret),
                onTextLayout = { layout = it },
                decorationBox = { inner ->
                    Box(
                        Modifier.fillMaxWidth().padding(horizontal = padX, vertical = padY).drawWithContent {
                            val l = layout
                            if (l == null) { drawContent(); return@drawWithContent }
                            val text = value.text
                            // Their selection under the text; their caret a thin line with a small dot on top —
                            // nothing over the text (the name is in the people row below).
                            for (c in board.remote) {
                                val start = CallTextDoc.charToCodeUnitIndex(text, fieldIndex(c.start)).coerceIn(0, text.length)
                                val end = CallTextDoc.charToCodeUnitIndex(text, fieldIndex(c.end)).coerceIn(0, text.length)
                                if (end > start) drawPath(l.getPathForRange(start, end), parseColor(c.color).copy(alpha = 0.22f))
                            }
                            drawContent()
                            for (c in board.remote) {
                                val color = parseColor(c.color)
                                val head = CallTextDoc.charToCodeUnitIndex(text, fieldIndex(c.head)).coerceIn(0, text.length)
                                val r = l.getCursorRect(head)
                                drawLine(color, Offset(r.left, r.top), Offset(r.left, r.bottom), strokeWidth = 2.dp.toPx())
                                // The dot gently pulses while they compose; it grows a little while their chip is lit.
                                val radius = 3.dp.toPx() * (if (!c.compose.isNullOrEmpty()) pulse else 1f) * (if (highlighted == c.clientId) 1.35f else 1f)
                                drawCircle(color, radius, Offset(r.left, r.top))
                            }
                            // The offer, grey, right after my caret (the rest of the line is empty): what fits there
                            // on the caret's line, the rest wrapped below it across the field — never cut off.
                            val g = ghost
                            if (g != null) {
                                g.first?.let { first -> translate(g.caret.left, g.caret.top + (g.caret.height - first.size.height) / 2f) { drawText(first) } }
                                g.rest?.let { rest -> translate(0f, g.caret.bottom) { drawText(rest) } }
                            }
                        },
                    ) {
                        if (value.text.isEmpty()) Text("Type here — you both see it as you write. Pinyin input works.", color = BoardPaper.Muted, fontSize = 17.sp)
                        inner()
                    }
                },
            )
            // 🖼 Over the text: only the small controls (grips, the selected picture's frame and handles, ✕ / ↗).
            BoardItemsFront(
                placed, pendingPlaced, paperWidthDp, editable = itemActions?.editable == true, selected = selectedItem, onSelect = { selectedItem = it },
                dpPerPx = dpPerPx, onDrag = ::onItemDrag, actions = itemActions ?: BoardItemActions(), openUrl = { url -> runCatching { uriHandler.openUri(url) } },
            )
            // The chip under the caret's line: a tap types the offer in (the keyboard stays up).
            val s = suggestion
            val l = layout
            if (s != null && l != null) {
                val at = CallTextDoc.charToCodeUnitIndex(value.text, s.end).coerceIn(0, value.text.length)
                val r = l.getCursorRect(at)
                val margin = with(density) { 8.dp.toPx() }
                val x = (r.left + with(density) { padX.toPx() }).coerceAtMost(fieldWidth - chipWidth - margin).coerceAtLeast(margin)
                val y = r.bottom + (ghost?.rest?.size?.height ?: 0) + with(density) { (padY + 6.dp).toPx() }
                Text(
                    s.gloss.chip,
                    color = BoardPaper.ChipText, fontSize = 16.sp, lineHeight = 21.sp, maxLines = 4, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .offset { IntOffset(x.roundToInt(), y.roundToInt()) }
                        .widthIn(max = with(density) { (fieldWidth - 2 * margin).coerceAtLeast(0f).toDp() })
                        .onSizeChanged { chipWidth = it.width }
                        .clip(RoundedCornerShape(22.dp))
                        .background(BoardPaper.ChipBg)
                        .border(1.dp, BoardPaper.ChipBorder, RoundedCornerShape(22.dp))
                        .bouncyClickable { accept("chip") }
                        .heightIn(min = 44.dp)
                        .padding(horizontal = 16.dp, vertical = 11.dp),
                )
            }
        }
        if (showHelper) SelectionHelper(selected, pinyinOf, explain)
        if (!showHelper && caretLink != null) Row(
            Modifier.fillMaxWidth().background(BoardPaper.HelperBg).drawBehind { drawLine(BoardPaper.Border, Offset(0f, 0f), Offset(size.width, 0f), 1.dp.toPx()) }.padding(horizontal = 12.dp, vertical = 6.dp).testTag("text-board-link-helper"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("🔗 " + caretLink.removePrefix("https://").removePrefix("http://"), color = Color(0xFF1D4ED8), fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(
                "Open ↗", color = BoardPaper.HelperText, fontSize = 14.sp,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(BoardPaper.Paper).border(1.dp, BoardPaper.Border, RoundedCornerShape(999.dp))
                    .bouncyClickable { itemActions?.onOpenLink?.invoke(caretLink); runCatching { uriHandler.openUri(caretLink) } }.heightIn(min = 36.dp).padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
        if (board.remote.isNotEmpty() || gloss != null || itemActions?.editable == true) Row(
            Modifier.fillMaxWidth().drawBehind { drawLine(BoardPaper.Border, Offset(0f, 0f), Offset(size.width, 0f), 1.dp.toPx()) }.padding(start = 12.dp, end = 4.dp, top = 2.dp, bottom = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
        ) {
            // 🖼 Add a picture (the photo picker), 📋 paste one when the clipboard holds a picture.
            if (itemActions?.editable == true) {
                Text(
                    "🖼", fontSize = 18.sp,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).bouncyClickable { itemActions.onAddPicture() }.heightIn(min = 40.dp).padding(horizontal = 8.dp, vertical = 8.dp)
                        .semantics { contentDescription = "Add a picture" }.testTag("board-add-image"),
                )
                itemActions.onPastePicture?.let { paste ->
                    Text(
                        "📋 Paste picture", color = BoardPaper.HelperText, fontSize = 13.sp,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).border(1.dp, BoardPaper.Border, RoundedCornerShape(999.dp)).bouncyClickable { paste() }
                            .heightIn(min = 36.dp).padding(horizontal = 10.dp, vertical = 8.dp).testTag("board-paste-image"),
                    )
                }
            }
            // The people (their chips share the room left of the hints switch; a long compose preview ellipsizes).
            Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                board.remote.forEach { c ->
                    val lit = highlighted == c.clientId
                    val color = parseColor(c.color)
                    Row(
                        Modifier.weight(1f, fill = false).clip(RoundedCornerShape(999.dp)).background(if (lit) color else Color.Transparent)
                            .bouncyClickable { highlighted = if (lit) null else c.clientId }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(if (lit) Color.White else color))
                        Text(
                            personChip(c.name, c.compose, lit), color = if (lit) Color.White else BoardPaper.Muted, fontSize = 13.sp,
                            fontWeight = if (lit) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            if (gloss != null) Row(
                Modifier.clip(RoundedCornerShape(12.dp)).bouncyClickable { onGlossOn(!glossOn) }.padding(start = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("⇥ Pinyin hints", color = BoardPaper.Muted, fontSize = 13.sp)
                Switch(
                    checked = glossOn, onCheckedChange = onGlossOn,
                    colors = BoardPaper.switchColors(),
                    modifier = Modifier.scale(0.75f),
                )
            }
        }
    }
}

/** The grey offer: [first] on the caret's line after [caret], [rest] wrapped across the field below it. */
private class GhostLayout(val caret: androidx.compose.ui.geometry.Rect, val first: TextLayoutResult?, val rest: TextLayoutResult?)

/** A tap near a caret dot lights that person's chip up for this long (web: while hovered). */
private const val HIGHLIGHT_MS = 3_000L

/** Their chip under the board: "Name is here", or "Name · 你hao" while they compose (the composing part underlined). */
internal fun personChip(name: String, compose: String?, lit: Boolean = false): AnnotatedString = buildAnnotatedString {
    append(name)
    if (!compose.isNullOrEmpty()) {
        append(" · ")
        withStyle(SpanStyle(textDecoration = TextDecoration.Underline, color = if (lit) Color.White else BoardPaper.Ink)) { append(compose) }
    } else append(" is here")
}

/**
 * The grey tab-complete offer after the caret: the words that fit in [firstRoom] px (the rest of the
 * caret's line), then the remainder, which wraps across the field ([fullWidth]) below. Splits at a
 * space (a whole word never splits unless one alone is wider than a line). [fits] measures.
 */
internal fun ghostSplit(text: String, firstRoom: Int, fullWidth: Int, fits: (String, Int) -> Boolean): Pair<String, String> {
    if (firstRoom <= 24) return "" to text.trimStart()
    if (fits(text, firstRoom)) return text to ""
    var cut = 0
    var i = text.indexOf(' ', 1)
    while (i > 0 && fits(text.substring(0, i), firstRoom)) { cut = i; i = text.indexOf(' ', i + 1) }
    if (cut == 0) {
        // Not even the first word fits beside the caret: everything goes below (unless no line could hold it).
        return if (fullWidth > firstRoom) "" to text.trimStart() else text to ""
    }
    return text.substring(0, cut) to text.substring(cut).trimStart()
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SelectionHelper(text: String, pinyinOf: (String) -> String, explain: (suspend (String) -> String?)?) {
    val scope = rememberCoroutineScope()
    var meaning by remember(text) { mutableStateOf<String?>(null) }
    var busy by remember(text) { mutableStateOf(false) }
    val py = remember(text) { runCatching { pinyinOf(text) }.getOrDefault("") }
    FlowRow(
        Modifier.fillMaxWidth().background(BoardPaper.HelperBg).drawBehind { drawLine(BoardPaper.Border, Offset(0f, 0f), Offset(size.width, 0f), 1.dp.toPx()) }.padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(text, color = BoardPaper.HelperText, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        if (py.isNotBlank()) Text(py, color = BoardPaper.HelperPinyin, fontSize = 16.sp, modifier = Modifier.align(Alignment.CenterVertically))
        val m = meaning
        if (m != null) Text(m, color = BoardPaper.HelperMeaning, fontSize = 14.sp, modifier = Modifier.align(Alignment.CenterVertically))
        else if (explain != null) Text(
            if (busy) "…" else "Meaning", color = BoardPaper.HelperText, fontSize = 14.sp,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(BoardPaper.Paper).border(1.dp, BoardPaper.Border, RoundedCornerShape(999.dp)).bouncyClickable(enabled = !busy) {
                busy = true
                scope.launch { meaning = runCatching { explain(text) }.getOrNull() ?: "Couldn't look it up"; busy = false }
            }.padding(horizontal = 12.dp, vertical = 8.dp),
        )
    }
}
