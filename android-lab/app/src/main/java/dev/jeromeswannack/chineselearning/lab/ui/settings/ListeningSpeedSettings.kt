package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed
import dev.jeromeswannack.chineselearning.lab.data.ListeningSpeedStore
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Settings → Listening & voices → "Listening speed" (web components/settings/ListeningSpeedSetting.tsx; core ListeningSpeed): how
 * fast stored card clips play, as a share of natural speech — the word, its sentences, listening cards. Played faster
 * or slower on the phone (pitch kept, offline); nothing is remade. Default "As made". "Speed up slowly": +3 points
 * every 14 study days up to a max. Saved on the phone at once and on the server through the Outbox.
 */
@Composable
fun ListeningSpeedSettingsCard(app: LabApp) {
    val setting by ListeningSpeedStore.setting.collectAsState()
    ListeningSpeedSettingsView(setting, StudyDayClock.todayKey()) { change, field ->
        app.haptics.tick()
        ListeningSpeedStore.save(app, change, field)
    }
}

/** Stateless (screenshots). [onChange] gets the change and the analytics `field`. */
@Composable
fun ListeningSpeedSettingsView(setting: ListeningSpeed.Setting, today: String, onChange: (ListeningSpeed.Change, String) -> Unit) {
    val effective = ListeningSpeed.effectiveTarget(setting, today)
    // The slider's position while dragged (saved when it settles).
    var drag by remember { mutableStateOf<Float?>(null) }
    var dragMax by remember { mutableStateOf<Float?>(null) }
    val asMade = effective == null && drag == null
    val shown = drag?.toDouble() ?: effective ?: ListeningSpeed.AS_MADE_START_TARGET
    val steps = Math.round((ListeningSpeed.TARGET_MAX - ListeningSpeed.TARGET_MIN) / ListeningSpeed.TARGET_STEP).toInt() - 1
    val sliderColors = SliderDefaults.colors(thumbColor = Lab.colors.accent, activeTrackColor = Lab.colors.accent)
    LabCard {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).testTag("listening-speed"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🎧", fontSize = 22.sp, modifier = Modifier.width(44.dp))
                Text("Listening speed", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            }
            Text(
                "How fast card audio plays — the word, its sentences, listening cards — as a share of natural speech. " +
                    "Played faster or slower on your phone (pitch kept, works offline); nothing is remade.",
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
            )
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    if (asMade) "As made" else ListeningSpeed.percent(shown),
                    color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.testTag("listening-speed-value"),
                )
                Text(
                    if (asMade) "  each clip at the speed it was made (older 60%, newer 80%)" else "  of natural speech",
                    color = Lab.colors.muted, fontSize = 13.sp,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("🐢", fontSize = 18.sp)
                Slider(
                    value = shown.toFloat(),
                    onValueChange = { drag = it },
                    onValueChangeFinished = {
                        drag?.let { v -> onChange(ListeningSpeed.Change(target = v.toDouble()), "target") }
                        drag = null
                    },
                    valueRange = ListeningSpeed.TARGET_MIN.toFloat()..ListeningSpeed.TARGET_MAX.toFloat(),
                    steps = steps,
                    colors = sliderColors,
                    modifier = Modifier.weight(1f).padding(horizontal = 6.dp).testTag("listening-speed-slider"),
                )
                Text("🐇", fontSize = 18.sp)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("50% · slower", color = Lab.colors.muted, fontSize = 12.sp)
                Text("natural · 100%", color = Lab.colors.muted, fontSize = 12.sp)
            }
            if (!asMade) SecondaryPill("Back to “As made”") { onChange(ListeningSpeed.Change(asMade = true), "as_made") }
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Speed up slowly", color = Lab.colors.ink, fontSize = 15.sp, modifier = Modifier.weight(1f))
                Switch(
                    checked = setting.ramp,
                    onCheckedChange = { onChange(ListeningSpeed.Change(ramp = it), "ramp") },
                    modifier = Modifier.testTag("listening-speed-ramp"),
                )
            }
            val step = ListeningSpeed.nextStep(setting, today)
            Text(
                when {
                    setting.ramp && step != null ->
                        "3 points faster every ${ListeningSpeed.RAMP_EVERY_DAYS} days, up to ${ListeningSpeed.percent(setting.rampMax)}. " +
                            "Next: ${ListeningSpeed.percent(step.target)} in ${step.inDays} day${if (step.inDays == 1) "" else "s"}."
                    setting.ramp -> "At your max (${ListeningSpeed.percent(maxOf(setting.rampMax, effective ?: 0.0))}). Raise it to keep going."
                    else -> "As your ear gets better: 3 points faster every ${ListeningSpeed.RAMP_EVERY_DAYS} days, up to a max you choose" +
                        (if (asMade) " (starts at 60%)." else ".")
                },
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
            )
            if (setting.ramp) {
                val shownMax = dragMax?.toDouble() ?: setting.rampMax
                Text("Up to ${ListeningSpeed.percent(shownMax)}", color = Lab.colors.ink, fontSize = 14.sp)
                Slider(
                    value = shownMax.toFloat(),
                    onValueChange = { dragMax = it },
                    onValueChangeFinished = {
                        dragMax?.let { v -> onChange(ListeningSpeed.Change(rampMax = v.toDouble()), "ramp_max") }
                        dragMax = null
                    },
                    valueRange = ListeningSpeed.TARGET_MIN.toFloat()..ListeningSpeed.TARGET_MAX.toFloat(),
                    steps = steps,
                    colors = sliderColors,
                    modifier = Modifier.fillMaxWidth().testTag("listening-speed-max-slider"),
                )
            }
        }
    }
}
