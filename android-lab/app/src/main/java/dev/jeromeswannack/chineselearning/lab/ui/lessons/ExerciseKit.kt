package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.platform.testTag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswers
import dev.jeromeswannack.chineselearning.lab.ui.study.AnswerDiffView
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.LessonWord
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * The small pieces every exercise view shares — the Compose twins of the practice-page
 * classes the web's lesson-exercises.tsx / practice-exercises.tsx use (phase-label,
 * translate-prompt, contrast-option, result-banner, translate-ref, exercise-actions…).
 */

val Violet = Color(0xFF8B5CF6)

/** `phase-label`: the small uppercase heading of an exercise. */
@Composable
fun PhaseLabel(text: String) {
    Text(
        text.uppercase(),
        color = Violet,
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        letterSpacing = 1.sp,
        modifier = Modifier.fillMaxWidth(),
        textAlign = TextAlign.Center,
    )
}

/** `translate-prompt`: the big instruction / English to work from. */
@Composable
fun PromptText(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.titleLarge, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = modifier.fillMaxWidth())
}

/** `contrast-context`: a situation / question in a soft box. */
@Composable
fun ContextBox(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodyLarge,
        color = Lab.colors.ink,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Lab.colors.faint).padding(14.dp),
    )
}

/** `result-explanation` / `describe-task`: a muted line. */
@Composable
fun Explanation(text: String, modifier: Modifier = Modifier, center: Boolean = true) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, textAlign = if (center) TextAlign.Center else TextAlign.Start, modifier = modifier.fillMaxWidth())
}

/**
 * `result-banner`: ✓ Correct / ✗ Not quite, popping in with a spring. [partial] = partly right ("3/5 right", matched with
 * misses): the homework stack's card shows it as close. On the stack's card the card owns the burst ([LocalCardVerdict]).
 */
@Composable
fun ResultBanner(correct: Boolean, text: String, partial: Boolean = false) {
    val onCard = LocalCardVerdict.current != null
    if (onCard) CardVerdict(dev.jeromeswannack.chineselearning.lab.core.HomeworkStack.bannerSignal(correct, partial))
    AnimatedVisibility(true, enter = scaleIn(spring(dampingRatio = Spring.DampingRatioMediumBouncy)) + fadeIn()) {
        val color = if (correct) Palette.Good else Palette.Again
        androidx.compose.foundation.layout.Box(Modifier.fillMaxWidth()) {
            Text(
                text,
                color = color,
                fontWeight = FontWeight.Bold,
                fontSize = 18.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(color.copy(alpha = 0.12f)).padding(vertical = 12.dp, horizontal = 14.dp),
            )
            // A right answer: a small burst from the banner (core LessonFeedback; the feel itself played at the check).
            if (correct && !onCard) dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst(
                key = text, colors = Palette.Confetti,
                modifier = Modifier.matchParentSize().testTag(LessonFeedbackTags.BURST),
            )
        }
    }
}

/**
 * `exercise-actions`: one or two pills, full width. Under a take lock (the mini-lesson player, ui/kit/TakeLock.kt)
 * while a 🎤 take records, a primary row (Check / Continue / Got it / Show answer / Done) is ONE "■ Stop recording"
 * in its place that stops the take and never advances; a [secondary] row (▶ Play, Listen back, one question's own
 * buttons) stays where it is, greyed and untappable.
 */
@Composable
fun ActionRow(secondary: Boolean = false, content: @Composable RowScope.() -> Unit) {
    val lock = dev.jeromeswannack.chineselearning.lab.ui.kit.LocalTakeLock.current
    val footer = lock?.footer ?: "proceed"
    val base = Modifier.fillMaxWidth().padding(top = 4.dp)
    when {
        footer == "proceed" -> Row(base, horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically, content = content)
        secondary -> Box(base.testTag(dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLockTags.MUTED)) {
            Row(Modifier.fillMaxWidth().alpha(0.4f), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically, content = content)
            // Swallows every tap on the greyed row.
            Box(Modifier.matchParentSize().pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent().changes.forEach { it.consume() } } })
        }
        else -> Box(base) { dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLockStopButton(recording = footer == "stop", onStop = { lock?.stop() }) }
    }
}

