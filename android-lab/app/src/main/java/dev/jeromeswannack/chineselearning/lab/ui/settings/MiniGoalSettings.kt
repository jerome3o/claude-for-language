package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.MiniGoal
import dev.jeromeswannack.chineselearning.lab.data.study.MiniGoalStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Study → "🎯 Mini goal" (web components/settings/MiniGoalSetting.tsx; core MiniGoal): per account, every
 * 20 cards by default. A small celebration and a chance to take a break every 10 / 20 / 30 cards reviewed in the study
 * day; Off = none. Saved on the phone at once (offline too).
 */
@Composable
fun MiniGoalSettingsCard(app: LabApp) {
    val chunk by MiniGoalStore.state.collectAsState()
    MiniGoalSettingsView(chunk) { next ->
        app.haptics.tick()
        MiniGoalStore.save(app, next)
    }
}

/** Stateless (screenshots). */
@Composable
fun MiniGoalSettingsView(chunk: Int, onChoose: (Int) -> Unit) {
    LabCard {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).testTag("mini-goal"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🎯", fontSize = 22.sp, modifier = Modifier.width(44.dp))
                Text("Mini goal", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            }
            Segmented((MiniGoal.CHOICES + MiniGoal.OFF).map { it to MiniGoal.chipLabel(it) }, chunk) { onChoose(it) }
            Text(MiniGoal.summary(chunk), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
    }
}
