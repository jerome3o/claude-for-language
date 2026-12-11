package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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
import dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTile
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 口语卡片 — the Chinese → Spanish card as a SPEAKING card (docs/SPANISH_APP.md "口语卡片"): she sees the Chinese
 * meaning / situation, taps 🎤 and says it in Spanish (her words appear as she speaks: Soniox, live), taps 说完了 →
 * the card turns: "你说的" lined up word by word with the model answer (shared/es/answer.ts, core EsAnswer), ▶ the
 * model clip and ▶ her own take to compare, then she rates herself: 会了 (Good) / 卡住了 (Again), 更多 → 困难 / 简单.
 * Offline: the take is kept and compared by ear; the words come back when she taps 重试 online.
 */

enum class SpeakPhase { IDLE, RECORDING, TRANSCRIBING }

/** Why her words aren't shown. */
enum class HeardProblem { OFFLINE, FAILED, SIGNED_OUT }

/** What the take came to: her words + the check, or why there are none. */
data class HeardUi(
    val text: String? = null,
    val check: EsAnswer.Check? = null,
    val problem: HeardProblem? = null,
    val retrying: Boolean = false,
    /** Words (lower case) the recogniser wasn't sure of: shown as "听得不太清楚", never as right or wrong. */
    val unclear: Set<String> = emptySet(),
)

data class SpeakUi(
    val phase: SpeakPhase = SpeakPhase.IDLE,
    /** 0..1 — the meter while recording. */
    val level: Float = 0f,
    /** Her words so far (live). */
    val live: String = "",
    /**
     * The live meter / words as providers (the route's recorder state): read only inside the small composables
     * that show them, so the card doesn't recompose 10 times a second. Null = [level] / [live].
     */
    val levelOf: (() -> Float)? = null,
    val liveOf: (() -> String)? = null,
    /** Null until a take was transcribed (or skipped: the card was turned without speaking). */
    val heard: HeardUi? = null,
    val hasTake: Boolean = false,
    val playingMine: Boolean = false,
    /** A microphone message (no permission, couldn't open, nothing recorded). */
    val notice: String? = null,
    /** The microphone was refused for good: the notice offers the app's settings. */
    val noticeSettings: Boolean = false,
    /** 更多: 困难 / 简单 shown. */
    val more: Boolean = false,
)

/** Rating buttons on a speaking card: the two big ones and the two behind 更多 (rating, label, colour). */
internal val SPEAK_MAIN = listOf(Triple(0, Zh.SPEAK_STUCK, Palette.Again), Triple(2, Zh.SPEAK_GOT_IT, Palette.Good))
internal val SPEAK_MORE = listOf(Triple(1, Zh.STUDY_HARD, Palette.Hard), Triple(3, Zh.STUDY_EASY, Palette.Easy))

/** The card's front: the Chinese to say, and her live words while she speaks. */
@Composable
internal fun SpeakingFront(card: StudyCardUi, speak: SpeakUi) {
    Text(Zh.SPEAK_PROMPT, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
    Text(
        card.meaning, fontSize = if (card.meaning.length <= 14) 30.sp else 24.sp, fontWeight = FontWeight.SemiBold,
        color = Lab.colors.ink, textAlign = TextAlign.Center, lineHeight = 36.sp, modifier = Modifier.testTag("speak-prompt"),
    )
    when (speak.phase) {
        SpeakPhase.RECORDING -> {
            LevelMeter(speak.levelOf ?: { speak.level })
            LiveWords(speak.liveOf ?: { speak.live }, 20.sp)
        }
        SpeakPhase.TRANSCRIBING -> Text(Zh.SPEAK_TRANSCRIBING, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted)
        SpeakPhase.IDLE -> Text(Zh.SPEAK_HINT, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, textAlign = TextAlign.Center)
    }
}

/** The bottom of the unturned card: 🎤 开始说 / ⏹ 说完了, and 不录音，直接看答案. */
@Composable
internal fun SpeakingStartBar(speak: SpeakUi, actions: StudyActions) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        speak.notice?.let {
            MicNotice(it, speak.noticeSettings, actions)
            Spacer8()
        }
        MicButton(speak.phase, Modifier.fillMaxWidth().height(66.dp), actions)
        TextButton(onClick = actions.onReveal, enabled = speak.phase == SpeakPhase.IDLE, modifier = Modifier.heightIn(min = 48.dp).testTag("speak-skip")) {
            Text(Zh.SPEAK_SKIP, color = Lab.colors.muted, fontSize = 16.sp)
        }
    }
}

