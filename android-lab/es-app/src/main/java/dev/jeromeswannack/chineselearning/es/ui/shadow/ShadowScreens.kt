package dev.jeromeswannack.chineselearning.es.ui.shadow

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.EsScreen
import dev.jeromeswannack.chineselearning.es.ui.HeardProblem
import dev.jeromeswannack.chineselearning.es.ui.HeardUi
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.es.ui.modelLine
import dev.jeromeswannack.chineselearning.es.ui.offOnlyWhereUnclear
import dev.jeromeswannack.chineselearning.es.ui.saidLine
import dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTile
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 跟读 (docs/SPANISH_APP.md "跟读 shadowing"): one sentence of her cards at a time — ▶ 听一遍再跟读 plays its clip
 * (0.75× / 1×) and then opens the microphone; she says it after the voice, ⏹ 说完了; then 对比一下: what we heard
 * lined up with the sentence (the Spanish answer check), ▶ 原声 / ▶ 我的 / ▶ 连着听 (the original, then her take),
 * 🎤 再跟读一次, and her own rating: 还要练 / 跟上了. Stateless: ShadowRoute holds the state.
 */

enum class ShadowPhase { LOADING, EMPTY, READY, PLAYING, RECORDING, TRANSCRIBING, COMPARE, DONE }

data class ShadowSentenceUi(val text: String, val zh: String?)

data class ShadowUi(
    val phase: ShadowPhase = ShadowPhase.LOADING,
    val index: Int = 0,
    val total: Int = 0,
    val sentence: ShadowSentenceUi? = null,
    val speed: Float = 1f,
    val showText: Boolean = true,
    /** The model clip plays as the first half of ▶ 听一遍再跟读 (the microphone opens after it). */
    val thenRecord: Boolean = false,
    /** The meter / her live words (read only where shown: they change ~10× a second). */
    val levelOf: () -> Float = { 0f },
    val liveOf: () -> String = { "" },
    val heard: HeardUi? = null,
    val hasTake: Boolean = false,
    /** What plays now: "model" / "mine" / "both"; null = nothing. */
    val playing: String? = null,
    val notice: String? = null,
    val noticeSettings: Boolean = false,
    /** Done: sentences rated, of them 还要练. */
    val practised: Int = 0,
    val again: Int = 0,
)

data class ShadowActions(
    val onBack: () -> Unit = {},
    val onSpeed: (Float) -> Unit = {},
    val onToggleText: () -> Unit = {},
    val onListenThenSay: () -> Unit = {},
    val onListen: () -> Unit = {},
    val onSay: () -> Unit = {},
    val onStop: () -> Unit = {},
    val onStopPlaying: () -> Unit = {},
    val onPlayMine: () -> Unit = {},
    val onPlayBoth: () -> Unit = {},
    val onRetryTranscribe: () -> Unit = {},
    val onRate: (again: Boolean) -> Unit = {},
    val onMore: () -> Unit = {},
    val onOpenSettings: () -> Unit = {},
)

@Composable
fun ShadowScreen(ui: ShadowUi, actions: ShadowActions) {
    EsScreen(ShadowZh.TITLE, onBack = actions.onBack) {
        when (ui.phase) {
            ShadowPhase.LOADING -> item { LoadingState() }
            ShadowPhase.EMPTY -> item { LabCard { EmptyState("🎧", ShadowZh.EMPTY_TITLE, body = ShadowZh.EMPTY_BODY) } }
            ShadowPhase.DONE -> item { DoneCard(ui, actions) }
            else -> {
                item { TopBar(ui, actions) }
                item { SentenceCard(ui, actions) }
                ui.notice?.let { n ->
                    item {
                        InlineNotice(n, kind = NoticeKind.Warning, actionLabel = if (ui.noticeSettings) Zh.MIC_SETTINGS else null, onAction = if (ui.noticeSettings) actions.onOpenSettings else null)
                    }
                }
                if (ui.phase == ShadowPhase.COMPARE) {
                    item { CompareCard(ui, actions) }
                    item { RateRow(actions) }
                }
            }
        }
    }
}

@Composable
private fun TopBar(ui: ShadowUi, actions: ShadowActions) {
    val busy = ui.phase == ShadowPhase.RECORDING || ui.phase == ShadowPhase.TRANSCRIBING
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(ShadowZh.progress(ui.index, ui.total), style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted, modifier = Modifier.weight(1f))
        for (s in dev.jeromeswannack.chineselearning.lab.core.es.EsShadow.SPEEDS) {
            Chip(ShadowZh.speedLabel(s), on = ui.speed == s, enabled = !busy, tag = "shadow-speed-${ShadowZh.speedLabel(s)}") { actions.onSpeed(s) }
        }
        Chip(if (ui.showText) ShadowZh.TEXT_HIDE else ShadowZh.TEXT_SHOW, on = false, enabled = true, tag = "shadow-text", onClick = actions.onToggleText)
    }
}

