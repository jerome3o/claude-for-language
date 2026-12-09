package dev.jeromeswannack.chineselearning.es.ui.roleplay

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.EsScreen
import dev.jeromeswannack.chineselearning.es.ui.EsTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

// ------------------------------------------------------------------ 选场景

/** The scenario list. [past] null = not loaded (offline or loading). */
data class RolePlayPickUi(
    val level: String = "A2",
    val customOpen: Boolean = false,
    val customText: String = "",
    val past: List<RolePlayConversationDto>? = null,
    val pastLoading: Boolean = false,
    val offline: Boolean = false,
)

data class RolePlayPickActions(
    val onBack: () -> Unit = {},
    val onLevel: (String) -> Unit = {},
    val onScenario: (String) -> Unit = {},
    val onCustomToggle: () -> Unit = {},
    val onCustomText: (String) -> Unit = {},
    val onCustomStart: () -> Unit = {},
    val onOpenPast: (RolePlayConversationDto) -> Unit = {},
)

@Composable
fun RolePlayPickScreen(ui: RolePlayPickUi, actions: RolePlayPickActions) {
    EsScreen(RolePlayZh.TITLE, onBack = actions.onBack) {
        item { Text(RolePlayZh.INTRO, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
        if (ui.offline) item { InlineNotice(RolePlayZh.OFFLINE, kind = NoticeKind.Offline) }
        item { SectionHeader(RolePlayZh.LEVEL) }
        item { LevelPicker(ui.level, actions.onLevel) }
        item { SectionHeader(RolePlayZh.SCENES) }
        item {
            LabCard {
                RolePlayZh.SCENARIOS.forEachIndexed { i, s ->
                    if (i > 0) RowDivider()
                    NavRow(s.emoji, s.title, desc = s.desc, enabled = !ui.offline, modifier = Modifier.testTag("roleplay-scene-${s.id}"), onClick = { actions.onScenario(s.id) })
                }
                RowDivider()
                NavRow("✏️", RolePlayZh.CUSTOM, desc = RolePlayZh.CUSTOM_DESC, enabled = !ui.offline, onClick = actions.onCustomToggle)
                if (ui.customOpen) {
                    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = ui.customText,
                            onValueChange = { actions.onCustomText(it.take(RolePlayZh.CUSTOM_MAX)) },
                            placeholder = { Text(RolePlayZh.CUSTOM_HINT) },
                            textStyle = MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp),
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth().testTag("roleplay-custom"),
                        )
                        PrimaryPill(RolePlayZh.CUSTOM_START, Modifier.fillMaxWidth(), enabled = ui.customText.isNotBlank() && !ui.offline, onClick = actions.onCustomStart)
                    }
                }
            }
        }
        val past = ui.past
        if (ui.pastLoading && past == null) item { Text(RolePlayZh.PAST_LOADING, color = Lab.colors.muted, modifier = Modifier.padding(4.dp)) }
        if (!past.isNullOrEmpty()) {
            item { SectionHeader(RolePlayZh.PAST) }
            item {
                LabCard {
                    past.take(20).forEachIndexed { i, c ->
                        if (i > 0) RowDivider()
                        val emoji = RolePlayZh.scenario(c.scenario_id)?.emoji ?: "✏️"
                        NavRow(emoji, RolePlayZh.titleFor(c.scenario_id, c.title), desc = "${c.level} · ${RolePlayZh.pastLine(c.turns, c.ended)}", onClick = { actions.onOpenPast(c) })
                    }
                }
            }
        }
    }
}

