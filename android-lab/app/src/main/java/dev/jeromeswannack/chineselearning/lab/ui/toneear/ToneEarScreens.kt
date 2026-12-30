package dev.jeromeswannack.chineselearning.lab.ui.toneear

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.RightMoment
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneChoice
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEar
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneNote
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneQuestion
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneScore
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentenceSet
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.resultSurface
import dev.jeromeswannack.chineselearning.lab.ui.study.rightMoment
import dev.jeromeswannack.chineselearning.lab.ui.misheard.MisheardEntry
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * 🎧 Tone ear (听声调) — the web's pages/ToneEarPage.tsx: the start (his tone mates, the mode, show pinyin, his tone ear
 * so far), the quick-fire round (▶ Replay · 🐢, big choices, ✓ / ✗ at once, side by side after a miss) and the end
 * (score, streak, best, his confusions in plain words, the pairs missed, confetti, ↻ Again). [ToneEarScreen] is
 * stateless (screenshots); [ToneEarGame] runs a [ToneEarState].
 */

data class ToneEarUi(
    val phase: ToneEarPhase = ToneEarPhase.START,
    val settings: ToneEarSettings = ToneEarSettings(),
    /** Null while his words load. */
    val notes: List<ToneNote>? = null,
    val sentences: List<ToneSentenceSet> = emptyList(),
    val history: List<ToneResult> = emptyList(),
    val status: ToneSentenceStatus? = null,
    val online: Boolean = true,
    val questions: List<ToneQuestion> = emptyList(),
    val index: Int = 0,
    val picks: List<Int?> = emptyList(),
    val results: List<ToneResult> = emptyList(),
    val roundMode: String = "mix",
    val best: ToneScore? = null,
    val newBest: Boolean = false,
    val endedEarly: Boolean = false,
    val showing: Int = 0,
)

data class ToneEarActions(
    val onBack: () -> Unit = {},
    val onMode: (String) -> Unit = {},
    val onShowPinyin: (Boolean) -> Unit = {},
    val onStart: () -> Unit = {},
    val onPick: (Int) -> Unit = {},
    val onNext: () -> Unit = {},
    val onReplay: () -> Unit = {},
    val onSlow: () -> Unit = {},
    val onEnd: () -> Unit = {},
    val onPlayChoice: (ToneChoice) -> Unit = {},
    val onSentenceAgain: () -> Unit = {},
    val onChange: () -> Unit = {},
)

private data class ModeInfo(val icon: String, val title: String, val desc: String)

private val MODE_INFO = mapOf(
    "mix" to ModeInfo("🎲", "Mix", "A bit of everything"),
    "word" to ModeInfo("🔀", "Which word?", "Your words that differ only by tone"),
    "tones" to ModeInfo("〰️", "Which tones?", "Any of your words — pick the pinyin you heard"),
    "sentence" to ModeInfo("💬", "In a sentence", "Hear it in a sentence where either word fits"),
)

private val PROMPT = mapOf(
    "word" to "Which word did you hear?",
    "tones" to "Which tones did you hear?",
    "sentence" to "Which word is in the sentence?",
)

/** The stateful drill: loading, the right answer's advance, storing answers. */
@Composable
fun ToneEarGame(state: ToneEarState, onBack: () -> Unit, misheard: Int? = null, onMisheard: (() -> Unit)? = null) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) {
        state.load()
        state.refreshSentences()
    }
    LaunchedEffect(state.pending) { state.flush() }
    val right = state.picked != null && state.picked == state.current?.correct
    LaunchedEffect(state.showing, right) {
        if (right) { delay(TONE_EAR_RIGHT_ADVANCE_MS); state.next() }
    }
    ToneEarScreen(
        ToneEarUi(
            phase = state.phase, settings = state.settings, notes = state.words?.notes, sentences = state.sentences, history = state.history,
            status = state.status, online = state.online, questions = state.questions, index = state.index, picks = state.picks,
            results = state.results, roundMode = state.roundMode, best = null, newBest = state.newBest, endedEarly = state.endedEarly,
            showing = state.showing,
        ),
        ToneEarActions(
            onBack = onBack,
            onMode = { state.choose(mode = it) },
            onShowPinyin = { state.choose(showPinyin = it) },
            onStart = state::start,
            onPick = state::pick,
            onNext = state::next,
            onReplay = { state.replay() },
            onSlow = { state.replay(slow = true) },
            onEnd = { state.finish(early = true) },
            onPlayChoice = state::playChoice,
            onSentenceAgain = state::playSentenceAgain,
            onChange = { state.toStart(); scope.launch { state.load() } },
        ),
        bestOf = { mode -> state.best(mode) },
        misheard = misheard,
        onMisheard = onMisheard,
    )
}

