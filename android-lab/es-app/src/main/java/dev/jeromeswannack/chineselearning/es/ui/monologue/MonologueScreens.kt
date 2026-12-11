package dev.jeromeswannack.chineselearning.es.ui.monologue

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.EsScreen
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsZh
import dev.jeromeswannack.chineselearning.es.ui.roleplay.heardText
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

// ------------------------------------------------------------------ 今天的话题 + 以前的独白

enum class RecPhase { IDLE, RECORDING, TRANSCRIBING, ANALYZING }

data class MonologueHomeUi(
    val topic: MonologueTopic,
    val phase: RecPhase = RecPhase.IDLE,
    val elapsedMs: Long = 0,
    val notice: String? = null,
    val noticeKind: NoticeKind = NoticeKind.Info,
    /** null = not loaded yet (offline or loading). */
    val history: List<HistoryItem>? = null,
    val historyLoading: Boolean = false,
    val offline: Boolean = false,
    /** The recording being played (an id), if any. */
    val playing: String? = null,
)

data class MonologueHomeActions(
    val onBack: () -> Unit = {},
    val onNewTopic: () -> Unit = {},
    val onRecord: () -> Unit = {},
    val onStop: () -> Unit = {},
    val onOpen: (HistoryItem) -> Unit = {},
    val onPlay: (String) -> Unit = {},
)

@Composable
fun MonologueHomeScreen(ui: MonologueHomeUi, levelOf: () -> Float = { 0f }, liveOf: () -> String = { "" }, actions: MonologueHomeActions) {
    EsScreen(MonologueZh.TITLE, onBack = actions.onBack) {
        item { TopicCard(ui, levelOf, liveOf, actions) }
        ui.notice?.let { n -> item { InlineNotice(n, kind = ui.noticeKind) } }
        val history = ui.history
        if (history != null && history.any { it.status == "ready" }) item { ProgressCard(history, ui.playing, actions.onPlay) }
        item { SectionHeader(MonologueZh.HISTORY) }
        when {
            history == null && ui.historyLoading -> item { LoadingState(text = MonologueZh.HISTORY_LOADING) }
            history == null -> item { Text(MonologueZh.HISTORY_OFFLINE, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
            history.isEmpty() -> item { Text(MonologueZh.HISTORY_EMPTY, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
            else -> item {
                LabCard {
                    history.forEachIndexed { i, h ->
                        if (i > 0) RowDivider()
                        HistoryRow(h, onClick = { actions.onOpen(h) })
                    }
                }
            }
        }
    }
}

@Composable
private fun TopicCard(ui: MonologueHomeUi, levelOf: () -> Float, liveOf: () -> String, actions: MonologueHomeActions) {
    val t = ui.topic
    val busy = ui.phase != RecPhase.IDLE
    LabCard {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(MonologueZh.TODAY, style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted, modifier = Modifier.weight(1f))
                StatusPill(t.level, Palette.Secondary)
            }
            Text("${t.emoji} ${t.zh}", fontSize = 22.sp, lineHeight = 30.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            Text(t.es, fontSize = 18.sp, lineHeight = 25.sp, color = Lab.colors.ink)
            if (!busy) {
                Text(MonologueZh.INTRO, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
                TextButton(onClick = actions.onNewTopic, modifier = Modifier.heightIn(min = 48.dp).testTag("monologue-new-topic")) {
                    Text("🔄 ${MonologueZh.NEW_TOPIC}", color = Lab.colors.accent, fontSize = 16.sp)
                }
            }
            RecordPanel(ui, levelOf, liveOf, actions)
        }
    }
}

@Composable
private fun RecordPanel(ui: MonologueHomeUi, levelOf: () -> Float, liveOf: () -> String, actions: MonologueHomeActions) {
    when (ui.phase) {
        RecPhase.IDLE -> PrimaryPill(MonologueZh.RECORD, Modifier.fillMaxWidth().height(56.dp).testTag("monologue-record"), onClick = actions.onRecord)
        RecPhase.RECORDING -> Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val ring = 1f + levelOf().coerceIn(0f, 1f) * 0.35f
                Box(Modifier.size(14.dp).scale(ring).clip(CircleShape).background(Palette.Again))
                Text(MonologueZh.elapsed(ui.elapsedMs), fontSize = 34.sp, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
            }
            Text(MonologueZh.remaining(MonologueZh.MAX_MS - ui.elapsedMs), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
            Text(
                liveOf().takeLast(160).ifBlank { "…" }, fontSize = 16.sp, color = Lab.colors.ink, textAlign = TextAlign.Center, maxLines = 4,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            )
            PrimaryPill(MonologueZh.STOP, Modifier.fillMaxWidth().height(56.dp).testTag("monologue-stop"), color = Palette.Again, onClick = actions.onStop)
        }
        RecPhase.TRANSCRIBING -> LoadingState(text = MonologueZh.TRANSCRIBING)
        RecPhase.ANALYZING -> LoadingState(text = MonologueZh.ANALYZING)
    }
}

/** 语速变化 (words per minute of each monologue) + 听听进步 (a week ago vs her latest). */
@Composable
private fun ProgressCard(history: List<HistoryItem>, playing: String?, onPlay: (String) -> Unit) {
    val trend = MonologueRules.trend(history)
    val pair = MonologueRules.weekPair(history)
    LabCard {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(MonologueZh.TREND, style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            if (trend.isNotEmpty()) Bars(trend, Modifier.fillMaxWidth().height(72.dp))
            Text(MonologueZh.TREND_NOTE, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
            if (pair != null) {
                val (past, now) = pair
                Text(MonologueZh.COMPARE, style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink, modifier = Modifier.padding(top = 6.dp))
                MonologueZh.compareLine(past.fluency?.wpm, now.fluency?.wpm)?.let { Text(it, fontSize = 15.sp, color = Lab.colors.ink) }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryPill(if (playing == past.id) MonologueZh.STOP_PLAY else "${MonologueZh.COMPARE_PAST} · ${MonologueRules.whenLabel(past.recordedAt).substringBefore(' ')}", onClick = { onPlay(past.id) })
                    SecondaryPill(if (playing == now.id) MonologueZh.STOP_PLAY else MonologueZh.COMPARE_NOW, onClick = { onPlay(now.id) })
                }
            }
        }
    }
}

/** Bars of [values] (oldest first), the newest in the accent colour. */
@Composable
fun Bars(values: List<Int>, modifier: Modifier = Modifier, highlightLast: Boolean = true) {
    val max = (values.maxOrNull() ?: 0).coerceAtLeast(1)
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Bottom) {
        values.forEachIndexed { i, v ->
            val last = highlightLast && i == values.lastIndex
            Box(
                Modifier.weight(1f).fillMaxHeight(fraction = (0.06f + 0.94f * v / max).coerceIn(0.06f, 1f))
                    .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp))
                    .background(if (last) Lab.colors.accent else Lab.colors.accent.copy(alpha = 0.35f)),
            )
        }
    }
}

@Composable
private fun HistoryRow(h: HistoryItem, onClick: () -> Unit) {
    val topic = MonologueZh.topic(h.topicId)
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 10.dp).testTag("monologue-row-${h.id}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(topic?.emoji ?: "🎙️", fontSize = 24.sp, modifier = Modifier.width(44.dp))
        Column(Modifier.weight(1f)) {
            Text(topic?.zh ?: h.topicId, fontSize = 16.sp, color = Lab.colors.ink, maxLines = 1)
            val f = h.fluency
            val line = when (h.status) {
                "ready" -> listOfNotNull(
                    MonologueRules.whenLabel(h.recordedAt),
                    f?.wpm?.let { "$it ${MonologueZh.WPM}" },
                    f?.pauses?.let { "$it ${MonologueZh.PAUSES}" },
                ).joinToString(" · ")
                "local" -> "${MonologueRules.whenLabel(h.recordedAt)} · ${MonologueZh.WAITING_UPLOAD}"
                "refused" -> "${MonologueRules.whenLabel(h.recordedAt)} · ${h.error ?: MonologueZh.FAILED_SHORT}"
                else -> "${MonologueRules.whenLabel(h.recordedAt)} · ${MonologueZh.FAILED_SHORT}"
            }
            Text(line, style = MaterialTheme.typography.bodySmall, color = if (h.status == "ready") Lab.colors.muted else Palette.Again)
        }
        Text("›", fontSize = 22.sp, color = Lab.colors.muted)
    }
}

