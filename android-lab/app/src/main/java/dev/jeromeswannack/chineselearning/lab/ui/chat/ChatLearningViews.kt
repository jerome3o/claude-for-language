package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ChatBubbles
import dev.jeromeswannack.chineselearning.lab.core.ChatLearning
import dev.jeromeswannack.chineselearning.lab.core.MessageTools
import dev.jeromeswannack.chineselearning.lab.core.ReaderWords
import dev.jeromeswannack.chineselearning.lab.data.api.ChatCorrectionDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPinyin
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.MarkdownText
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * docs/CHAT.md PR 3 in the Lab chat: word chips (+ pinyin over each word), the 拼 / EN toggles,
 * the tutor's correction under a bubble, "Make flashcards" selection mode and the composer's
 * ✓ "Check my Chinese" panel.
 */

/**
 * A message's Chinese as word chips (the reader's chips, lighter for a chat bubble): each word
 * with hanzi is tappable (→ the word sheet), a word already in a deck is quieter (no tint, a
 * green underline), punctuation / English stay plain. With pinyin on, each word carries its
 * pinyin above it. Without words yet: the plain text (+ the phone's own pinyin line).
 */
@Composable
internal fun ChineseText(
    text: String,
    words: List<ReaderWordDto>?,
    isMe: Boolean,
    color: Color,
    ui: RowUi,
    onChip: (Int) -> Unit,
    /** Room kept free at the end of the last line (round 2: the time + ticks sit there). */
    reserve: Dp = 0.dp,
    /** A long press on a word chip opens the message's menu like one anywhere on the bubble. */
    onLongPress: (() -> Unit)? = null,
    plain: (@Composable (reserve: Dp) -> Unit)? = null,
) = ChineseWords(
    text = text,
    // Picking messages: the plain text (taps select the message). Without Claude's words (yet, or
    // they failed): the words made on the phone (data/text/DeviceWords), never single characters.
    words = if (ui.selecting) null else words ?: DeviceWords.of(text),
    isMe = isMe,
    color = color,
    showPinyin = ui.pinyin,
    known = ui.known,
    onChip = onChip,
    reserve = reserve,
    onLongPress = onLongPress,
    plain = plain,
)

/**
 * [ChineseText] without the chat screen's state — the word chips of any message list (the chat,
 * Ask Claude on the study card): [words] null = the plain text (+ the phone's pinyin line when
 * [showPinyin]); [known] = hanzi already in a deck (quieter chips).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ChineseWords(
    text: String,
    words: List<ReaderWordDto>?,
    isMe: Boolean,
    color: Color,
    showPinyin: Boolean,
    known: Set<String>,
    onChip: (Int) -> Unit,
    fontSize: TextUnit = 17.sp,
    reserve: Dp = 0.dp,
    onLongPress: (() -> Unit)? = null,
    plain: (@Composable (reserve: Dp) -> Unit)? = null,
    /** The chips' colours on a screen with its own palette (the audio-lesson player); null = the chat's. */
    chipColors: WordChipColors? = null,
) {
    val pinyinColor = chipColors?.pinyin ?: if (isMe) Color.White.copy(alpha = 0.82f) else chatColors().accent
    if (words == null) {
        val line = if (showPinyin) remember(text) { ChatPinyin.line(text) } else null
        val plainReserve = if (line == null) reserve else 0.dp
        if (plain != null) plain(plainReserve) else ReservedText(remember(text) { withLinks(AnnotatedString(text)) }, plainReserve, color = color, fontSize = fontSize, lineHeight = fontSize * 1.42f)
        if (line != null) ReservedText(AnnotatedString(line), reserve, color = pinyinColor, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.padding(top = 2.dp).testTag("chat-pinyin"))
        return
    }
    FlowRow(
        Modifier.testTag("chat-words"),
        horizontalArrangement = Arrangement.spacedBy(1.dp),
        verticalArrangement = Arrangement.spacedBy(if (showPinyin) 4.dp else 2.dp),
    ) {
        // Links first (ChatBubbles.linkPieces, shared/chats/bubbles.ts): ONE link per URL however the
        // words split it — never chips — so a long URL wraps as one text and opens when tapped.
        // Worked out once per message: how it wraps, which pieces are words, which are plain text.
        val lines = remember(words) { wordRuns(words) }
        for (group in lines) {
            when {
                group.isEmpty() -> Spacer(Modifier.fillMaxWidth())
                group.size == 1 -> WordRunView(group[0], words, known, showPinyin, isMe, color, pinyinColor, fontSize, onLongPress, chipColors, onChip)
                else -> Row { for (run in group) WordRunView(run, words, known, showPinyin, isMe, color, pinyinColor, fontSize, onLongPress, chipColors, onChip) }
            }
        }
        // As tall as the time's own line, which grows with the phone's text size.
        if (reserve > 0.dp) Spacer(Modifier.width(reserve).height(with(LocalDensity.current) { 16.sp.toDp() }))
    }
}

