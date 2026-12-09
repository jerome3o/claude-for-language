package dev.jeromeswannack.chineselearning.es.ui.drills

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
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.EsScreen
import dev.jeromeswannack.chineselearning.es.ui.saidLine
import dev.jeromeswannack.chineselearning.lab.core.es.EsDrills
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTile
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 动词变位 (docs/SPANISH_APP.md "动词变位 spoken conjugation drills"): pick a set → each prompt is a Chinese sentence
 * + the verb and the tense; the microphone opens at once and a timer runs; she says the Spanish sentence, ⏹ 说完了 (or
 * the time runs out) → ding / buzz, the answer with its verb form marked, what we heard, and the form she said
 * instead ("你说的「iba」是 过去未完成时"). Offline (no transcription): 看答案 → 我说对了 / 没说对. Stateless; DrillRoute
 * holds the state.
 */

// ------------------------------------------------------------------ 选练习组

data class DrillSetRowUi(val id: String, val emoji: String, val title: String, val desc: String, val count: Int, val advanced: Boolean, val stats: DrillStore.SetStats?)

data class DrillPickUi(val sets: List<DrillSetRowUi> = emptyList(), val timer: Int = DrillStore.DEFAULT_TIMER, val offline: Boolean = false)

data class DrillPickActions(val onBack: () -> Unit = {}, val onTimer: (Int) -> Unit = {}, val onSet: (String) -> Unit = {})

fun drillSetRows(stats: Map<String, DrillStore.SetStats>): List<DrillSetRowUi> =
    EsDrills.SETS.map { DrillSetRowUi(it.id, it.emoji, it.title, it.desc, it.items.size, it.advanced, stats[it.id]) }

@Composable
fun DrillPickScreen(ui: DrillPickUi, actions: DrillPickActions) {
    EsScreen(DrillZh.TITLE, onBack = actions.onBack) {
        item { Text(DrillZh.INTRO, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 4.dp)) }
        if (ui.offline) item { InlineNotice(DrillZh.OFFLINE, kind = NoticeKind.Offline) }
        item { SectionHeader(DrillZh.TIMER) }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (s in DrillStore.TIMERS) Chip(DrillZh.timerLabel(s), ui.timer == s, Modifier.weight(1f).testTag("drill-timer-$s")) { actions.onTimer(s) }
            }
        }
        item { SectionHeader(DrillZh.SETS) }
        item {
            LabCard {
                ui.sets.forEachIndexed { i, s ->
                    if (i > 0) RowDivider()
                    SetRow(s) { actions.onSet(s.id) }
                }
            }
        }
    }
}

/** One set: emoji, title (+ 进阶), what it drills, and her last score (every line shown: no truncation). */
@Composable
private fun SetRow(s: DrillSetRowUi, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp).testTag("drill-set-${s.id}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(s.emoji, fontSize = 22.sp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(s.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Lab.colors.ink, modifier = Modifier.weight(1f, fill = false))
                if (s.advanced) StatusPill(DrillZh.ADVANCED, Palette.Secondary)
            }
            Text(s.desc, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            Text(
                DrillZh.setDesc(s.count, s.stats?.best ?: 0, s.stats?.lastRight ?: 0, s.stats?.lastTotal ?: 0),
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.accent, fontWeight = FontWeight.Medium,
            )
        }
        Text("›", color = Lab.colors.muted, fontSize = 22.sp)
    }
}

