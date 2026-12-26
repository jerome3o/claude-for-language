package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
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
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.EmojiEmotions
import androidx.compose.material.icons.outlined.Keyboard
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ChatLearning
import dev.jeromeswannack.chineselearning.lab.core.VoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldActions
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

/*
 * The box at the bottom of every chat: ONE pill (ComposerPill) whose parts change with what he is doing
 * (docs/CHAT.md "Voice-first composer"; core VoiceDictation, the web's DictationComposer):
 *   idle       ( +  ⌨   [ 🎤 Say it ]   〰 )   〰 = hold to send a VOICE MESSAGE
 *   listening  ( ✕   我明天… (live, grey tail)   ⏹ )
 *   review     ( ↺   我明天去公园   ✎ ✓   ➤ )   ➤ sends it as TEXT; ✓ = Check my Chinese
 *   failed     ( ⌨   Couldn't transcribe — tap to retry   ↺ )
 *   typing     ( +   Message…   ☺ 🎤 ✓   〰 | ➤ )   text longer than its place takes the whole width, over the buttons
 *   recording  ( ●  0:07  ‹ Slide to cancel   〰 )   locked: ( 🗑 ● 0:07   ■   ➤ )
 * 🎤 Say it writes text; the waveform records a voice message — never the same glyph. A saved draft opens typing.
 *
 * + = the attach sheet (Camera · Photo · 💡 Help me say it); ☺ = the emoji panel (inserts at the
 * caret); ✓ = Check my Chinese (the learner's draft has Chinese); the waveform turns into ➤ once there is
 * text. Hold it to record — release sends, slide left ≥ 100 dp cancels, slide up ≥ 80 dp
 * locks (then ■ stop → preview, ➤ send, 🗑); a quick tap only says "Hold to record".
 */

/** How far the finger slides before a recording is cancelled / locked. */
val CANCEL_SLIDE = 100.dp
val LOCK_SLIDE = 80.dp
/** Shorter than this is a tap: "Hold to record", nothing starts. */
const val HOLD_MS = 250L

/** Inserts [insert] over the selection [start]..[end] of [text]; the caret lands after it. */
fun insertAtCaret(text: String, start: Int, end: Int, insert: String): Pair<String, Int> {
    val a = start.coerceIn(0, text.length)
    val b = end.coerceIn(0, text.length)
    val lo = minOf(a, b)
    val hi = maxOf(a, b)
    return (text.substring(0, lo) + insert + text.substring(hi)) to lo + insert.length
}

/**
 * The pill: [lead] at its left, [trail] at its right, [tools] before it, [body] between them — or, when [grows] (the
 * text in it) is longer than that room, over them at the full width, so a long message is never written in a column a
 * few characters wide. The parts keep their places in the composition: the keyboard and the focus stay.
 */
@Composable
internal fun ComposerPill(grows: String, modifier: Modifier = Modifier, lead: @Composable () -> Unit, tools: @Composable () -> Unit = {}, trail: @Composable () -> Unit = {}, body: @Composable () -> Unit) {
    val c = chatColors()
    val edge = 5.dp
    androidx.compose.ui.layout.Layout(
        contents = listOf(lead, body, tools, trail),
        modifier = modifier.fillMaxWidth().background(c.field, PILL).border(1.dp, c.fieldBorder, PILL).padding(edge),
    ) { (leads, bodies, toolBox, trails), constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        fun List<androidx.compose.ui.layout.Placeable>.width() = sumOf { it.width }
        val l = leads.map { it.measure(loose) }
        val t = toolBox.map { it.measure(loose) }
        val e = trails.map { it.measure(loose) }
        val room = (constraints.maxWidth - l.width() - t.width() - e.width()).coerceAtLeast(0)
        val over = grows.isNotEmpty() && ('\n' in grows || bodies.any { it.maxIntrinsicWidth(androidx.compose.ui.unit.Constraints.Infinity) > room })
        val inset = if (over) 6.dp.roundToPx() else 0
        val w = if (over) constraints.maxWidth - 2 * inset else room
        val b = bodies.map { it.measure(loose.copy(minWidth = w, maxWidth = w)) }
        val bar = (l + t + e).maxOfOrNull { it.height } ?: 0
        val text = b.maxOfOrNull { it.height } ?: 0
        val height = if (over) text + bar else maxOf(bar, text)
        layout(constraints.maxWidth, height) {
            var x = 0
            for (p in l) { p.place(x, height - bar + (bar - p.height) / 2); x += p.width }
            for (p in b) p.place(if (over) inset else x, if (over) 0 else (height - p.height) / 2)
            if (!over) x += room
            for (p in t) { p.place(x, height - bar + (bar - p.height) / 2); x += p.width }
            x = constraints.maxWidth - e.width()
            for (p in e) { p.place(x, height - bar + (bar - p.height) / 2); x += p.width }
        }
    }
}