/** A piece of a message as it is drawn: a word chip ([word] = its index), a link, or a run of plain text. */
internal class WordRun(val text: String, val word: Int? = null, val url: String? = null)

/**
 * The runs of [ChineseWords], grouped for wrapping: punctuation wraps with its word (never a "。" alone at the start of
 * a line). A chip / a link on its own; the plain text around it (punctuation, a space, an English word) as ONE run; an
 * empty group = a line break.
 */
internal fun wordRuns(words: List<ReaderWordDto>): List<List<WordRun>> {
    val pieces = ChatBubbles.linkPieces(words.map { it.text })
    fun isChip(p: ChatBubbles.LinkPiece) = p.word != null && MessageTools.looksLikeChinese(p.text) && ReaderWords.isTappable(p.text)
    return wrapGroups(pieces.map { it.text }).map { group ->
        if (pieces[group.first()].text.contains('\n')) return@map emptyList()
        val out = ArrayList<WordRun>(group.size)
        val plain = StringBuilder()
        fun flush() { if (plain.isNotEmpty()) { out += WordRun(plain.toString()); plain.setLength(0) } }
        for (i in group) {
            val p = pieces[i]
            when {
                p.url != null -> { flush(); out += WordRun(p.text, url = p.url) }
                isChip(p) -> { flush(); out += WordRun(p.text, word = p.word) }
                else -> plain.append(p.text)
            }
        }
        flush()
        out
    }
}

@Composable
private fun WordRunView(
    run: WordRun, words: List<ReaderWordDto>, known: Set<String>, showPinyin: Boolean, isMe: Boolean, color: Color, pinyinColor: Color, fontSize: TextUnit,
    onLongPress: (() -> Unit)?, chipColors: WordChipColors?, onChip: (Int) -> Unit,
) {
    val i = run.word
    when {
        run.url != null -> LinkSegment(run.url, color, showPinyin, fontSize)
        i != null -> WordChip(run.text, words[i].pinyin, run.text.trim() in known, showPinyin, isMe, color, pinyinColor, fontSize, onLongPress, chipColors) { onChip(i) }
        showPinyin -> Column {
            Text(" ", fontSize = 11.sp, lineHeight = 13.sp, maxLines = 1)
            Text(run.text, color = color, fontSize = fontSize, lineHeight = fontSize * 1.42f)
        }
        else -> Text(run.text, color = color, fontSize = fontSize, lineHeight = fontSize * 1.42f)
    }
}

/** Opening brackets / quotes: they wrap with the word AFTER them. */
private const val OPENING_PUNCT = "（(《〈「『【〔［[{“‘"

/**
 * The segments of [ChineseWords] grouped for wrapping (indices into [texts], in order): a closing
 * punctuation mark (，。！？：」…) and a space stay with the segment before them and an opening mark
 * (“ 《 （) with the one after it, so a line never starts with "。" or a space or ends with "“"; a line
 * break is a group of its own.
 */