@Composable
fun RowScope.Primary(label: String, enabled: Boolean = true, onClick: () -> Unit) =
    PrimaryPill(label, Modifier.weight(1f).heightIn(min = 54.dp), enabled = enabled, onClick = onClick)

@Composable
fun RowScope.Secondary(label: String, enabled: Boolean = true, onClick: () -> Unit) =
    SecondaryPill(label, Modifier.weight(1f).heightIn(min = 54.dp), enabled = enabled, onClick = onClick)

/**
 * `translate-ref` (web `FeedbackSentence`): a model sentence on an answer screen — every word tappable into the
 * language explorer (the device segmenter), ▶ to hear the exercise's clip again ([ReplayButton]), then its pinyin /
 * English. [missedBy] = his answer: the characters it missed are marked (the other half of the device's diff).
 */
@Composable
fun Reference(sentence: LessonSentence, env: ExerciseEnv, label: String? = null, missedBy: String? = null, exerciseType: String = "lesson", tag: String = "lesson-feedback-sentence") {
    // The model sentence is on the answer side: the stack's card turns round (nothing elsewhere).
    CardVerdict(dev.jeromeswannack.chineselearning.lab.core.HomeworkStack.SHOWN)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label != null) Explanation(label)
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card)
                .border(1.dp, Lab.colors.outline, RoundedCornerShape(18.dp))
                .padding(horizontal = 16.dp, vertical = 14.dp)
                .testTag(tag),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), modifier = Modifier.fillMaxWidth()) {
                val segments = androidx.compose.runtime.remember(sentence.hanzi, dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.of(sentence.hanzi) != null) {
                    dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.of(sentence.hanzi)?.map { dev.jeromeswannack.chineselearning.lab.core.explorer.WordSegmentInput(it.text, it.pinyin, it.gloss) }
                }
                val marks = androidx.compose.runtime.remember(sentence.hanzi, missedBy) {
                    missedBy?.takeIf { it.isNotBlank() }?.let { a -> dev.jeromeswannack.chineselearning.lab.core.LessonFeedback.markedChars(a, sentence.hanzi, "model").map { !it.hit } }
                }
                dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorableText(
                    sentence.hanzi,
                    source = "lesson",
                    segments = segments,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Medium,
                    textAlign = TextAlign.Center,
                    marks = marks,
                    markStyle = SpanStyle(color = Palette.Again, background = Palette.Again.copy(alpha = 0.12f), textDecoration = TextDecoration.Underline),
                    modifier = Modifier.weight(1f, fill = false).then(if (marks != null) Modifier.testTag("lesson-marked-model") else Modifier),
                )
                if (hasHanText(sentence.hanzi)) ReplayButton(sentence.hanzi, env, exerciseType)
            }
            sentence.pinyin?.takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.accent, fontSize = 15.sp, textAlign = TextAlign.Center) }
            sentence.english?.takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center) }
        }
    }
}

/**
 * The self-assessment buttons with the question above them, by ONE rule (core SelfAssessRule = shared/lesson/selfAssess.ts;
 * web SelfAssessButtons): [suggested] = Claude's answer check suggests one (true = yes, false = no) — it is ringed AND the
 * filled (primary) one; while Claude [checking], neither is filled; clearly wrong (Claude [verdict] `wrong`, or no verdict
 * and the device's "Quite different from the answer" — [far]) → ✗ alone, filled, full width, and a quiet "I think I was
 * right" link that asks first (no big ✓ to hit by accident). The learner still decides.
 */