private val PILL = RoundedCornerShape(29.dp)

/** The test tags of a dictation in the pill: the chat's own, or the voice-first boxes' (the Claude chats). */
internal class PillTags(
    val say: String, val type: String, val cancel: String, val live: String, val stop: String, val retake: String,
    val review: String, val reviewText: String, val edit: String, val submit: String, val retry: String, val empty: String,
)

private val CHAT_TAGS = PillTags(
    "chat-say", "chat-type", "chat-dictate-cancel", "chat-dictate-live", "chat-dictate-stop", "chat-dictate-retake",
    "chat-dictate-review", "chat-dictate-review-text", "chat-dictate-edit", "chat-dictate-send", "chat-dictate-retry-upload", "chat-dictate-empty",
)

/** What the pill holds at its left in a voice phase (after + on the idle side). */
@Composable
internal fun VoiceLead(v: VoiceDictationUi, actions: VoiceTextFieldActions, tags: PillTags, enabled: Boolean = true) {
    when (v.phase) {
        "listening", "finishing" -> ChatIconButton(Icons.Rounded.Close, VoiceDictation.Copy.CANCEL, Modifier.testTag(tags.cancel), onClick = actions.cancel)
        "review" -> ChatIconButton(Icons.Rounded.Replay, "Say it again", Modifier.testTag(tags.retake), enabled = enabled, onClick = actions.retake)
        else -> ChatIconButton(Icons.Outlined.Keyboard, "Type a message", Modifier.testTag(tags.type), enabled = enabled, onClick = actions.type)
    }
}

/** The middle of the pill in a voice phase: Say it · the live words · what was heard · what went wrong. */
@Composable
internal fun VoiceBody(v: VoiceDictationUi, actions: VoiceTextFieldActions, tags: PillTags, sayDescription: String, enabled: Boolean = true, pinyin: String = "") {
    val c = chatColors()
    when (v.phase) {
        "idle" -> Row(
            Modifier.padding(horizontal = 2.dp).fillMaxWidth().height(48.dp).clip(CircleShape).background(if (enabled) c.mine else c.mine.copy(alpha = 0.45f))
                .bouncyClickable(enabled = enabled, pressedScale = 0.97f, onClick = actions.say)
                .semantics { contentDescription = sayDescription }.testTag(tags.say),
            horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Mic, null, Modifier.size(22.dp), tint = c.onMine)
            Text(VoiceDictation.Copy.SAY, color = c.onMine, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.padding(start = 8.dp))
        }
        "listening", "finishing" -> Box(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 12.dp).testTag(tags.live), contentAlignment = Alignment.CenterStart) {
            if (v.finalText.isEmpty() && v.partialText.isEmpty()) {
                Text(if (v.phase == "finishing") VoiceDictation.Copy.FINISHING else "Listening… say your message", color = Lab.colors.muted, fontSize = 17.sp, lineHeight = 24.sp, maxLines = 1)
            } else {
                Text(
                    androidx.compose.ui.text.buildAnnotatedString {
                        append(v.finalText)
                        pushStyle(androidx.compose.ui.text.SpanStyle(color = Lab.colors.muted.copy(alpha = 0.7f)))
                        append(v.partialText)
                        pop()
                    },
                    color = Lab.colors.ink, fontSize = 17.sp, lineHeight = 24.sp, maxLines = 6,
                )
            }
        }
        "review" -> Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).clickable(enabled = enabled, onClickLabel = "Edit what I said", onClick = actions.edit)
                .padding(horizontal = 8.dp, vertical = 12.dp).testTag(tags.review),
        ) {
            Text(v.finalText, color = Lab.colors.ink, fontSize = 17.sp, lineHeight = 24.sp, maxLines = 6, modifier = Modifier.testTag(tags.reviewText))
            if (pinyin.isNotEmpty()) Text(pinyin, color = Lab.colors.muted, fontSize = 14.sp, lineHeight = 19.sp)
        }
        else -> { // failed: typing or another take, never a dead end
            val retry = "retry_upload" in VoiceDictation.controls(v.state)
            Box(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(20.dp)).background(if (retry) Palette.Again.copy(alpha = 0.1f) else Color.Transparent)
                    .clickable(enabled = retry, onClick = actions.retryUpload).padding(horizontal = 12.dp, vertical = 8.dp).testTag(if (retry) tags.retry else tags.empty),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (!retry) VoiceDictation.Copy.EMPTY else if (v.failure == "offline") VoiceDictation.Copy.OFFLINE else VoiceDictation.Copy.FAILED,
                    color = if (retry) Lab.colors.ink else Lab.colors.muted, fontSize = 15.sp, lineHeight = 20.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }
        }
    }
}

