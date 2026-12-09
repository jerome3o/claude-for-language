package dev.jeromeswannack.chineselearning.es.ui.capture

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill

/** What 首页 shows of 「我没说出口的话」: counts for the tile, and the 今天用上了吗？ prompt. */
data class UnsaidHomeUi(
    val today: Int = 0,
    val waiting: Int = 0,
    val used: Int = 0,
    val streak: Int = 0,
    val toAsk: List<CaptureRowUi> = emptyList(),
)

/** ✍️ 记下没说出口的话 — one tap from Home, the moment she got stuck. */
@Composable
fun UnsaidQuickCapture(onCapture: () -> Unit) {
    SecondaryPill(CaptureZh.QUICK, Modifier.fillMaxWidth().height(56.dp).testTag("home-capture"), fontSize = 18.sp, onClick = onCapture)
}

/** The feature's row on Home (→ the list). */
@Composable
fun UnsaidTile(ui: UnsaidHomeUi, onOpen: () -> Unit) {
    LabCard {
        NavRow(
            "📝", CaptureZh.FEATURE, Modifier.testTag("home-unsaid"),
            desc = CaptureZh.tileDesc(ui.today, ui.waiting, ui.used),
            badge = if (ui.streak >= 2) "🔥 ${ui.streak}" else null,
            onClick = onOpen,
        )
    }
}
