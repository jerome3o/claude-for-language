package dev.jeromeswannack.chineselearning.lab.ui.podcasts

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.shadow.Shadow
import dev.jeromeswannack.chineselearning.lab.data.api.PodcastSegmentDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import dev.jeromeswannack.chineselearning.lab.ui.study.SpokenResultRow
import dev.jeromeswannack.chineselearning.lab.ui.study.YouSaidFailed
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 🎤 Say it on a podcast segment (docs/PODCASTS.md "Say it"): the Coach's "Practise saying it" mechanics
 * (core CoachPractise: the take tidied and checked like a spoken answer, the compact "You said" row with the
 * characters that differ marked) on the segment's Chinese — a round 🎤 beside the segment's ▶, the result
 * inside the card under the English. ONE take at a time for the whole episode, so one recorder: the
 * screen holds it ([rememberEpisodePractise]) and each card reads its own [SegmentPractiseUi]. Nothing is
 * stored. The microphone opening pauses the episode (PlaybackBus.micOpen → EpisodeViewModel) and it stays
 * paused after the result until he presses play.
 */

/** What one segment's 🎤 shows (stateless, so every state renders in screenshot tests). */
data class SegmentPractiseUi(
    /** idle | listening | finishing | failed */
    val phase: String = "idle",
    val failure: String? = null,
    /** Why 🎤 can't record (CoachPractise.blockNote), on the segment last tapped. */
    val note: String? = null,
    val micEnabled: Boolean = true,
    val finalText: String = "",
    val partialText: String = "",
    val result: CoachPractise.Practised? = null,
)

/** The episode's one practise recorder, per segment index. */
class EpisodePractise(
    private val state: (Int) -> SegmentPractiseUi,
    /** 🎤 on segment i: start a take (or stop the one running). */
    val onMic: (Int) -> Unit = {},
    /** A tap on segment i's card while it records stops the take (true = it did; the tap reveals nothing). */
    val stopIfListening: (Int) -> Boolean = { false },
    val onRetryUpload: () -> Unit = {},
) {
    fun ui(i: Int): SegmentPractiseUi = state(i)

    companion object {
        /** Screenshot tests: fixed states per segment, no recorder. */
        fun preview(states: Map<Int, SegmentPractiseUi>) = EpisodePractise({ states[it] ?: SegmentPractiseUi() })
    }
}

@Composable
fun rememberEpisodePractise(segments: List<PodcastSegmentDto>, onStart: () -> Unit): EpisodePractise {
    val app = LocalContext.current.applicationContext as? LabApp
    val controller = rememberVoiceDictation("podcast_segment", autoSubmit = true)
    val dictation by controller.ui.collectAsState()
    var active by remember { mutableStateOf<Int?>(null) }
    val results = remember { mutableStateMapOf<Int, CoachPractise.Practised>() }
    val segs by rememberUpdatedState(segments)
    val start by rememberUpdatedState(onStart)
    fun report(outcome: String) {
        app?.analytics?.track("coach.practise_say", mapOf("result" to outcome, "other" to false, "surface" to "podcast_segment"))
    }
    val voice = rememberVoiceFirstActions(controller, value = "", onFill = {}) { answer ->
        val i = active ?: return@rememberVoiceFirstActions
        val target = segs.getOrNull(i)?.text ?: return@rememberVoiceFirstActions
        val p = CoachPractise.practise(answer.text, target)
        results[i] = p
        report(CoachPractise.outcome(p, null))
        if (p.result.accepted) app?.haptics?.correct() else app?.haptics?.tick()
    }
    // A take that gave nothing is reported once (a result is reported when it lands).
    LaunchedEffect(dictation.phase, dictation.failure) {
        if (dictation.phase == "failed" && active != null) report(CoachPractise.outcome(null, dictation.failure))
    }
    val micEnabled = CoachPractise.micEnabled(dictation.blocked)
    return EpisodePractise(
        state = { i ->
            if (i == active) SegmentPractiseUi(
                dictation.phase, dictation.failure, CoachPractise.blockNote(dictation.blocked), micEnabled,
                dictation.finalText, dictation.partialText, results[i],
            ) else SegmentPractiseUi(micEnabled = micEnabled, result = results[i])
        },
        onMic = { i ->
            when {
                dictation.phase == "finishing" -> Unit
                dictation.phase == "listening" -> controller.stop()
                // Offline / no microphone: say why on this segment, record nothing.
                !micEnabled -> active = i
                else -> {
                    active = i
                    results.remove(i)
                    start()
                    voice.say()
                }
            }
        },
        stopIfListening = { i -> if (i == active && dictation.phase == "listening") { controller.stop(); true } else false },
        onRetryUpload = controller::retryUpload,
    )
}