@Composable
fun ToneEarScreen(ui: ToneEarUi, actions: ToneEarActions, bestOf: (String) -> ToneScore? = { ui.best }, misheard: Int? = null, onMisheard: (() -> Unit)? = null) {
    when (ui.phase) {
        ToneEarPhase.START -> ToneEarStart(ui, actions, misheard, onMisheard)
        ToneEarPhase.PLAY -> ToneEarPlay(ui, actions)
        ToneEarPhase.DONE -> ToneEarDone(ui, actions, bestOf(ui.roundMode))
    }
}

/** Title + scrolling body + a footer that never scrolls away. */
@Composable
private fun Frame(title: String?, onBack: (() -> Unit)?, footer: (@Composable RowScope.() -> Unit)?, top: (@Composable () -> Unit)? = null, body: @Composable () -> Unit) {
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            if (title != null) ScreenTitle(title, onBack = onBack)
            top?.invoke()
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) { body() }
            if (footer != null) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), content = footer)
            }
        }
    }
}

@Composable
private fun Muted(text: String, modifier: Modifier = Modifier, size: Int = 15) =
    Text(text, modifier, color = Lab.colors.muted, fontSize = size.sp, lineHeight = (size * 1.4).sp)

@Composable
private fun Heading(text: String) =
    Text(text.uppercase(), color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp, modifier = Modifier.padding(top = 8.dp))

@Composable
private fun Note(text: String, tag: String? = null, warn: Boolean = false) {
    val state = if (warn) ResultState.WRONG else ResultState.PENDING
    Text(
        text,
        Modifier.fillMaxWidth().resultSurface(state).padding(horizontal = 12.dp, vertical = 8.dp).let { if (tag != null) it.testTag(tag) else it },
        color = if (warn) ResultColors.ink(ResultState.WRONG) else Lab.colors.ink, fontSize = 15.sp, lineHeight = 21.sp,
    )
}

private fun pinyinOf(c: ToneChoice, kind: String): String = if (kind == "tones") c.pinyin else ToneEar.line(c.pinyin).ifEmpty { c.pinyin }

