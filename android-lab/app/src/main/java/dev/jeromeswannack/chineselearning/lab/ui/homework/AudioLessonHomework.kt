package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * Voice-only homework (docs/HOMEWORK.md §13; the web's AudioLessonPass): the tutor's audio lesson, copied into the
 * student's own audio lessons. What to do, then ▶ Open the lesson — its player (hands-free: it stops at each 🎤 turn
 * and listens, with the phone locked too) marks the homework done at the end, with the turns' result for the tutor.
 */
@Composable
fun AudioLessonPassContent(ui: PassUi.AudioLesson, onOpen: (String) -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp).testTag("hw-audio-pass"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(Modifier.widthIn(max = 560.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                val turns = if (ui.sayPoints > 0) " · ${ui.sayPoints} turn${if (ui.sayPoints == 1) "" else "s"} to say" else ""
                Text("🎧 Audio lesson$turns", style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
                if (ui.done) dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill("done", dueColor("done")) else DueChip(ui.due)
            }
            Text(ui.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
            LabCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(ui.tutorName?.let { "From $it" } ?: "What to do", style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
                    Text(
                        if (ui.sayPoints > 0) {
                            "Listen — no need to look, the phone can be locked. At each 🎤 turn the lesson stops: say the sentence, and it carries on once you've said it right. It's done when you reach the end."
                        } else {
                            "Listen to it to the end. It's done when you reach the end."
                        },
                        style = MaterialTheme.typography.bodyLarge,
                        color = Lab.colors.ink,
                    )
                }
            }
            PrimaryPill(if (ui.done) "▶ Listen again" else "▶ Open the lesson", Modifier.fillMaxWidth().height(56.dp).testTag("hw-audio-open")) { onOpen(ui.targetId) }
            if (ui.done) {
                LabCard {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("✅ Done" + if (ui.note != null) " — ${ui.tutorName ?: "your tutor"} sees:" else "!", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
                        ui.note?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted) }
                    }
                }
            }
        }
    }
}