// ------------------------------------------------------------------ 独白反馈

enum class CardAdd { IDLE, ADDING, ADDED, FAILED }

data class CorrectionItemUi(val correction: MonologueCorrectionDto, val add: CardAdd = CardAdd.IDLE)

data class MonologueResultUi(
    val id: String,
    val topic: MonologueTopic?,
    val whenLabel: String = "",
    val status: String = "ready",
    val fluency: FluencyDto? = null,
    val transcript: String = "",
    val unsure: List<String> = emptyList(),
    val overall: String = "",
    val items: List<CorrectionItemUi> = emptyList(),
    val playing: Boolean = false,
    val canPlay: Boolean = true,
    /** Not analysed yet / failed: why, and whether 再试一次 is offered. */
    val notice: String? = null,
    val retrying: Boolean = false,
    val canRetry: Boolean = false,
)

data class MonologueResultActions(
    val onBack: () -> Unit = {},
    val onPlay: () -> Unit = {},
    val onAdd: (Int) -> Unit = {},
    val onRetry: () -> Unit = {},
    val onDelete: () -> Unit = {},
)

@Composable
fun MonologueResultScreen(ui: MonologueResultUi, actions: MonologueResultActions) {
    EsScreen(MonologueZh.RESULT_TITLE, onBack = actions.onBack) {
        item {
            Column(Modifier.padding(horizontal = 4.dp)) {
                Text("${ui.topic?.emoji ?: "🎙️"} ${ui.topic?.zh.orEmpty()}", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
                if (ui.whenLabel.isNotBlank()) Text(ui.whenLabel, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
        }
        ui.notice?.let { n ->
            item {
                InlineNotice(n, kind = NoticeKind.Warning, actionLabel = if (ui.canRetry && !ui.retrying) MonologueZh.RETRY else null, onAction = actions.onRetry)
            }
            if (ui.retrying) item { LoadingState(text = MonologueZh.ANALYZING) }
        }
        ui.fluency?.let { f -> item { FluencyCard(f) } }
        if (ui.canPlay) {
            item { SecondaryPill(if (ui.playing) MonologueZh.STOP_PLAY else MonologueZh.PLAY_MINE, Modifier.fillMaxWidth().testTag("monologue-play"), onClick = actions.onPlay) }
        }
        if (ui.overall.isNotBlank()) {
            item { LabCard { Text("💬 ${ui.overall}", fontSize = 17.sp, lineHeight = 25.sp, color = Lab.colors.ink, modifier = Modifier.padding(16.dp)) } }
        }
        if (ui.status == "ready" && ui.items.isEmpty()) item { InlineNotice(MonologueZh.NO_CORRECTIONS, kind = NoticeKind.Success) }
        ui.items.forEachIndexed { i, ci -> item(key = "c$i") { MonologueCorrectionCard(ci, onAdd = { actions.onAdd(i) }) } }
        if (ui.transcript.isNotBlank()) {
            item {
                LabCard {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(MonologueZh.HEARD, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                        Text(heardText(ui.transcript, ui.unsure), fontSize = 16.sp, lineHeight = 24.sp, color = Lab.colors.ink)
                        Text(MonologueZh.HEARD_NOTE, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
                    }
                }
            }
        }
        item {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryPill(MonologueZh.DONE, Modifier.fillMaxWidth().padding(top = 8.dp), onClick = actions.onBack)
                TextButton(onClick = actions.onDelete, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text(MonologueZh.DELETE, color = Lab.colors.muted, fontSize = 15.sp) }
            }
        }
    }
}

@Composable
private fun FluencyCard(f: FluencyDto) {
    LabCard {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(MonologueZh.FLUENCY, style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Stat(f.wpm?.toString() ?: "–", MonologueZh.WPM, big = true)
                Stat(f.pauses?.toString() ?: "–", MonologueZh.PAUSES)
                Stat(f.fillers.toString(), MonologueZh.FILLERS)
            }
            val longest = f.longest_pause_ms?.takeIf { it > 0 }?.let { "${MonologueZh.LONGEST_PAUSE} ${MonologueZh.seconds(it)}" }
            Text(listOfNotNull("${f.words} ${MonologueZh.WORDS}", MonologueZh.elapsed(f.duration_ms), longest).joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink)
            Text(MonologueZh.FLUENCY_NOTE, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
        }
    }
}

@Composable
private fun Stat(value: String, label: String, big: Boolean = false) {
    Column(horizontalAlignment = Alignment.Start) {
        Text(value, fontSize = if (big) 40.sp else 28.sp, fontWeight = FontWeight.Bold, color = if (big) Lab.colors.accent else Lab.colors.ink)
        Text(label, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
    }
}

@Composable
private fun MonologueCorrectionCard(item: CorrectionItemUi, onAdd: () -> Unit) {
    val c = item.correction
    LabCard {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            ErrorsZh.type(c.tag)?.takeIf { c.said.isNotBlank() }?.let { StatusPill("${it.emoji} ${it.title}", Palette.Secondary) }
            if (c.said.isNotBlank()) {
                Text(MonologueZh.YOU_SAID, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                // Not struck through: it may be what recognition heard, not what she said.
                Text(c.said, fontSize = 16.sp, color = Lab.colors.muted)
                Text(MonologueZh.BETTER, style = MaterialTheme.typography.labelMedium, color = Palette.Good, modifier = Modifier.padding(top = 4.dp))
            } else {
                Text(MonologueZh.USEFUL, style = MaterialTheme.typography.labelMedium, color = Palette.Easy)
            }
            Text(c.better, fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            if (c.meaning.isNotBlank()) Text(c.meaning, fontSize = 16.sp, color = Lab.colors.ink)
            if (c.why.isNotBlank()) Text(c.why, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
            when (item.add) {
                CardAdd.ADDED -> Text(MonologueZh.ADDED, color = Palette.Good, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.padding(top = 6.dp).heightIn(min = 48.dp).padding(vertical = 12.dp))
                CardAdd.ADDING -> SecondaryPill(MonologueZh.ADDING, Modifier.padding(top = 6.dp), enabled = false, onClick = {})
                CardAdd.FAILED -> SecondaryPill(MonologueZh.ADD_FAILED, Modifier.padding(top = 6.dp), danger = true, onClick = onAdd)
                CardAdd.IDLE -> SecondaryPill(MonologueZh.ADD_CARD, Modifier.padding(top = 6.dp).semantics { contentDescription = MonologueZh.ADD_CARD }, onClick = onAdd)
            }
        }
    }
}