@Composable
private fun Chip(label: String, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Box(
        modifier.heightIn(min = 48.dp).clip(shape).background(if (on) Lab.colors.accent else Lab.colors.faint).clickable(onClick = onClick).padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (on) Lab.colors.onAccent else Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

// ------------------------------------------------------------------ 练习

enum class DrillPhase { PROMPT, CHECKING, RESULT, SELF_REVEAL, DONE }

/** [tense] null = not shown (the past-tense contrast: choosing it is the exercise). */
data class DrillPromptUi(val zh: String, val verb: String, val tense: String?)

data class DrillResultUi(
    val result: DrillResult,
    /** The answer, the verb form marked. */
    val answer: String,
    val form: String,
    /** "要说的是「fui」（简单过去时 · 我）". */
    val wanted: String,
    /** "你说的「iba」是 过去未完成时 · 我/他"; null unless another form of the verb. */
    val saidAs: String? = null,
    val check: EsDrills.Check? = null,
    val unclear: Set<String> = emptySet(),
    /** The timer ran out before ⏹. */
    val timedOut: Boolean = false,
    /** The reflexive pronoun she left out (NO_PRONOUN). */
    val missing: String? = null,
)

data class DrillDoneUi(val right: Int, val total: Int, val best: Int, val missed: List<Pair<String, String>>)

data class DrillUi(
    val setTitle: String = "",
    val phase: DrillPhase = DrillPhase.PROMPT,
    val index: Int = 0,
    val total: Int = 0,
    val streak: Int = 0,
    val prompt: DrillPromptUi? = null,
    /** Self-check: no transcription (offline, no microphone). */
    val selfMode: Boolean = false,
    val recording: Boolean = false,
    /** The timer: seconds per prompt (0 = none) and the time left, 0..1 (read only where shown). */
    val timer: Int = 0,
    val timeLeft: () -> Float = { 1f },
    val levelOf: () -> Float = { 0f },
    val liveOf: () -> String = { "" },
    val result: DrillResultUi? = null,
    val notice: String? = null,
    /** The last prompt: 下一个 says 看结果. */
    val last: Boolean = false,
    val done: DrillDoneUi? = null,
)

data class DrillActions(
    val onBack: () -> Unit = {},
    /** 🎤 开始说 (the take was thrown away: she left the app). */
    val onStart: () -> Unit = {},
    val onStop: () -> Unit = {},
    val onReveal: () -> Unit = {},
    val onSelf: (right: Boolean) -> Unit = {},
    val onOverrule: () -> Unit = {},
    val onAgain: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onRetryMissed: () -> Unit = {},
    val onRestart: () -> Unit = {},
)

@Composable
fun DrillScreen(ui: DrillUi, actions: DrillActions) {
    EsScreen(DrillZh.TITLE, onBack = actions.onBack) {
        val done = ui.done
        if (ui.phase == DrillPhase.DONE && done != null) {
            item { DoneCard(done, actions) }
            if (done.missed.isNotEmpty()) {
                item { SectionHeader(DrillZh.DONE_MISSED) }
                item {
                    LabCard {
                        done.missed.forEachIndexed { i, (zh, es) ->
                            if (i > 0) RowDivider()
                            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                                Text(es, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink, fontWeight = FontWeight.Medium)
                                Text(zh, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                            }
                        }
                    }
                }
            }
            return@EsScreen
        }
        item { TopRow(ui) }
        if (ui.timer > 0 && (ui.phase == DrillPhase.PROMPT)) item { TimerBar(ui.timeLeft) }
        ui.prompt?.let { p -> item { PromptCard(p) } }
        ui.notice?.let { n -> item { InlineNotice(n, kind = NoticeKind.Info) } }
        when (ui.phase) {
            DrillPhase.PROMPT -> item { PromptActions(ui, actions) }
            DrillPhase.CHECKING -> item { PrimaryPill(DrillZh.CHECKING, Modifier.fillMaxWidth().height(60.dp), enabled = false, onClick = {}) }
            DrillPhase.SELF_REVEAL -> {
                ui.result?.let { r -> item { AnswerCard(r, null) } }
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        AnswerTile(DrillZh.SELF_NO, Palette.Again, Modifier.weight(1f).testTag("drill-self-no")) { actions.onSelf(false) }
                        AnswerTile(DrillZh.SELF_YES, Palette.Good, Modifier.weight(1f).testTag("drill-self-yes")) { actions.onSelf(true) }
                    }
                }
            }
            DrillPhase.RESULT -> {
                ui.result?.let { r -> item { AnswerCard(r, actions) } }
                item {
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        PrimaryPill(if (ui.last) DrillZh.FINISH else DrillZh.NEXT, Modifier.fillMaxWidth().height(56.dp).testTag("drill-next"), onClick = actions.onNext)
                        if (!ui.selfMode) SecondaryPill(DrillZh.AGAIN, Modifier.fillMaxWidth().testTag("drill-again"), onClick = actions.onAgain)
                    }
                }
            }
            DrillPhase.DONE -> Unit
        }
    }
}

