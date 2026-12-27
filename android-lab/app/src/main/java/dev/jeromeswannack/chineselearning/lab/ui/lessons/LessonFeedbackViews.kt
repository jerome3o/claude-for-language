package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.core.LessonFeedback
import androidx.compose.runtime.staticCompositionLocalOf
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseLabels
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseMemory
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseSentenceRow
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseUi
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * The answer screen's feedback pieces (core LessonFeedback = shared/lesson/feedback.ts; web
 * components/lessons/LessonFeedback.tsx; docs/STUDY_SESSION.md "Mini lessons" → "Feedback"):
 * a felt right answer with a SMALL confetti burst, and 🎤 Say it again — practice only, never scored.
 */

object LessonFeedbackTags {
    const val BURST = "lesson-feel-burst"
    fun sayAgain(kind: String) = "lesson-say-again-$kind"
}

/**
 * The card a lesson exercise sits on, told what it showed (core HomeworkStack "The card turns round"; web
 * components/lessons/CardVerdict.tsx; docs/HOMEWORK.md "Homework stack" → "The card turns round"). Only the 📚 homework
 * stack provides one: there the CARD turns round when the exercise shows its answer side and wears the verdict (a small
 * burst + the feel when right, a shake when wrong), so the exercise's pieces report to it instead of bursting / buzzing
 * themselves. Everywhere else it is null and every piece behaves as before.
 */
val LocalCardVerdict = staticCompositionLocalOf<((String) -> Unit)?> { null }

/** Tells the card [signal] (HomeworkStack.SHOWN / RIGHT / CLOSE / WRONG) when it appears or changes; nothing outside the stack. */
@Composable
fun CardVerdict(signal: String?) {
    val sink = LocalCardVerdict.current ?: return
    LaunchedEffect(signal, sink) { if (signal != null) sink(signal) }
}

/**
 * [content] with a moment's feel played once (per [key]) and its small burst over it. Wrap the verdict
 * itself (the banner, "You said", Claude's card) so the burst comes from there. On a card of the homework stack the
 * card owns a verdict's burst and feel ([LocalCardVerdict]): the moment is told to the card instead.
 */
@Composable
fun FeelBox(moment: String?, env: ExerciseEnv, celebrated: Boolean = false, key: Any = Unit, content: @Composable () -> Unit) {
    val owned = if (LocalCardVerdict.current != null) moment?.let { HomeworkStack.signalOfMoment(it) } else null
    val f = moment?.takeIf { owned == null }?.let { LessonFeedback.feel(it, celebrated) }
    LaunchedEffect(moment, key) { f?.feel?.let { env.feel(it) } }
    if (owned != null) CardVerdict(owned)
    Box(Modifier.fillMaxWidth()) {
        content()
        if (f?.confetti == true) ConfettiBurst(key = "$moment:$key", colors = Palette.Confetti, modifier = Modifier.matchParentSize().testTag(LessonFeedbackTags.BURST))
    }
}

/** The space between an exercise's parts (ExerciseView's column). */
private val ANSWER_GAP = 14.dp

/** 🙈 From memory (web `useRecall`): whether an exercise's answer side is hidden for a take. */
class Recall { var on by mutableStateOf(false) }

/**
 * The parts of an answer screen that would give the answer away (web `HiddenWhileRecalling`). Hidden, never taken away:
 * Claude's check, an open question and the celebrations stay as they were. The action row stays outside (it is
 * ■ Stop recording during a take).
 */
@Composable
fun HiddenWhileRecalling(recall: Recall, content: @Composable () -> Unit) {
    val hidden = recall.on
    Layout(content, if (hidden) Modifier.clearAndSetSemantics {} else Modifier) { measurables, constraints ->
        val gap = ANSWER_GAP.roundToPx()
        val parts = measurables.map { it.measure(constraints.copy(minHeight = 0)) }
        // Not placed = not drawn and not tappable, whatever it does meanwhile.
        if (hidden) return@Layout layout(0, 0) {}
        val seen = parts.filter { it.height > 0 }
        layout(seen.maxOfOrNull { it.width } ?: 0, seen.sumOf { it.height } + gap * (seen.size - 1).coerceAtLeast(0)) {
            var y = 0
            for (p in seen) { p.place(0, y); y += p.height + gap }
        }
    }
}

