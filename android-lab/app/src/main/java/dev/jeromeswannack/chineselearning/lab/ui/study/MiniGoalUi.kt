package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.MiniGoal
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/**
 * 🎯 Mini goals in the study session (core MiniGoal; docs/STUDY_SESSION.md "Mini goals"; web components/study/MiniGoal.tsx).
 *
 * - [MiniGoalRing]: a small ring at the end of the top bar's progress row, filling toward the next milestone. A tap
 *   on the row shows "Mini goal · 7 / 20" ([MiniGoalTipChip]; no 🎯 there — the Hard mode chip beside it wears one); it reads "Mini goal: 7 of 20 cards" aloud.
 * - [MiniGoalBreakView]: the brief card shown in place of the next card when a rating reaches a milestone — a small
 *   confetti burst (not the session-end rain), "🎯 20 done", "2 chunks today · 47 left today", Keep going / Take a
 *   break. Reduce motion: no confetti, no pop.
 */

/** A 🎯 milestone just reached: the card shown in place of the next one. [seq] keys its burst. */
data class MiniGoalMoment(val reached: Int, val chunk: Int, val leftToday: Int, val seq: Int)

const val MINI_GOAL_RING_TAG = "mini-goal-ring"
const val MINI_GOAL_TIP_TAG = "mini-goal-tip"
const val MINI_GOAL_BREAK_TAG = "mini-goal-break"
const val MINI_GOAL_KEEP_GOING_TAG = "mini-goal-keep-going"
const val MINI_GOAL_TAKE_BREAK_TAG = "mini-goal-take-break"

@Composable
fun MiniGoalRing(progress: MiniGoal.Progress, modifier: Modifier = Modifier) {
    val target = if (progress.of > 0) progress.done.toFloat() / progress.of else 0f
    val sweep by animateFloatAsState(target, tween(350), label = "miniGoal")
    val track = Lab.colors.faint
    Canvas(modifier.size(16.dp).testTag(MINI_GOAL_RING_TAG).semantics { contentDescription = MiniGoal.a11y(progress) }) {
        val stroke = 2.5.dp.toPx()
        val inset = stroke / 2
        val arcSize = Size(size.width - stroke, size.height - stroke)
        drawArc(track, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
        if (sweep > 0f) drawArc(Palette.Gold, -90f, 360f * sweep, false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
    }
}

/** "Mini goal · 7 / 20" under the top bar for a moment after a tap. */
@Composable
fun MiniGoalTipChip(progress: MiniGoal.Progress, modifier: Modifier = Modifier) {
    Text(
        "Mini goal · ${MiniGoal.label(progress)}",
        color = Color.White,
        fontSize = 14.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = modifier.clip(CircleShape).background(Color(0xE6111827)).padding(horizontal = 14.dp, vertical = 6.dp).testTag(MINI_GOAL_TIP_TAG),
    )
}

@Composable
fun MiniGoalBreakView(moment: MiniGoalMoment, onKeepGoing: () -> Unit, onBreak: () -> Unit, reduceMotion: Boolean = rememberReduceMotion()) {
    Box(Modifier.fillMaxSize().testTag(MINI_GOAL_BREAK_TAG), contentAlignment = Alignment.Center) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(
                Modifier.widthIn(max = 420.dp).fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Lab.colors.card).padding(horizontal = 20.dp, vertical = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                var shown by remember(moment.seq) { mutableStateOf(reduceMotion) }
                LaunchedEffect(moment.seq) { shown = true }
                val scale by animateFloatAsState(if (shown) 1f else 0.4f, spring(dampingRatio = 0.45f, stiffness = 260f), label = "miniGoalPop")
                Box(Modifier.size(96.dp), contentAlignment = Alignment.Center) {
                    Text("🎉", fontSize = 60.sp, modifier = Modifier.scale(scale))
                    if (!reduceMotion) ConfettiBurst(key = moment.seq, colors = Palette.Confetti, modifier = Modifier.size(96.dp), pieces = 30, reach = 170f)
                }
                Text(MiniGoal.title(moment.chunk), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
                Text(MiniGoal.line(moment.reached, moment.chunk, moment.leftToday), style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, textAlign = TextAlign.Center)
                Text("Take five if you like: your count carries on when you come back.", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, textAlign = TextAlign.Center)
                Spacer(Modifier.height(12.dp))
                PrimaryPill("Keep going", Modifier.fillMaxWidth().height(56.dp).testTag(MINI_GOAL_KEEP_GOING_TAG), onClick = onKeepGoing)
                Spacer(Modifier.height(4.dp))
                SecondaryPill("Take a break", Modifier.fillMaxWidth().testTag(MINI_GOAL_TAKE_BREAK_TAG), onClick = onBreak)
            }
        }
    }
}
