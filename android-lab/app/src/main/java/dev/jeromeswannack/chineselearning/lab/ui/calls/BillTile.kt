package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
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
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySpec
import dev.jeromeswannack.chineselearning.lab.core.calls.BillSituation
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.PayBill
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 🧾 Fighting to pay the bill (抢着买单) — web components/calls/activities/BillView.tsx; docs/VIDEO_CALLS.md
 * "In-call activities → Paying the bill". The guest (a) sees the situation, a goal and 3–4 strategies / gestures
 * in ENGLISH, each with its own 💡 Chinese peek; a strategy the friend ticks lights up "✓ landed" live. The
 * friend (b) plays the other diner from a Chinese console (their stance, lines), ticks each strategy pulled off
 * in Chinese and ends the round with who paid. Both then see the result and the answer key; the summary shows
 * the key for the whole game. Never crashes the call: bounded lookups, actions through the controller.
 */

private val GOOD = Palette.Good

@Composable
internal fun BillBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val sits = spec.situations.orEmpty()
    val sit = sits.getOrNull(s.round)
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val result = s.results.firstOrNull { it.round == s.round }
    var ending by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, result) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && ending == key && result != null) {
            ending = null
            actions.billEnded(s.round, PayBill.payerOf(result) ?: "a", result.correct == true, result.itemsRight ?: 0, result.itemsTotal ?: 0, if (solo) "solo" else "friend")
        }
    }
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    if (sit == null) {
        Text("No situation here.", color = Lab.colors.muted)
        return
    }
    Column(Modifier.fillMaxWidth().testTag("bill-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "🧾 Situation ${s.round + 1} of ${sits.size}: ${sit.emoji} ${sit.title.english}${if (solo || role == "b" || reveal) " · ${sit.title.hanzi}" else ""} · bill ¥${sit.amount}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        if (reveal && result != null) BillResult(s, sit, solo, role)
        if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= sits.size) "Finish ▸" else "Next situation ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        val end: (String) -> Unit = { payer -> ending = "${s.sessionId}:${s.round}"; act(ActivityAction.BillEnd(payer), ActivityFeel.TICK) }
        if (solo) {
            val guest: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🧾 Guest"); GuestCard(s, sit) } }
            val friend: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🍽 Friend"); FriendConsole(s, sit, ::can, ::act, end) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                guest(Modifier.weight(1f))
                friend(Modifier.weight(1f))
            } else {
                guest(Modifier.fillMaxWidth())
                friend(Modifier.fillMaxWidth())
            }
        } else if (role == "a") GuestCard(s, sit)
        else FriendConsole(s, sit, ::can, ::act, end)
    }
}

// ------------------------------------------------------------------ the guest's card (English)