@Composable
private fun LevelPicker(level: String, onLevel: (String) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        for (l in RolePlayZh.LEVELS) {
            val on = l == level
            val shape = RoundedCornerShape(16.dp)
            Column(
                Modifier.weight(1f).heightIn(min = 64.dp).clip(shape)
                    .background(if (on) Lab.colors.accentSoft else Lab.colors.card)
                    .border(if (on) 2.dp else 1.dp, if (on) Lab.colors.accent else Lab.colors.cardBorder, shape)
                    .clickable { onLevel(l) }.padding(horizontal = 14.dp, vertical = 10.dp)
                    .semantics { contentDescription = "难度 $l" },
                verticalArrangement = Arrangement.Center,
            ) {
                Text(l, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Lab.colors.ink)
                Text(if (l == "A2") RolePlayZh.LEVEL_A2_DESC else RolePlayZh.LEVEL_B1_DESC, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
        }
    }
}

// ------------------------------------------------------------------ 对话

data class RolePlayChatActions(
    val onBack: () -> Unit = {},
    val onEnd: () -> Unit = {},
    val onReplay: (String) -> Unit = {},
    val onRetry: () -> Unit = {},
    /** Finger down on the talk button. */
    val onPressStart: () -> Unit = {},
    /** Finger up ([released] false = the press was cancelled, e.g. dragged away). */
    val onPressEnd: (released: Boolean) -> Unit = {},
    val onShowFeedback: () -> Unit = {},
    /** REVIEW: 重说 / 发送. */
    val onRedo: () -> Unit = {},
    /** FAILED: 重说 — the failed line is dropped. */
    val onDiscardFailed: () -> Unit = {},
    val onSendNow: () -> Unit = {},
)

@Composable
fun RolePlayChatScreen(ui: RolePlayChatUi, micLevel: Float, actions: RolePlayChatActions) {
    Box(Modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 720.dp).fillMaxSize()) {
            EsTitle(ui.title, onBack = actions.onBack) {
                if (ui.phase != TalkPhase.ENDED) {
                    TextButton(onClick = actions.onEnd, enabled = ui.canEnd, modifier = Modifier.heightIn(min = 48.dp).testTag("roleplay-end")) {
                        Text(RolePlayZh.END, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = if (ui.canEnd) Lab.colors.accent else Lab.colors.muted)
                    }
                }
            }
            val list = rememberLazyListState()
            LaunchedEffect(ui.lines.size, ui.phase) { if (ui.lines.isNotEmpty()) list.animateScrollToItem(ui.lines.size) }
            LazyColumn(
                Modifier.fillMaxWidth().weight(1f),
                state = list,
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                itemsIndexed(ui.lines, key = { _, l -> l.id }) { _, line -> Bubble(line, playing = ui.playingId == line.id, onReplay = { actions.onReplay(line.id) }) }
                item {
                    when (ui.phase) {
                        TalkPhase.STARTING -> if (ui.notice == null) Status(RolePlayZh.STARTING)
                        TalkPhase.THINKING -> Status(RolePlayZh.THINKING)
                        TalkPhase.ENDING -> Status(RolePlayZh.ENDING)
                        else -> Unit
                    }
                }
            }
            ui.notice?.let { n ->
                InlineNotice(
                    n.text,
                    Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                    kind = when (n.kind) { RolePlayNoticeKind.INFO -> NoticeKind.Info; RolePlayNoticeKind.OFFLINE -> NoticeKind.Offline; RolePlayNoticeKind.WARNING -> NoticeKind.Warning },
                    actionLabel = if (n.retry) RolePlayZh.RETRY else null,
                    onAction = if (n.retry) actions.onRetry else null,
                    secondLabel = if (n.discard) RolePlayZh.REDO else null,
                    onSecond = if (n.discard) actions.onDiscardFailed else null,
                )
            }
            if (ui.phase == TalkPhase.ENDED) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(RolePlayZh.ENDED_NOTE, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                    PrimaryPill(RolePlayZh.SUMMARY_TITLE, Modifier.fillMaxWidth(), onClick = actions.onShowFeedback)
                }
            } else {
                TalkPanel(ui, micLevel, actions)
            }
        }
    }
}

@Composable
private fun Status(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp), textAlign = TextAlign.Center)
}