@Composable
private fun ToneEarStart(ui: ToneEarUi, actions: ToneEarActions, misheard: Int?, onMisheard: (() -> Unit)?) {
    val notes = ui.notes
    val pools = ToneEar.pools(notes.orEmpty(), ui.sentences)
    val avail = ToneEar.availability(pools)
    val eff = ToneEar.effectiveMode(ui.settings.mode, avail)
    val loading = notes == null
    val nothing = !loading && !avail.tones && !avail.word
    val pastLines = ToneEar.confusionLines(ToneEar.confusionOf(ui.history))
    Frame(
        "🎧 Tone ear",
        actions.onBack,
        footer = { PrimaryPill("▶ Start", Modifier.weight(1f).height(56.dp).testTag("tone-ear-start"), enabled = !loading && !nothing, onClick = actions.onStart) },
    ) {
        Text("听声调", color = Lab.colors.muted, fontSize = 17.sp)
        Muted("Hear a word, tap which one it was. Quick-fire, about 20 questions, from your own words — the ones you mix up come back more.", size = 16)
        if (!loading) {
            Row(Modifier.testTag("tone-ear-stats"), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Stat(pools.exact.size, if (pools.exact.size == 1) "tone-mate group" else "tone-mate groups")
                Stat(pools.near.size, "near")
                Stat(pools.words.size, "words")
            }
            if (pools.exact.isNotEmpty()) {
                Text(
                    pools.exact.take(6).joinToString(" · ") { g -> g.members.joinToString(" / ") { it.hanzi } } + if (pools.exact.size > 6) " …" else "",
                    color = Lab.colors.ink, fontSize = 17.sp, lineHeight = 26.sp, modifier = Modifier.testTag("tone-ear-mates"),
                )
            }
            if (avail.fewMates && avail.tones) {
                Note(
                    (if (pools.exact.isEmpty()) "None of your words differ only by tone yet" else "Only ${pools.exact.size} of your word groups differ only by tone (fewer than ${ToneEar.FEW_GROUPS})") +
                        " — so the Mix leans on Which tones?, which works with any of your words.",
                    tag = "tone-ear-few",
                )
            }
            if (nothing) Note("No words with audio on this phone yet. Add some words (or sync with a connection) and come back.", warn = true)
        }
        Heading("Mode")
        for (m in ToneEar.MODES) {
            val off = m != "mix" && !avail.has(m)
            val info = MODE_INFO.getValue(m)
            val desc = when {
                m == "sentence" && off -> ui.status?.takeIf { it.pending > 0 }?.let { "✨ Writing sentences for ${it.pending} of your pairs…" }
                    ?: if (ui.online) "No sentences yet" else "Needs a connection once to fetch sentences"
                m == "word" && off -> "None of your words differ only by tone yet"
                else -> info.desc
            }
            ModeRow(ui.settings.mode == m, !off && !loading, "tone-ear-mode-$m", { actions.onMode(m) }, info.icon, info.title, desc)
        }
        if (!loading && ui.settings.mode != eff) Muted("That mode has nothing to ask yet — playing ${MODE_INFO.getValue(eff).title}.")
        // 👂 Things you misheard: the sentences he took for something else in study ([misheard] of them).
        if (onMisheard != null) MisheardEntry(misheard, onMisheard)
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Show pinyin on Which word? choices", Modifier.weight(1f), color = Lab.colors.ink, fontSize = 16.sp)
            Switch(ui.settings.showPinyin, onCheckedChange = actions.onShowPinyin, modifier = Modifier.testTag("tone-ear-show-pinyin"))
        }
        if (pastLines.isNotEmpty()) {
            Heading("Your tone ear so far")
            for (l in pastLines) Text(l.text, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun Stat(n: Int, label: String) {
    Row(verticalAlignment = Alignment.Bottom) {
        Text("$n", color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        Spacer(Modifier.width(4.dp))
        Muted(label)
    }
}

@Composable
private fun ModeRow(selected: Boolean, enabled: Boolean, tag: String, onClick: () -> Unit, icon: String, title: String, desc: String) {
    val shape = RoundedCornerShape(16.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 60.dp)
            .bouncyClickable(enabled, onClick = onClick)
            .clip(shape)
            .background(if (selected) Lab.colors.accentSoft else Lab.colors.card)
            .border(if (selected) 2.dp else 1.dp, if (selected) Lab.colors.accent else Lab.colors.outline, shape)
            .alpha(if (enabled) 1f else 0.55f)
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(icon, fontSize = 22.sp, modifier = Modifier.width(34.dp), textAlign = TextAlign.Center)
        Spacer(Modifier.width(8.dp))
        Column {
            Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Muted(desc, size = 13)
        }
    }
}

// ---------------------------------------------------------------- the round

@Composable
private fun ToneEarPlay(ui: ToneEarUi, actions: ToneEarActions) {
    val q = ui.questions.getOrNull(ui.index) ?: return
    val picked = ui.picks.getOrNull(ui.index)
    val answered = picked != null
    val right = answered && picked == q.correct
    Frame(
        title = null,
        onBack = null,
        top = { PlayBar(ui, actions) },
        footer = {
            if (answered && !right) PrimaryPill("Next →", Modifier.weight(1f).height(56.dp).testTag("tone-ear-next"), onClick = actions.onNext)
            else Text(if (answered) "Nice!" else "Tap the one you heard", Modifier.weight(1f).heightIn(min = 56.dp).padding(top = 16.dp), color = Lab.colors.muted, textAlign = TextAlign.Center)
        },
    ) {
        Text(
            PROMPT.getValue(q.kind) + if (q.retry) " · again" else "",
            Modifier.fillMaxWidth().testTag("tone-ear-question"),
            color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 18.sp, textAlign = TextAlign.Center,
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill("▶  Replay", Modifier.weight(1f).height(60.dp).testTag("tone-ear-replay"), onClick = actions.onReplay)
            SecondaryPill("🐢 ${TONE_EAR_SLOW_RATE}×", Modifier.height(60.dp).testTag("tone-ear-slow"), onClick = actions.onSlow)
        }
        if (q.kind == "sentence" && q.sentence?.ambiguous == false && !answered) Muted("Only one word fits this sentence — listen for the tone anyway.", size = 13)
        val showPinyin = ui.settings.showPinyin || answered
        for (row in q.choices.indices.chunked(2)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (i in row) ChoiceTile(q, i, picked, showPinyin, Modifier.weight(1f)) { actions.onPick(i) }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
        if (answered) ResultBox(ui, q, picked!!, actions)
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun PlayBar(ui: ToneEarUi, actions: ToneEarActions) {
    val score = ToneEar.score(ui.results.map { it.right })
    var run = 0
    for (r in ui.results.asReversed()) if (r.right) run++ else break
    val fraction by animateFloatAsState((ui.index.toFloat() / ui.questions.size.coerceAtLeast(1)).coerceIn(0f, 1f), label = "progress")
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(44.dp).bouncyClickable(onClick = actions.onEnd).clip(CircleShape).buttonBorder(CircleShape).testTag("tone-ear-end"),
            contentAlignment = Alignment.Center,
        ) { Text("✕", color = Lab.colors.ink, fontSize = 18.sp) }
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("${(ui.index + 1).coerceAtMost(ui.questions.size)} / ${ui.questions.size}", Modifier.testTag("tone-ear-progress"), color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Lab.colors.faint)) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).background(Lab.colors.accent))
            }
        }
        Text(
            "✓ ${score.right}" + if (run >= 2) " 🔥$run" else "", Modifier.widthIn(min = 64.dp).testTag("tone-ear-tally"),
            color = ResultColors.ink(ResultState.RIGHT), fontWeight = FontWeight.Bold, fontSize = 17.sp, textAlign = TextAlign.End,
        )
    }
}