/** The round 🎤 beside a segment's ▶ — same size and style; ⏹ while it records. */
@Composable
fun SegmentMicButton(i: Int, ui: SegmentPractiseUi, onClick: () -> Unit) {
    val listening = ui.phase == "listening"
    val finishing = ui.phase == "finishing"
    val pulse = rememberInfiniteTransition(label = "segMic")
    val s by pulse.animateFloat(1f, if (listening) 1.08f else 1f, infiniteRepeatable(tween(650), RepeatMode.Reverse), label = "segMicPulse")
    Box(
        Modifier.size(44.dp).scale(s).clip(CircleShape).background(if (listening) Palette.Again else Lab.colors.accentSoft)
            .alpha(if (ui.micEnabled || listening) 1f else 0.45f)
            .bouncyClickable(enabled = !finishing, pressedScale = 0.9f, onClick = onClick)
            .semantics { contentDescription = if (listening) "${CoachPractise.STOP} — check what I said" else "Say segment ${i + 1}" }
            .testTag(EpisodeTags.segmentMic(i)),
        contentAlignment = Alignment.Center,
    ) {
        when {
            finishing -> CircularProgressIndicator(Modifier.size(18.dp), color = Lab.colors.accent, strokeWidth = 2.dp, trackColor = Lab.colors.accent.copy(alpha = 0.2f))
            listening -> Icon(Icons.Filled.Stop, null, tint = Color.White)
            else -> Icon(Icons.Filled.Mic, null, tint = Lab.colors.accent)
        }
    }
}

/** Under the English: the words as they're heard, then the "You said" row (+ how much of a long segment was right). */
@Composable
fun SegmentPractiseResult(i: Int, hanzi: String, ui: SegmentPractiseUi, onRetryUpload: () -> Unit) {
    val listening = ui.phase == "listening"
    val finishing = ui.phase == "finishing"
    val failed = ui.phase == "failed"
    val r = ui.result
    if (!listening && !finishing && !failed && r == null && ui.note == null) return
    Column(Modifier.fillMaxWidth().padding(top = 4.dp).testTag(EpisodeTags.practise(i)), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (listening || finishing) {
            Box(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).padding(horizontal = 12.dp, vertical = 10.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (finishing) Text(CoachPractise.CHECKING, color = Lab.colors.muted, fontSize = 14.sp)
                else if (ui.finalText.isEmpty() && ui.partialText.isEmpty()) Text("Listening… say the segment · 🎤 again to stop", color = Lab.colors.muted, fontSize = 14.sp)
                else Text(
                    buildAnnotatedString {
                        append(ui.finalText)
                        pushStyle(SpanStyle(color = Lab.colors.muted))
                        append(ui.partialText)
                        pop()
                    },
                    color = Lab.colors.ink, fontSize = 18.sp,
                )
            }
        }
        if (r != null && !listening && !finishing) {
            Box(Modifier.testTag(EpisodeTags.practiseResult(i))) { SpokenResultRow(r.said, hanzi, r.verdict) }
            // The same score line as 🗣 Shadow (Watch / My audio): every take, "✓ 100% — well said" or "≈ 82% of the line right".
            Text(
                Shadow.scoreLine(Shadow.score(hanzi, r.said, r.result.accepted), r.result.accepted),
                color = if (r.result.accepted) Palette.Good else Lab.colors.muted, fontSize = 14.sp,
                modifier = Modifier.testTag(EpisodeTags.practiseScore(i)),
            )
        }
        if (failed && ui.failure != "empty") YouSaidFailed("Or record it again", onRetryUpload)
        if (failed && ui.failure == "empty") Text(CoachPractise.EMPTY, color = Lab.colors.muted, fontSize = 14.sp)
        if (ui.note != null && !listening) Text(ui.note, color = Lab.colors.muted, fontSize = 14.sp)
    }
}