@Composable
private fun MicButton(phase: SpeakPhase, modifier: Modifier, actions: StudyActions, again: Boolean = false) {
    when (phase) {
        SpeakPhase.IDLE ->
            if (again) SecondaryPill(Zh.SPEAK_AGAIN, modifier.testTag("speak-mic"), onClick = actions.onMic)
            else PrimaryPill(Zh.SPEAK_START, modifier.testTag("speak-mic"), onClick = actions.onMic)
        SpeakPhase.RECORDING -> PrimaryPill(Zh.SPEAK_STOP, modifier.testTag("speak-stop"), color = Palette.Again, onClick = actions.onStopSpeaking)
        SpeakPhase.TRANSCRIBING -> PrimaryPill(Zh.SPEAK_TRANSCRIBING, modifier, enabled = false, onClick = {})
    }
}

@Composable
private fun MicNotice(text: String, settings: Boolean, actions: StudyActions) {
    InlineNotice(text, kind = NoticeKind.Warning, actionLabel = if (settings) Zh.MIC_SETTINGS else null, onAction = if (settings) actions.onOpenSettings else null)
}

/** Her words as she speaks (read here only: [live] changes often). */
@Composable
private fun LiveWords(live: () -> String, size: androidx.compose.ui.unit.TextUnit) {
    val words = live()
    Text(
        words.ifBlank { Zh.SPEAK_LISTENING }, fontSize = size, fontStyle = FontStyle.Italic,
        color = if (words.isBlank()) Lab.colors.muted else Lab.colors.ink, textAlign = TextAlign.Center,
        modifier = Modifier.testTag("speak-live"),
    )
}

@Composable
private fun LevelMeter(level: () -> Float) {
    val shown by animateFloatAsState(level().coerceIn(0f, 1f), label = "level")
    Box(Modifier.fillMaxWidth(0.6f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(Lab.colors.faint)) {
        Box(Modifier.fillMaxWidth((0.06f + shown * 0.94f).coerceAtMost(1f)).height(8.dp).clip(RoundedCornerShape(4.dp)).background(Palette.Again))
    }
}

/** The turned card: what she said against the model answer, both clips, the meaning, example and explanation. */
@Composable
internal fun SpeakingBack(card: StudyCardUi, speak: SpeakUi, actions: StudyActions) {
    val heard = speak.heard
    val check = heard?.check
    if (heard != null) {
        HeardBlock(heard, actions)
    }
    // The model answer: the words she missed / said differently in bold.
    Text(Zh.SPEAK_MODEL, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth())
    Text(
        modelLine(card.spanish, check, Lab.colors), fontSize = if (card.spanish.length <= 24) 30.sp else 24.sp, color = Lab.colors.ink,
        textAlign = TextAlign.Center, lineHeight = 36.sp, modifier = Modifier.fillMaxWidth().testTag("speak-model"),
    )
    Text(card.meaning, style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted, textAlign = TextAlign.Center)
    EnglishGloss(card.english)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
        if (card.hasAudio) SecondaryPill(Zh.SPEAK_PLAY_MODEL, Modifier.weight(1f).testTag("play"), horizontalPadding = 8.dp, onClick = actions.onPlay)
        else Text(Zh.STUDY_NO_AUDIO, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.weight(1f).align(Alignment.CenterVertically), textAlign = TextAlign.Center)
        if (speak.hasTake) {
            SecondaryPill(if (speak.playingMine) Zh.SPEAK_STOP_MINE else Zh.SPEAK_PLAY_MINE, Modifier.weight(1f).testTag("play-mine"), horizontalPadding = 8.dp, onClick = actions.onPlayMine)
        }
    }
    speak.notice?.let { MicNotice(it, speak.noticeSettings, actions) }
    if (speak.phase == SpeakPhase.RECORDING) {
        LevelMeter(speak.levelOf ?: { speak.level })
        LiveWords(speak.liveOf ?: { speak.live }, 18.sp)
    }
    MicButton(speak.phase, Modifier.fillMaxWidth(), actions, again = true)
    card.sentence?.takeIf { it.isNotBlank() }?.let { Labelled(Zh.STUDY_EXAMPLE, it) }
    card.explanation?.takeIf { it.isNotBlank() }?.let { Labelled(Zh.STUDY_EXPLANATION, it) }
}

