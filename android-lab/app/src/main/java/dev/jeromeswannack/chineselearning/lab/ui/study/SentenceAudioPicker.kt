package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ClipChoice
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.AudioChoicesDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Test tags of the voice + speed picker. */
object SentencePickTags {
    const val PICKER = "sentence-audio-picker"
    const val VOICE = "sentence-pick-voice" // + "-<index>"
    const val SPEED = "sentence-pick-speed"
    const val PREVIEW = "sentence-pick-preview"
    const val PLAY = "sentence-pick-play"
    const val RETRY = "sentence-pick-retry"
    const val USE = "sentence-pick-use"
    const val BACK = "sentence-pick-back"
    const val STATUS = "sentence-pick-status"
}

/** The picker's state (stateless view: screenshots draw any of them). */
data class PickerUi(
    val choices: AudioChoicesDto? = null,
    val voice: String? = null,
    val speed: Double = ClipChoice.DEFAULT_SPEED,
    /** The take on hand: its key, voice and speed. */
    val take: Triple<String, String, Double>? = null,
    /** loading | making | saving | null. */
    val busy: String? = null,
    val message: String? = null,
    val offline: Boolean = false,
    val listeningPct: Long? = null,
) {
    val fresh: Boolean get() = take != null && take.second == voice && take.third == speed
    val status: String get() = when {
        offline -> SentenceHistory.NEW_AUDIO_OFFLINE
        busy == "loading" -> ClipChoice.LOADING
        busy == "making" -> ClipChoice.MAKING
        busy == "saving" -> ClipChoice.SAVING
        message != null -> message
        take != null -> if (fresh) ClipChoice.READY else ClipChoice.STALE
        else -> ClipChoice.HINT
    }
}

class PickerActions(
    val onVoice: (String) -> Unit = {},
    val onSpeed: (Double) -> Unit = {},
    val onPreview: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onPlay: () -> Unit = {},
    val onUse: () -> Unit = {},
    val onBack: () -> Unit = {},
)

/**
 * 🔁 New audio → pick a voice and a speed for ONE sentence (docs/AUDIO.md "Pick the voice and speed"; the web's
 * components/study/SentenceAudioPicker.tsx): voice chips (every curated voice; the current one marked), a
 * generation-speed slider (slower … natural; starts at the card speed), ▶ Preview (a take, NOT the clip yet), ↻ Try
 * again, and ✓ Use this pinned in the sheet's footer ([LabFormSheet] → SheetScaffold). A take not used is thrown away
 * when the sheet closes.
 */
@Composable
fun SentenceAudioPickerSheet(hanzi: String, translation: String?, args: PickerArgs, offline: Boolean, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var ui by remember(args.sentenceId) { mutableStateOf(PickerUi(offline = offline, listeningPct = args.ops.listeningTargetPct())) }
    var takes by remember(args.sentenceId) { mutableIntStateOf(0) }
    var used by remember(args.sentenceId) { mutableStateOf(false) }
    val voiceIndex = { id: String? -> maxOf(0, ui.choices?.voices?.indexOfFirst { it.id == id } ?: 0) }

    suspend fun <T> step(run: suspend () -> T): PickOutcome<T> =
        if (offline) PickOutcome.Offline
        else try { PickOutcome.Ready(run()) } catch (e: CancellationException) { throw e } catch (e: Exception) { PickOutcome.of(e) }

    LaunchedEffect(args.sentenceId) {
        Analytics.track("study.sentence_audio_pick", mapOf("action" to "open", "outcome" to if (offline) "offline" else "ready", "where" to args.where))
        if (offline) return@LaunchedEffect
        ui = ui.copy(busy = "loading")
        when (val o = step { args.ops.choices(args.sentenceId) }) {
            is PickOutcome.Ready -> ui = ui.copy(
                busy = null, choices = o.value,
                voice = o.value.current_voice ?: o.value.voices.firstOrNull()?.id,
                speed = ClipChoice.snapSpeed(o.value.speed),
            )
            else -> ui = ui.copy(busy = null, message = PickOutcome.message(o))
        }
    }
    DisposableEffect(args.sentenceId) {
        onDispose {
            args.ops.stop()
            val last = ui.take?.first
            if (!used && last != null) {
                args.ops.discard(args.sentenceId, last)
                Analytics.track("study.sentence_audio_pick", mapOf("action" to "close", "outcome" to "ready", "where" to args.where, "takes" to takes))
            }
        }
    }

    fun make(action: String) {
        val voice = ui.voice ?: return
        if (ui.busy != null) return
        val speed = ui.speed
        val discard = ui.take?.first
        ui = ui.copy(busy = "making", message = null)
        val started = System.currentTimeMillis()
        scope.launch {
            val o = step { args.ops.preview(args.sentenceId, voice, speed, discard) }
            if (o is PickOutcome.Ready) takes++
            Analytics.track("study.sentence_audio_pick", mapOf("action" to action, "outcome" to o.outcome, "where" to args.where, "voice_index" to voiceIndex(voice), "speed_pct" to Math.round(speed * 100), "takes" to takes, "ms" to System.currentTimeMillis() - started))
            ui = if (o is PickOutcome.Ready) {
                args.ops.play(o.value.preview_key)
                ui.copy(busy = null, take = Triple(o.value.preview_key, o.value.voice, o.value.speed))
            } else ui.copy(busy = null, message = PickOutcome.message(o))
        }
    }

    fun use() {
        val take = ui.take ?: return
        if (ui.busy != null || !ui.fresh) return
        ui = ui.copy(busy = "saving", message = null)
        val started = System.currentTimeMillis()
        scope.launch {
            val o = step { args.ops.use(args.sentenceId, take.first) }
            Analytics.track("study.sentence_audio_pick", mapOf("action" to "use", "outcome" to o.outcome, "where" to args.where, "voice_index" to voiceIndex(take.second), "speed_pct" to Math.round(take.third * 100), "takes" to takes, "ms" to System.currentTimeMillis() - started))
            if (o is PickOutcome.Ready) {
                used = true
                args.onUsed(o.value)
            } else {
                ui = ui.copy(busy = null, message = PickOutcome.message(o), take = if (o is PickOutcome.Gone || o is PickOutcome.Changed) null else ui.take)
            }
        }
    }

    val actions = PickerActions(
        onVoice = { ui = ui.copy(voice = it) },
        onSpeed = { ui = ui.copy(speed = ClipChoice.snapSpeed(it)) },
        onPreview = { make("preview") },
        onRetry = { make("retry") },
        onPlay = { ui.take?.let { args.ops.play(it.first) } },
        onUse = ::use,
        onBack = args.onBack,
    )
    LabFormSheet(
        onDismiss = onDismiss,
        title = ClipChoice.TITLE,
        footer = { SentenceAudioPickerFooter(ui, actions) },
    ) { SentenceAudioPickerBody(hanzi, translation, ui, actions) }
}