/**
 * 🎤 Say it again over [hanzi]: the coach's "Practise saying it" row (live transcription, the "You said" row),
 * its own words so it never reads as the official 🔁 Try again, and "Practice — doesn't change your score".
 * kind = answer | example | fix (Claude's corrected sentence). [recall] = also 🙈 From memory, on an exercise whose
 * question stays on screen: the same take with [HiddenWhileRecalling] hidden until it is judged. [preview] = a fixed state (screenshots).
 */
@Composable
fun SayItAgainRow(hanzi: String, exerciseType: String, kind: String = "answer", env: ExerciseEnv, preview: PractiseUi? = null, labelOverride: String? = null, recall: Recall? = null) {
    var bursts by remember(hanzi) { mutableIntStateOf(0) }
    val label = labelOverride ?: if (kind == "fix") LessonFeedback.SAY_AGAIN_FIX_LABEL else LessonFeedback.SAY_AGAIN_LABEL
    Box(Modifier.fillMaxWidth().testTag(LessonFeedbackTags.sayAgain(kind))) {
        Column(Modifier.fillMaxWidth()) {
            PractiseSentenceRow(
                hanzi = hanzi,
                tag = "lesson-say-$kind",
                preview = preview,
                labels = PractiseLabels(label = label, listening = "Listening… say it", showListen = false, again = "🎤  $label"),
                surface = "lesson_say_again",
                haptics = false,
                memory = recall?.let { r -> PractiseMemory(r.on, LessonFeedback.SAY_FROM_MEMORY_LABEL, LessonFeedback.SAY_FROM_MEMORY_LISTENING, LessonFeedback.SAY_FROM_MEMORY_SHOW) { r.on = it } },
                onOutcome = { o -> Analytics.track("lesson.say_again", mapOf("exercise_type" to exerciseType, "target" to kind, "result" to o, "memory" to (recall?.on == true))) },
                onPractised = { p ->
                    val f = LessonFeedback.feel(if (p.result.accepted) LessonFeedback.SAY_AGAIN_RIGHT else LessonFeedback.SAY_AGAIN_MISS)
                    f.feel?.let { env.feel(it) }
                    if (f.confetti) bursts++
                },
            )
            Text(
                LessonFeedback.SAY_AGAIN_NOTE,
                color = Lab.colors.muted,
                fontSize = 13.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
            )
        }
        if (bursts > 0) ConfettiBurst(key = "say-$hanzi-$bursts", colors = Palette.Confetti, modifier = Modifier.matchParentSize())
    }
}

/**
 * ▶ the exercise's clip again, as often as he likes (web `ReplayButton`; Jerome: "it doesn't allow me to replay the
 * AI audio"): the lesson's own cache-first speak, so it plays offline once prefetched. Not while a take records.
 */
@Composable
fun ReplayButton(hanzi: String, env: ExerciseEnv, exerciseType: String, tag: String = "lesson-replay") {
    val lock = dev.jeromeswannack.chineselearning.lab.ui.kit.LocalTakeLock.current
    val recording = lock?.phase == dev.jeromeswannack.chineselearning.lab.core.TakeLock.RECORDING
    Box(
        Modifier.size(44.dp).clip(CircleShape)
            .border(1.5.dp, Lab.colors.accent.copy(alpha = if (recording) 0.2f else 0.5f), CircleShape)
            .bouncyClickable(!recording, 0.9f, role = Role.Button) {
                env.speak(hanzi)
                Analytics.track("lesson.feedback_replay", mapOf("exercise_type" to exerciseType))
            }
            .semantics { contentDescription = "Play it again: $hanzi" }
            .testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text("▶", color = Lab.colors.accent.copy(alpha = if (recording) 0.35f else 1f), fontSize = 16.sp) }
}