@Composable
fun SelfAssess(
    question: String,
    no: String = "✗ Not quite",
    yes: String = "✓ Got it",
    suggested: Boolean? = null,
    verdict: String? = null,
    checking: Boolean = false,
    far: Boolean = false,
    exerciseType: String = "lesson",
    onAnswer: (Boolean) -> Unit,
) {
    if (question.isNotEmpty()) Explanation(question)
    val view = dev.jeromeswannack.chineselearning.lab.core.SelfAssessRule.view(suggested?.let { if (it) "got_it" else "missed_it" }, verdict, checking, far)
    val ring = Modifier.border(3.dp, Violet.copy(alpha = 0.55f), RoundedCornerShape(22.dp))
    if (!view.gotIt) {
        var asking by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(false) }
        ActionRow { PrimaryPill(no, Modifier.weight(1f).heightIn(min = 54.dp).then(ring).testTag(SelfAssessTags.MISSED)) { onAnswer(false) } }
        if (!asking) {
            Text(
                dev.jeromeswannack.chineselearning.lab.core.SelfAssessRule.DISPUTE, color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).bouncyClickable(onClick = {
                    asking = true
                    dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.self_assess_dispute", mapOf("exercise_type" to exerciseType, "step" to "asked"))
                }).padding(vertical = 12.dp).testTag(SelfAssessTags.DISPUTE),
            )
        } else {
            Column(Modifier.fillMaxWidth().testTag(SelfAssessTags.DISPUTE_ASK), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(dev.jeromeswannack.chineselearning.lab.core.SelfAssessRule.DISPUTE_ASK, color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center)
                SecondaryPill(dev.jeromeswannack.chineselearning.lab.core.SelfAssessRule.DISPUTE_YES, Modifier.heightIn(min = 44.dp).testTag(SelfAssessTags.DISPUTE_YES)) {
                    dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.self_assess_dispute", mapOf("exercise_type" to exerciseType, "step" to "confirmed"))
                    onAnswer(true)
                }
            }
        }
        return
    }
    ActionRow {
        val noMod = Modifier.weight(1f).heightIn(min = 54.dp).then(if (suggested == false) ring else Modifier).testTag(SelfAssessTags.MISSED)
        val yesMod = Modifier.weight(1f).heightIn(min = 54.dp).then(if (suggested == true) ring else Modifier).testTag(SelfAssessTags.GOT)
        if (view.primary == "missed_it") PrimaryPill(no, noMod) { onAnswer(false) } else SecondaryPill(no, noMod) { onAnswer(false) }
        if (view.primary == "got_it") PrimaryPill(yes, yesMod) { onAnswer(true) } else SecondaryPill(yes, yesMod) { onAnswer(true) }
    }
}

object SelfAssessTags {
    const val MISSED = "lesson-missed-it"
    const val GOT = "lesson-got-it"
    const val DISPUTE = "lesson-dispute"
    const val DISPUTE_ASK = "lesson-dispute-ask"
    const val DISPUTE_YES = "lesson-dispute-yes"
}

/** `contrast-option`: one choice; turns green / red once answered. */
@Composable
fun OptionButton(
    hanzi: String,
    state: OptionState,
    pinyin: String? = null,
    english: String? = null,
    enabled: Boolean = true,
    big: Boolean = true,
    /** Answered: the hanzi is words to explore with a ▶ to hear it again (web `AnsweredOption`); null = plain. */
    explore: ExerciseEnv? = null,
    exerciseType: String = "lesson",
    onClick: () -> Unit,
) {
    val border by animateColorAsState(
        when (state) { OptionState.Correct -> Palette.Good; OptionState.Wrong -> Palette.Again; OptionState.Selected -> Lab.colors.accent; OptionState.Idle -> Lab.colors.outline },
        label = "option",
    )
    val bg = when (state) { OptionState.Correct -> Palette.Good.copy(alpha = 0.10f); OptionState.Wrong -> Palette.Again.copy(alpha = 0.10f); OptionState.Selected -> Lab.colors.accentSoft; OptionState.Idle -> Lab.colors.card }
    Column(
        Modifier.fillMaxWidth().heightIn(min = 56.dp)
            .bouncyClickable(enabled, 0.97f, onClick = onClick)
            .clip(RoundedCornerShape(16.dp)).background(bg).border(2.dp, border, RoundedCornerShape(16.dp))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (explore != null && hasHanText(hanzi)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), modifier = Modifier.fillMaxWidth().testTag("lesson-answered-option")) {
                dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorableText(hanzi, source = "lesson", fontSize = if (big) 22.sp else 17.sp, textAlign = TextAlign.Center, modifier = Modifier.weight(1f, fill = false))
                ReplayButton(hanzi, explore, exerciseType, tag = "lesson-option-replay")
            }
        } else {
            Text(hanzi, fontSize = if (big) 22.sp else 17.sp, color = Lab.colors.ink, textAlign = TextAlign.Center)
        }
        pinyin?.takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.accent, fontSize = 14.sp, textAlign = TextAlign.Center) }
        english?.takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center) }
    }
}