internal fun wrapGroups(texts: List<String>): List<List<Int>> {
    val groups = mutableListOf<MutableList<Int>>()
    var pending = mutableListOf<Int>()
    fun isPunct(t: String) = t.isNotEmpty() && t.isNotBlank() && !t.contains('\n') && !ReaderWords.isTappable(t)
    fun isOpening(t: String) = isPunct(t) && t.all { it in OPENING_PUNCT }
    texts.forEachIndexed { i, t ->
        when {
            t.contains('\n') -> {
                if (pending.isNotEmpty()) { groups += pending; pending = mutableListOf() }
                groups += mutableListOf(i)
            }
            isOpening(t) -> pending += i
            (isPunct(t) || (t.isNotEmpty() && t.isBlank())) && pending.isEmpty() && groups.isNotEmpty() && !texts[groups.last().first()].contains('\n') -> groups.last() += i
            else -> {
                groups += (pending + i).toMutableList()
                pending = mutableListOf()
            }
        }
    }
    if (pending.isNotEmpty()) groups += pending
    return groups
}

/**
 * Text that keeps [reserve] free after its last character (an inline placeholder), so a bubble's
 * time + ticks can sit at the end of the last line — or wrap onto a line of their own when the
 * line is full (Signal's look).
 */
@Composable
fun ReservedText(
    text: AnnotatedString,
    reserve: Dp,
    color: Color,
    fontSize: TextUnit,
    lineHeight: TextUnit,
    modifier: Modifier = Modifier,
    fontStyle: FontStyle? = null,
) {
    if (reserve <= 0.dp) {
        Text(text, color = color, fontSize = fontSize, lineHeight = lineHeight, fontStyle = fontStyle, modifier = modifier)
        return
    }
    val density = LocalDensity.current
    val width = with(density) { reserve.toSp() }
    val full = remember(text) { buildAnnotatedString { append(text); append(" "); appendInlineContent(RESERVE_ID, " ") } }
    val inline = remember(width) {
        mapOf(RESERVE_ID to androidx.compose.foundation.text.InlineTextContent(
            androidx.compose.ui.text.Placeholder(width, 1.sp, androidx.compose.ui.text.PlaceholderVerticalAlign.TextBottom),
        ) {})
    }
    Text(full, color = color, fontSize = fontSize, lineHeight = lineHeight, fontStyle = fontStyle, modifier = modifier, inlineContent = inline)
}

private const val RESERVE_ID = "meta-reserve"

/**
 * One Chinese word you can tap: a faint tint, or (already in a deck) only a thin line under it. A long message holds
 * thirty of them, so a chip is one text: its tint, line and press are drawn, not laid out or clipped in layers.
 */
@Composable
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
private fun WordChip(text: String, pinyin: String, known: Boolean, showPinyin: Boolean, isMe: Boolean, color: Color, pinyinColor: Color, fontSize: TextUnit, onLongPress: (() -> Unit)?, chipColors: WordChipColors?, onClick: () -> Unit) {
    val c = chatColors()
    val tint = chipColors?.tint ?: if (isMe) c.chipMine else c.chip
    val line = chipColors?.knownLine ?: if (isMe) Color.White.copy(alpha = 0.55f) else c.onTheirs.copy(alpha = 0.32f)
    val source = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
    val pressed = source.collectIsPressedAsState()
    val chip = Modifier
        .combinedClickable(interactionSource = source, indication = null, onClick = onClick, onLongClick = onLongPress)
        .drawBehind {
            val r = CornerRadius(6.dp.toPx())
            if (pressed.value) drawRoundRect(color.copy(alpha = 0.22f), cornerRadius = r)
            else if (!known) drawRoundRect(tint, topLeft = Offset(0f, 1.dp.toPx()), size = Size(size.width, size.height - 2.dp.toPx()), cornerRadius = r)
            if (known) {
                val h = 1.5.dp.toPx()
                drawRoundRect(line, topLeft = Offset(2.dp.toPx(), size.height - h), size = Size(size.width - 4.dp.toPx(), h), cornerRadius = CornerRadius(h))
            }
        }
        .semantics { contentDescription = if (known) "$text, in your decks" else text }
        .testTag("chat-word-chip")
        // Tight: Chinese reads as a line, not as separate tiles.
        .padding(horizontal = 1.dp)
    if (!showPinyin) {
        Text(text, color = color, fontSize = fontSize, lineHeight = fontSize * 1.42f, modifier = chip)
        return
    }
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(pinyin, color = pinyinColor, fontSize = 11.sp, lineHeight = 13.sp, maxLines = 1)
        Text(text, color = color, fontSize = fontSize, lineHeight = fontSize * 1.42f, modifier = chip)
    }
}

