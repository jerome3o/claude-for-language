package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRules
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * 🀄 The lobby — port of the web's `MahjongLobby.tsx`: seats (2 / 4), a preset (东北 default), ⚙️ every rule as a
 * plain-language toggle ([RulesSheet]), Deal. In a call either person changes it (the room normalizes what it gets).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MahjongLobby(
    seats: Int,
    rules: MahjongRules,
    onChange: (Int, MahjongRules) -> Unit,
    onStart: () -> Unit,
    inCall: Boolean,
    log: List<String> = emptyList(),
    seatLabels: Pair<String, String> = "a hand each" to "two hands each",
    initialSheet: Boolean = false,
    voice: MahjongVoice? = null,
    track: (String, Map<String, Any?>) -> Unit = { _, _ -> },
) {
    var sheet by remember { mutableStateOf(initialSheet) }
    var guide by remember { mutableStateOf<String?>(null) }
    val problem = MahjongRulesKit.rulesProblem(rules, seats)
    val changed = MahjongRulesKit.changedFromPreset(rules)
    val ink = Color(0xFFF4F1E8)
    val muted = Color(0xFFB9D1C4)
    Column(
        Modifier.fillMaxWidth().background(Brush.radialGradient(listOf(Felt, FeltDark)), RoundedCornerShape(12.dp)).padding(14.dp).testTag("mj-lobby"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("麻将  májiàng · Mahjong", color = ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        if (inCall) Text("Either of you can set this up. Say 吃 碰 杠 胡 out loud as you play!", color = muted, fontSize = 14.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (n in listOf(2, 4)) {
                val on = seats == n
                Column(
                    Modifier.weight(1f).heightIn(min = 52.dp).background(if (on) Color.White else Color.Transparent, RoundedCornerShape(12.dp)).border(1.dp, ink.copy(alpha = 0.3f), RoundedCornerShape(12.dp))
                        .clickable { onChange(n, MahjongRulesKit.fix(rules, n)) }.padding(6.dp).testTag("mj-seats-$n"),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(if (n == 2) "二人" else "四人", color = if (on) Color(0xFF12352A) else ink, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                    Text(if (n == 2) seatLabels.first else seatLabels.second, color = if (on) Color(0xFF3B5A4C) else muted, fontSize = 12.sp)
                }
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), maxItemsInEachRow = 2) {
            for (id in MahjongRulesKit.PRESET_ORDER) {
                val p = MahjongRulesKit.PRESET_NAMES.getValue(id)
                val on = MahjongRulesKit.presetKey(rules) == id
                Column(
                    Modifier.weight(1f).heightIn(min = 54.dp).background(if (on) Gold else Color(0x14FFFFFF), RoundedCornerShape(12.dp))
                        .clickable { onChange(seats, MahjongRulesKit.fix(MahjongRulesKit.preset(id), seats)) }.padding(8.dp).testTag("mj-preset-$id"),
                ) {
                    Text(p.zh, color = if (on) Color(0xFF3B2A00) else ink, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                    Text(p.en + if (id == MahjongRulesKit.DEFAULT_PRESET) " · default" else "", color = if (on) Color(0xFF5A4300) else muted, fontSize = 12.sp)
                }
            }
        }
        Text(MahjongRulesKit.presetName(rules).blurb + if (changed.isNotEmpty()) " Custom: ${changed.size} rule${if (changed.size > 1) "s" else ""} changed." else "", color = muted, fontSize = 14.sp, modifier = Modifier.testTag("mj-blurb"))
        problem?.let { Text(it, color = Color(0xFFFFB3A7)) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((tab, zh, sub) in listOf(Triple("hands", "📖 胡牌", "hú pái · How to win"), Triple("practice", "🧮 算一算", "suàn yi suàn · The money"))) Column(
                Modifier.weight(1f).heightIn(min = 54.dp).background(Color(0x14FFFFFF), RoundedCornerShape(12.dp)).border(1.dp, ink.copy(alpha = 0.3f), RoundedCornerShape(12.dp))
                    .clickable { guide = tab }.padding(6.dp).testTag(if (tab == "hands") "mj-open-guide" else "mj-open-practice"),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
            ) {
                Text(zh, color = ink, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Text(sub, color = muted, fontSize = 12.sp)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            MjButton("⚙️ Rules", tag = "mj-open-rules") { sheet = true }
            MjButton("开始", "kāishǐ · Deal", "primary", enabled = problem == null, tag = "mj-start", onClick = onStart)
        }
        if (log.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("Hands played (${log.size})", color = muted, fontWeight = FontWeight.SemiBold)
            log.takeLast(6).forEach { Text("· $it", color = muted, fontSize = 12.sp) }
        }
    }
    if (sheet) RulesSheet(seats, rules, onChange = { onChange(seats, it) }, onClose = { sheet = false }, inCall = inCall)
    guide?.let { MahjongGuideSheet(onClose = { guide = null }, inCall = inCall, from = "lobby", voice = voice, track = track, initialTab = it, rules = rules) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RulesSheet(seats: Int, rules: MahjongRules, onChange: (MahjongRules) -> Unit, onClose: () -> Unit, inCall: Boolean = false) {
    val changed = MahjongRulesKit.changedFromPreset(rules).toSet()
    LabFormSheet(
        onDismiss = onClose,
        title = "⚙️ 规则 guīzé · Rules — ${MahjongRulesKit.presetName(rules).zh}${if (changed.isNotEmpty()) " · custom" else ""}",
        footer = {
            MjButtonRow(Modifier.weight(1f).height(52.dp), "Reset", enabled = changed.isNotEmpty()) { onChange(MahjongRulesKit.fix(MahjongRulesKit.preset(MahjongRulesKit.presetKey(rules)), seats)) }
            MjButtonRow(Modifier.weight(1f).height(52.dp).testTag("mj-rules-done"), "Done", primary = true, onClick = onClose)
        },
    ) {
        for (g in MahjongRulesKit.RULE_GROUPS) {
            Text("${g.zh}  ${g.en}", color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 16.sp, modifier = Modifier.padding(top = 10.dp))
            for (f in MahjongRulesKit.fieldsFor(rules).filter { it.group == g.id }) {
                val v = rules.value(f.key)
                Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).testTag("mj-rule-${f.key}"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${f.zh}  ${f.pinyin} · ${f.en}" + if (f.key in changed) " ●" else "", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(f.help, color = Lab.colors.muted, fontSize = 12.sp)
                        }
                        if (f.choices == null) Switch(checked = v == true, onCheckedChange = { onChange(MahjongRulesKit.fix(rules.with(f.key, it), seats)) })
                    }
                    // In a call "wait for an answer" is not offered: how long a wait lasted would give a hand away.
                    (if (inCall && f.key == "claim_ms") f.choices?.filter { it.value != 0 } else f.choices)?.let { cs ->
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (c in cs) {
                                val on = c.value == v
                                Text(
                                    c.label, color = if (on) Lab.colors.onAccent else Lab.colors.ink, fontSize = 13.sp,
                                    modifier = Modifier.heightIn(min = 40.dp).background(if (on) Lab.colors.accent else Lab.colors.card, RoundedCornerShape(10.dp)).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(10.dp))
                                        .clickable { onChange(MahjongRulesKit.fix(rules.with(f.key, c.value), seats)) }.padding(horizontal = 10.dp, vertical = 10.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MjButtonRow(modifier: Modifier, label: String, primary: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Row(
        modifier.background(if (primary) Lab.colors.accent else Lab.colors.card, RoundedCornerShape(12.dp)).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp))
            .then(if (enabled) Modifier.clickable(onClick = onClick) else Modifier),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) { Text(label, color = if (primary) Lab.colors.onAccent else Lab.colors.ink.copy(alpha = if (enabled) 1f else 0.4f), fontWeight = FontWeight.Bold) }
}