/** The right end in a voice phase: ⏹ while it listens, ➤ on the review, another take after a failure. */
@Composable
internal fun VoiceTrail(v: VoiceDictationUi, actions: VoiceTextFieldActions, tags: PillTags, sendDescription: String, sendEnabled: Boolean) {
    when (v.phase) {
        "listening", "finishing" -> StopCircle(v.phase == "finishing", tags.stop, actions.stop)
        "review" -> SendCircle(sendDescription, Modifier.testTag(tags.submit), enabled = sendEnabled, onClick = actions.submit)
        "failed" -> ChatIconButton(Icons.Rounded.Replay, "Say it again", Modifier.testTag(tags.retake), tint = chatColors().accent, onClick = actions.retake)
    }
}

@Composable
private fun StopCircle(finishing: Boolean, tag: String, onClick: () -> Unit) {
    val still = dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion()
    val pulse = if (finishing || still) null else rememberInfiniteTransition(label = "stop").animateFloat(1f, 1.08f, infiniteRepeatable(tween(550), RepeatMode.Reverse), label = "pulse")
    Box(
        Modifier.size(48.dp).graphicsLayer { val s = pulse?.value ?: 1f; scaleX = s; scaleY = s }.clip(CircleShape).background(if (finishing) Lab.colors.faint else Palette.Again)
            .bouncyClickable(enabled = !finishing, pressedScale = 0.9f, onClick = onClick)
            .semantics { contentDescription = if (finishing) VoiceDictation.Copy.FINISHING else "Stop and use what I said" }.testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        if (finishing) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = chatColors().accent)
        else Box(Modifier.size(15.dp).clip(RoundedCornerShape(3.dp)).background(Color.White))
    }
}

/**
 * The typing box: text at the caret, a quiet placeholder. It keeps its own field state so the caret stays while the
 * draft follows; [value] changed from outside (sent, "Use this", an edit) puts the caret at the end.
 */