/** The footer: Back · ✓ Use this (only with a take of the settings shown). */
@Composable
fun androidx.compose.foundation.layout.RowScope.SentenceAudioPickerFooter(ui: PickerUi, actions: PickerActions) {
    SecondaryPill("Back", Modifier.weight(1f).height(52.dp).testTag(SentencePickTags.BACK), enabled = ui.busy != "saving", onClick = actions.onBack)
    PrimaryPill(
        if (ui.busy == "saving") ClipChoice.SAVING else ClipChoice.USE,
        Modifier.weight(1f).height(52.dp).testTag(SentencePickTags.USE),
        enabled = ui.fresh && ui.busy == null,
        onClick = actions.onUse,
    )
}

/** The body (screenshots draw it on its own). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SentenceAudioPickerBody(hanzi: String, translation: String?, ui: PickerUi, actions: PickerActions) {
    androidx.compose.foundation.layout.Column(Modifier.fillMaxWidth().testTag(SentencePickTags.PICKER), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(hanzi, color = Lab.colors.ink, fontSize = 20.sp)
        if (!translation.isNullOrBlank()) Text(translation, color = Lab.colors.muted, fontSize = 15.sp)
        val choices = ui.choices
        if (choices != null) {
            Text(ClipChoice.VOICE, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                choices.voices.forEachIndexed { i, v ->
                    val on = v.id == ui.voice
                    Row(
                        Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp))
                            .background(if (on) Lab.colors.accentSoft else Lab.colors.card)
                            .border(1.dp, if (on) Lab.colors.accent else Lab.colors.cardBorder, RoundedCornerShape(22.dp))
                            .bouncyClickable(ui.busy == null, 0.96f, role = Role.RadioButton) { actions.onVoice(v.id) }
                            .padding(horizontal = 14.dp)
                            .testTag("${SentencePickTags.VOICE}-$i"),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(v.name, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal)
                        if (v.id == choices.current_voice) Text(" · ${ClipChoice.NOW}", color = Lab.colors.muted, fontSize = 13.sp)
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
            Text("${ClipChoice.SPEED}: ${ClipChoice.speedLabel(ui.speed)}", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("slower", color = Lab.colors.muted, fontSize = 13.sp)
                Slider(
                    value = ui.speed.toFloat(),
                    onValueChange = { actions.onSpeed(it.toDouble()) },
                    valueRange = choices.min_speed.toFloat()..choices.max_speed.toFloat(),
                    steps = maxOf(0, Math.round((choices.max_speed - choices.min_speed) / choices.step).toInt() - 1),
                    enabled = ui.busy == null,
                    colors = SliderDefaults.colors(thumbColor = Lab.colors.accent, activeTrackColor = Lab.colors.accent),
                    modifier = Modifier.weight(1f).padding(horizontal = 8.dp).testTag(SentencePickTags.SPEED),
                )
                Text("natural", color = Lab.colors.muted, fontSize = 13.sp)
            }
            ClipChoice.listeningNote(ui.listeningPct)?.let { Text(it, color = Lab.colors.muted, fontSize = 13.sp) }
            if (ui.fresh) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryPill(ClipChoice.PLAY, Modifier.weight(1f).height(48.dp).testTag(SentencePickTags.PLAY), enabled = ui.busy == null, onClick = actions.onPlay)
                    SecondaryPill(ClipChoice.RETRY, Modifier.weight(1f).height(48.dp).testTag(SentencePickTags.RETRY), enabled = ui.busy == null, onClick = actions.onRetry)
                }
            } else {
                Row(
                    Modifier.fillMaxWidth().height(48.dp).clip(RoundedCornerShape(24.dp)).background(Lab.colors.accent)
                        .bouncyClickable(ui.busy == null && ui.voice != null, 0.97f, role = Role.Button) { actions.onPreview() }
                        .testTag(SentencePickTags.PREVIEW),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (ui.busy == "making") {
                        CircularProgressIndicator(Modifier.size(16.dp), color = androidx.compose.ui.graphics.Color.White, strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(if (ui.busy == "making") ClipChoice.MAKING else ClipChoice.PREVIEW, color = androidx.compose.ui.graphics.Color.White, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                }
            }
        }
        Text(
            ui.status,
            color = if (ui.message != null && !ui.offline) Palette.Again else Lab.colors.muted,
            fontSize = 14.sp,
            modifier = Modifier.testTag(SentencePickTags.STATUS),
        )
    }
}
