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
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.data.lessons.RevisionBox
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Lessons & homework → "Revision a day" (web components/settings/RevisionBoxSetting.tsx; core RevisionPool): per
 * account, about 20 minutes by default. The mini lesson revisions due are ONE "🔁 Today's revision" row on Home
 * holding about this much; Off = a row per lesson's revision, as before. Saved on the phone at once (offline too).
 */
@Composable
fun RevisionBoxSettingsCard(app: LabApp) {
    val minutes by RevisionBox.state.collectAsState()
    RevisionBoxSettingsView(minutes) { next ->
        app.haptics.tick()
        RevisionBox.save(app, next)
    }
}

/** Stateless (screenshots). */
@Composable
fun RevisionBoxSettingsView(minutes: Int, onChoose: (Int) -> Unit) {
    LabCard {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).testTag("revision-box"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🔁", fontSize = 22.sp, modifier = Modifier.width(44.dp))
                Text("Revision a day", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            }
            Segmented((RevisionPool.CHOICES + RevisionPool.OFF).map { it to if (it == RevisionPool.OFF) "Off" else "$it min" }, minutes) { onChoose(it) }
            Text(RevisionPool.summary(minutes), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
    }
}
