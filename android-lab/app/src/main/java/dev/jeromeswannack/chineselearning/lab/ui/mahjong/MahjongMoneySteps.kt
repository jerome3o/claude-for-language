package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.HandScore
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongMoney
import dev.jeromeswannack.chineselearning.lab.core.mahjong.ScoreItem
import kotlinx.coroutines.delay

/** The colours the money steps use: on the dark win screen, or in the guide's sheet (light or dark theme). */
class MoneyColors(val ink: Color, val muted: Color, val pinyin: Color, val double: Color, val step: Color)

val WinMoneyColors = MoneyColors(ink = Color(0xFFF4F1E8), muted = Color(0xFFB9D1C4), pinyin = Gold, double = Color(0xFFFF9B8A), step = Color(0x14FFFFFF))

/** Someone who pays: a name at the table, or 上家 with its pinyin and English (the web's `Payer`). */
data class Payer(val zh: String, val pinyin: String?, val en: String)

/** ▶ plays [text] (the practice clip); says so when there is nothing to play offline. */
@Composable
fun SayButton(text: String, label: String, voice: MahjongVoice?) {
    var quiet by remember { mutableStateOf(false) }
    LaunchedEffect(quiet) { if (quiet) { delay(2200); quiet = false } }
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(48.dp)) {
        Box(
            Modifier.size(48.dp).clip(CircleShape).background(TileGreen).clickable { if (voice == null) quiet = true else voice.say(text) { ok -> quiet = !ok } }
                .semantics { contentDescription = "Play $label" }.testTag("mj-say"),
            contentAlignment = Alignment.Center,
        ) { Text("▶", color = Color.White, fontSize = 15.sp) }
        if (quiet) Text("No sound offline", color = TileRed, fontSize = 10.sp, textAlign = TextAlign.Center)
    }
}

@Composable
private fun Step(sign: String, it: ScoreItem?, c: MoneyColors, amount: String?, double: Boolean = false) {
    Row(
        Modifier.fillMaxWidth().background(c.step, RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 7.dp).testTag("mj-step-${it?.id ?: "base"}"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(sign, color = if (double) c.double else c.ink, fontWeight = FontWeight.ExtraBold, modifier = Modifier.width(38.dp))
        val times = if (it != null && it.count > 1) " × ${it.count}" else ""
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(color = c.ink, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)) { append(it?.zh ?: "底") }
                withStyle(SpanStyle(color = c.pinyin, fontSize = 14.sp)) { append("  ${it?.pinyin ?: "dǐ"}") }
                withStyle(SpanStyle(color = c.muted, fontSize = 12.sp)) { append("  ${it?.en ?: "the base"}$times") }
            },
            modifier = Modifier.weight(1f),
        )
        if (amount != null) Text(amount, color = c.ink, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
    }
}

/**
 * 🀄 The money worked out step by step, the way the tutor teaches it — the web's `MoneySteps.tsx`: 底 1, plus the flowers
 * and kongs, then × 2 for each double, what each payer pays, and the total. The win screen and 算一算 both use it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MoneySteps(score: HandScore, payers: List<Payer>, total: Int, c: MoneyColors, voice: MahjongVoice?, say: Boolean = true) {
    val w = MahjongMoney.working(score) ?: return
    val money = score.money ?: return
    val each = MahjongMoney.kuai(w.each)
    val all = MahjongMoney.kuai(total)
    val one = payers.singleOrNull()
    Column(Modifier.fillMaxWidth().testTag("mj-money"), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Step("", null, c, "1")
        for (it in w.adds) Step("+ ${it.add * it.count}", it, c, null)
        if (w.adds.isNotEmpty() && w.doubles.isNotEmpty()) Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp).testTag("mj-step-sum"), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("=", color = c.ink, fontWeight = FontWeight.ExtraBold, modifier = Modifier.width(38.dp))
            Text("flowers first, then double", color = c.muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
            Text("${w.sum}", color = c.ink, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
        }
        for (d in w.doubles) Step("× 2", d.item, c, "${d.after}", double = true)
        if (w.capped) Text("The table’s cap stops the doubling here.", color = c.muted, fontSize = 13.sp)
        Row(Modifier.fillMaxWidth().padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PayBox(
                Modifier.weight(1f).testTag("mj-pays"), "${one?.zh ?: "每家"}给${each.zh}",
                (if (one == null) "měi jiā " else one.pinyin?.let { "$it " } ?: "") + "gěi ${each.pinyin}",
                if (one == null) "Each pays ${w.each} 块: ${payers.joinToString(", ") { it.en }}" else "${MahjongMoney.capital(one.en)} ${if (one.en == "You") "pay" else "pays"} ${w.each} 块",
            )
            if (one == null) PayBox(Modifier.weight(1f).testTag("mj-pays-total"), "一共${all.zh}", "yígòng ${all.pinyin}", "${w.each} × ${payers.size} = $total")
        }
        if (say) {
            val s = MahjongMoney.sentence(money)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                SayButton("${s.zh}。", "the sum", voice)
                Column(Modifier.weight(1f)) {
                    Text("${s.zh}。", color = c.ink, fontWeight = FontWeight.Bold)
                    Text("${s.pinyin}.", color = c.pinyin, fontSize = 13.sp)
                }
            }
        }
        if (w.extra.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.testTag("mj-extra")) {
            for (it in w.extra) Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(color = c.ink, fontWeight = FontWeight.Bold)) { append(it.zh) }
                    withStyle(SpanStyle(color = c.pinyin, fontSize = 13.sp)) { append(" ${it.pinyin}") }
                    withStyle(SpanStyle(color = c.muted, fontSize = 12.sp)) { append(" ${it.en} · no extra money") }
                },
            )
        }
    }
}

@Composable
private fun PayBox(modifier: Modifier, zh: String, pinyin: String, en: String) {
    Column(modifier.heightIn(min = 84.dp).background(Gold, RoundedCornerShape(12.dp)).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Text(zh, color = Color(0xFF3B2A00), fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, textAlign = TextAlign.Center)
        Text(pinyin, color = Color(0xFF6B4A00), fontSize = 13.sp, textAlign = TextAlign.Center)
        Text(en, color = Color(0xFF3B2A00), fontSize = 12.sp, textAlign = TextAlign.Center)
    }
}
