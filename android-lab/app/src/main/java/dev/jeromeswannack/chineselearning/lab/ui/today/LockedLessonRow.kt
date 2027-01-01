package dev.jeromeswannack.chineselearning.lab.ui.today

import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** A locked lesson in "Ready to unlock": what unlocks it and whether its podcast was heard already. */
data class TodayLockedRow(
    val id: String,
    val title: String,
    val unlock: dev.jeromeswannack.chineselearning.lab.core.LessonUnlock,
    val audioTitle: String? = null,
    val listened: Boolean = false,
) {
    val line: String get() = dev.jeromeswannack.chineselearning.lab.core.LessonUnlocks.lockedLine(unlock, audioTitle)
    val button: String get() = dev.jeromeswannack.chineselearning.lab.core.LessonUnlocks.buttonLabel(unlock)
}

val LessonViolet = Color(0xFF8B5CF6)

@Composable
fun LockedLessonRow(l: TodayLockedRow, onUnlock: () -> Unit, onListen: (() -> Unit)?) {
    Row(
        Modifier.fillMaxWidth().testTag("locked-lesson-${l.id}").padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(Modifier.size(38.dp).clip(CircleShape).background(LessonViolet.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
            Text("🔒", fontSize = 17.sp)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(l.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Lab.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                l.line + if (l.listened) " · listened ✓" else "",
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 3, overflow = TextOverflow.Ellipsis,
            )
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (onListen != null) {
                    Box(
                        Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp)).background(Lab.colors.faint).buttonBorder(RoundedCornerShape(22.dp)).clickable(onClick = onListen)
                            .testTag("locked-listen-${l.id}").padding(horizontal = 14.dp, vertical = 10.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("▶ Listen", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge) }
                }
                Box(
                    Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp)).background(LessonViolet).clickable(onClick = onUnlock)
                        .testTag("unlock-${l.id}").padding(horizontal = 14.dp, vertical = 10.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(l.button, color = Color.White, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge) }
            }
        }
    }
}