@Composable
private fun Bubble(line: RolePlayLine, playing: Boolean, onReplay: () -> Unit) {
    val shape = RoundedCornerShape(18.dp)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (line.mine) Arrangement.End else Arrangement.Start) {
        Column(
            Modifier.widthIn(max = 320.dp).clip(shape)
                .background(if (line.mine) Lab.colors.accentSoft else Lab.colors.card)
                .border(1.dp, if (line.mine) Lab.colors.accentOutline else Lab.colors.cardBorder, shape)
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            if (line.mine) Text(RolePlayZh.YOU, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
            Text(heardText(line.text, line.unsure), fontSize = 18.sp, lineHeight = 26.sp, color = Lab.colors.ink)
            if (line.mine && line.unsure.isNotEmpty()) Text(RolePlayZh.UNSURE_NOTE, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
            if (!line.mine && line.hasAudio) {
                Text(
                    if (playing) "🔊" else RolePlayZh.REPLAY,
                    color = Lab.colors.accent, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(top = 4.dp).heightIn(min = 40.dp).clip(RoundedCornerShape(10.dp)).clickable(onClick = onReplay).padding(vertical = 8.dp),
                )
            }
        }
    }
}

/** [text] with the spans recognition was unsure of underlined (muted): "this may not be what you said". */
@Composable
fun heardText(text: String, unsure: List<String>): AnnotatedString {
    if (unsure.isEmpty()) return AnnotatedString(text)
    val muted = Lab.colors.muted
    return buildAnnotatedString {
        append(text)
        for (u in unsure) {
            val at = text.indexOf(u)
            if (at >= 0) addStyle(SpanStyle(textDecoration = TextDecoration.Underline, color = muted), at, at + u.length)
        }
    }
}

/** What was heard, before it is sent: 重说 / 发送 (it goes by itself in a moment). */
@Composable
private fun ReviewCard(p: PendingTurn, actions: RolePlayChatActions) {
    val shape = RoundedCornerShape(16.dp)
    Column(
        Modifier.fillMaxWidth().clip(shape).background(Lab.colors.accentSoft).border(1.dp, Lab.colors.accentOutline, shape).padding(horizontal = 14.dp, vertical = 10.dp).testTag("roleplay-review"),
    ) {
        Text(RolePlayZh.HEARD, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
        Text(heardText(p.text, p.unsure), fontSize = 18.sp, lineHeight = 26.sp, color = Lab.colors.ink)
        if (p.unsure.isNotEmpty()) Text(RolePlayZh.UNSURE_NOTE, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
            Text(RolePlayZh.AUTO_SEND, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.weight(1f))
            TextButton(onClick = actions.onRedo, modifier = Modifier.heightIn(min = 48.dp).testTag("roleplay-redo")) { Text(RolePlayZh.REDO, color = Lab.colors.ink, fontSize = 16.sp) }
            TextButton(onClick = actions.onSendNow, modifier = Modifier.heightIn(min = 48.dp)) { Text(RolePlayZh.SEND_NOW, color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, fontSize = 16.sp) }
        }
    }
}

/** Her words while she speaks, then the big push-to-talk button. */
@Composable
private fun TalkPanel(ui: RolePlayChatUi, micLevel: Float, actions: RolePlayChatActions) {
    val recording = ui.phase == TalkPhase.RECORDING
    val enabled = ui.canTalk
    val label = when (ui.phase) {
        TalkPhase.RECORDING -> RolePlayZh.RELEASE_TO_SEND
        TalkPhase.TRANSCRIBING -> RolePlayZh.TRANSCRIBING
        TalkPhase.THINKING -> RolePlayZh.THINKING
        TalkPhase.STARTING -> RolePlayZh.STARTING
        TalkPhase.ENDING -> RolePlayZh.ENDING
        TalkPhase.REVIEW -> RolePlayZh.HOLD_TO_REDO
        TalkPhase.FAILED -> RolePlayZh.FAILED_WAIT
        else -> RolePlayZh.HOLD_TO_TALK
    }
    val start = rememberUpdatedState(actions.onPressStart)
    val end = rememberUpdatedState(actions.onPressEnd)
    val canPress = rememberUpdatedState(enabled)
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        ui.review?.let { if (ui.phase == TalkPhase.REVIEW) ReviewCard(it, actions) }
        Text(
            if (recording) ui.partial.ifBlank { "…" } else "",
            fontSize = 17.sp, color = Lab.colors.ink, textAlign = TextAlign.Center, maxLines = 3,
            modifier = Modifier.fillMaxWidth().heightIn(min = 28.dp).padding(bottom = 8.dp),
        )
        val ring = if (recording) 1f + micLevel.coerceIn(0f, 1f) * 0.12f else 1f
        Box(
            Modifier.size(132.dp).scale(ring).clip(CircleShape)
                .background(if (recording) Palette.Again else if (enabled) Lab.colors.accent else Lab.colors.faint)
                .testTag("roleplay-talk")
                .semantics { contentDescription = label }
                .pointerInput(Unit) {
                    detectTapGestures(onPress = {
                        if (!canPress.value) return@detectTapGestures
                        start.value()
                        val released = tryAwaitRelease()
                        end.value(released)
                    })
                },
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (recording) "🎙️" else "🎤", fontSize = 34.sp)
                Spacer(Modifier.height(4.dp))
                Text(label, color = if (enabled || recording) Lab.colors.onAccent else Lab.colors.muted, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, textAlign = TextAlign.Center)
            }
        }
    }
}