@Composable
internal fun PillField(
    value: String, onValue: (String) -> Unit, placeholder: String, tag: String, focus: FocusRequester, modifier: Modifier = Modifier,
    enabled: Boolean = true, onFocus: (Boolean) -> Unit = {}, caret: MutableState<TextFieldValue> = remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) },
) {
    val field = if (caret.value.text == value) caret.value else TextFieldValue(value, TextRange(value.length)).also { caret.value = it }
    Box(modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
        if (value.isEmpty()) Text(placeholder, color = Lab.colors.muted, fontSize = 17.sp, lineHeight = 24.sp, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        BasicTextField(
            field, { v -> caret.value = v; if (v.text != value) onValue(v.text) },
            enabled = enabled,
            textStyle = TextStyle(fontSize = 17.sp, lineHeight = 24.sp, color = Lab.colors.ink),
            cursorBrush = SolidColor(chatColors().accent),
            maxLines = 6,
            modifier = Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged { onFocus(it.isFocused) }.testTag(tag),
        )
    }
}

@Composable
fun Composer(ui: ChatUi, actions: ChatActions) {
    var emojiOpen by remember { mutableStateOf(false) }
    var hint by remember { mutableStateOf(0) }
    val caret = remember { mutableStateOf(TextFieldValue(ui.draft, TextRange(ui.draft.length))) }
    val keyboard = LocalSoftwareKeyboardController.current
    val fieldFocus = remember { FocusRequester() }
    // Voice first: the dictation controller (the same as every voice-first box).
    val voice = rememberVoiceDictation("chat", defaultMode = if (ui.draft.isNotBlank()) VoiceDictation.TYPE else null)
    val liveVoice by voice.ui.collectAsState()
    val v = ui.voicePreview ?: liveVoice
    val voiceActions = rememberVoiceFirstActions(voice, ui.draft, onFill = actions.onDraft) { answer ->
        actions.onDraft(answer.text)
        actions.onSend()
    }
    val voiceMode = v.state.mode == VoiceDictation.VOICE && ui.editing == null
    val reviewing = voiceMode && v.phase == "review"
    // On the review, Check my Chinese works on what was said; its "Use this" goes into the typing box.
    val onUseCheck: () -> Unit = { if (reviewing) voiceActions.edit(); actions.onUseCheck() }
    val onSendAsIs: () -> Unit = { if (reviewing) { actions.onDismissCheck(); voiceActions.submit() } else actions.onSendAsIs() }
    val playing = rememberUpdatedState(ui.voice)
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        AnimatedVisibility(!ui.online, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) { OfflineLine("Offline — messages send when you're back") }
        ui.notice?.let { n ->
            val added = n.added
            if (added != null) dev.jeromeswannack.chineselearning.lab.ui.kit.AddedToDeckRow(added, actions.moveAdded)
            else InlineNotice(n.text, kind = if (n.error) NoticeKind.Error else NoticeKind.Success, actionLabel = "×", onAction = actions.onDismissNotice)
        }
        if (ui.proposingCards) ProposingRow()
        if (ui.generatingOptions) Busy("Claude is thinking of ways to say it…")
        DraftCheckPanel(ui.draftCheck, actions, onUse = onUseCheck, onSendAsIs = onSendAsIs)
        if (ui.preparingPhoto) Busy("Preparing the photo…")
        Box {
            val rec = ui.recorder
            val idle = rec is RecorderUi.Idle
            val typing = idle && !voiceMode
            ComposerPill(
                grows = when { typing -> ui.draft; idle && v.phase == "review" -> v.finalText; idle && v.phase == "listening" -> v.finalText + v.partialText; else -> "" },
                lead = {
                    when {
                        rec is RecorderUi.Preview || (rec is RecorderUi.Recording && rec.locked) ->
                            ChatIconButton(Icons.Outlined.DeleteOutline, "Discard the recording", Modifier.testTag("chat-record-discard"), onClick = actions.onRecordCancel)
                        rec is RecorderUi.Recording -> Spacer(Modifier.width(14.dp))
                        else -> Row {
                            if (ui.editing == null && (typing || v.phase == "idle")) {
                                ChatIconButton(Icons.Rounded.Add, "Attach", Modifier.testTag("chat-attach")) { emojiOpen = false; actions.onOpenSheet(ChatSheet.Attach) }
                            }
                            if (voiceMode) VoiceLead(v, voiceActions, CHAT_TAGS)
                            else if (ui.editing != null) Spacer(Modifier.width(8.dp))
                        }
                    }
                },
                tools = {
                    Row {
                        when {
                            rec is RecorderUi.Recording && rec.locked -> Box(
                                Modifier.size(48.dp).clip(CircleShape).clickable(onClickLabel = "Stop and listen") { actions.onRecordFinish() }.testTag("chat-record-stop"),
                                contentAlignment = Alignment.Center,
                            ) { Box(Modifier.size(16.dp).clip(RoundedCornerShape(3.dp)).background(Palette.Again)) }
                            !idle -> Unit
                            reviewing -> {
                                ChatIconButton(Icons.Outlined.Edit, "Edit what I said", Modifier.testTag("chat-dictate-edit"), size = 44.dp, onClick = voiceActions.edit)
                                if (ChatLearning.canCheckDraft(v.finalText, ui.viewerRole)) CheckDraftButton(busy = ui.draftCheck?.loading == true, enabled = true) { actions.onDraft(v.finalText); actions.onCheckDraft() }
                            }
                            typing -> {
                                ChatIconButton(if (emojiOpen) Icons.Outlined.Keyboard else Icons.Outlined.EmojiEmotions, if (emojiOpen) "Keyboard" else "Emoji", Modifier.testTag("chat-emoji"), size = 44.dp) {
                                    emojiOpen = !emojiOpen
                                    if (emojiOpen) keyboard?.hide() else keyboard?.show()
                                }
                                if (ui.editing == null && VoiceDictation.voiceButtonShown(v.blocked)) {
                                    ChatIconButton(Icons.Outlined.Mic, "Say it — dictate instead of typing", Modifier.testTag("chat-dictate-mic"), size = 44.dp) { emojiOpen = false; voiceActions.say() }
                                }
                                // ✓ Check my Chinese before sending (the learner's draft has Chinese).
                                if (ChatLearning.canCheckDraft(ui.draft, ui.viewerRole, ui.editing != null)) CheckDraftButton(busy = ui.draftCheck?.loading == true, enabled = ui.online, onClick = actions.onCheckDraft)
                            }
                        }
                    }
                },
                trail = {
                    // ONE call site for the mic, so a hold survives the pill turning into the recording bar.
                    val micIdle = idle && ui.editing == null && (if (voiceMode) v.phase == "idle" else ui.draft.isBlank())
                    val mic = micIdle || (rec is RecorderUi.Recording && !rec.locked)
                    Box(contentAlignment = Alignment.Center) {
                        SwapIn(mic) { MicButton(rec, actions) { hint++ } }
                        SwapIn(!mic && !(idle && voiceMode)) {
                            when {
                                rec is RecorderUi.Preview -> SendCircle("Send the voice message", Modifier.testTag("chat-voice-send"), onClick = actions.onRecordSend)
                                rec is RecorderUi.Recording -> SendCircle("Send the voice message", Modifier.testTag("chat-voice-send-now"), onClick = actions.onRecordSendNow)
                                else -> SendCircle(
                                    if (ui.editing != null) "Save the edit" else "Send",
                                    Modifier.testTag("chat-send"),
                                    label = if (ui.sending) "…" else if (ui.editing != null) "✓" else "➤",
                                    enabled = ui.draft.isNotBlank() && !ui.sending && (ui.online || ui.editing == null),
                                    onClick = actions.onSend,
                                )
                            }
                        }
                        if (idle && voiceMode) VoiceTrail(v, voiceActions, CHAT_TAGS, "Send", sendEnabled = !ui.sending)
                    }
                },
                modifier = if (idle && voiceMode) Modifier.testTag("chat-dictate") else Modifier,
            ) {
                when {
                    rec is RecorderUi.Preview -> VoicePreview(rec, ui, playing, actions)
                    rec is RecorderUi.Recording -> RecordingBody(rec)
                    voiceMode -> VoiceBody(v, voiceActions, CHAT_TAGS, "Say it — dictate a text message")
                    else -> PillField(
                        ui.draft, actions.onDraft, if (ui.editing != null) "Edit your message" else "Message", "chat-input", fieldFocus,
                        onFocus = { if (it) emojiOpen = false }, caret = caret,
                    )
                }
            }
            HoldHint(hint, Modifier.align(Alignment.TopEnd).offset(y = (-44).dp))
        }
        v.blocked?.takeIf { it != "offline" && ui.recorder is RecorderUi.Idle }?.let {
            Text(
                VoiceDictation.blockReason(it).replace("type your answer", "type your message"),
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 12.dp).testTag("chat-dictate-blocked"),
            )
        }
        // ⌨ Type / ✎ Edit: into the box with the keyboard up.
        var wasVoice by remember { mutableStateOf(voiceMode) }
        LaunchedEffect(voiceMode) {
            if (!voiceMode && wasVoice && v.blocked == null) {
                kotlinx.coroutines.delay(50)
                runCatching { fieldFocus.requestFocus() }
                keyboard?.show()
            }
            wasVoice = voiceMode
        }
        AnimatedVisibility(emojiOpen && ui.recorder is RecorderUi.Idle, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
            EmojiPanel(ui.recentEmojis) { e ->
                val at = caret.value.takeIf { it.text == ui.draft }?.selection ?: TextRange(ui.draft.length)
                val (text, after) = insertAtCaret(ui.draft, at.start, at.end, e)
                caret.value = TextFieldValue(text, TextRange(after))
                actions.onDraft(text)
            }
        }
    }
}