@Composable
private fun ChoiceTile(q: ToneQuestion, i: Int, picked: Int?, showPinyin: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val c = q.choices[i]
    val answered = picked != null
    val isRight = answered && i == q.correct
    val isWrong = answered && i == picked && i != q.correct
    val haptic = LocalHapticFeedback.current
    val shape = RoundedCornerShape(16.dp)
    val bg = when {
        isRight -> ResultColors.tone(ResultState.RIGHT).copy(alpha = 0.16f)
        isWrong -> ResultColors.tone(ResultState.WRONG).copy(alpha = 0.14f)
        else -> Lab.colors.card
    }
    val border = when {
        isRight -> ResultColors.tone(ResultState.RIGHT)
        isWrong -> ResultColors.tone(ResultState.WRONG)
        else -> Lab.colors.cardBorder
    }
    val pop by animateFloatAsState(if (isRight) 1.03f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy), label = "pop")
    Box(
        modifier
            .heightIn(min = 92.dp)
            .scale(pop)
            .bouncyClickable(!answered, 0.95f) { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onClick() }
            .clip(shape)
            .background(bg)
            .border(2.dp, border, shape)
            .alpha(if (answered && !isRight && !isWrong) 0.55f else 1f)
            .testTag("tone-ear-choice-$i"),
        contentAlignment = Alignment.Center,
    ) {
        Column(Modifier.padding(horizontal = 8.dp, vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            if (q.kind == "tones") {
                Text(c.pinyin, color = Lab.colors.ink, fontSize = 24.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
            } else {
                Text(c.hanzi, color = Lab.colors.ink, fontSize = 32.sp)
                if (showPinyin) Text(pinyinOf(c, q.kind), color = Lab.colors.muted, fontSize = 16.sp)
                Text(c.english, color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center, maxLines = 2)
            }
        }
        if (isRight || isWrong) {
            Text(
                if (isRight) "✓" else "✗",
                Modifier.align(Alignment.TopEnd).padding(6.dp),
                color = ResultColors.ink(if (isRight) ResultState.RIGHT else ResultState.WRONG), fontWeight = FontWeight.ExtraBold, fontSize = 18.sp,
            )
        }
    }
}

@Composable
private fun ResultBox(ui: ToneEarUi, q: ToneQuestion, picked: Int, actions: ToneEarActions) {
    val right = picked == q.correct
    val state = if (right) ResultState.RIGHT else ResultState.WRONG
    val m = if (right) Modifier.rightMoment(RightMoment.QUESTION, key = ui.showing, feel = true) else Modifier
    val choice = q.choices[picked]
    // Which tones?: the picked pinyin may be another word of his — then it can be heard too.
    val pickedNote = if (choice.noteId == null) ui.notes?.firstOrNull { it.id != q.answer.noteId && ToneEar.line(it.pinyin) == choice.pinyin } else null
    val side: List<ToneChoice> = when {
        right -> emptyList()
        q.kind == "tones" -> if (pickedNote != null) listOf(q.answer, ToneChoice(pickedNote.id, pickedNote.hanzi, ToneEar.line(pickedNote.pinyin), pickedNote.english)) else listOf(q.answer)
        else -> listOf(q.answer, choice)
    }
    Column(m.fillMaxWidth().resultSurface(state).padding(horizontal = 12.dp, vertical = 10.dp).testTag(if (right) "tone-ear-right" else "tone-ear-wrong")) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (right) "✓" else "✗", color = ResultColors.ink(state), fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(8.dp))
            Text(q.answer.hanzi, color = ResultColors.ink(state), fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(8.dp))
            Text(pinyinOf(q.answer, q.kind), color = ResultColors.ink(state), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        }
        Muted(q.answer.english)
        q.sentence?.let { s ->
            Spacer(Modifier.height(4.dp))
            Text(s.hanzi, color = Lab.colors.ink, fontSize = 18.sp)
            Muted(s.pinyin, size = 14)
            Muted(s.translation, size = 14)
        }
        if (side.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            Text("HEAR THEM SIDE BY SIDE", color = Lab.colors.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp)
            Row(Modifier.fillMaxWidth().padding(top = 4.dp).testTag("tone-ear-side-by-side"), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                side.forEachIndexed { k, c ->
                    val shape = RoundedCornerShape(12.dp)
                    Row(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 56.dp)
                            .bouncyClickable { actions.onPlayChoice(c) }
                            .clip(shape)
                            .background(Lab.colors.card)
                            .border(if (k == 0) 2.dp else 1.dp, if (k == 0) ResultColors.tone(ResultState.RIGHT) else Lab.colors.outline, shape)
                            .padding(horizontal = 10.dp)
                            .testTag("tone-ear-side-$k"),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("▶", color = Lab.colors.accent, fontSize = 16.sp)
                        Spacer(Modifier.width(6.dp))
                        Text(c.hanzi, color = Lab.colors.ink, fontSize = 20.sp)
                        Spacer(Modifier.width(6.dp))
                        Text(pinyinOf(c, q.kind), color = Lab.colors.muted, fontSize = 15.sp)
                    }
                }
            }
            if (q.sentence != null) {
                SecondaryPill("▶ The sentence again", Modifier.fillMaxWidth().padding(top = 6.dp), onClick = actions.onSentenceAgain)
            }
        }
    }
}

