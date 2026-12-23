package dev.jeromeswannack.chineselearning.lab.ui.cardcontrols

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

/**
 * Settings → Study (web components/cardControls/CardControlsSettings.tsx): "Don't show a word's other
 * card types on the same day" (Anki's sibling burying, off by default, per account — core CardHolds).
 * The held cards themselves: More → Decks & words → Suspended & snoozed.
 */
@Composable
fun CardControlsSettingsCard(app: LabApp) {
    val scope = rememberCoroutineScope()
    var on by remember { mutableStateOf(app.prefs.burySiblings) }
    val version by app.repo.dataVersion.collectAsState()
    LaunchedEffect(version) { on = app.prefs.burySiblings }
    CardControlsSettingsView(on, onToggle = { next -> on = next; scope.launch { HoldStore.setBurySiblings(app, next) } })
}

/** Stateless (screenshots). */
@Composable
fun CardControlsSettingsView(on: Boolean, onToggle: (Boolean) -> Unit) {
    LabCard {
        // The whole sentence is the setting (it wraps; ToggleRow would cut it to one line).
        androidx.compose.foundation.layout.Row(
            androidx.compose.ui.Modifier.fillMaxWidth().bouncyClickable { onToggle(!on) }.padding(horizontal = 16.dp, vertical = 12.dp)
                .testTag("bury-siblings-toggle"),
            verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
        ) {
            Text("🃏", fontSize = 22.sp, modifier = androidx.compose.ui.Modifier.width(44.dp))
            androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.weight(1f)) {
                Text("Don't show a word's other card types on the same day", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
                Text(
                    if (on) "Once you review one card of a word, its other new and review cards wait until tomorrow. Cards you're still learning, and words you bumped to today (⚡), still come."
                    else "Off — a word can come up as several card types on the same day.",
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
                )
            }
            Switch(checked = on, onCheckedChange = onToggle, colors = SwitchDefaults.colors(checkedTrackColor = Lab.colors.accent))
        }
    }
}