enum class OptionState { Idle, Selected, Correct, Wrong }

/** A text answer box (16sp+ so the keyboard never zooms anything). */
@Composable
fun AnswerField(
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    singleLine: Boolean = false,
    enabled: Boolean = true,
    big: Boolean = false,
    onDone: (() -> Unit)? = null,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        enabled = enabled,
        placeholder = { Text(placeholder, color = Lab.colors.muted) },
        singleLine = singleLine,
        minLines = if (singleLine) 1 else 3,
        textStyle = MaterialTheme.typography.bodyLarge.copy(fontSize = if (big) 24.sp else 18.sp, color = Lab.colors.ink),
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = KeyboardOptions(imeAction = if (onDone != null) ImeAction.Done else ImeAction.Default),
        keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Lab.colors.accent,
            unfocusedBorderColor = Lab.colors.cardBorder,
            focusedContainerColor = Lab.colors.card,
            unfocusedContainerColor = Lab.colors.card,
            disabledContainerColor = Lab.colors.faint,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

/** `speak-transcript`: what the learner typed, green when it matches exactly. */
@Composable
fun YourAnswer(text: String, exact: Boolean, label: String = "Your answer", badge: String = "✓ Exact match", model: String? = null, note: String? = null) {
    val tint = if (exact) Palette.Good else Lab.colors.muted
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(if (exact) Palette.Good.copy(alpha = 0.10f) else Lab.colors.faint).padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = tint)
            if (exact) Text("  $badge", style = MaterialTheme.typography.labelMedium, color = Palette.Good, fontWeight = FontWeight.Bold)
        }
        if (exact || model.isNullOrBlank()) {
            Text(text, fontSize = 20.sp, color = Lab.colors.ink)
        } else {
            // The slim answer diff, at once (core AnswerDiff; docs/STUDY_SESSION.md "Answer feedback: one line and a
            // diff"): his answer lined up with the model answer, colour only — wrong rose, tone off amber, extra violet,
            // missing = the model's character in grey — and ONE line under it that says what differs.
            val diff = androidx.compose.runtime.remember(text, model) { dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.of(text, model) }
            val line = dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.summary(diff)
            dev.jeromeswannack.chineselearning.lab.ui.study.DiffMarkedText(diff.parts.map { dev.jeromeswannack.chineselearning.lab.ui.study.DiffCell(it.text, it.kind) }, 20.sp, tag = "lesson-marked-answer", label = dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.label(diff, line))
            Text(line, fontSize = 13.sp, color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 2.dp).testTag("lesson-answer-diff-line"))
        }
        // A neutral line (core LessonFeedback.answerMarks): e.g. the model answer's characters in another order.
        if (!note.isNullOrBlank()) Text(note, fontSize = 13.sp, color = Lab.colors.muted, modifier = Modifier.padding(top = 4.dp).testTag("lesson-answer-note"))
    }
}

