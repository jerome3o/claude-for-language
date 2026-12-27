package dev.jeromeswannack.chineselearning.lab.ui.coach

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.ui.editor.LessonSpeaker
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import dev.jeromeswannack.chineselearning.lab.ui.study.SpokenResultRow
import dev.jeromeswannack.chineselearning.lab.ui.study.YouSaidFailed
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** Test tags of the practise row (suffixed with the row's own tag). */
object CoachPractiseTags {
    const val ROOT = "coach-practise"
    fun listen(tag: String) = "$tag-listen"
    fun mic(tag: String) = "$tag-mic"
    fun live(tag: String) = "$tag-live"
    fun result(tag: String) = "$tag-result"
    fun retry(tag: String) = "$tag-retry"
    fun empty(tag: String) = "$tag-empty"
    fun blocked(tag: String) = "$tag-blocked"
    fun other(tag: String) = "$tag-other"
    fun memory(tag: String) = "$tag-memory"
    fun show(tag: String) = "$tag-show"
}

/** What the practise row shows (stateless, so every state renders in screenshot tests). */
data class PractiseUi(
    /** idle | listening | finishing | failed */
    val phase: String = "idle",
    val failure: String? = null,
    val blocked: String? = null,
    val finalText: String = "",
    val partialText: String = "",
    val result: CoachPractise.Practised? = null,
    /** The sentence [result] was judged against when that was another version shown with this one. */
    val otherVersion: String? = null,
)

/**
 * The row's words and options: the coach's "🎤 Practise saying it" by default; the word recap's
 * "🎤 Say it" has its own label / listening line and no ▶ (the question side would give the word away).
 */
data class PractiseLabels(
    val label: String = CoachPractise.LABEL,
    val listening: String = CoachPractise.LISTENING,
    val showListen: Boolean = true,
    /** The button once a take was judged (the lesson's practice row says "🎤  Say it again", never the official Try again). */
    val again: String = "🔁  ${CoachPractise.AGAIN}",
) {
    companion object {
        val COACH = PractiseLabels()
    }
}

data class PractiseActions(
    val onListen: () -> Unit = {},
    val onMic: () -> Unit = {},
    val onRetryUpload: () -> Unit = {},
    /** 🙈: a take with the answer hidden ([PractiseMemory]). */
    val onMemory: () -> Unit = {},
    /** Gives up on that take: the answer comes back. */
    val onShow: () -> Unit = {},
)

/** 🙈 a second, smaller button: the same take with the answer hidden by the caller ([on]) until it is judged. */
class PractiseMemory(val on: Boolean, val label: String, val listening: String, val show: String, val onChange: (Boolean) -> Unit)

/**
 * A stop handle the card holds: a tap anywhere on the card stops a take (the web's "tap the card").
 * The practise row registers itself; the card's [practiseTapToStop] modifier calls it.
 */
class PractiseStop {
    internal var stop: (() -> Boolean)? = null
    fun stopIfListening(): Boolean = stop?.invoke() == true
}

/** Watches every press on the card without consuming it (word taps still open the explorer). */
fun Modifier.practiseTapToStop(stop: PractiseStop): Modifier = pointerInput(stop) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        stop.stopIfListening()
    }
}

/**
 * "🎤 Practise saying it" beside a coach answer's sentence (the web's PractiseSentence; core
 * [CoachPractise]): ▶ plays the sentence (the lessons' cache-first practice TTS, [LessonSpeaker]),
 * 🎤 records a take through the voice boxes' pipeline (live Soniox words while speaking, the upload
 * fallback, "Couldn't transcribe — tap to retry"); 🎤 again, Enter or a tap on the card stops; the
 * take is checked against the sentence and shown in the compact "You said" row
 * ([SpokenResultRow]), then 🔁 Try again. Nothing is stored.
 */
