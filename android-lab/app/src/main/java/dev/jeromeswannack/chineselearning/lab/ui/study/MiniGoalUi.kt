package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.MiniGoal
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/**
 * 🎯 Mini goals in the study session (core MiniGoal; docs/STUDY_SESSION.md "Mini goals"; web components/study/MiniGoal.tsx).
 *
 * - [MiniGoalRing]: a small ring at the end of the top bar's progress row, filling toward the next milestone (cards
 *   finished for the day). A tap on the row shows "Mini goal · 7 / 20" ([MiniGoalTipChip]; no 🎯 there — the Hard mode
 *   chip beside it wears one); it reads "Mini goal: 7 of 20 cards" aloud.
 * - [MiniGoalBanner]: at a milestone the next card is already up and fully usable — this small pill rides over the top
 *   bar (never over the card's prompt or its answer / rating buttons): a confetti burst, "🎯 20 done · 47 left today"
 *   and a small "Take a break". Only that link takes taps; the pill itself lets them through to the top bar. It fades by
 *   itself after [MINI_GOAL_BANNER_MS] (StudyScreen), or goes at once when he rates the next card. Reduce motion: no
 *   confetti, no entrance animation.
 */

/** A 🎯 milestone just reached: the banner over the next card. [seq] keys its burst and its clock. */
data class MiniGoalMoment(val reached: Int, val chunk: Int, val seq: Int)

const val MINI_GOAL_RING_TAG = "mini-goal-ring"
const val MINI_GOAL_TIP_TAG = "mini-goal-tip"
const val MINI_GOAL_BANNER_TAG = "mini-goal-banner"
const val MINI_GOAL_TAKE_BREAK_TAG = "mini-goal-take-break"

/** How long the banner stays before it fades by itself (the web's MINI_GOAL_BANNER_MS). */
const val MINI_GOAL_BANNER_MS = 3_500L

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

/** The milestone's banner (see the file comment). [leftToday] = the session's counts (cards still due today). */
@Composable
fun MiniGoalBanner(moment: MiniGoalMoment, leftToday: Int, onBreak: () -> Unit, modifier: Modifier = Modifier, reduceMotion: Boolean = rememberReduceMotion()) {
    Box(modifier, contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .shadow(8.dp, CircleShape)
                .clip(CircleShape)
                .background(Color(0xF0111827))
                .heightIn(min = 44.dp)
                .padding(start = 16.dp, end = 6.dp, top = 4.dp, bottom = 4.dp)
                .testTag(MINI_GOAL_BANNER_TAG)
                .semantics(mergeDescendants = false) { contentDescription = MiniGoal.bannerA11y(moment.reached, leftToday); liveRegion = LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                MiniGoal.banner(moment.reached, leftToday),
                color = Color.White,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            Text(
                "Take a break",
                color = Color(0xFFFDE68A),
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                modifier = Modifier
                    .clip(CircleShape)
                    .background(Color(0x24FFFFFF))
                    .clickable(onClickLabel = "Take a break", onClick = onBreak)
                    .heightIn(min = 36.dp)
                    .padding(horizontal = 12.dp, vertical = 8.dp)
                    .testTag(MINI_GOAL_TAKE_BREAK_TAG),
            )
        }
        // Sized to the pill (it never pushes the pill down); the pieces fly out past it.
        if (!reduceMotion) ConfettiBurst(key = moment.seq, colors = Palette.Confetti, modifier = Modifier.matchParentSize(), pieces = 30, reach = 190f)
    }
}