@Composable
private fun TopRow(ui: DrillUi) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            ui.setTitle.let { if (it.isBlank()) "" else "$it · " } + DrillZh.progress(ui.index, ui.total),
            style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted, modifier = Modifier.weight(1f),
        )
        if (ui.streak > 0) Text(DrillZh.streak(ui.streak), style = MaterialTheme.typography.titleSmall, color = Palette.Hard, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("drill-streak"))
    }
}

@Composable
private fun TimerBar(timeLeft: () -> Float) {
    val left = timeLeft().coerceIn(0f, 1f)
    val shown by animateFloatAsState(left, label = "timer")
    Box(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)).background(Lab.colors.faint).testTag("drill-timer")) {
        Box(Modifier.fillMaxWidth(shown).height(10.dp).clip(RoundedCornerShape(5.dp)).background(if (left < 0.3f) Palette.Again else Palette.Easy))
    }
}

@Composable
private fun PromptCard(p: DrillPromptUi) {
    LabCard(Modifier.testTag("drill-prompt")) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(p.zh, fontSize = if (p.zh.length <= 14) 28.sp else 23.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, textAlign = TextAlign.Center)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Tag(p.verb, Lab.colors.accent, italic = true)
                p.tense?.let { Tag(it, Palette.Secondary) }
            }
        }
    }
}

@Composable
private fun Tag(text: String, color: Color, italic: Boolean = false) {
    Box(Modifier.clip(RoundedCornerShape(10.dp)).background(color.copy(alpha = 0.14f)).padding(horizontal = 12.dp, vertical = 6.dp)) {
        Text(text, color = color, fontSize = 17.sp, fontWeight = FontWeight.Bold, fontStyle = if (italic) FontStyle.Italic else FontStyle.Normal)
    }
}