@Composable
fun PractiseSentenceRow(
    hanzi: String,
    tag: String = CoachPractiseTags.ROOT,
    stop: PractiseStop? = null,
    preview: PractiseUi? = null,
    /** Told about every checked take (a clip's speak scene settles on it). */
    onPractised: ((CoachPractise.Practised) -> Unit)? = null,
    labels: PractiseLabels = PractiseLabels.COACH,
    /** The voice pipeline's surface. */
    surface: String = "coach_practise",
    /** Every outcome ([CoachPractise.outcome]) for the caller's own event; null = `coach.practise_say`. */
    onOutcome: ((String) -> Unit)? = null,
    /** A take starts (🎤 tapped to record). */
    onStart: (() -> Unit)? = null,
    /** Its own haptic per take (off when the caller plays a StudyFeel instead: a lesson's Say it again). */
    haptics: Boolean = true,
    /**
     * The other versions shown with this sentence (a translation's alternatives, a check's correction + its
     * alternatives): a take far from this one that matches another is judged against that one
     * ([CoachPractise.practiseVersions]).
     */
    versions: List<String> = emptyList(),
    memory: PractiseMemory? = null,
) {
    if (preview != null) return PractiseRowContent(hanzi, preview, PractiseActions(onMemory = { memory?.onChange?.invoke(true) }, onShow = { memory?.onChange?.invoke(false) }), tag, labels, memory)
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp
    val scope = rememberCoroutineScope()
    val speaker = remember(app) { app?.let { LessonSpeaker(it, scope) } }
    DisposableEffect(speaker) { onDispose { speaker?.stop() } }
    val controller = rememberVoiceDictation(surface, autoSubmit = true)
    val dictation by controller.ui.collectAsState()
    var result by remember(hanzi) { mutableStateOf<CoachPractise.Practised?>(null) }
    var otherVersion by remember(hanzi) { mutableStateOf<String?>(null) }
    val target by rememberUpdatedState(hanzi)
    val others by rememberUpdatedState(versions)
    var lastOther by remember { mutableStateOf(false) }
    val recall by rememberUpdatedState(memory)
    val report by rememberUpdatedState<(String) -> Unit>(onOutcome ?: { o -> app?.analytics?.track("coach.practise_say", mapOf("result" to o, "other" to lastOther)); Unit })
    val voice = rememberVoiceFirstActions(controller, value = "", onFill = {}) { answer ->
        val v = CoachPractise.practiseVersions(answer.text, target, others)
        val p = v.practised
        result = p
        otherVersion = v.target.takeIf { v.other }
        lastOther = v.other
        onPractised?.invoke(p)
        report(CoachPractise.outcome(p, null))
        if (haptics) { if (p.result.accepted) app?.haptics?.correct() else app?.haptics?.tick() }
        recall?.takeIf { it.on }?.onChange?.invoke(false)
    }
    // No microphone after all: the answer comes back. Only when that happens now — 🙈 again after a refused microphone asks once more.
    LaunchedEffect(dictation.blocked) { if (dictation.blocked != null) recall?.takeIf { it.on }?.onChange?.invoke(false) }
    // A take that gave nothing is reported once (a result is reported when it lands).
    LaunchedEffect(dictation.phase, dictation.failure) {
        if (dictation.phase == "failed") { lastOther = false; report(CoachPractise.outcome(null, dictation.failure)) }
    }
    val listening by rememberUpdatedState(dictation.phase == "listening")
    DisposableEffect(stop, controller) {
        stop?.stop = { if (listening) { controller.stop(); true } else false }
        onDispose { stop?.stop = null }
    }
    val take = { result = null; otherVersion = null; onStart?.invoke(); voice.say() }
    PractiseRowContent(
        hanzi,
        PractiseUi(dictation.phase, dictation.failure, dictation.blocked, dictation.finalText, dictation.partialText, result, otherVersion),
        PractiseActions(
            onListen = { speaker?.speak(hanzi) },
            onMic = {
                when (dictation.phase) {
                    "listening" -> controller.stop()
                    "finishing" -> Unit
                    else -> take()
                }
            },
            onRetryUpload = controller::retryUpload,
            onMemory = { memory?.onChange?.invoke(true); take() },
            onShow = { controller.cancel(); memory?.onChange?.invoke(false) },
        ),
        tag,
        labels,
        memory,
    )
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun PractiseRowContent(hanzi: String, ui: PractiseUi, actions: PractiseActions, tag: String = CoachPractiseTags.ROOT, labels: PractiseLabels = PractiseLabels.COACH, memory: PractiseMemory? = null) {
    val hiding = memory?.on == true
    val listening = ui.phase == "listening"
    val finishing = ui.phase == "finishing"
    val failed = ui.phase == "failed"
    val micEnabled = CoachPractise.micEnabled(ui.blocked) && !finishing
    val note = CoachPractise.blockNote(ui.blocked)
    // The answer went away above this row / came back: keep the row in view.
    val view = remember { BringIntoViewRequester() }
    var wasHiding by remember { mutableStateOf(hiding) }
    LaunchedEffect(hiding) {
        if (wasHiding == hiding) return@LaunchedEffect
        wasHiding = hiding
        withFrameNanos {}
        withFrameNanos {}
        view.bringIntoView()
    }
    Column(Modifier.bringIntoViewRequester(view).fillMaxWidth().padding(top = 6.dp).testTag(tag), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            // ▶ the sentence.
            if (labels.showListen) Box(
                Modifier.size(44.dp).clip(CircleShape).border(1.5.dp, Lab.colors.accent.copy(alpha = 0.5f), CircleShape)
                    .bouncyClickable(true, 0.9f, role = Role.Button, onClick = actions.onListen)
                    .semantics { contentDescription = "${CoachPractise.LISTEN}: $hanzi" }
                    .testTag(CoachPractiseTags.listen(tag)),
                contentAlignment = Alignment.Center,
            ) { Text("▶", color = Lab.colors.accent, fontSize = 16.sp) }
            // 🎤 Practise saying it / ⏹ Stop / 🔁 Try again.
            val bg = if (listening) Palette.Again else Color.Transparent
            val fg = if (listening) Color.White else Lab.colors.accent
            val pulse = rememberInfiniteTransition(label = "practise")
            val s by pulse.animateFloat(1f, if (listening) 1.03f else 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "pulse")
            val shape = RoundedCornerShape(22.dp)
            Row(
                Modifier.weight(1f).heightIn(min = 44.dp).scale(s).clip(shape).background(bg)
                    .then(if (listening) Modifier else Modifier.border(1.5.dp, Lab.colors.accent.copy(alpha = if (micEnabled) 0.5f else 0.2f), shape))
                    .bouncyClickable(micEnabled, 0.96f, role = Role.Button, onClick = actions.onMic)
                    .onPreviewKeyEvent { e -> if (listening && e.type == KeyEventType.KeyUp && (e.key == Key.Enter || e.key == Key.NumPadEnter)) { actions.onMic(); true } else false }
                    .semantics { contentDescription = if (listening) "${CoachPractise.STOP} — check what I said" else if (hiding) labels.label else "${labels.label}: $hanzi" }
                    .testTag(CoachPractiseTags.mic(tag))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (finishing) {
                    CircularProgressIndicator(Modifier.size(16.dp), color = Lab.colors.accent, strokeWidth = 2.dp, trackColor = Lab.colors.accent.copy(alpha = 0.2f))
                    Spacer(Modifier.width(8.dp))
                }
                val label = when {
                    finishing -> CoachPractise.CHECKING
                    listening -> "⏹  ${CoachPractise.STOP}"
                    ui.result != null || failed -> labels.again
                    else -> "🎤  ${labels.label}"
                }
                Text(label, color = if (micEnabled || listening) fg else Lab.colors.muted, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            }
            if (memory != null && !hiding && !listening && !finishing) Box(
                Modifier.heightIn(min = 44.dp).clip(shape).border(1.5.dp, Lab.colors.accent.copy(alpha = if (micEnabled) 0.5f else 0.2f), shape)
                    .bouncyClickable(micEnabled, 0.96f, role = Role.Button, onClick = actions.onMemory)
                    .testTag(CoachPractiseTags.memory(tag)).padding(horizontal = 12.dp, vertical = 10.dp),
                contentAlignment = Alignment.Center,
            ) { Text("🙈 ${memory.label}", color = if (micEnabled) Lab.colors.accent else Lab.colors.muted, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1) }
        }
        AnimatedVisibility(listening, enter = fadeIn() + expandVertically()) {
            Box(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint)
                    .padding(horizontal = 12.dp, vertical = 10.dp).testTag(CoachPractiseTags.live(tag)),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (ui.finalText.isEmpty() && ui.partialText.isEmpty()) Text(if (hiding) memory!!.listening else labels.listening, color = Lab.colors.muted, fontSize = 14.sp)
                else Text(
                    androidx.compose.ui.text.buildAnnotatedString {
                        append(ui.finalText)
                        pushStyle(androidx.compose.ui.text.SpanStyle(color = Lab.colors.muted))
                        append(ui.partialText)
                        pop()
                    },
                    color = Lab.colors.ink, fontSize = 18.sp,
                )
            }
        }
        val r = ui.result
        if (r != null && !listening && !finishing) {
            Box(Modifier.testTag(CoachPractiseTags.result(tag))) { SpokenResultRow(r.said, ui.otherVersion ?: hanzi, r.verdict) }
            ui.otherVersion?.let { other ->
                Text("${CoachPractise.OTHER_VERSION} $other", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag(CoachPractiseTags.other(tag)))
            }
        }
        if (failed && ui.failure != "empty") Box(Modifier.testTag(CoachPractiseTags.retry(tag))) { YouSaidFailed("Or record it again", actions.onRetryUpload) }
        if (failed && ui.failure == "empty") Text(CoachPractise.EMPTY, color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag(CoachPractiseTags.empty(tag)))
        if (note != null && !listening) Text(note, color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag(CoachPractiseTags.blocked(tag)))
        if (memory != null && hiding) Text(
            memory.show, color = Lab.colors.muted, fontSize = 14.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline,
            modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).bouncyClickable(role = Role.Button, onClick = actions.onShow).padding(vertical = 12.dp).testTag(CoachPractiseTags.show(tag)),
        )
    }
}