/** A link inside a word-chip message: one underlined text (a long URL wraps inside it); a tap opens it. */
@Composable
private fun LinkSegment(url: String, color: Color, showPinyin: Boolean, fontSize: TextUnit) {
    Column {
        if (showPinyin) Text(" ", fontSize = 11.sp, lineHeight = 13.sp, maxLines = 1)
        Text(
            remember(url) { withLinks(AnnotatedString(url)) },
            color = color,
            fontSize = fontSize,
            lineHeight = fontSize * 1.42f,
            modifier = Modifier.testTag("chat-link"),
        )
    }
}

/**
 * [text] with every http(s) link in it (ChatBubbles.linkSpans) as a tappable, underlined link that
 * opens in the browser — the plain-text bubbles and the word-chip ones alike.
 */
fun withLinks(text: AnnotatedString): AnnotatedString {
    val spans = ChatBubbles.linkSpans(text.text)
    if (spans.isEmpty()) return text
    return AnnotatedString.Builder(text).apply {
        val styles = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
        for (s in spans) addLink(LinkAnnotation.Url(s.url, styles), s.start, s.end)
    }.toAnnotatedString()
}

/** [ChineseWords]' colours on a screen with its own palette: chip background, a known word's underline, pinyin. */
data class WordChipColors(val tint: Color, val knownLine: Color, val pinyin: Color)

/** The translation under a message (when its EN toggle is on). */
@Composable
fun TranslationLine(text: String, isMe: Boolean, reserve: Dp = 0.dp) {
    Column(Modifier.padding(top = 6.dp).testTag("chat-translation")) {
        ReservedText(AnnotatedString(text), reserve, color = if (isMe) Color.White.copy(alpha = 0.88f) else Lab.colors.ink.copy(alpha = 0.62f), fontSize = 15.sp, lineHeight = 21.sp)
    }
}