@Composable
private fun Chip(label: String, on: Boolean, enabled: Boolean, tag: String, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Box(
        Modifier.heightIn(min = 44.dp).clip(shape)
            .background(if (on) Lab.colors.accent else Lab.colors.faint)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 12.dp)
            .testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (on) Lab.colors.onAccent else Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun SentenceCard(ui: ShadowUi, actions: ShadowActions) {
    val s = ui.sentence ?: return
    // The text shows while comparing whatever the setting (she has said it by then).
    val textShown = ui.showText || ui.phase == ShadowPhase.COMPARE
    LabCard(Modifier.testTag("shadow-card")) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            if (textShown) {
                Text(
                    if (ui.phase == ShadowPhase.COMPARE) modelLine(s.text, ui.heard?.check, Lab.colors) else androidx.compose.ui.text.AnnotatedString(s.text),
                    fontSize = if (s.text.length <= 40) 26.sp else 21.sp, lineHeight = 34.sp, color = Lab.colors.ink,
                    textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().testTag("shadow-text-es"),
                )
                s.zh?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center) }
            } else {
                Text("🎧", fontSize = 40.sp)
                Text(ShadowZh.TEXT_HIDDEN, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center)
            }
            when (ui.phase) {
                ShadowPhase.READY -> {
                    PrimaryPill(ShadowZh.LISTEN_THEN_SAY, Modifier.fillMaxWidth().height(60.dp).testTag("shadow-listen-say"), onClick = actions.onListenThenSay)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SecondaryPill(ShadowZh.LISTEN_ONLY, Modifier.weight(1f).testTag("shadow-listen"), horizontalPadding = 8.dp, onClick = actions.onListen)
                        SecondaryPill(ShadowZh.SAY_NOW, Modifier.weight(1f).testTag("shadow-say"), horizontalPadding = 8.dp, onClick = actions.onSay)
                    }
                }
                ShadowPhase.PLAYING -> {
                    Text(ShadowZh.LISTENING, style = MaterialTheme.typography.titleMedium, color = Lab.colors.accent)
                    SecondaryPill(ShadowZh.STOP_PLAYING, Modifier.fillMaxWidth(), onClick = actions.onStopPlaying)
                }
                ShadowPhase.RECORDING -> {
                    Text(ShadowZh.YOUR_TURN, style = MaterialTheme.typography.titleMedium, color = Palette.Again, fontWeight = FontWeight.SemiBold)
                    LevelMeter(ui.levelOf)
                    LiveWords(ui.liveOf)
                    PrimaryPill(ShadowZh.STOP, Modifier.fillMaxWidth().height(60.dp).testTag("shadow-stop"), color = Palette.Again, onClick = actions.onStop)
                }
                ShadowPhase.TRANSCRIBING -> PrimaryPill(ShadowZh.TRANSCRIBING, Modifier.fillMaxWidth().height(60.dp), enabled = false, onClick = {})
                else -> Unit
            }
        }
    }
}

@Composable
private fun LevelMeter(level: () -> Float) {
    val shown by animateFloatAsState(level().coerceIn(0f, 1f), label = "level")
    Box(Modifier.fillMaxWidth(0.6f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(Lab.colors.faint)) {
        Box(Modifier.fillMaxWidth((0.06f + shown * 0.94f).coerceAtMost(1f)).height(8.dp).clip(RoundedCornerShape(4.dp)).background(Palette.Again))
    }
}

@Composable
private fun LiveWords(live: () -> String) {
    val words = live()
    Text(
        words.ifBlank { Zh.SPEAK_LISTENING }, fontSize = 19.sp, fontStyle = FontStyle.Italic,
        color = if (words.isBlank()) Lab.colors.muted else Lab.colors.ink, textAlign = TextAlign.Center,
    )
}

/** 对比一下: what we heard against the sentence, and the three players. */
@Composable
private fun CompareCard(ui: ShadowUi, actions: ShadowActions) {
    LabCard(Modifier.testTag("shadow-compare")) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(ShadowZh.COMPARE, style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
            ui.heard?.let { Heard(it, actions) }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PlayButton(ShadowZh.PLAY_MODEL, ui.playing == "model", Modifier.weight(1f).testTag("shadow-play-model"), actions.onListen, actions.onStopPlaying)
                if (ui.hasTake) PlayButton(ShadowZh.PLAY_MINE, ui.playing == "mine", Modifier.weight(1f).testTag("shadow-play-mine"), actions.onPlayMine, actions.onStopPlaying)
            }
            if (ui.hasTake) {
                PlayButton(ShadowZh.PLAY_BOTH, ui.playing == "both", Modifier.fillMaxWidth().testTag("shadow-play-both"), actions.onPlayBoth, actions.onStopPlaying)
                Text(ShadowZh.PLAY_BOTH_DESC, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.align(Alignment.CenterHorizontally))
            }
            SecondaryPill(ShadowZh.AGAIN, Modifier.fillMaxWidth().testTag("shadow-again"), onClick = actions.onListenThenSay)
        }
    }
}

