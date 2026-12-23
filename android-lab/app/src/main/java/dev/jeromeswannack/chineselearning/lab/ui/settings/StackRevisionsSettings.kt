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
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.data.homework.StackRevisions
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Lessons & homework → "Revisions in the homework stack a day" (web components/settings/StackRevisionsSetting.tsx; core
 * HomeworkStack): per account, 5 by default. Up to this many exercises of the mini lesson revisions due join the 📚
 * Homework stack each study day as green cards; Off = homework only. Saved on the phone at once (offline too).
 */
@Composable
fun StackRevisionsSettingsCard(app: LabApp) {
    val perDay by StackRevisions.state.collectAsState()
    StackRevisionsSettingsView(perDay) { next ->
        app.haptics.tick()
        StackRevisions.save(app, next)
    }
}

/** The chips: 3 / 5 / 10 / 20 (+ a value set elsewhere) and Off. */
fun stackRevisionsChoices(perDay: Int): List<Int> =
    (HomeworkStack.REVISIONS_CHOICES + perDay).filter { it != HomeworkStack.REVISIONS_OFF }.toSortedSet().toList() + HomeworkStack.REVISIONS_OFF

/** Stateless (screenshots). */
@Composable
fun StackRevisionsSettingsView(perDay: Int, onChoose: (Int) -> Unit) {
    LabCard {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).testTag("stack-revisions"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("📚", fontSize = 22.sp, modifier = Modifier.width(44.dp))
                Text("Revisions in the homework stack a day", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            }
            Segmented(stackRevisionsChoices(perDay).map { it to if (it == HomeworkStack.REVISIONS_OFF) "Off" else "$it" }, perDay) { onChoose(it) }
            Text(HomeworkStack.revisionsSummary(perDay), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
    }
}