@Composable
private fun HeardBlock(heard: HeardUi, actions: StudyActions) {
    val check = heard.check
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (check != null) {
            val onlyUnclear = offOnlyWhereUnclear(check, heard.unclear)
            Text(
                if (onlyUnclear) Zh.SPEAK_UNCLEAR_VERDICT else Zh.speakVerdict(check.verdict), fontSize = 20.sp, fontWeight = FontWeight.Bold,
                color = if (onlyUnclear) Lab.colors.muted else verdictColor(check.verdict), modifier = Modifier.testTag("speak-verdict"),
            )
            if (!onlyUnclear) Zh.speakSummary(check)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted) }
        }
        when {
            heard.problem != null -> InlineNotice(
                if (heard.retrying) Zh.SPEAK_TRANSCRIBING else Zh.speakProblem(heard.problem),
                kind = if (heard.problem == HeardProblem.OFFLINE) NoticeKind.Offline else NoticeKind.Warning,
                actionLabel = if (heard.problem != HeardProblem.SIGNED_OUT && !heard.retrying) Zh.SPEAK_RETRY else null,
                onAction = actions.onRetryTranscribe,
            )
            check != null && check.verdict != EsAnswer.Verdict.EMPTY -> {
                Text(Zh.SPEAK_YOU_SAID, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
                val line = saidLine(check, Lab.colors, heard.unclear)
                Text(
                    line, fontSize = 22.sp, lineHeight = 30.sp, color = Lab.colors.ink,
                    modifier = Modifier.fillMaxWidth().testTag("speak-said").semantics { contentDescription = Zh.SPEAK_YOU_SAID + "：" + (heard.text ?: "") },
                )
                if (check.accents.isNotEmpty()) {
                    Text(Zh.accentNote(check.accents), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.markTone, modifier = Modifier.testTag("speak-accents"))
                }
                val unclearSaid = check.words.mapNotNull { w -> w.said?.takeIf { EsAnswer.fold(it) in heard.unclear } }.distinct()
                if (unclearSaid.isNotEmpty()) {
                    Text(Zh.unclearNote(unclearSaid), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.testTag("speak-unclear"))
                }
                // A recogniser "fixes" a learner's sentence into the likely one: what we heard is a hint, she decides.
                Text(Zh.SPEAK_HEARD_CAVEAT, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
        }
    }
}

@Composable
private fun verdictColor(v: EsAnswer.Verdict): Color = when (v) {
    EsAnswer.Verdict.RIGHT, EsAnswer.Verdict.ACCENT -> Palette.Good
    EsAnswer.Verdict.CLOSE -> Lab.colors.markTone
    EsAnswer.Verdict.WRONG -> Lab.colors.markWrong
    EsAnswer.Verdict.EMPTY -> Lab.colors.muted
}

/**
 * Every difference is in a word the recogniser wasn't sure of (and none is left out): the line says "有的词没听清"
 * instead of judging.
 */
internal fun offOnlyWhereUnclear(check: EsAnswer.Check, unclear: Set<String>): Boolean {
    if (unclear.isEmpty() || check.errors == 0) return false
    return check.words.all { w ->
        when (w.status) {
            EsAnswer.Status.OK, EsAnswer.Status.ACCENT -> true
            EsAnswer.Status.MISSING -> false
            else -> EsAnswer.fold(w.said.orEmpty()) in unclear
        }
    }
}

/**
 * "听到你说的": her words, each in its mark's colour — another word rose, accents amber (underlined), an extra word
 * violet struck through, a word she left out as a grey "＋word" where it belongs. A word the recogniser wasn't sure
 * of ([unclear]) is neither right nor wrong: muted italic on a light tint, whatever the check said.
 */
internal fun saidLine(check: EsAnswer.Check, c: LabColors, unclear: Set<String> = emptySet()): AnnotatedString = buildAnnotatedString {
    check.words.forEachIndexed { i, w ->
        if (i > 0) append(' ')
        val said = w.said
        if (said != null && EsAnswer.fold(said) in unclear) {
            withStyle(SpanStyle(color = c.muted, fontStyle = FontStyle.Italic, background = c.faint)) { append(said) }
            return@forEachIndexed
        }
        when (w.status) {
            EsAnswer.Status.OK -> append(w.said.orEmpty())
            EsAnswer.Status.ACCENT -> withStyle(SpanStyle(color = c.markTone, textDecoration = TextDecoration.Underline)) { append(w.said.orEmpty()) }
            EsAnswer.Status.WRONG -> withStyle(SpanStyle(color = c.markWrong, fontWeight = FontWeight.SemiBold)) { append(w.said.orEmpty()) }
            EsAnswer.Status.EXTRA -> withStyle(SpanStyle(color = c.markExtra, textDecoration = TextDecoration.LineThrough)) { append(w.said.orEmpty()) }
            EsAnswer.Status.MISSING -> withStyle(SpanStyle(color = c.markMissing, fontSize = 16.sp)) { append("＋\u2060" + w.expected.orEmpty()) }
        }
    }
}

/**
 * The model answer as written (its ¿…? kept) with the words she missed or said differently in bold + underlined,
 * accents amber. Plain text without a check, or when its words can't be found in order.
 */
internal fun modelLine(spanish: String, check: EsAnswer.Check?, c: LabColors): AnnotatedString {
    if (check == null || check.verdict == EsAnswer.Verdict.EMPTY) return AnnotatedString(spanish)
    val marks = check.words.filter { it.expected != null }
    val text = java.text.Normalizer.normalize(spanish, java.text.Normalizer.Form.NFC)
    val words = EsAnswer.words(text)
    if (words.size != marks.size) return AnnotatedString(spanish)
    val starts = ArrayList<Int>()
    var at = 0
    for (word in words) {
        val start = text.indexOf(word, at)
        if (start < 0) return AnnotatedString(spanish)
        starts += start
        at = start + word.length
    }
    return buildAnnotatedString {
        var from = 0
        words.forEachIndexed { i, word ->
            append(text.substring(from, starts[i]))
            when (marks[i].status) {
                EsAnswer.Status.OK -> append(word)
                EsAnswer.Status.ACCENT -> withStyle(SpanStyle(color = c.markTone, fontWeight = FontWeight.Bold)) { append(word) }
                else -> withStyle(SpanStyle(fontWeight = FontWeight.Bold, textDecoration = TextDecoration.Underline)) { append(word) }
            }
            from = starts[i] + word.length
        }
        append(text.substring(from))
    }
}

/** 卡住了 / 会了 (big), and 更多 → 困难 / 简单; each with its next interval. */
@Composable
internal fun SpeakingRateBar(ui: StudyUi, actions: StudyActions) {
    // Not while a take records or is being transcribed (its words would be lost with the card).
    val idle = ui.speak.phase == SpeakPhase.IDLE
    Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SPEAK_MAIN.forEach { (rating, label, color) ->
                AnswerTile(label, color, Modifier.weight(1f).testTag("rate-$rating"), sub = ui.intervals.getOrNull(rating), enabled = idle) { actions.onRate(rating) }
            }
        }
        if (ui.speak.more) {
            Spacer8()
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SPEAK_MORE.forEach { (rating, label, color) ->
                    AnswerTile(label, color, Modifier.weight(1f).testTag("rate-$rating"), sub = ui.intervals.getOrNull(rating), enabled = idle) { actions.onRate(rating) }
                }
            }
        }
        TextButton(onClick = actions.onMore, modifier = Modifier.heightIn(min = 48.dp).testTag("rate-more")) {
            Text(if (ui.speak.more) Zh.SPEAK_LESS else Zh.SPEAK_MORE, color = Lab.colors.muted, fontSize = 15.sp)
        }
    }
}

@Composable
private fun Spacer8() = androidx.compose.foundation.layout.Spacer(Modifier.height(8.dp))

/** 首页's 口语卡片 entry: a sitting of today's speaking cards only (the same queue as 开始学习, its Chinese → Spanish cards). */
@Composable
internal fun SpeakingEntry(due: Int, onOpen: () -> Unit) {
    LabCard(Modifier.testTag("home-speaking")) {
        NavRow(
            "🎙️", Zh.FEATURE_SPEAKING,
            desc = if (due > 0) Zh.speakingDue(due) else Zh.SPEAKING_DONE,
            trailing = { StatusPill(if (due > 0) Zh.SPEAKING_GO else "✓", Palette.Good) },
            onClick = if (due > 0) onOpen else null,
        )
    }
}
