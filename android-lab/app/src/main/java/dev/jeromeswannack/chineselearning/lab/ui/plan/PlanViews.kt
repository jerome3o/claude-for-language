package dev.jeromeswannack.chineselearning.lab.ui.plan

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

object PlanTags {
    const val LIST = "plan-list"
    const val NEXT = "plan-next"
    const val ALL_DONE = "plan-all-done"
    const val HOME = "plan-home"
    const val CHANGE = "plan-change"
    fun row(id: String) = "plan-row-$id"
    fun tick(id: String) = "plan-tick-$id"
}

class PlanActions(
    val onOpen: (DailyPlan.Row) -> Unit = {},
    val onTick: (DailyPlan.Row, Boolean) -> Unit = { _, _ -> },
) {
    companion object {
        /** [from] = done | plan (analytics). */
        fun of(app: LabApp, from: String, open: (String) -> Unit) = PlanActions(
            onOpen = { row ->
                app.haptics.tick()
                app.analytics.track("plan.step_open", mapOf("step" to row.id, "from" to from))
                open(row.to)
            },
            onTick = { row, done ->
                app.haptics.tick()
                DailyPlanStore.tick(row.id, done)
            },
        )
    }
}

/** 🗒️ Today's plan (docs/DAILY_PLAN.md; web components/plan/PlanList.tsx): the row opens the step, the circle ticks it by hand. */
@Composable
fun PlanList(view: DailyPlan.View, actions: PlanActions, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).testTag(PlanTags.LIST)) {
        view.rows.forEachIndexed { i, row ->
            val isNext = view.next?.id == row.id
            if (i > 0) HorizontalDivider(Modifier.padding(horizontal = 14.dp), color = Lab.colors.faint)
            Row(
                Modifier.fillMaxWidth()
                    .background(if (isNext) Lab.colors.accent.copy(alpha = 0.10f) else Color.Transparent)
                    .alpha(if (row.empty) 0.55f else 1f)
                    .testTag(PlanTags.row(row.id)),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Flashcards are done when none are left: nothing to tick by hand.
                val tick = if (row.id == DailyPlan.FLASHCARDS) {
                    Modifier.semantics { contentDescription = if (row.done) "Done" else "Not done yet" }
                } else {
                    Modifier.toggleable(row.done, role = Role.Checkbox) { actions.onTick(row, it) }.semantics { contentDescription = "${row.label}: done" }
                }
                Box(Modifier.size(width = 52.dp, height = 60.dp).then(tick).testTag(PlanTags.tick(row.id)), contentAlignment = Alignment.Center) {
                    Box(
                        Modifier.size(26.dp).clip(CircleShape)
                            .then(if (row.done) Modifier.background(Palette.Good) else Modifier.border(2.dp, Lab.colors.muted.copy(alpha = 0.5f), CircleShape)),
                        contentAlignment = Alignment.Center,
                    ) { if (row.done) Text("✓", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold) }
                }
                Row(
                    Modifier.weight(1f).heightIn(min = 60.dp).clickable(role = Role.Button) { actions.onOpen(row) }.padding(top = 8.dp, bottom = 8.dp, end = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(row.icon, fontSize = 22.sp)
                    Column(Modifier.weight(1f)) {
                        Text(row.label, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = if (row.done) Lab.colors.muted else Lab.colors.ink)
                        if (row.detail.isNotEmpty()) Text(row.detail, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Text("›", color = Lab.colors.muted.copy(alpha = 0.7f), fontSize = 20.sp)
                }
            }
        }
    }
}

/** The big button to the next step, or the line that everything is done. */
@Composable
fun PlanNext(view: DailyPlan.View, actions: PlanActions, modifier: Modifier = Modifier) {
    val next = view.next
    if (next == null) {
        Text(
            DailyPlan.Copy.ALL_DONE, style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, textAlign = TextAlign.Center,
            modifier = modifier.fillMaxWidth().padding(vertical = 8.dp).testTag(PlanTags.ALL_DONE),
        )
    } else {
        PrimaryPill("${next.icon} ${next.label} →", modifier.fillMaxWidth().heightIn(min = 58.dp).testTag(PlanTags.NEXT)) { actions.onOpen(next) }
    }
}

/** Home's line under the study card: "1 of 4 done · Next: Homework exercises". */
@Composable
fun PlanHomeRow(view: DailyPlan.View, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().bouncyClickable(pressedScale = 0.98f, onClick = onOpen).clip(RoundedCornerShape(18.dp)).background(Lab.colors.card)
            .heightIn(min = 60.dp).padding(horizontal = 16.dp, vertical = 10.dp).testTag(PlanTags.HOME),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("🗒️", fontSize = 22.sp)
        Column(Modifier.weight(1f)) {
            Text(DailyPlan.Copy.TITLE, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            Text(DailyPlan.summary(view), style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Text("›", color = Lab.colors.muted.copy(alpha = 0.7f), fontSize = 20.sp)
    }
}
