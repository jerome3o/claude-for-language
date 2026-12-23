package dev.jeromeswannack.chineselearning.lab.ui.realvoices

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Listening & voices: "🎧 Real voices (experimental)" (web components/settings/RealVoicesSetting.tsx;
 * docs/REAL_VOICES.md): per account, on by default for admins only.
 */
@Composable
fun RealVoicesSettingsCard(app: LabApp) {
    val on by RealVoicesStore.enabled.collectAsState()
    RealVoicesSettingsView(on) { next -> RealVoicesStore.save(app, next) }
}

/** Stateless (screenshots). */
@Composable
fun RealVoicesSettingsView(on: Boolean, onToggle: (Boolean) -> Unit) {
    LabCard {
        Row(
            Modifier.fillMaxWidth().bouncyClickable { onToggle(!on) }.padding(horizontal = 16.dp, vertical = 12.dp).testTag("real-voices-toggle"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("🎧", fontSize = 22.sp, modifier = Modifier.width(44.dp))
            Column(Modifier.weight(1f)) {
                Text("Real voices (experimental)", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
                Text(
                    if (on) "Words are also played as real people said them in your podcasts and Watch videos: in the language explorer, on the Add screen, and on listening cards (audio only on the question side)."
                    else "Off — only the app's own voices play.",
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                )
            }
            Switch(checked = on, onCheckedChange = onToggle, colors = SwitchDefaults.colors(checkedTrackColor = Lab.colors.accent))
        }
    }
}