// ---------------------------------------------------------------- the end

@Composable
private fun ToneEarDone(ui: ToneEarUi, actions: ToneEarActions, best: ToneScore?) {
    val score = ToneEar.score(ui.results.map { it.right })
    val matrix = ToneEar.confusionOf(ui.history)
    val lines = ToneEar.confusionLines(matrix)
    val accuracy = ToneEar.accuracy(matrix).filterNotNull()
    val misses = ToneEar.missedPairs(ui.questions, ui.picks)
    Box(Modifier.fillMaxSize()) {
        Frame(
            title = null,
            onBack = null,
            footer = {
                SecondaryPill("Change", Modifier.height(56.dp).testTag("tone-ear-change"), onClick = actions.onChange)
                PrimaryPill("↻ Again", Modifier.weight(1f).height(56.dp).testTag("tone-ear-again"), onClick = actions.onStart)
            },
        ) {
            Column(Modifier.fillMaxWidth().padding(top = 24.dp, bottom = 8.dp).testTag("tone-ear-done"), horizontalAlignment = Alignment.CenterHorizontally) {
                Muted(if (ui.endedEarly) "🎧 Stopped" else "🎧 Round done!", size = 18)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("${score.right}", color = ResultColors.ink(ResultState.RIGHT), fontSize = 72.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("tone-ear-score"))
                    Text(" / ${score.total}", color = Lab.colors.muted, fontSize = 40.sp, modifier = Modifier.padding(bottom = 10.dp))
                }
                Text(
                    "${ToneEar.accuracyPercent(score)}% right · 🔥 longest streak ${score.streak} · ${MODE_INFO.getValue(ui.roundMode).title}",
                    color = Lab.colors.ink, fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.testTag("tone-ear-streak"),
                )
                Spacer(Modifier.height(10.dp))
                if (ui.newBest) {
                    Text(
                        "🏆 New best!",
                        Modifier.clip(RoundedCornerShape(50)).background(Palette.Gold.copy(alpha = 0.3f)).padding(horizontal = 16.dp, vertical = 6.dp).testTag("tone-ear-new-best"),
                        color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 17.sp,
                    )
                } else if (best != null) {
                    Text("🏆 Best: ${best.right} / ${best.total} · streak ${best.streak}", color = Lab.colors.ink, fontSize = 16.sp)
                }
            }
            Heading("Your tone ear")
            Column(Modifier.testTag("tone-ear-confusion"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (lines.isEmpty()) Muted("No tone you keep mishearing yet" + if (ui.history.size < 20) " — a few more rounds will tell." else ".")
                for (l in lines) Text(l.text, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                if (accuracy.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                        for (a in accuracy) {
                            Text(
                                "${ToneEar.toneName(a.tone)} ${a.percent}%",
                                Modifier.clip(RoundedCornerShape(50)).border(1.dp, Lab.colors.outline, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp),
                                color = Lab.colors.ink, fontSize = 13.sp,
                            )
                        }
                    }
                }
                Muted("Over your last ${ui.history.size} answers, syllable by syllable.", size = 12)
            }
            if (misses.isNotEmpty()) {
                Heading("Missed (${misses.size})")
                for (m in misses) {
                    Row(
                        Modifier.fillMaxWidth().resultSurface(ResultState.WRONG).padding(10.dp).testTag("tone-ear-miss"),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PlayDot { actions.onPlayChoice(m.answer) }
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.Bottom) {
                                Text(m.answer.hanzi, color = Lab.colors.ink, fontSize = 19.sp)
                                Spacer(Modifier.width(6.dp))
                                Muted("${pinyinOf(m.answer, m.kind)}  ${m.answer.english}", size = 14)
                            }
                            Text("✗ You: ${if (m.picked.hanzi.isNotEmpty()) m.picked.hanzi + " " else ""}${pinyinOf(m.picked, m.kind)}", color = ResultColors.ink(ResultState.WRONG), fontSize = 14.sp)
                        }
                        if (m.picked.noteId != null) PlayDot { actions.onPlayChoice(m.picked) }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
        if (score.right > 0) ConfettiRain(key = "tone-ear-${score.right}-${score.total}", colors = Palette.Confetti)
    }
}

@Composable
private fun PlayDot(onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).bouncyClickable(onClick = onClick).clip(CircleShape).background(Lab.colors.card).buttonBorder(CircleShape),
        contentAlignment = Alignment.Center,
    ) { Text("▶", color = Lab.colors.accent) }
}
