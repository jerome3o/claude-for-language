package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.data.ToneCheckStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Cards & answers → "Tone check" (web components/settings/ToneCheckSetting.tsx; core ToneCheck): per account, Fussy
 * by default. How a spoken answer's tones are judged — Fussy (a tone that doesn't sound native makes it wrong), Normal
 * (only a clearly wrong one) or Off (what was heard alone). Saved on the phone at once (offline too) and on the server
 * through the Outbox.
 */
@Composable
fun ToneCheckSettingsCard(app: LabApp) {
    val mode by ToneCheckStore.mode.collectAsState()
    ToneCheckSettingsView(mode) { next ->
        app.haptics.tick()
        ToneCheckStore.save(app, next)
    }
}

/** Stateless (screenshots). */
@Composable
fun ToneCheckSettingsView(mode: String, onChoose: (String) -> Unit) {
    LabCard {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).testTag("tone-check"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🎵", fontSize = 22.sp, modifier = Modifier.width(44.dp))
                Text("Tone check", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            }
            Text(
                "When you say an answer, each character is also scored for its tone. ${ToneCheck.NOTE}",
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
            )
            for (s in ToneCheck.MODES) {
                val selected = s == mode
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (selected) Lab.colors.accentSoft else Color.Transparent)
                        .bouncyClickable(true, 0.98f, role = Role.RadioButton) { onChoose(s) }
                        .padding(horizontal = 10.dp, vertical = 8.dp)
                        .testTag("tone-check-$s"),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            ToneCheck.label(s) + if (s == ToneCheck.DEFAULT) " (default)" else "",
                            color = Lab.colors.ink, fontSize = 15.sp,
                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        )
                        Text(ToneCheck.description(s), color = Lab.colors.muted, fontSize = 13.sp)
                    }
                    if (selected) Text("✓", color = Lab.colors.accent, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
