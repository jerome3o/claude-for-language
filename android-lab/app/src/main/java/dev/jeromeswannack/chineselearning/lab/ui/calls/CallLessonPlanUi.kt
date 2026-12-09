package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.CallLessonPlan
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * 📋 This lesson (core CallLessonPlan, web components/calls/CallLessonPlan.tsx): the top-bar chip both people
 * see ("📋 1/3") and the sheet it opens — the lesson's checklist. A row's circle ticks / unticks it by hand
 * (either person); the row starts its activity for both. 🧭 Directions runs on the web only: its row says to
 * start it there (the tutor's screen) and it still ticks itself when the web plays it. Numbers is "coming
 * soon" until this app's catalogue has the numbers game.
 */
data class LessonPlanActions(
    val onAction: (CallLessonPlan.Action) -> Unit = {},
    /** Start that activity for both (the sheet closes). */
    val onStart: (String) -> Unit = {},
)

/** The chip: nothing until the room has a plan. */
@Composable
fun LessonPlanChip(plan: CallLessonPlan.Plan?, flashing: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val p = CallLessonPlan.progress(plan)
    if (p.total == 0) return
    val done = p.done == p.total
    val pulse by rememberInfiniteTransition(label = "plan-flash").animateFloat(0f, 1f, infiniteRepeatable(tween(450), RepeatMode.Reverse), label = "plan-pulse")
    val bg by animateColorAsState(
        when {
            flashing -> androidx.compose.ui.graphics.lerp(Color(0xFF16A34A), Color(0x293B82F6), pulse)
            done -> Color(0xFF15803D)
            else -> Color(0x293B82F6)
        },
        label = "plan-bg",
    )
    Box(
        modifier
            .clip(RoundedCornerShape(999.dp))
            .background(bg)
            .border(1.dp, Color(0x7393C5FD), RoundedCornerShape(999.dp))
            .semantics { contentDescription = CallLessonPlan.chipAria(plan) }
            .bouncyClickable(onClick = onClick)
            .testTag("lesson-plan-chip")
            .heightIn(min = 36.dp)
            .padding(horizontal = 10.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text("📋 ${p.done}/${p.total}", color = if (done) Color.White else Color(0xFFDBEAFE), fontSize = 14.sp, fontWeight = FontWeight.Bold)
    }
}

/** The sheet's body. [running] = the activity id playing now. */
@Composable
fun ColumnScope.LessonPlanSheet(plan: CallLessonPlan.Plan, running: String?, actions: LessonPlanActions) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 20.dp).testTag("lesson-plan-sheet"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(CallLessonPlan.INTRO, color = Lab.colors.muted, fontSize = 14.sp)
        val sections = CallLessonPlan.sections(plan)
        for (item in sections.core) PlanRow(item, running, actions)
        // The extras (💰 haggling, 🧾 the bill): tick themselves the same, never counted in the 1/3.
        if (sections.extras.isNotEmpty()) {
            Text(CallLessonPlan.EXTRAS_LABEL.uppercase(), color = Lab.colors.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 6.dp).testTag("lesson-plan-extras"))
            for (item in sections.extras) PlanRow(item, running, actions)
        }
    }
}

@Composable
private fun PlanRow(item: CallLessonPlan.Item, running: String?, actions: LessonPlanActions) {
    val tap = CallLessonPlan.tap(item, has = { CallActivities.find(it) != null }, directions = false)
    val done = item.done != null
    val playing = running != null && CallLessonPlan.itemMatches(item, running)
    val caption = when {
        done -> CallLessonPlan.itemCaption(item)
        playing -> "▶ Playing now"
        tap is CallLessonPlan.Tap.Soon -> "${item.note} · ${CallLessonPlan.SOON_LABEL}"
        tap is CallLessonPlan.Tap.WebOnly -> "${item.note} · ${CallLessonPlan.WEB_ONLY_LABEL}"
        else -> CallLessonPlan.itemCaption(item)
    }
    val green = Color(0xFF22C55E)
    Row(
        Modifier.fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (done) green.copy(alpha = 0.14f) else Lab.colors.card)
            .border(1.dp, if (done) green else Lab.colors.muted.copy(alpha = 0.3f), RoundedCornerShape(12.dp))
            .testTag("lesson-plan-item-${item.id}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // The circle: tick / untick by hand.
        Box(
            Modifier.size(52.dp)
                .semantics { contentDescription = "${if (done) CallLessonPlan.UNTICK_LABEL else CallLessonPlan.TICK_LABEL}: ${item.title}" }
                .bouncyClickable { actions.onAction(if (done) CallLessonPlan.Action.Untick(item.id) else CallLessonPlan.Action.Tick(item.id)) }
                .testTag("lesson-plan-tick-${item.id}"),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.size(26.dp).clip(CircleShape).background(if (done) green else Color.Transparent)
                    .border(2.dp, if (done) green else Lab.colors.muted, CircleShape),
                contentAlignment = Alignment.Center,
            ) { if (done) Text("✓", color = Color(0xFF052E16), fontWeight = FontWeight.Bold, fontSize = 15.sp) }
        }
        // The row: start it for both.
        val startable = tap is CallLessonPlan.Tap.StartActivity
        Row(
            Modifier.weight(1f)
                .then(if (startable) Modifier.bouncyClickable { actions.onStart((tap as CallLessonPlan.Tap.StartActivity).activityId) } else Modifier)
                .heightIn(min = 52.dp)
                .padding(end = 12.dp, top = 6.dp, bottom = 6.dp)
                .testTag("lesson-plan-start-${item.id}"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(item.emoji, fontSize = 20.sp)
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(item.title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, color = Lab.colors.ink)
                    Text(item.titleZh, color = Lab.colors.muted, fontSize = 14.sp)
                }
                Text(caption, color = if (done) Color(0xFF16A34A) else Lab.colors.muted, fontSize = 13.sp)
            }
            if (startable && !done) Text("▸", color = Lab.colors.accent, fontSize = 18.sp)
        }
    }
}