// ------------------------------------------------------------------ 反馈

data class RolePlaySummaryActions(
    val onBack: () -> Unit = {},
    val onAdd: (Int) -> Unit = {},
    val onToggleLines: () -> Unit = {},
)

@Composable
fun RolePlaySummaryScreen(ui: RolePlaySummaryUi, actions: RolePlaySummaryActions) {
    EsScreen(RolePlayZh.SUMMARY_TITLE, onBack = actions.onBack) {
        item { Text(ui.title, style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
        if (ui.overall.isNotBlank()) {
            item {
                LabCard { Text("💬 ${ui.overall}", fontSize = 17.sp, lineHeight = 25.sp, color = Lab.colors.ink, modifier = Modifier.padding(16.dp)) }
            }
        }
        if (ui.items.isEmpty()) item { InlineNotice(RolePlayZh.NO_CORRECTIONS, kind = NoticeKind.Success) }
        ui.items.forEachIndexed { i, ci -> item(key = "c$i") { CorrectionCard(ci, onAdd = { actions.onAdd(i) }) } }
        if (ui.lines.isNotEmpty()) {
            item { SecondaryPill(RolePlayZh.SHOW_CONVERSATION, Modifier.fillMaxWidth(), onClick = actions.onToggleLines) }
            if (ui.showLines) {
                ui.lines.forEach { l -> item(key = "l-${l.id}") { Bubble(l, playing = false, onReplay = {}) } }
            }
        }
        item { PrimaryPill(RolePlayZh.BACK_TO_SCENES, Modifier.fillMaxWidth().padding(top = 8.dp), onClick = actions.onBack) }
    }
}

@Composable
private fun CorrectionCard(item: CorrectionUi, onAdd: () -> Unit) {
    val c = item.correction
    LabCard {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (c.said.isNotBlank()) {
                Text(RolePlayZh.YOU_SAID, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                // Not struck through: it may be what recognition heard, not what she said.
                Text(c.said, fontSize = 16.sp, color = Lab.colors.muted)
                Text(RolePlayZh.BETTER, style = MaterialTheme.typography.labelMedium, color = Palette.Good, modifier = Modifier.padding(top = 4.dp))
            } else {
                Text(RolePlayZh.USEFUL, style = MaterialTheme.typography.labelMedium, color = Palette.Easy)
            }
            Text(c.better, fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            if (c.meaning.isNotBlank()) Text(c.meaning, fontSize = 16.sp, color = Lab.colors.ink)
            if (c.why.isNotBlank()) Text(c.why, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
            val (label, enabled) = when (item.add) {
                AddState.IDLE -> RolePlayZh.ADD_CARD to true
                AddState.ADDING -> RolePlayZh.ADDING to false
                AddState.ADDED -> RolePlayZh.ADDED to false
                AddState.FAILED -> RolePlayZh.ADD_FAILED to true
            }
            if (item.add == AddState.ADDED) {
                Text(label, color = Palette.Good, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.padding(top = 6.dp).heightIn(min = 48.dp).padding(vertical = 12.dp))
            } else {
                SecondaryPill(label, Modifier.padding(top = 6.dp), enabled = enabled, danger = item.add == AddState.FAILED, onClick = onAdd)
            }
        }
    }
}

/** While a past conversation loads. */
@Composable
fun RolePlayLoading() {
    Box(Modifier.fillMaxSize().background(Lab.colors.background), contentAlignment = Alignment.Center) { LoadingState(text = RolePlayZh.PAST_LOADING) }
}