/** 拼 / EN next to the time: small toggles (44dp touch targets), tinted when on. */
@Composable
fun AidToggle(label: String, on: Boolean, description: String, tag: String, onClick: () -> Unit) {
    val bg by animateColorAsState(if (on) Lab.colors.accentSoft else Color.Transparent, label = "aid")
    val scale by animateFloatAsState(if (on) 1f else 0.94f, spring(Spring.DampingRatioMediumBouncy), label = "aidScale")
    Box(
        Modifier.size(width = 40.dp, height = 44.dp).clip(RoundedCornerShape(12.dp)).clickable(onClickLabel = description, onClick = onClick).testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label,
            fontSize = 13.sp,
            fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
            color = if (on) Lab.colors.accent else Lab.colors.muted,
            modifier = Modifier.scale(scale).clip(RoundedCornerShape(8.dp)).background(bg).padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

/** The changed runs of a correction, coloured: taken out (red, on the ✗ line) or put in (green, on the ✓ line). */
@Composable
fun DiffLine(runs: List<ChatLearning.Run>, added: Boolean, fontSize: TextUnit = 17.sp, base: Color = Lab.colors.ink) {
    Text(
        buildAnnotatedString {
            for (r in runs) {
                if (r.same) append(r.text)
                else withStyle(
                    if (added) SpanStyle(color = Palette.Good, fontWeight = FontWeight.Bold, background = Palette.Good.copy(alpha = 0.14f))
                    else SpanStyle(color = Palette.Again, fontWeight = FontWeight.Bold, background = Palette.Again.copy(alpha = 0.12f)),
                ) { append(r.text) }
            }
        },
        color = base, fontSize = fontSize, lineHeight = fontSize * 1.4f,
    )
}

/**
 * The tutor's correction under a student's bubble: the character diff (what was taken out, what
 * was put in) and the note. The tutor taps it to edit; the student gets "🃏 Make a card".
 */
@Composable
fun CorrectionCard(m: ChatMessageDto, c: ChatCorrectionDto, tutorView: Boolean, learnerView: Boolean, by: String, onEdit: () -> Unit, onCard: () -> Unit) {
    val diff = remember(m.content, c.text) { ChatLearning.correctionDiff(m.content, c.text) }
    val shape = RoundedCornerShape(14.dp)
    Column(
        Modifier.padding(top = 4.dp).widthIn(max = 320.dp).clip(shape).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, shape)
            .then(if (tutorView) Modifier.clickable(onClickLabel = "Edit the correction", onClick = onEdit) else Modifier)
            .padding(horizontal = 12.dp, vertical = 9.dp)
            .testTag("chat-correction"),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("✏️ ${if (tutorView) "Your correction" else "$by's correction"}", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = Palette.Good, modifier = Modifier.weight(1f, fill = false))
            if (tutorView) Text("  Edit", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
        }
        if (diff.identical) {
            Text(c.text, color = Lab.colors.ink, fontSize = 17.sp, lineHeight = 24.sp)
        } else {
            Row(verticalAlignment = Alignment.Top) {
                Text("✗ ", color = Palette.Again.copy(alpha = 0.8f), fontSize = 14.sp, modifier = Modifier.padding(top = 2.dp))
                DiffLine(diff.original, added = false, fontSize = 16.sp, base = Lab.colors.muted)
            }
            Row(verticalAlignment = Alignment.Top) {
                Text("✓ ", color = Palette.Good, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 2.dp))
                DiffLine(diff.corrected, added = true)
            }
        }
        c.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium, fontStyle = FontStyle.Italic, color = Lab.colors.muted) }
        if (learnerView) {
            Text(
                "🃏 Make a card from this",
                style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = Lab.colors.accent,
                modifier = Modifier.heightIn(min = 40.dp).clip(RoundedCornerShape(8.dp)).clickable(onClick = onCard).padding(vertical = 10.dp).testTag("chat-correction-card"),
            )
        }
    }
}

/** A round check at the start of a message in selection mode. */
@Composable
fun SelectCircle(selected: Boolean, enabled: Boolean) {
    val bg by animateColorAsState(if (selected) chatColors().accent else Color.Transparent, label = "sel")
    val scale by animateFloatAsState(if (selected) 1f else 0.9f, spring(Spring.DampingRatioMediumBouncy), label = "selScale")
    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
        Box(
            Modifier.size(24.dp).scale(scale).alpha(if (enabled) 1f else 0.25f).clip(CircleShape).background(bg)
                .border(2.dp, if (selected) chatColors().accent else Lab.colors.muted.copy(alpha = 0.6f), CircleShape),
            contentAlignment = Alignment.Center,
        ) { if (selected) Text("✓", color = if (chatColors().dark) chatColors().screen else Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold) }
    }
}

