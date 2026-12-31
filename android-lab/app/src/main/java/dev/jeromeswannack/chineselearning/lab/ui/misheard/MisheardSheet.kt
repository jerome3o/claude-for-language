package dev.jeromeswannack.chineselearning.lab.ui.misheard

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.RightMoment
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPart
import dev.jeromeswannack.chineselearning.lab.data.misheard.MisheardAppHost
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabSheetFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetScaffold
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.rightMoment
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay

/** Test tags (the web's test ids). */
object MisheardTags {
    const val MENU = "sentence-misheard"
    const val EDIT = "misheard-edit"
    const val INPUT = "misheard-input"
    const val DRAFT = "misheard-draft"
    const val COMPARE = "misheard-compare"
    const val HEAR = "misheard-hear"
    const val ROW = "misheard-row" // + "-<side>"
    const val PLAY = "misheard-play" // + "-<side>"
    const val CHANGE = "misheard-change"
    const val BOTH = "misheard-both"
    const val SLOWER = "misheard-slower"
    const val AUDIO_NOTE = "misheard-audio-note"
    const val SAME_SOUND = "misheard-same-sound"
    const val DONE = "misheard-done"
    const val TEST = "misheard-test"
    const val SCORE = "misheard-score"
    const val QUIZ = "misheard-quiz"
    const val PROGRESS = "misheard-progress"
    const val REPLAY = "misheard-replay"
    const val SLOW = "misheard-slow"
    const val CHOICE = "misheard-choice" // + "-<side>"
    const val VERDICT = "misheard-verdict"
    const val NEXT = "misheard-next"
    const val STOP = "misheard-stop"
    const val ENTRY = "tone-ear-misheard"
    const val ITEM = "misheard-item"
    const val LINE = "misheard-line" // + "-<side>"
    const val OPEN = "misheard-open"
    const val REMOVE = "misheard-remove"
    const val PRACTISE = "misheard-practise"
    const val EMPTY = "misheard-empty"
}

/** Tests provide a fake here; null = the app's own ([MisheardAppHost]). */
val LocalMisheardHost = staticCompositionLocalOf<MisheardHost?> { null }

/** Null where there is no app (previews, other screens' tests): the menu then has no "I heard something else". */
@Composable
fun rememberMisheardHost(): MisheardHost? {
    val local = LocalMisheardHost.current
    val app = LocalContext.current.applicationContext as? LabApp
    return remember(local, app) { local ?: app?.let { MisheardAppHost(it) } }
}

/** "👂 I heard something else": the comparison in its own bottom sheet ([from] = "list" | "round"). */
@Composable
fun MisheardSheet(host: MisheardHost, source: MisheardSource, from: String, onDismiss: () -> Unit) {
    val state = remember(host) { MisheardSheetState(host, source, from) }
    DisposableEffect(state) { onDispose { state.dispose() } }
    LabSheetFrame(onDismiss) { MisheardSheetBody(state, onDismiss) }
}

/** The sheet's body: one step at a time, its buttons always on screen. */
@Composable
fun MisheardSheetBody(state: MisheardSheetState, onDismiss: () -> Unit) {
    val round = state.round
    when {
        state.step == MisheardStep.EDIT -> EditStep(state, onDismiss)
        state.step == MisheardStep.TEST && round != null -> TestStep(state, round)
        else -> HearStep(state, onDismiss)
    }
}

/** A sentence with the characters that differ marked (a soft amber behind them, and bold). */
@Composable
fun markedText(parts: List<MisheardPart>, prefix: String = ""): AnnotatedString {
    val mark = SpanStyle(background = Palette.Gold.copy(alpha = 0.34f), fontWeight = FontWeight.Bold)
    return buildAnnotatedString {
        append(prefix)
        for (p in parts) if (p.changed) withStyle(mark) { append(p.text) } else append(p.text)
    }
}

@Composable
private fun Small(text: String, modifier: Modifier = Modifier, strong: Boolean = false) =
    Text(text, modifier, color = Lab.colors.muted, fontSize = if (strong) 13.sp else 15.sp, lineHeight = 21.sp, fontWeight = if (strong) FontWeight.SemiBold else null)

