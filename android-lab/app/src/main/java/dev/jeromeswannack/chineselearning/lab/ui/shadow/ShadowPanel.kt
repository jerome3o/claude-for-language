package dev.jeromeswannack.chineselearning.lab.ui.shadow

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.shadow.Shadow
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.SpokenResultRow
import dev.jeromeswannack.chineselearning.lab.ui.study.YouSaidFailed
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

object ShadowTags {
    const val PANEL = "shadow"
    const val MIC = "shadow-mic"
    const val LINE = "shadow-line"
    const val COVERED = "shadow-covered"
    const val RESULT = "shadow-result"
    const val SCORE = "shadow-score"
    const val AGAIN = "shadow-again"
    const val NEXT = "shadow-next"
    const val DONE = "shadow-done"
    const val SUMMARY = "shadow-summary"
    const val START = "shadow-start"
}

/** The line the panel shows. */
data class ShadowPanelLine(val zh: String, val pinyin: String? = null, val english: String? = null, val time: String? = null, val speaker: String? = null)

/**
 * 🗣 Shadow — the panel (the web's components/shadow/ShadowPanel.tsx): the line (covered in listen first until he has
 * had a go — then a tap opens the pinyin, then the English), the big 🎤 (⏹ while it listens), the live words, the
 * "You said" row + the score, 🔁 Hear it again · ➡ Next line, the settings, the running summary. Below or beside the
 * video — never over YouTube's player.
 */
@Composable
fun ShadowPanel(
    ui: ShadowUi,
    actions: ShadowActions,
    line: ShadowPanelLine?,
    modifier: Modifier = Modifier,
    /** The Chinese as the screen draws it (word chips → explorer); default plain text. */
    chinese: (@Composable (String) -> Unit)? = null,
    /** "🔊 App voice — not the original speaker" (the Watch reader). */
    voiceNote: String? = null,
    speedLabel: String? = null,
    onSpeed: () -> Unit = {},
) {
    val reveal = remember { mutableStateMapOf<Int, Int>() }
    val textShown = Shadow.textShown(ui.listenFirst, ui.attempted)
    val step = reveal[ui.index] ?: 0
    val showPinyin = !ui.listenFirst || step >= 1
    val showEnglish = !ui.listenFirst || step >= 2
    val listening = ui.phase == "listening"
    val checking = ui.phase == "checking"
    LabCard(modifier.testTag(ShadowTags.PANEL)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("🗣 ${Shadow.Copy.LABEL}", fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Lab.colors.ink)
                Text("Line ${minOf(ui.count, ui.index + 1)} of ${ui.count}", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.weight(1f))
                SecondaryPill(Shadow.Copy.DONE, Modifier.testTag(ShadowTags.DONE), horizontalPadding = 14.dp, fontSize = 14.sp, onClick = actions.onDone)
            }
            voiceNote?.let { Text(it, color = Lab.colors.muted, fontSize = 13.sp) }

            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .background(if (textShown) Color.Transparent else Lab.colors.faint)
                    .then(if (ui.listenFirst && textShown) Modifier.clickable { reveal[ui.index] = (step + 1) % 3 } else Modifier)
                    .padding(if (textShown) 2.dp else 12.dp)
                    .testTag(ShadowTags.LINE),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (line == null) {
                    Text("No line here.", color = Lab.colors.muted)
                    return@Column
                }
                val meta = listOfNotNull(line.time, line.speaker).joinToString(" · ")
                if (meta.isNotEmpty()) Text(meta, color = Lab.colors.muted, fontSize = 12.sp)
                if (!textShown) {
                    Text("🎧 Listen, then say it — the Chinese shows after your go", color = Lab.colors.muted, fontSize = 15.sp, modifier = Modifier.testTag(ShadowTags.COVERED))
                } else {
                    if (chinese != null) chinese(line.zh) else Text(line.zh, fontSize = 22.sp, lineHeight = 32.sp, color = Lab.colors.ink)
                    if (showPinyin && !line.pinyin.isNullOrBlank()) Text(line.pinyin, color = Lab.colors.muted, fontSize = 15.sp)
                    if (showEnglish && !line.english.isNullOrBlank()) Text(line.english, color = Lab.colors.ink, fontSize = 15.sp)
                    if (ui.listenFirst && step < 2 && (!line.pinyin.isNullOrBlank() || !line.english.isNullOrBlank())) {
                        Text(if (step == 0) "Tap for the pinyin" else "Tap for the English", color = Lab.colors.muted, fontSize = 13.sp)
                    }
                }
            }

            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { BigMic(ui, actions.onMic, enabled = line != null) }

            Box(Modifier.fillMaxWidth().heightIn(min = 22.dp), contentAlignment = Alignment.Center) {
                when {
                    listening && (ui.liveFinal.isNotEmpty() || ui.livePartial.isNotEmpty()) -> Text(
                        buildAnnotatedString {
                            append(ui.liveFinal)
                            pushStyle(SpanStyle(color = Lab.colors.muted))
                            append(ui.livePartial)
                            pop()
                        },
                        color = Lab.colors.ink, fontSize = 18.sp,
                    )
                    ui.phase == "blocked" && ui.blockedNote != null -> Text(ui.blockedNote, color = Lab.colors.muted, fontSize = 14.sp)
                    ui.phase != "failed" && ui.phase != "result" -> Text(Shadow.prompt(ui.phase, ui.handsFree), color = Lab.colors.muted, fontSize = 15.sp)
                }
            }

            val t = ui.take
            if (ui.phase == "result" && t != null && line != null) {
                Column(Modifier.testTag(ShadowTags.RESULT), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    SpokenResultRow(t.said, line.zh, t.practised.verdict)
                    Text(
                        Shadow.scoreLine(t.score, t.accepted),
                        color = if (t.accepted) Palette.Good else Lab.colors.muted,
                        fontWeight = if (t.accepted) FontWeight.SemiBold else FontWeight.Normal,
                        fontSize = 15.sp,
                        modifier = Modifier.testTag(ShadowTags.SCORE),
                    )
                }
            }
            if (ui.phase == "failed" && ui.failure != "empty") YouSaidFailed("Or say it again", actions.onRetryUpload)
            if (ui.phase == "failed" && ui.failure == "empty") Text(CoachPractise.EMPTY, color = Lab.colors.muted, fontSize = 14.sp)

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                SecondaryPill("🔁 ${Shadow.Copy.HEAR_AGAIN}", Modifier.weight(1f).testTag(ShadowTags.AGAIN), enabled = !listening && !checking, horizontalPadding = 10.dp, fontSize = 15.sp, onClick = actions.onHearAgain)
                PrimaryPill("➡ ${Shadow.Copy.NEXT}", Modifier.weight(1f).heightIn(min = 48.dp).testTag(ShadowTags.NEXT), enabled = !listening && !checking, onClick = actions.onNext)
                if (speedLabel != null) SecondaryPill(speedLabel, Modifier.widthIn(min = 56.dp), horizontalPadding = 10.dp, fontSize = 15.sp, onClick = onSpeed)
            }

            if (ui.finished) Text("${Shadow.Copy.END} — ${Shadow.summaryLine(ui.summary)}.", color = Palette.Good, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)

            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PrefChip("🎙 ${Shadow.Copy.HANDS_FREE}", ui.handsFree) { actions.onPref("hands_free") }
                PrefChip("➡ ${Shadow.Copy.AUTO_ADVANCE}", ui.autoAdvance) { actions.onPref("auto_advance") }
                PrefChip("🎧 ${Shadow.Copy.LISTEN_FIRST}", ui.listenFirst) { actions.onPref("listen_first") }
            }
            if (ui.summary.tried > 0 && !ui.finished) {
                Text(Shadow.summaryLine(ui.summary), color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.testTag(ShadowTags.SUMMARY))
            }
        }
    }
}