/** The waveform and ➤ trade places: one shrinks away as the other springs in. */
@Composable
private fun SwapIn(visible: Boolean, content: @Composable () -> Unit) {
    AnimatedVisibility(
        visible, enter = scaleIn(spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium), 0.5f) + fadeIn(), exit = scaleOut(targetScale = 0.5f) + fadeOut(),
    ) { content() }
}

/** One quiet line about the connection over the box. */
@Composable
internal fun OfflineLine(text: String, modifier: Modifier = Modifier) {
    Row(modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.CloudOff, null, Modifier.size(16.dp), tint = Lab.colors.muted)
        Text(text, fontSize = 13.sp, lineHeight = 18.sp, color = Lab.colors.muted, modifier = Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun Busy(text: String) {
    Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp, color = chatColors().accent)
        Text("  $text", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
    }
}

/** The emoji panel under the composer: recent, then all; a tap inserts at the caret. Only what shows is made. */
@Composable
private fun EmojiPanel(recent: List<String>, onPick: (String) -> Unit) {
    LazyVerticalGrid(GridCells.Adaptive(48.dp), Modifier.fillMaxWidth().height(260.dp).testTag("chat-emoji-panel")) {
        if (recent.isNotEmpty()) {
            item(span = { GridItemSpan(maxLineSpan) }, contentType = "title") { EmojiTitle("Recent") }
            items(recent, contentType = { "emoji" }) { EmojiKey(it, onPick) }
        }
        item(span = { GridItemSpan(maxLineSpan) }, contentType = "title") { EmojiTitle("All") }
        items(ChatLogic.FULL_EMOJIS, contentType = { "emoji" }) { EmojiKey(it, onPick) }
    }
}

@Composable
private fun EmojiTitle(text: String) = Text(text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.muted, modifier = Modifier.padding(start = 10.dp, top = 6.dp, bottom = 2.dp))

@Composable
private fun EmojiKey(e: String, onPick: (String) -> Unit) {
    Box(Modifier.size(48.dp).clip(CircleShape).bouncyClickable(pressedScale = 0.8f) { onPick(e) }, contentAlignment = Alignment.Center) {
        Text(e, fontSize = 24.sp)
    }
}

/** The round ➤ (accent blue). */
@Composable
internal fun SendCircle(description: String, modifier: Modifier = Modifier, label: String = "➤", enabled: Boolean = true, onClick: () -> Unit) {
    val c = chatColors()
    Box(
        modifier.size(48.dp).clip(CircleShape).background(if (enabled) c.mine else c.mine.copy(alpha = 0.4f))
            .bouncyClickable(enabled = enabled, pressedScale = 0.88f, onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.Bold) }
}

/** "Hold to record" after a quick tap on the mic. */
@Composable
private fun HoldHint(nonce: Int, modifier: Modifier) {
    var show by remember { mutableStateOf(false) }
    LaunchedEffect(nonce) {
        if (nonce == 0) return@LaunchedEffect
        show = true
        delay(1_600)
        show = false
    }
    AnimatedVisibility(show, modifier = modifier, enter = fadeIn(), exit = fadeOut()) {
        Text(
            "Hold to record a voice message", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(Color(0xE6202024)).padding(horizontal = 12.dp, vertical = 7.dp).testTag("chat-hold-hint"),
        )
    }
}

/**
 * The mic: hold to record (release = send, slide left = cancel, slide up = lock); a tap shorter
 * than [HOLD_MS] starts nothing and asks [onTap] to show "Hold to record".
 */
@Composable
private fun MicButton(recorder: RecorderUi, actions: ChatActions, onTap: () -> Unit) {
    val state by rememberUpdatedState(recorder)
    val acts by rememberUpdatedState(actions)
    val tap by rememberUpdatedState(onTap)
    val density = LocalDensity.current
    val cancelPx = with(density) { CANCEL_SLIDE.toPx() }
    val lockPx = with(density) { LOCK_SLIDE.toPx() }
    var dragX by remember { mutableFloatStateOf(0f) }
    var dragY by remember { mutableFloatStateOf(0f) }
    val recording = recorder as? RecorderUi.Recording
    val holding = recording != null && !recording.locked
    val scale = animateFloatAsState(if (holding) 1.35f + (recording?.level ?: 0f) * 0.25f else 1f, spring(Spring.DampingRatioMediumBouncy), label = "mic")
    val c = chatColors()
    Box(contentAlignment = Alignment.Center) {
        if (holding) {
            // The lock above the finger, rising as it slides up.
            val up = (-dragY / lockPx).coerceIn(0f, 1f)
            Text(
                "🔒\n↑", fontSize = 13.sp, color = Lab.colors.muted, lineHeight = 15.sp,
                modifier = Modifier.offset(y = (-70).dp - (up * 16).dp).clip(RoundedCornerShape(14.dp)).background(Lab.colors.card)
                    .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(14.dp)).padding(horizontal = 8.dp, vertical = 6.dp).testTag("chat-lock-hint"),
            )
        }
        Box(
            Modifier.offset { IntOffset(dragX.roundToInt().coerceAtMost(0), 0) }
                .size(48.dp).graphicsLayer { scaleX = scale.value; scaleY = scale.value }.clip(CircleShape)
                .background(if (recording != null) Palette.Again else Color.Transparent)
                .testTag("chat-mic")
                .semantics { contentDescription = "Hold to record a voice message" }
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        if (state !is RecorderUi.Idle) return@awaitEachGesture
                        // A quick tap only says "Hold to record".
                        var released = false
                        val upEarly = withTimeoutOrNull(HOLD_MS) { waitForUpOrCancellation().also { released = true } }
                        if (released) { if (upEarly != null) tap(); return@awaitEachGesture }
                        if (!acts.onRecordStart(false)) return@awaitEachGesture
                        var cancelled = false
                        var locked = false
                        while (true) {
                            val ev = awaitPointerEvent()
                            val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                            val dx = ch.position.x - down.position.x
                            val dy = ch.position.y - down.position.y
                            if (!locked) { dragX = dx; dragY = dy }
                            if (!locked && dx <= -cancelPx) { cancelled = true; acts.onRecordCancel(); break }
                            if (!locked && dy <= -lockPx) { locked = true; dragX = 0f; dragY = 0f; acts.onRecordLock() }
                            if (!ch.pressed) break
                            ch.consume()
                        }
                        dragX = 0f
                        dragY = 0f
                        // Released while holding = send.
                        if (!cancelled && !locked) acts.onRecordSendNow()
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            // The waveform: a VOICE MESSAGE (dictating text is the 🎤 Say it button).
            WaveformGlyph(if (recording != null) Color.White else c.accent)
        }
    }
}

