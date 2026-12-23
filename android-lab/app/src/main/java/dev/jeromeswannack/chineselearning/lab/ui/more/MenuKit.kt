package dev.jeromeswannack.chineselearning.lab.ui.more

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AppMenu
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** One row of a menu (More, its groups, Settings, search results), as the web's `MenuRow`. */
data class MenuRowUi(
    val key: String,
    val icon: String,
    val label: String,
    val desc: String? = null,
    /** Its Chinese name, after the label. */
    val zh: String? = null,
    /** Opens the browser / the main app: ↗. */
    val external: Boolean = false,
    val onClick: () -> Unit,
)

/** 52dp: icon · name · one short line · ›. */
@Composable
fun MenuRow(r: MenuRowUi, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClick = r.onClick).padding(horizontal = 16.dp, vertical = 6.dp).testTag("menu-row-${r.key}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(28.dp), contentAlignment = Alignment.Center) { Text(r.icon, fontSize = 20.sp, maxLines = 1, softWrap = false, color = Lab.colors.ink) }
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(
                buildAnnotatedString {
                    append(r.label)
                    if (r.zh != null) withStyle(SpanStyle(color = Lab.colors.muted, fontWeight = FontWeight.Normal)) { append("  ${r.zh}") }
                },
                style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Lab.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            if (r.desc != null) Text(r.desc, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(8.dp))
        if (r.external) Icon(Icons.AutoMirrored.Filled.OpenInNew, "Opens the browser", Modifier.size(18.dp), tint = Lab.colors.muted)
        else Text("›", color = Lab.colors.muted, fontSize = 22.sp)
    }
}

/** Rows in one card, a hairline between them; two columns on the unfolded screen when [columns]. */
@Composable
fun MenuCard(rows: List<MenuRowUi>, modifier: Modifier = Modifier, columns: Boolean = false) {
    LabCard(modifier) {
        BoxWithConstraints {
            val perRow = if (columns && maxWidth >= 560.dp) 2 else 1
            Column {
                rows.chunked(perRow).forEachIndexed { i, line ->
                    if (i > 0) RowDivider()
                    Row {
                        line.forEach { MenuRow(it, Modifier.weight(1f)) }
                        if (line.size < perRow) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

/** The shortcut tiles at the top of More, four in a row. */
@Composable
fun MenuTiles(items: List<AppMenu.Item>, onOpen: (AppMenu.Item) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.testTag("menu-shortcuts"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (line in items.chunked(AppMenu.SHORTCUT_COUNT)) {
            // One height per row, whichever name takes two lines.
            Row(Modifier.height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (item in line) {
                    Column(
                        Modifier.weight(1f).fillMaxHeight().heightIn(min = 76.dp).clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).clickable { onOpen(item) }.padding(horizontal = 2.dp, vertical = 10.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                    ) {
                        Text(item.icon, fontSize = 22.sp, color = Lab.colors.ink)
                        Text(
                            item.label.substringBefore(" / "), style = MaterialTheme.typography.labelMedium, color = Lab.colors.ink,
                            textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                repeat(AppMenu.SHORTCUT_COUNT - line.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}