/** The header in selection mode: ✕ · "N selected" · Today · Last 50. */
@Composable
fun SelectionHeader(ui: ChatUi, actions: ChatActions) {
    val n = ui.selection?.selected?.size ?: 0
    Column(Modifier.fillMaxWidth().padding(start = 4.dp, end = 12.dp, top = 6.dp, bottom = 4.dp).testTag("chat-select-header")) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = actions.onCancelSelecting) { Icon(Icons.Filled.Close, "Stop selecting", tint = Lab.colors.ink) }
            Column(Modifier.weight(1f)) {
                Text(if (n == 0) "Pick messages" else "$n selected", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                Text("Claude makes cards from what you pick", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
        }
        Row(Modifier.padding(start = 12.dp, top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            LabChip("Today", modifier = Modifier.testTag("chat-pick-today"), onClick = actions.onSelectToday)
            LabChip("Last ${ChatLearning.LAST_N} messages", modifier = Modifier.testTag("chat-pick-last"), onClick = actions.onSelectLast)
        }
    }
}

/** The bar in selection mode (docs/CHAT.md "Round 2"): "N selected" · Copy · Make flashcards. */
@Composable
fun SelectionFooter(ui: ChatUi, actions: ChatActions) {
    val n = ui.selection?.selected?.size ?: 0
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).testTag("chat-select-bar"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ui.notice?.let { n ->
            val added = n.added
            if (added != null) dev.jeromeswannack.chineselearning.lab.ui.kit.AddedToDeckRow(added, actions.moveAdded)
            else InlineNotice(n.text, kind = if (n.error) NoticeKind.Error else NoticeKind.Success, actionLabel = "×", onAction = actions.onDismissNotice)
        }
        if (!ui.online) InlineNotice("You're offline — making cards needs a connection.", kind = NoticeKind.Offline)
        if (ui.proposingCards) ProposingRow()
        else Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(if (n == 0) "Tap messages" else "$n selected", fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, modifier = Modifier.testTag("chat-select-count"))
            // Copy · Forward · Make flashcards (round 2 PR 3).
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryPill("Copy", Modifier.weight(0.8f).height(48.dp).testTag("chat-select-copy"), enabled = n > 0, onClick = actions.onCopySelection)
                SecondaryPill("Forward", Modifier.weight(1f).height(48.dp).testTag("chat-select-forward"), enabled = n > 0 && ui.online, onClick = actions.onForwardSelection)
                PrimaryPill(
                    // With Forward beside it the label shortens, so it stays on one line at 412 dp.
                    "🃏 Flashcards",

                    Modifier.weight(1.4f).height(48.dp).testTag("chat-propose"),
                    enabled = n > 0 && ui.online,
                    onClick = actions.onPropose,
                )
            }
        }
    }
}

@Composable
fun ProposingRow() {
    Row(Modifier.fillMaxWidth().heightIn(min = 54.dp).clip(RoundedCornerShape(27.dp)).background(Lab.colors.accentSoft).padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Lab.colors.accent)
        Spacer(Modifier.width(12.dp))
        Text("Claude is picking cards…", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold)
    }
}

/** The ✓ in the composer (the learner's draft has Chinese). */
@Composable
fun CheckDraftButton(busy: Boolean, enabled: Boolean, onClick: () -> Unit) {
    if (busy) Box(Modifier.size(44.dp, 48.dp).testTag("chat-check-draft"), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = chatColors().accent) }
    else ChatIconButton(Icons.Outlined.TaskAlt, "Check my Chinese", Modifier.testTag("chat-check-draft"), tint = chatColors().accent, enabled = enabled, size = 44.dp, onClick = onClick)
}

/**
 * Above the composer after ✓: the draft vs Claude's correction as a character diff, the short
 * critique, then "Send as is" / "Use this" (or "Send" when it was already right).
 */