/** Five bars: the voice-message button's glyph (never the dictation 🎤). */
@Composable
fun WaveformGlyph(color: Color, modifier: Modifier = Modifier) {
    Row(modifier.height(20.dp), horizontalArrangement = Arrangement.spacedBy(2.5.dp), verticalAlignment = Alignment.CenterVertically) {
        for (h in listOf(6, 13, 20, 11, 6)) Box(Modifier.width(2.5.dp).height(h.dp).clip(RoundedCornerShape(1.25.dp)).background(color))
    }
}

/** Recording: ● timer + level, "‹ Slide to cancel" while held; locked: 🗑 · ● timer · ■ stop (→ preview) · ➤. */
@Composable
private fun RecordingBody(r: RecorderUi.Recording) {
    val still = dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion()
    val blink = if (still) null else rememberInfiniteTransition(label = "rec").animateFloat(1f, 0.25f, infiniteRepeatable(tween(600), RepeatMode.Reverse), label = "blink")
    val level = animateFloatAsState(r.level, tween(90), label = "lv")
    val track = Lab.colors.ink.copy(alpha = 0.1f)
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("chat-recording"), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(10.dp).graphicsLayer { alpha = blink?.value ?: 1f }.clip(CircleShape).background(Palette.Again))
        Spacer(Modifier.width(8.dp))
        Text(ChatRich.duration(r.elapsedMs), fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, fontSize = 17.sp)
        Spacer(Modifier.width(12.dp))
        androidx.compose.foundation.Canvas(Modifier.width(40.dp).height(6.dp)) {
            val radius = androidx.compose.ui.geometry.CornerRadius(size.height / 2)
            drawRoundRect(track, cornerRadius = radius)
            drawRoundRect(Palette.Again.copy(alpha = 0.7f), size = size.copy(width = size.width * level.value.coerceIn(0.08f, 1f)), cornerRadius = radius)
        }
        Spacer(Modifier.weight(1f))
        if (!r.locked) Text("‹ Slide to cancel", color = Lab.colors.muted, fontSize = 14.sp, maxLines = 1, modifier = Modifier.padding(end = 18.dp))
    }
}

@Composable
private fun VoicePreview(p: RecorderUi.Preview, ui: ChatUi, playing: State<VoicePlayback?>, actions: ChatActions) {
    LaunchedEffect(p.path) { actions.onRequestWaveform(PREVIEW_ID, null, p.path) }
    BoxWithConstraints(Modifier.fillMaxWidth().testTag("chat-voice-preview")) {
        VoiceContent(PREVIEW_ID, null, p.path, p.durationMs, false, null, null, ui.waveforms[PREVIEW_ID], ui.voiceSpeed, playing, actions, width = minOf(maxWidth, 320.dp))
    }
}