/** The big round-cornered 🎤 (⏹ while it listens; a spinner while the take is checked). */
@Composable
private fun BigMic(ui: ShadowUi, onClick: () -> Unit, enabled: Boolean) {
    val listening = ui.phase == "listening"
    val checking = ui.phase == "checking"
    val pulse = rememberInfiniteTransition(label = "shadowMic")
    val s by pulse.animateFloat(1f, if (listening) 1.05f else 1f, infiniteRepeatable(tween(650), RepeatMode.Reverse), label = "shadowMicPulse")
    val can = enabled && !checking && (ui.micEnabled || listening)
    Row(
        Modifier.heightIn(min = 60.dp).widthIn(min = 200.dp).scale(s).clip(RoundedCornerShape(30.dp))
            .background(if (listening) Palette.Again else Lab.colors.accentSoft)
            .alpha(if (can) 1f else 0.5f)
            .bouncyClickable(enabled = can, pressedScale = 0.95f, onClick = onClick)
            .semantics { contentDescription = if (listening) "${Shadow.Copy.STOP} — check what I said" else "${Shadow.Copy.SAY}: the line" }
            .padding(horizontal = 24.dp)
            .testTag(ShadowTags.MIC),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
    ) {
        if (checking) CircularProgressIndicator(Modifier.size(20.dp), color = Lab.colors.accent, strokeWidth = 2.dp)
        else Text(if (listening) "⏹" else "🎤", fontSize = 22.sp)
        Text(
            when {
                checking -> "Checking…"
                listening -> Shadow.Copy.STOP
                ui.take != null || ui.phase == "failed" -> Shadow.Copy.TRY_AGAIN
                else -> Shadow.Copy.SAY
            },
            color = if (listening) Color.White else Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun PrefChip(label: String, on: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(14.dp)).background(if (on) Lab.colors.accent else Lab.colors.faint)
            .bouncyClickable(pressedScale = 0.96f, onClick = onClick).padding(horizontal = 12.dp)
            .semantics { contentDescription = "$label ${if (on) "on" else "off"}" },
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

/** The screen's "🗣 Shadow" start chip. */
@Composable
fun ShadowStartChip(enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(14.dp)).background(Lab.colors.accentSoft)
            .alpha(if (enabled) 1f else 0.45f)
            .bouncyClickable(enabled = enabled, pressedScale = 0.96f, onClick = onClick).padding(horizontal = 14.dp)
            .semantics { contentDescription = "${Shadow.Copy.CHIP}: ${Shadow.Copy.HINT}" }
            .testTag(ShadowTags.START),
        contentAlignment = Alignment.Center,
    ) {
        Text(Shadow.Copy.CHIP, color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}
