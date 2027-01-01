package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Study → "🗒️ Today's plan" (docs/DAILY_PLAN.md; web components/settings/DailyPlanSetting.tsx): the steps after
 * the flashcards — order, take out, add, how many. Saved on the phone at once (offline too).
 */
@Composable
fun DailyPlanSettingsCard(app: LabApp) {
    val state by DailyPlanStore.state.collectAsStateWithLifecycle()
    DailyPlanSettingsView(state.plan) { next, action, step ->
        app.haptics.tick()
        app.analytics.track("settings.daily_plan", mapOf("action" to action, "step" to step, "steps" to next?.size))
        DailyPlanStore.save(app, next)
    }
}

/** Stateless (screenshots). [onSave] = the new steps (null = the usual plan), what was done (move | goal | remove | add | reset) and to which step. */
@Composable
fun DailyPlanSettingsView(plan: DailyPlanStore.Plan, startAdding: Boolean = false, onSave: (List<DailyPlan.Step>?, String, String?) -> Unit) {
    val steps = plan.steps
    var adding by remember { mutableStateOf(startAdding) }
    LabCard {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).testTag("daily-plan"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🗒️", fontSize = 22.sp, modifier = Modifier.width(44.dp))
                Text(DailyPlan.Copy.TITLE, style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            }
            Text(DailyPlan.Copy.SETTINGS_HINT + (plan.setBy?.let { " Set by $it." } ?: ""), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            Column {
                Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
                    StepName("🃏", DailyPlan.Copy.FLASHCARDS, Modifier.weight(1f))
                    Text("always first", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                }
                steps.forEachIndexed { i, s ->
                    val a = DailyPlan.activity(s.id) ?: return@forEachIndexed
                    HorizontalDivider(color = Lab.colors.faint)
                    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("plan-edit-${s.id}"), verticalAlignment = Alignment.CenterVertically) {
                        StepName(a.icon, a.label, Modifier.weight(1f))
                        if (a.adjustable) GoalPicker(a.label, DailyPlan.goal(s)) { n -> onSave(steps.map { if (it.id == s.id) DailyPlan.Step(it.id, n) else it }, "goal", s.id) }
                        EditButton("↑", "Move ${a.label} up", enabled = i > 0) { onSave(DailyPlan.move(steps, s.id, -1), "move", s.id) }
                        EditButton("↓", "Move ${a.label} down", enabled = i < steps.lastIndex) { onSave(DailyPlan.move(steps, s.id, 1), "move", s.id) }
                        EditButton("✕", "Take out ${a.label}") { onSave(steps.filter { it.id != s.id }, "remove", s.id) }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (steps.size < DailyPlan.MAX_STEPS) SecondaryPill("＋ ${DailyPlan.Copy.ADD}", Modifier.testTag("plan-add"), horizontalPadding = 14.dp, fontSize = 15.sp) { adding = !adding }
                if (!DailyPlan.same(steps, DailyPlan.DEFAULT_STEPS)) {
                    TextButton(onClick = { onSave(null, "reset", null) }, modifier = Modifier.testTag("plan-reset")) { Text(DailyPlan.Copy.RESET, color = Lab.colors.accent) }
                }
            }
            if (adding && steps.size < DailyPlan.MAX_STEPS) Column {
                DailyPlan.addable(steps).forEach { a ->
                    HorizontalDivider(color = Lab.colors.faint)
                    Row(
                        Modifier.fillMaxWidth().clickable(role = Role.Button) { adding = false; onSave(steps + DailyPlan.Step(a.id), "add", a.id) }
                            .heightIn(min = 56.dp).padding(vertical = 6.dp).testTag("plan-add-${a.id}"),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(a.icon, fontSize = 20.sp, modifier = Modifier.width(36.dp))
                        Column(Modifier.weight(1f)) {
                            Text(a.label, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Lab.colors.ink)
                            Text(a.todo, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StepName(icon: String, label: String, modifier: Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Text(icon, fontSize = 20.sp, modifier = Modifier.width(32.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
    }
}

@Composable
private fun EditButton(symbol: String, label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).clickable(enabled, role = Role.Button, onClick = onClick).alpha(if (enabled) 1f else 0.25f)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Text(symbol, fontSize = 18.sp, color = Lab.colors.ink) }
}

/** How many exercises are enough. */
@Composable
private fun GoalPicker(label: String, goal: Int, onPick: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Box(
            Modifier.clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).clickable(role = Role.DropdownList) { open = true }.heightIn(min = 44.dp).padding(horizontal = 12.dp)
                .testTag("plan-goal").semantics { contentDescription = "How many: $label, $goal" },
            contentAlignment = Alignment.Center,
        ) { Text("$goal ▾", fontSize = 16.sp, color = Lab.colors.ink) }
        DropdownMenu(open, onDismissRequest = { open = false }) {
            (DailyPlan.GOAL_CHOICES + goal).distinct().sorted().forEach { n ->
                DropdownMenuItem(text = { Text("$n", fontWeight = if (n == goal) FontWeight.Bold else FontWeight.Normal) }, onClick = { open = false; if (n != goal) onPick(n) })
            }
        }
    }
}
