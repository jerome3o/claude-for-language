package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.ErrorState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.teaching.TeachingFormat
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Small shared pieces of the admin screens (stat tiles, the card, offline / error handling, dates). */

private val WHEN = DateTimeFormatter.ofPattern("d MMM, HH:mm", Locale.UK)
private val DAY = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.UK)

/** "12 Dec, 14:05" in the phone's zone (web `when()` / formatDate); "—" / "Never" when missing. */
fun adminWhen(iso: String?, zone: ZoneId = ZoneId.systemDefault(), missing: String = "—"): String {
    val t: Instant = TeachingFormat.parse(iso) ?: return iso?.takeIf { it.isNotBlank() } ?: missing
    return WHEN.format(t.atZone(zone))
}

/** "12 Dec 2026". */
fun adminDay(iso: String?, zone: ZoneId = ZoneId.systemDefault()): String {
    val t: Instant = TeachingFormat.parse(iso) ?: return iso ?: ""
    return DAY.format(t.atZone(zone))
}

/** A rounded card for one record (a request, a user, an invite). */
@Composable
fun AdminCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = content,
    )
}

/** One number tile ("12 · Users"). */
@Composable
fun RowScope.AdminStat(number: String, label: String, color: Color = Lab.colors.ink) {
    Column(
        Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).padding(vertical = 14.dp, horizontal = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(number, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = color, maxLines = 1)
        Text(label, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, textAlign = TextAlign.Center, maxLines = 1)
    }
}

/** A small tinted tag ("Admin", "Spanish app", "Typed e-mail · unverified"). */
@Composable
fun AdminTag(text: String, color: Color) {
    Text(
        text,
        color = color,
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(color.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 2.dp),
        maxLines = 1,
    )
}

@Composable
fun MutedText(text: String, modifier: Modifier = Modifier) =
    Text(text, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = modifier)

/** Label · value line in a details grid. */
@Composable
fun AdminField(label: String, value: String) {
    Row(Modifier.fillMaxWidth().heightIn(min = 28.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.width(132.dp))
        Text(value, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, modifier = Modifier.weight(1f))
    }
}

/**
 * The top of every admin list: the cached-nothing states (spinner, offline, error) when there is no
 * data, else a notice above the data when the last refresh failed.
 */
@Composable
fun <T> AdminLoadState(load: AdminLoad<T>, onRetry: () -> Unit, content: @Composable (T) -> Unit) {
    val data = load.data
    when {
        data != null -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (load.offline) InlineNotice(ADMIN_OFFLINE, kind = NoticeKind.Offline, actionLabel = "Retry", onAction = onRetry)
            else if (load.error != null) InlineNotice(load.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = onRetry)
            content(data)
        }
        load.offline -> EmptyState("📴", "You're offline", body = "Admin works on the server — connect and try again. Nothing has changed.", actionLabel = "Try again", onAction = onRetry)
        load.loading -> LoadingState()
        else -> ErrorState(load.error ?: "Something went wrong.", onRetry = onRetry)
    }
}

/** A row that folds a section open / shut ("🤖 Likely bots (3) ›"). */
@Composable
fun FoldRow(label: String, open: Boolean, onToggle: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).clickable(onClick = onToggle).padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        Text(if (open) "▾" else "▸", color = Lab.colors.muted, fontSize = 18.sp)
    }
}