// ---------------------------------------------------------------- 1: what did you hear?

@Composable
private fun EditStep(state: MisheardSheetState, onDismiss: () -> Unit) {
    val problem = state.problem
    SheetScaffold(
        modifier = Modifier.testTag(MisheardTags.EDIT),
        header = { SheetTitle(MisheardCopy.EDIT_TITLE) },
        footer = {
            SecondaryPill(if (state.pair != null) "Back" else "Cancel", Modifier.weight(1f).height(52.dp)) { if (state.pair != null) state.back() else onDismiss() }
            PrimaryPill(if (state.busy) MisheardCopy.GETTING_AUDIO else "👂 Compare", Modifier.weight(1.6f).height(52.dp).testTag(MisheardTags.COMPARE), enabled = problem == null && !state.busy, horizontalPadding = 12.dp) { state.compare() }
        },
    ) {
        Text(state.source.said, color = Lab.colors.ink, fontSize = 24.sp, lineHeight = 33.sp)
        state.source.english?.takeIf { it.isNotBlank() }?.let { Small(it) }
        Spacer(Modifier.height(2.dp))
        Small(MisheardCopy.FIELD, strong = true)
        OutlinedTextField(
            value = state.text,
            onValueChange = state::type,
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = MisheardCopy.FIELD }.testTag(MisheardTags.INPUT),
            textStyle = TextStyle(color = Lab.colors.ink, fontSize = 22.sp, lineHeight = 31.sp),
            minLines = 2,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { state.compare() }),
            shape = RoundedCornerShape(14.dp),
            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lab.colors.accent),
        )
        val line = Modifier.fillMaxWidth().heightIn(min = 32.dp).testTag(MisheardTags.DRAFT)
        if (problem != null) Text(MisheardCopy.problem(problem), line, color = Lab.colors.muted, fontSize = 16.sp)
        else Text(markedText(Misheard.parts(state.source.said, state.text.trim()).heard, "You heard: "), line, color = Lab.colors.ink, fontSize = 18.sp, lineHeight = 26.sp)
        state.error?.let { Text(it, color = ResultColors.ink(ResultState.WRONG), fontSize = 15.sp) }
    }
}

// ---------------------------------------------------------------- 2: hear both (and the score)

@Composable
private fun HearStep(state: MisheardSheetState, onDismiss: () -> Unit) {
    val pair = state.pair ?: return
    val round = state.round?.takeIf { it.done }
    val same = pair.sameSound
    SheetScaffold(
        modifier = Modifier.testTag(MisheardTags.HEAR),
        header = {
            if (round != null) Text(
                MisheardCopy.score(round.right, round.questions.size),
                Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 12.dp).testTag(MisheardTags.SCORE),
                color = if (round.right == round.questions.size) ResultColors.ink(ResultState.RIGHT) else Lab.colors.ink,
                fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
            )
            else SheetTitle(MisheardCopy.HEAR_TITLE) {
                if (!state.fromPage) SecondaryPill("✏️ Change", Modifier.testTag(MisheardTags.CHANGE), horizontalPadding = 14.dp, fontSize = 15.sp) { state.edit() }
            }
        },
        footer = {
            SecondaryPill("Done", Modifier.weight(1f).height(52.dp).testTag(MisheardTags.DONE), onClick = onDismiss)
            if (!same) PrimaryPill(
                if (round != null) "↻ Again" else "Which one is it?", Modifier.weight(1.6f).height(52.dp).testTag(MisheardTags.TEST),
                enabled = state.audio == MisheardAudio.READY, horizontalPadding = 12.dp,
            ) { state.test() }
        },
    ) {
        val parts = Misheard.parts(pair.said, pair.heard)
        SideRow(state, pair, Misheard.SAID, parts.said)
        SideRow(state, pair, Misheard.HEARD, parts.heard)
        when (state.audio) {
            MisheardAudio.READY -> Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SecondaryPill("▶ Both", Modifier.weight(1f).testTag(MisheardTags.BOTH)) { state.playBoth() }
                SlowerToggle(state.slow, Modifier.weight(1f)) { state.toggleSlow() }
            }
            MisheardAudio.LOADING -> AudioNote(MisheardCopy.GETTING_AUDIO)
            MisheardAudio.OFFLINE -> AudioNote(MisheardCopy.OFFLINE)
            MisheardAudio.FAILED -> Row(verticalAlignment = Alignment.CenterVertically) {
                AudioNote(MisheardCopy.FAILED, Modifier.weight(1f))
                SecondaryPill("Try again", horizontalPadding = 14.dp, fontSize = 15.sp) { state.loadAudio() }
            }
        }
        if (same) Text(MisheardCopy.SAME_SOUND, Modifier.testTag(MisheardTags.SAME_SOUND), color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 23.sp)
        if (!state.fromPage && state.audio != MisheardAudio.OFFLINE) Small(MisheardCopy.KEPT)
    }
}