@Composable
private fun PlayButton(label: String, playing: Boolean, modifier: Modifier, onPlay: () -> Unit, onStop: () -> Unit) {
    if (playing) PrimaryPill(ShadowZh.STOP_PLAYING, modifier, onClick = onStop)
    else SecondaryPill(label, modifier, horizontalPadding = 8.dp, onClick = onPlay)
}

@Composable
private fun Heard(heard: HeardUi, actions: ShadowActions) {
    val check = heard.check
    if (heard.problem != null) {
        InlineNotice(
            if (heard.retrying) Zh.SPEAK_TRANSCRIBING else if (heard.problem == HeardProblem.OFFLINE) ShadowZh.OFFLINE_COMPARE else Zh.speakProblem(heard.problem),
            kind = if (heard.problem == HeardProblem.OFFLINE) NoticeKind.Offline else NoticeKind.Warning,
            actionLabel = if (heard.problem != HeardProblem.SIGNED_OUT && !heard.retrying) Zh.SPEAK_RETRY else null,
            onAction = actions.onRetryTranscribe,
        )
        return
    }
    if (check == null) return
    val onlyUnclear = offOnlyWhereUnclear(check, heard.unclear)
    Text(
        if (onlyUnclear) Zh.SPEAK_UNCLEAR_VERDICT else Zh.speakVerdict(check.verdict).replace("标准答案", ShadowZh.ORIGINAL), fontSize = 18.sp, fontWeight = FontWeight.Bold,
        color = when {
            onlyUnclear -> Lab.colors.muted
            check.verdict == EsAnswer.Verdict.RIGHT || check.verdict == EsAnswer.Verdict.ACCENT -> Palette.Good
            check.verdict == EsAnswer.Verdict.CLOSE -> Lab.colors.markTone
            check.verdict == EsAnswer.Verdict.WRONG -> Lab.colors.markWrong
            else -> Lab.colors.muted
        },
        modifier = Modifier.testTag("shadow-verdict"),
    )
    if (!onlyUnclear) Zh.speakSummary(check)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted) }
    if (check.verdict != EsAnswer.Verdict.EMPTY) {
        Text(Zh.SPEAK_YOU_SAID, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
        Text(
            saidLine(check, Lab.colors, heard.unclear), fontSize = 20.sp, lineHeight = 28.sp, color = Lab.colors.ink,
            modifier = Modifier.fillMaxWidth().testTag("shadow-said").semantics { contentDescription = Zh.SPEAK_YOU_SAID + "：" + (heard.text ?: "") },
        )
        if (check.accents.isNotEmpty()) Text(Zh.accentNote(check.accents), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.markTone)
        Text(Zh.SPEAK_HEARD_CAVEAT, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
    }
}

@Composable
private fun RateRow(actions: ShadowActions) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AnswerTile(ShadowZh.RATE_AGAIN, Palette.Again, Modifier.weight(1f).testTag("shadow-rate-again")) { actions.onRate(true) }
        AnswerTile(ShadowZh.RATE_OK, Palette.Good, Modifier.weight(1f).testTag("shadow-rate-ok")) { actions.onRate(false) }
    }
}

@Composable
private fun DoneCard(ui: ShadowUi, actions: ShadowActions) {
    LabCard(Modifier.testTag("shadow-done")) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(ShadowZh.DONE_TITLE, style = MaterialTheme.typography.headlineSmall, color = Lab.colors.ink, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(ShadowZh.doneBody(ui.practised, ui.again), style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center)
            PrimaryPill(ShadowZh.DONE_MORE, Modifier.fillMaxWidth().height(56.dp).testTag("shadow-more"), onClick = actions.onMore)
            SecondaryPill(ShadowZh.DONE_HOME, Modifier.fillMaxWidth(), onClick = actions.onBack)
        }
    }
}

/** 首页's 跟读 row (under 练习). [sentences] null = not counted yet. */
@Composable
fun ShadowHomeRow(sentences: Int?, onOpen: () -> Unit) {
    LabCard(Modifier.testTag("home-shadow")) {
        NavRow(
            "🎧", ShadowZh.TITLE,
            desc = if (sentences == 0) ShadowZh.HOME_DESC_NONE else ShadowZh.HOME_DESC,
            trailing = if (sentences != null && sentences > 0) ({ StatusPill("$sentences", Palette.Easy) }) else null,
            onClick = onOpen,
        )
    }
}