/** `word-chips`: target words / hints; tap to hear. [marks] = used ✓ / missing ✗ after checking. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WordChips(words: List<LessonWord>, env: ExerciseEnv, marks: List<Boolean>? = null, heard: List<String?>? = null) {
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        words.forEachIndexed { i, w ->
            val mark = marks?.getOrNull(i)
            val tint = when (mark) { true -> Palette.Good; false -> Palette.Again; null -> Lab.colors.cardBorder }
            Column(
                Modifier.bouncyClickable { env.speak(w.hanzi) }.clip(RoundedCornerShape(14.dp)).background(Lab.colors.card)
                    .border(1.5.dp, tint, RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text((if (mark == true) "✓ " else if (mark == false) "✗ " else "") + w.hanzi, fontSize = 20.sp, color = Lab.colors.ink)
                w.pinyin?.takeIf { it.isNotBlank() }?.let { Text(it, fontSize = 12.sp, color = Lab.colors.accent) }
                w.english?.takeIf { it.isNotBlank() }?.let { Text(it, fontSize = 12.sp, color = Lab.colors.muted) }
                // A spoken word found by sound (core AnswerKey.spokenWordUse): ✓, and what the recogniser wrote.
                heard?.getOrNull(i)?.let { Text(dev.jeromeswannack.chineselearning.lab.core.AnswerKey.restoredHint(dev.jeromeswannack.chineselearning.lab.core.AnswerKey.RestoredSwap(0, w.hanzi, it)), fontSize = 11.sp, color = Lab.colors.muted, modifier = Modifier.testTag("word-chip-heard")) }
            }
        }
    }
}

/** `WrittenCheck`: a typed answer checked against the expected text (or the alternative it is), by its characters. */
data class WrittenCheck(val correct: Boolean, val text: String, val form: String, val summary: String)

/** `writtenCheck`: the verdict, the accepted form it is shown against, and what differs in one line (core AnswerDiff). */
fun writtenCheck(text: String, expected: String, alternatives: List<String> = emptyList()): WrittenCheck {
    val form = LessonAnswers.answerForm(text, expected, alternatives)
    val summary = dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.run { summary(of(text, form, written = true)) }
    return WrittenCheck(LessonAnswers.isHanziCorrect(text, expected, alternatives), text, form, summary)
}

/**
 * `CharDiffView`: the typed answer, marked against the expected text — the slim answer diff ([AnswerDiffView], judged
 * by the characters). The banner above says the verdict + what differs; the sentence itself follows (Reference).
 */
@Composable
fun CharDiffView(check: WrittenCheck) {
    if (check.text.isBlank()) { Text("(nothing written)", color = Lab.colors.muted, modifier = Modifier.testTag("char-diff-empty")); return }
    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 8.dp)) {
        AnswerDiffView(check.text, check.form, tag = "char-diff", written = true, showExpected = false, hideLine = true, saidLabel = "You wrote", whySurface = "lesson_write")
    }
}

/**
 * `ListenPlayButton`: the big replayable 🔊. Plays once when it first appears (the exercise
 * starts in the ear); the played text is never shown next to it.
 */
@Composable
fun ListenPlayButton(text: String, env: ExerciseEnv, autoPlay: Boolean = true, onPlay: () -> Unit = {}) {
    LaunchedEffect(Unit) { if (autoPlay) { env.speak(text); onPlay() } }
    val playing = env.playing == text
    val pulse by animateFloatAsState(if (playing) 1.08f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow), label = "pulse")
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            Modifier.size(112.dp).scale(pulse).bouncyClickable(pressedScale = 0.92f) { env.speak(text); onPlay() }.clip(CircleShape).background(Lab.colors.accentSoft),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.AutoMirrored.Filled.VolumeUp, "Play audio", Modifier.size(48.dp), tint = Lab.colors.accent)
        }
        Text("Tap to replay", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, modifier = Modifier.padding(top = 6.dp))
    }
}

/** Any Han character (the answer screen's Chinese: words to explore + ▶ only then). */
internal fun hasHanText(s: String): Boolean = s.codePoints().anyMatch { dev.jeromeswannack.chineselearning.lab.core.Known.isHan(it) }