@Composable
private fun GuestCard(s: ActivitySession, sit: BillSituation) {
    val reveal = s.phase == ActivityPhases.REVEAL
    // EN (default) = English ONLY; 中文 = the Chinese (hanzi + pinyin); both after the round (CardLanguage).
    var lang by rememberCardLanguage("a")
    val shown = cardShow(lang, reveal)
    val zh = shown != CardLanguage.EN
    val enOn = shown != CardLanguage.ZH
    val used = s.data.used.orEmpty()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("bill-card"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("${sit.emoji} ${if (enOn) sit.title.english else sit.title.hanzi}", color = MK_INK, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                if (enOn) Text(sit.scene.english, color = MK_INK, fontSize = 15.sp)
            }
            if (!reveal) CardLangToggle(lang, "bill-lang") { lang = it }
        }
        if (zh) ZhLine(sit.scene)
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White).padding(8.dp).testTag("bill-goal")) {
            if (enOn) Text("🎯 ${sit.goalSay.english}", color = MK_INK, fontSize = 16.sp, fontWeight = FontWeight.Bold) else Text("🎯", fontSize = 16.sp)
            if (zh) ZhLine(sit.goalSay)
        }
        Text("Fight for the bill in Chinese — try these (and act them out):", color = Color(0xFF92400E), fontSize = 14.sp)
        PayBill.strategies(s.spec, s.round).forEach { t ->
            val on = t.id in used
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (on) Color(0xFFF0FDF4) else Color.White)
                    .border(1.dp, if (on) Color(0xFF22C55E) else Color(0xFFFDE68A), RoundedCornerShape(12.dp)).padding(8.dp).testTag("bill-strategy-${t.id}"),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(t.emoji, fontSize = 22.sp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (enOn) Text(t.english, color = Color(0xFF1F2937), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                    if (t.gesture.isNotEmpty()) Text("👐 ${t.gesture}", color = Lab.colors.muted, fontSize = 13.sp, fontStyle = FontStyle.Italic)
                    if (zh) t.say.forEach { ZhLine(it, en = reveal, size = 17) }
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (on) Text("✓ landed", color = Color(0xFF15803D), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        if (!reveal) Text("Your friend ticks each one you pull off in Chinese — then says who paid.", color = MK_INK.copy(alpha = 0.85f), fontSize = 13.sp)
    }
}

// ------------------------------------------------------------------ the friend's console (Chinese)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FriendConsole(s: ActivitySession, sit: BillSituation, can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit, end: (String) -> Unit) {
    // EN / 中文 (CardLanguage, the tutor's side): 中文 = hanzi + pinyin, EN adds the English; both after the check.
    var lang by rememberCardLanguage("b")
    val shown = cardShow(lang, s.phase == ActivityPhases.REVEAL)
    val py = shown != CardLanguage.EN
    val en = shown != CardLanguage.ZH
    val used = s.data.used.orEmpty()
    Column(Modifier.fillMaxWidth().testTag("bill-console"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ConsoleHead("🍽", sit.title.hanzi, "账单 ¥${sit.amount}", lang.takeIf { s.phase != ActivityPhases.REVEAL }, "bill-console-lang") { lang = it }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp).testTag("bill-stance"),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Text("你的角色 · your part", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            Text(sit.stance.hanzi, color = Lab.colors.ink, fontSize = 16.sp)
            if (py) Text(sit.stance.pinyin, color = Lab.colors.muted, fontSize = 12.sp)
            if (en) Text(sit.stance.english, color = Lab.colors.muted, fontSize = 12.sp)
            Text("The guest’s card says: ${PayBill.goalWords(sit.goal)}", color = Lab.colors.muted, fontSize = 12.sp)
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text("他说出来了吗？· tick what he pulls off in Chinese", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            PayBill.strategies(s.spec, s.round).forEach { t ->
                val on = t.id in used
                val a = ActivityAction.BillTick(t.id, !on)
                val ok = can(a)
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(10.dp)).background(if (on) Color(0xFFF0FDF4) else Color.White)
                        .border(1.dp, if (on) Color(0xFF22C55E) else Color(0xFFE5E7EB), RoundedCornerShape(10.dp))
                        .bouncyClickable(enabled = ok) { act(a, ActivityFeel.TICK) }.padding(8.dp).testTag("bill-tick-${t.id}"),
                    horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier.size(28.dp).clip(RoundedCornerShape(6.dp)).background(if (on) GOOD else Color.Transparent).border(2.dp, if (on) GOOD else Color(0xFF9CA3AF), RoundedCornerShape(6.dp)),
                        contentAlignment = Alignment.Center,
                    ) { if (on) Text("✓", color = Color.White, fontWeight = FontWeight.Bold) }
                    Column(Modifier.weight(1f)) {
                        Text("${t.emoji} ${t.say.firstOrNull()?.hanzi.orEmpty()}", color = Lab.colors.ink, fontSize = 16.sp)
                        if (py) Text(t.say.firstOrNull()?.pinyin.orEmpty(), color = Lab.colors.muted, fontSize = 12.sp)
                        Text(t.english, color = Lab.colors.muted, fontSize = 12.sp)
                        if (t.say.size > 1) Text("也可以：${t.say.drop(1).joinToString(" ") { it.hanzi }}", color = Lab.colors.muted, fontSize = 12.sp)
                    }
                }
            }
        }
        GlossList("你可以说 · say", sit.lines, py, en)
        if (s.phase == ActivityPhases.PLAY) Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFFEEF2FF)).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(10.dp).testTag("bill-end-row"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text("最后谁买单？· who paid in the end?", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                PayBill.PAYERS.forEach { payer ->
                    val label = when (payer) { "a" -> "🧾 他买单了 He paid"; "b" -> "🙋 我买单了 I paid"; else -> "➗ AA制 Split it" }
                    SecondaryPill(label, Modifier.testTag("bill-end-$payer"), enabled = can(ActivityAction.BillEnd(payer))) { end(payer) }
                }
            }
        }
        PhraseBox("💬 Phrasebook", s.spec.hostPhrases.orEmpty())
    }
}

// ------------------------------------------------------------------ the result + answer key

@Composable
private fun BillResult(s: ActivitySession, sit: BillSituation, solo: Boolean, role: String) {
    val r = s.results.firstOrNull { it.round == s.round } ?: return
    val payer = PayBill.payerOf(r) ?: return
    val text = PayBill.PAYER_TEXT[payer] ?: return
    val won = r.correct == true
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (won) Color(0xFFF0FDF4) else MK_PAPER).border(1.dp, if (won) Color(0xFFBBF7D0) else Color(0xFFFDE68A), RoundedCornerShape(14.dp))
            .padding(12.dp).testTag("bill-result"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            "${if (solo || role == "a") text.guest else text.friend} · ${text.zh} ${if (won) "— just as the card wanted ✓" else "— the card wanted: ${PayBill.goalWords(sit.goal)} ✗"}",
            color = Color(0xFF14532D), fontSize = 18.sp, fontWeight = FontWeight.Bold,
        )
        Text("${r.itemsRight ?: 0} / ${r.itemsTotal ?: 0} strategies pulled off in Chinese", color = Color(0xFF374151), fontSize = 14.sp, modifier = Modifier.testTag("bill-result-sub"))
        BillAnswerKey(s.spec, s.round, s.data.used.orEmpty())
    }
}

/** The Chinese for every strategy of a round (or, [round] null, of the whole game — the summary). */
@Composable
internal fun BillAnswerKey(spec: ActivitySpec, round: Int?, used: List<String>) {
    val list = PayBill.key(spec, round)
    if (list.isEmpty()) return
    Column(Modifier.fillMaxWidth().testTag(if (round == null) "bill-key-all" else "bill-key"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(if (round == null) "Answer key — every strategy in Chinese" else "Answer key", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        list.forEach { t ->
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White)
                    .border(1.dp, if (t.id in used) Color(0xFF86EFAC) else Color(0xFFE5E7EB), RoundedCornerShape(10.dp)).padding(8.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text("${t.emoji} ${t.english}${if (t.id in used) " ✓" else ""}", color = Color(0xFF374151), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                t.say.forEach { ZhLine(it, en = true, size = 17) }
            }
        }
    }
}