@Composable
fun DraftCheckPanel(check: DraftCheckUi?, actions: ChatActions, onUse: () -> Unit = actions.onUseCheck, onSendAsIs: () -> Unit = actions.onSendAsIs) {
    AnimatedVisibility(check != null, enter = expandVertically(spring(Spring.DampingRatioLowBouncy)) + fadeIn(), exit = shrinkVertically() + fadeOut()) {
        val c = check ?: return@AnimatedVisibility
        val shape = RoundedCornerShape(16.dp)
        Column(
            Modifier.fillMaxWidth().clip(shape).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, shape).padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 12.dp).testTag("chat-check-panel"),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("✓ Check my Chinese", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = Lab.colors.muted, modifier = Modifier.weight(1f))
                IconButton(onClick = actions.onDismissCheck) { Icon(Icons.Filled.Close, "Close", tint = Lab.colors.muted) }
            }
            Column(Modifier.padding(end = 10.dp).heightIn(max = 260.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val r = c.result
                when {
                    c.loading -> Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 6.dp)) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Lab.colors.accent)
                        Text("  Claude is reading it…", color = Lab.colors.muted)
                    }
                    c.error != null -> InlineNotice(c.error, kind = NoticeKind.Error)
                    r != null && (r.isCorrect || r.corrected.hanzi.isBlank()) -> {
                        Text("✓ Looks natural!", color = Palette.Good, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        if (r.critique.isNotBlank()) MarkdownText(r.critique, style = MaterialTheme.typography.bodyMedium)
                    }
                    r != null -> {
                        val diff = remember(c.draft, r.corrected.hanzi) { ChatLearning.correctionDiff(c.draft, r.corrected.hanzi) }
                        Row(verticalAlignment = Alignment.Top) {
                            Text("✗ ", color = Palette.Again.copy(alpha = 0.8f), fontSize = 14.sp, modifier = Modifier.padding(top = 2.dp))
                            DiffLine(diff.original, added = false, fontSize = 16.sp, base = Lab.colors.muted)
                        }
                        Row(verticalAlignment = Alignment.Top) {
                            Text("✓ ", color = Palette.Good, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 2.dp))
                            Column {
                                DiffLine(diff.corrected, added = true, fontSize = 19.sp)
                                if (r.corrected.pinyin.isNotBlank()) Text(r.corrected.pinyin, color = Lab.colors.accent, fontSize = 13.sp)
                                if (r.corrected.english.isNotBlank()) Text(r.corrected.english, color = Lab.colors.muted, fontSize = 14.sp)
                            }
                        }
                        if (r.critique.isNotBlank()) MarkdownText(r.critique, Modifier.padding(top = 2.dp), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            val r = c.result
            if (r != null) {
                Spacer(Modifier.height(10.dp))
                Row(Modifier.padding(end = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (r.isCorrect || r.corrected.hanzi.isBlank()) {
                        PrimaryPill("Send", Modifier.weight(1f).height(48.dp).testTag("chat-check-send"), onClick = onSendAsIs)
                    } else {
                        SecondaryPill("Send as is", Modifier.weight(1f).testTag("chat-check-send"), onClick = onSendAsIs)
                        PrimaryPill("Use this", Modifier.weight(1f).height(48.dp).testTag("chat-check-use"), onClick = onUse)
                    }
                }
            }
        }
    }
}

/** Asks for a message's words once it is on screen (the VM decides whether and once). */
@Composable
fun RequestWordsOnScreen(m: ChatMessageDto, actions: ChatActions) {
    LaunchedEffect(m.id, m.words == null, m.attachment?.transcript_status) { if (m.words == null) actions.onRequestWords(m) }
}

/** Shows a correction's original line with what changed marked (for the tutor's sheet preview). */
@Composable
fun CorrectionPreview(original: String, corrected: String) {
    val diff = remember(original, corrected) { ChatLearning.correctionDiff(original, corrected) }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.background).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (diff.identical) Text("No change yet — edit the text above.", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
        else {
            Row { Text("✗ ", color = Palette.Again.copy(alpha = 0.8f)); DiffLine(diff.original, added = false, fontSize = 16.sp, base = Lab.colors.muted) }
            Row { Text("✓ ", color = Palette.Good, fontWeight = FontWeight.Bold); DiffLine(diff.corrected, added = true) }
        }
    }
}