@Composable
private fun PromptActions(ui: DrillUi, actions: DrillActions) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (ui.selfMode) {
            Text(DrillZh.SAY_SELF, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted)
            PrimaryPill(DrillZh.REVEAL, Modifier.fillMaxWidth().height(60.dp).testTag("drill-reveal"), onClick = actions.onReveal)
        } else {
            if (ui.recording) {
                LevelMeter(ui.levelOf)
                val words = ui.liveOf()
                Text(
                    words.ifBlank { DrillZh.LISTENING }, fontSize = 20.sp, fontStyle = FontStyle.Italic, textAlign = TextAlign.Center,
                    color = if (words.isBlank()) Lab.colors.muted else Lab.colors.ink, modifier = Modifier.testTag("drill-live"),
                )
            } else {
                Text(DrillZh.SAY_IT, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted)
            }
            if (ui.recording) PrimaryPill(DrillZh.STOP, Modifier.fillMaxWidth().height(60.dp).testTag("drill-stop"), color = Palette.Again, onClick = actions.onStop)
            else PrimaryPill(DrillZh.START, Modifier.fillMaxWidth().height(60.dp).testTag("drill-start"), onClick = actions.onStart)
            TextButton(onClick = actions.onReveal, modifier = Modifier.heightIn(min = 48.dp).testTag("drill-skip")) { Text(DrillZh.SKIP, color = Lab.colors.muted, fontSize = 16.sp) }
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

/** The headline (✓ / ✗), the answer with its verb marked, what we heard, which form she said. [actions] null = self-check reveal. */
@Composable
private fun AnswerCard(r: DrillResultUi, actions: DrillActions?) {
    LabCard(Modifier.testTag("drill-result")) {
        Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (actions != null) {
                val (title, color) = headline(r.result, r.timedOut, r.missing)
                Text(title, fontSize = 24.sp, fontWeight = FontWeight.Bold, color = color, modifier = Modifier.testTag("drill-verdict"))
                if (r.result == DrillResult.VERB_OK) Text(DrillZh.VERB_OK_NOTE, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
                if (r.result == DrillResult.NO_PRONOUN) Text(DrillZh.NO_PRONOUN_NOTE, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
                r.saidAs?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.markWrong, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("drill-said-as")) }
            }
            Text(DrillZh.ANSWER, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
            Text(markForm(r.answer, r.form, Lab.colors), fontSize = 24.sp, lineHeight = 32.sp, color = Lab.colors.ink, modifier = Modifier.fillMaxWidth().testTag("drill-answer"))
            Text(r.wanted, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
            val check = r.check
            if (actions != null && check != null && check.sentence.verdict != dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer.Verdict.EMPTY) {
                Text(DrillZh.YOU_SAID, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
                Text(saidLine(check.sentence, Lab.colors, r.unclear), fontSize = 20.sp, lineHeight = 28.sp, color = Lab.colors.ink, modifier = Modifier.testTag("drill-said"))
                if (!r.result.ok) {
                    Text(DrillZh.HEARD_CAVEAT, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                    TextButton(onClick = actions.onOverrule, modifier = Modifier.heightIn(min = 48.dp).testTag("drill-overrule")) { Text(DrillZh.OVERRULE, color = Lab.colors.accent, fontSize = 16.sp) }
                }
            }
        }
    }
}

@Composable
private fun headline(r: DrillResult, timedOut: Boolean, missing: String?): Pair<String, Color> = when (r) {
    DrillResult.RIGHT -> DrillZh.RIGHT to Palette.Good
    DrillResult.VERB_OK -> DrillZh.VERB_OK to Palette.Good
    DrillResult.NO_PRONOUN -> DrillZh.noPronoun(missing ?: "") to Lab.colors.markTone
    DrillResult.SELF_RIGHT -> DrillZh.SELF_RIGHT to Palette.Good
    DrillResult.OTHER_FORM -> DrillZh.OTHER_FORM to Lab.colors.markWrong
    DrillResult.WRONG -> DrillZh.WRONG to Lab.colors.markWrong
    DrillResult.SELF_WRONG -> DrillZh.SELF_WRONG to Lab.colors.markWrong
    DrillResult.EMPTY, DrillResult.TIMEOUT -> (if (timedOut || r == DrillResult.TIMEOUT) DrillZh.TIME_UP else DrillZh.EMPTY) to Lab.colors.muted
}

/** The answer with its verb form (the whole form, a reflexive's pronoun too) bold + underlined in the accent colour. */
internal fun markForm(sentence: String, form: String, c: LabColors): AnnotatedString {
    if (form.isBlank()) return AnnotatedString(sentence)
    val at = sentence.indexOf(form, ignoreCase = true)
    if (at < 0) return AnnotatedString(sentence)
    return buildAnnotatedString {
        append(sentence.substring(0, at))
        withStyle(SpanStyle(color = c.accent, fontWeight = FontWeight.Bold, textDecoration = TextDecoration.Underline)) { append(sentence.substring(at, at + form.length)) }
        append(sentence.substring(at + form.length))
    }
}

@Composable
private fun DoneCard(d: DrillDoneUi, actions: DrillActions) {
    LabCard(Modifier.testTag("drill-done")) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(DrillZh.DONE_TITLE, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
            Text(DrillZh.doneScore(d.right, d.total), fontSize = 40.sp, fontWeight = FontWeight.Bold, color = if (d.right == d.total) Palette.Good else Lab.colors.ink)
            if (d.best > 0) Text(DrillZh.doneBest(d.best), style = MaterialTheme.typography.titleMedium, color = Palette.Hard)
            if (d.missed.isEmpty()) Text(DrillZh.ALL_RIGHT, style = MaterialTheme.typography.bodyLarge, color = Palette.Good)
            if (d.missed.isNotEmpty()) PrimaryPill(DrillZh.retryMissed(d.missed.size), Modifier.fillMaxWidth().height(56.dp).testTag("drill-retry-missed"), onClick = actions.onRetryMissed)
            SecondaryPill(DrillZh.AGAIN_ALL, Modifier.fillMaxWidth().testTag("drill-restart"), onClick = actions.onRestart)
            TextButton(onClick = actions.onBack, modifier = Modifier.heightIn(min = 48.dp)) { Text(DrillZh.BACK, color = Lab.colors.muted, fontSize = 16.sp) }
        }
    }
}

/** 首页's 动词变位 row (under 练习). */
@Composable
fun DrillHomeRow(onOpen: () -> Unit) {
    LabCard(Modifier.testTag("home-drills")) {
        NavRow("🔤", DrillZh.TITLE, desc = DrillZh.HOME_DESC, onClick = onOpen)
    }
}
