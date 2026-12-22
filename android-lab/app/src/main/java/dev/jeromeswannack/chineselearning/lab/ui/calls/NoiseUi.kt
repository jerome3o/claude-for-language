package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * 🎧 Noise cancellation for my own mic: Standard / Strong and what it does, or why Strong isn't running (web
 * DevicesSheet's `noise-setting`; words from core NoiseMode). In the ⋯ menu and in the pre-join "Devices" sheet.
 */
@Composable
fun NoiseSetting(noise: NoiseStatus, onNoise: (NoiseMode) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(horizontal = 16.dp).testTag("noise-setting"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            NoiseMode.entries.forEach { m ->
                val on = noise.wanted == m
                Box(
                    Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp))
                        .background(if (on) Lab.colors.accent else Color.Transparent)
                        .border(1.dp, if (on) Lab.colors.accent else Lab.colors.muted.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
                        .semantics { selected = on }
                        .bouncyClickable(role = Role.RadioButton) { onNoise(m) }
                        .testTag("noise-${m.wire}"),
                    contentAlignment = Alignment.Center,
                ) { Text(m.label, color = if (on) Color.White else Lab.colors.ink, fontSize = 16.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal) }
            }
        }
        val fell = noise.fallback
        if (fell != null) {
            InlineNotice(fell.note, kind = NoticeKind.Warning)
            SecondaryPill("Try again", Modifier.heightIn(min = 44.dp)) { onNoise(NoiseMode.STRONG) }
        } else {
            Text(if (noise.starting) "Starting…" else noise.wanted.hint, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
            if (noise.wanted == NoiseMode.STRONG) Text(NoiseMode.SCOPE_NOTE, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
        }
    }
}

/** "Strong noise cancellation stopped, so your mic is on Standard…" over the call for a while (web noise-fallback-toast). */
@Composable
fun NoiseNotePill(note: BoardNotice?, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    LaunchedEffect(note?.id) {
        if (note == null) return@LaunchedEffect
        kotlinx.coroutines.delay(12_000)
        onDismiss()
    }
    AnimatedVisibility(note != null, modifier, enter = fadeIn() + slideInVertically { -it }, exit = fadeOut() + slideOutVertically { -it }) {
        val n = remember(note?.id) { note } ?: return@AnimatedVisibility
        Text(
            "🎧 ${n.text}", color = Color.White, fontSize = 14.sp,
            modifier = Modifier.clip(RoundedCornerShape(16.dp)).background(Color(0xFF1F2937)).bouncyClickable(onClick = onDismiss)
                .padding(horizontal = 16.dp, vertical = 12.dp).testTag("noise-note"),
        )
    }
}