@Composable
private fun AudioNote(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier.testTag(MisheardTags.AUDIO_NOTE).semantics { liveRegion = LiveRegionMode.Polite }, color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 23.sp)

@Composable
private fun SlowerToggle(on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Box(
        modifier.heightIn(min = 48.dp).bouncyClickable(onClick = onClick).clip(shape)
            .background(if (on) Lab.colors.accentSoft else Lab.colors.card)
            .border(if (on) 2.dp else 1.dp, if (on) Lab.colors.accent else Lab.colors.outline, shape)
            .semantics { selected = on; stateDescription = if (on) "On" else "Off" }
            .testTag(MisheardTags.SLOWER),
        contentAlignment = Alignment.Center,
    ) { Text("🐢 Slower", color = Lab.colors.accent, fontSize = 16.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.SemiBold) }
}

/** "It was" / "You heard": ▶, the sentence with its changed characters marked, pinyin, English. */
@Composable
private fun SideRow(state: MisheardSheetState, pair: MisheardPair, side: String, parts: List<MisheardPart>) {
    val playing = state.player.playing == MisheardPlayer.key(pair, side)
    val enabled = state.audio == MisheardAudio.READY
    val shape = RoundedCornerShape(16.dp)
    Row(
        Modifier.fillMaxWidth().clip(shape)
            .background(if (playing) Lab.colors.accentSoft else Lab.colors.card)
            .border(if (playing) 2.dp else 1.dp, if (playing) Lab.colors.accent else Lab.colors.cardBorder, shape)
            .padding(horizontal = 12.dp, vertical = 10.dp).testTag("${MisheardTags.ROW}-$side"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(52.dp).bouncyClickable(enabled, 0.9f) { state.play(side) }
                .clip(CircleShape).background(if (enabled) Lab.colors.accent else Lab.colors.faint)
                .semantics { contentDescription = if (side == Misheard.SAID) "Play what it was" else "Play what you heard"; if (!enabled) disabled() }
                .testTag("${MisheardTags.PLAY}-$side"),
            contentAlignment = Alignment.Center,
        ) { Text("▶", color = if (enabled) Lab.colors.onAccent else Lab.colors.muted, fontSize = 19.sp) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Small(MisheardCopy.label(side), strong = true)
            Text(markedText(parts), color = Lab.colors.ink, fontSize = 22.sp, lineHeight = 31.sp)
            pair.pinyin(side).takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.accent, fontSize = 16.sp, lineHeight = 22.sp) }
            pair.english(side)?.takeIf { it.isNotBlank() }?.let { Small(it) }
        }
    }
}

// ---------------------------------------------------------------- 3: which one is it?

@Composable
private fun TestStep(state: MisheardSheetState, round: MisheardRoundState) {
    LaunchedEffect(round.done) { if (round.done) state.testDone() }
    SheetScaffold(footer = {
        SecondaryPill("Stop", Modifier.weight(1f).height(52.dp).testTag(MisheardTags.STOP)) { state.stopTest() }
    }) { WhichOne(round) }
}

/** One question: a clip plays, he taps the sentence he heard; right goes on by itself, a miss waits for Next. */
@Composable
fun WhichOne(round: MisheardRoundState, modifier: Modifier = Modifier) {
    val q = round.current ?: return
    val pair = round.pair ?: return
    val picked = round.picked
    LaunchedEffect(round.showing, round.isRight) {
        if (round.isRight) {
            delay(MISHEARD_RIGHT_ADVANCE_MS)
            round.next()
        }
    }
    Column(modifier.fillMaxWidth().testTag(MisheardTags.QUIZ), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Which one is it?", Modifier.weight(1f), color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Text("${round.index + 1} / ${round.questions.size}", Modifier.testTag(MisheardTags.PROGRESS), color = Lab.colors.muted, fontSize = 16.sp)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill("▶ Replay", Modifier.weight(1f).height(60.dp).testTag(MisheardTags.REPLAY), enabled = !round.waiting) { round.replay() }
            SecondaryPill("🐢", Modifier.height(60.dp).semantics { contentDescription = "Play slower" }.testTag(MisheardTags.SLOW), enabled = !round.waiting) { round.replay(slow = true) }
        }
        val parts = Misheard.parts(pair.said, pair.heard)
        for (side in q.order) ChoiceTile(round, pair, side, if (side == Misheard.SAID) parts.said else parts.heard)
        Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag(MisheardTags.VERDICT), verticalAlignment = Alignment.CenterVertically) {
            if (picked == null) {
                Text(round.note, color = Lab.colors.muted, fontSize = 15.sp)
            } else if (!round.isRight) {
                Text(MisheardCopy.WRONG, Modifier.weight(1f), color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 22.sp)
                Spacer(Modifier.width(10.dp))
                PrimaryPill("Next", Modifier.height(52.dp).testTag(MisheardTags.NEXT)) { round.next() }
            } else {
                Text("✓ Right", color = ResultColors.ink(ResultState.RIGHT), fontSize = 17.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun ChoiceTile(round: MisheardRoundState, pair: MisheardPair, side: String, parts: List<MisheardPart>) {
    val answered = round.picked != null
    val isAnswer = answered && side == round.current?.played
    val isMiss = answered && !isAnswer && side == round.picked
    val haptic = LocalHapticFeedback.current
    val shape = RoundedCornerShape(16.dp)
    val state = if (isAnswer) ResultState.RIGHT else ResultState.WRONG
    val playing = round.player.playing == MisheardPlayer.key(pair, side)
    val pop by animateFloatAsState(if (isAnswer) 1.02f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy), label = "pop")
    Box(
        Modifier.fillMaxWidth().heightIn(min = 84.dp)
            .then(if (isAnswer && round.isRight) Modifier.rightMoment(RightMoment.QUESTION, key = round.showing, feel = true) else Modifier)
            .scale(pop)
            // After a miss either one can be heard again; after a right one it moves on.
            .bouncyClickable(!round.isRight && !round.waiting, 0.97f) {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                round.pick(side)
            }
            .clip(shape)
            .background(if (isAnswer || isMiss) ResultColors.tone(state).copy(alpha = 0.15f) else Lab.colors.card)
            .border(2.dp, if (isAnswer || isMiss) ResultColors.tone(state) else if (playing) Lab.colors.accent else Lab.colors.cardBorder, shape)
            .semantics { if (answered) stateDescription = if (isAnswer) "This is the one" else "Not this one" }
            .testTag("${MisheardTags.CHOICE}-$side"),
        contentAlignment = Alignment.CenterStart,
    ) {
        Column(Modifier.padding(start = 14.dp, end = 38.dp, top = 10.dp, bottom = 10.dp)) {
            Text(markedText(parts), color = Lab.colors.ink, fontSize = 22.sp, lineHeight = 31.sp)
            Text(pair.pinyin(side), color = Lab.colors.muted, fontSize = 16.sp, lineHeight = 22.sp)
        }
        if (isAnswer || isMiss) Text(
            if (isAnswer) "✓" else "✗", Modifier.align(Alignment.TopEnd).padding(horizontal = 12.dp, vertical = 8.dp),
            color = ResultColors.ink(state), fontWeight = FontWeight.ExtraBold, fontSize = 20.sp,
        )
    }
}
