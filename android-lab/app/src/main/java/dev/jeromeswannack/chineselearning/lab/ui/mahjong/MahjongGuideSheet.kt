package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import android.content.Context
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.GuideText
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongGuide
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongMoney
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRules
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabSheetFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetScaffold
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetTitle
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** The guide's parts, in the web's order: id, Chinese, English. */
private val TABS = listOf(Triple("hands", "牌型", "Hands"), Triple("ways", "胡法", "Ways to win"), Triple("money", "算钱", "Money"), Triple("practice", "算一算", "Practice"))
private val PART_NAMES = mapOf("examples" to ("例子" to "Examples"), "questions" to ("问题" to "Questions"), "more" to ("更多" to "More"))
private val WinRing = Color(0xFFE0A100)

@Composable
private fun sheetMoneyColors() = MoneyColors(ink = Lab.colors.ink, muted = Lab.colors.muted, pinyin = Lab.colors.accent, double = Lab.colors.markWrong, step = Lab.colors.card)

/** The place in 算一算, kept on this phone. */
class MoneyPlace(ctx: Context) {
    private val prefs = ctx.applicationContext.getSharedPreferences("lab-mahjong", Context.MODE_PRIVATE)
    val seed: String = prefs.getString("money-seed", null) ?: (System.currentTimeMillis() % 1_000_000_000L).toString().also { prefs.edit().putString("money-seed", it).apply() }
    var n: Int
        get() = prefs.getInt("money-n", 0)
        set(v) = prefs.edit().putInt("money-n", v).apply()
}

/** The English, hidden until tapped. */
@Composable
private fun EnglishTap(en: String) {
    var open by remember(en) { mutableStateOf(false) }
    Text(
        if (open) en else "EN", color = Lab.colors.muted, fontSize = if (open) 14.sp else 13.sp, fontWeight = if (open) FontWeight.Normal else FontWeight.Bold,
        textDecoration = if (open) null else TextDecoration.Underline,
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { open = !open }.semantics { contentDescription = if (open) en else "Show the English" }
            .heightIn(min = 40.dp).padding(vertical = 10.dp, horizontal = 2.dp).testTag("mj-en"),
    )
}

@Composable
private fun Card(tag: String, content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.fillMaxWidth().background(Lab.colors.faint, RoundedCornerShape(14.dp)).padding(12.dp).testTag(tag), verticalArrangement = Arrangement.spacedBy(4.dp), content = content)

/** ▶, then the Chinese, its pinyin and the English behind a tap. */
@Composable
private fun Line(say: String, t: GuideText, voice: MahjongVoice?, tag: String? = null, title: @Composable (() -> Unit)? = null) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        SayButton(say, t.zh, voice)
        Column(Modifier.weight(1f)) {
            title?.invoke()
            Text(t.zh, color = Lab.colors.ink, fontSize = 19.sp, lineHeight = 27.sp, modifier = if (tag != null) Modifier.testTag(tag) else Modifier)
            Text(t.pinyin, color = Lab.colors.accent, fontSize = 14.sp)
            EnglishTap(t.en)
        }
    }
}

@Composable
private fun Name(zh: String, pinyin: String) = Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
    Text(zh, color = Lab.colors.ink, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold)
    Text(pinyin, color = Lab.colors.accent, fontSize = 15.sp)
}

@Composable
private fun WinTile(tile: String, win: Boolean) = Box(if (win) Modifier.border(2.dp, WinRing, RoundedCornerShape(4.dp)).testTag("mj-win-tile") else Modifier) { MahjongTileView(tile, 21.dp) }

/**
 * 🀄 The 胡牌 guide — the web's `MahjongGuide.tsx`: the special hands with an example of each in our own tiles, the special
 * ways to win, who pays and how the money works in the tutor's words (English behind a tap, ▶ on every line), and the
 * money practice. Opens over the lobby or a game in progress, which carries on underneath ([myMove]: it needs me now).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MahjongGuideSheet(
    onClose: () -> Unit, inCall: Boolean, from: String, voice: MahjongVoice?, track: (String, Map<String, Any?>) -> Unit,
    initialTab: String = "hands", myMove: Boolean = false, place: MoneyPlace? = null,
    /** The rules in play: a table that doesn't count money says that this guide is for the one that does. */
    rules: MahjongRules? = null,
) {
    val ctx = LocalContext.current
    val at = remember { place ?: MoneyPlace(ctx) }
    var tab by remember { mutableStateOf(initialTab) }
    var n by remember { mutableIntStateOf(at.n) }
    var picked by remember { mutableStateOf<List<String>>(emptyList()) }
    val scroll = rememberScrollState()
    val q = remember(n) { MahjongGuide.question(at.seed, n) }
    val done = picked.size >= q.asks.size
    val go: (Int) -> Unit = { to -> picked = emptyList(); at.n = to; n = to }
    LaunchedEffect(tab) {
        scroll.scrollTo(0)
        track("mahjong.guide_open", mapOf("tab" to tab, "from" to from, "in_call" to inCall))
    }
    LaunchedEffect(n) { scroll.scrollTo(0) }
    LaunchedEffect(voice) { voice?.prefetchGuide() }
    LabSheetFrame(onClose) {
        SheetScaffold(
            fillHeight = true, scrollState = scroll, spacing = 10.dp,
            header = {
                SheetTitle("📖 胡牌 hú pái · How to win")
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for ((id, zh, en) in TABS) TabButton(Modifier.weight(1f).testTag("mj-guide-tab-$id"), zh, en, tab == id) { tab = id }
                }
            },
            footer = {
                if (myMove) Text("轮到你了 · your move", color = Lab.colors.accent, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).align(Alignment.CenterVertically).testTag("mj-guide-move"))
                SheetButton(Modifier.weight(1f).testTag("mj-guide-close"), if (from == "table") "Back to the game" else "Close", primary = myMove, onClick = onClose)
                if (tab == "practice" && done) SheetButton(Modifier.weight(1f).testTag("mj-practice-next"), "下一题 · Next", primary = true) { go(n + 1) }
            },
        ) {
            val g = MahjongGuide.data
            if (rules != null && rules.scoring != "money" && tab != "practice") Text("These are the rules of 东北麻将. ${MahjongRulesKit.presetName(rules).zh} counts a win differently.", color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.testTag("mj-guide-note"))
            when (tab) {
                "hands" -> for (h in g.hands) Card("mj-guide-${h.id}") {
                    val say = MahjongGuide.say(h.zh, h.text)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        SayButton(say, h.zh, voice)
                        Column {
                            Name(h.zh, h.pinyin)
                            if (h.double) Text("翻倍 fānbèi × 2", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.background(TileRed, RoundedCornerShape(20.dp)).padding(horizontal = 9.dp, vertical = 1.dp))
                            else Text("不加钱 bù jiā qián · no extra money", color = Lab.colors.muted, fontSize = 13.sp)
                        }
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(vertical = 4.dp)) {
                        h.groups.forEachIndexed { i, tiles ->
                            Row(horizontalArrangement = Arrangement.spacedBy(1.dp)) { tiles.forEachIndexed { j, t -> WinTile(t, h.win[0] == i && h.win[1] == j) } }
                        }
                    }
                    Text(h.text.zh, color = Lab.colors.ink, fontSize = 19.sp, lineHeight = 27.sp)
                    Text(h.text.pinyin, color = Lab.colors.accent, fontSize = 14.sp)
                    EnglishTap("${h.en}. ${h.text.en}")
                }
                "ways" -> {
                    for (x in g.ways) Card("mj-guide-${x.id}") { Line(MahjongGuide.say(x.zh, x.text), x.text.copy(en = "${x.en}. ${x.text.en}"), voice) { Name(x.zh, x.pinyin) } }
                    Heading("谁给钱？", "Shéi gěi qián? · Who pays?")
                    for (x in g.pays) Card("mj-guide-pay-${x.id}") { Line(MahjongGuide.say(x.zh, x.text), x.text.copy(en = "${x.en}. ${x.text.en}"), voice) { Name(x.zh, x.pinyin) } }
                }
                "money" -> {
                    Column(Modifier.fillMaxWidth().border(2.dp, TileGreen, RoundedCornerShape(14.dp)).padding(12.dp).testTag("mj-formula"), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("（底 1 ＋ 花儿）× 2 × 2 …", color = Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center)
                        Text("dǐ yī jiā huār, zài fānbèi", color = Lab.colors.accent, fontSize = 14.sp)
                        Text("1 块, plus the flowers, then doubled once for each special thing.", color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
                    }
                    for (x in g.money) Card("mj-guide-${x.id}") { Line(MahjongGuide.say(x.zh, x.text), x.text.copy(en = "${x.en}. ${x.text.en}"), voice) { Name(x.zh, x.pinyin) } }
                    Heading("玩法", "wánfǎ · The rules of this table")
                    for (x in g.rules) Card("mj-guide-${x.id}") { Line(x.zh, GuideText(x.zh, x.pinyin, x.en), voice) }
                }
                else -> Practice(at.seed, n, picked, go, voice, scroll) { ask, value, right ->
                    picked = picked + value
                    track("mahjong.money_answer", mapOf("set" to q.set, "ask" to ask, "right" to right, "in_call" to inCall))
                }
            }
        }
    }
}

@Composable
private fun Heading(zh: String, rest: String) = Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
    Text(zh, color = Lab.colors.ink, fontSize = 19.sp, fontWeight = FontWeight.Bold)
    Text(rest, color = Lab.colors.muted, fontSize = 13.sp)
}

@Composable
private fun TabButton(modifier: Modifier, zh: String, en: String, on: Boolean, onClick: () -> Unit) = Column(
    modifier.heightIn(min = 50.dp).clip(RoundedCornerShape(10.dp)).background(if (on) TileGreen else Lab.colors.card).border(1.dp, if (on) TileGreen else Lab.colors.outline, RoundedCornerShape(10.dp))
        .clickable(onClick = onClick).semantics { selected = on }.padding(vertical = 5.dp),
    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
) {
    Text(zh, color = if (on) Color.White else Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    Text(en, color = if (on) Color.White.copy(alpha = 0.9f) else Lab.colors.muted, fontSize = 11.sp, maxLines = 1)
}

@Composable
private fun SheetButton(modifier: Modifier, label: String, primary: Boolean, onClick: () -> Unit) = Box(
    modifier.heightIn(min = 52.dp).clip(RoundedCornerShape(12.dp)).background(if (primary) Gold else Lab.colors.card).border(1.dp, if (primary) Gold else Lab.colors.outline, RoundedCornerShape(12.dp)).clickable(onClick = onClick),
    contentAlignment = Alignment.Center,
) { Text(label, color = if (primary) Color(0xFF3B2A00) else Lab.colors.ink, fontWeight = FontWeight.Bold) }

/** 算一算 — the web's `MoneyPractice.tsx`: read or hear the situation, look at the hand, tap the amount, see the working. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColumnScope.Practice(seed: String, n: Int, picked: List<String>, go: (Int) -> Unit, voice: MahjongVoice?, scroll: ScrollState, answer: (ask: String, value: String, right: Boolean) -> Unit) {
    val q = remember(n) { MahjongGuide.question(seed, n) }
    val s = q.situation
    val r = remember(n) { MahjongGuide.play(s) }
    val hand = remember(n) { MahjongGuide.situationHand(s) }
    val hers = MahjongGuide.data.questions.size
    val parts = MahjongGuide.parts()
    val part = parts.last { n >= it.second }
    val done = picked.size >= q.asks.size
    var askY by remember { mutableIntStateOf(0) }
    // Answered: the question and its working on screen together.
    LaunchedEffect(done, n) { if (done) scroll.animateScrollTo(askY) }

    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for ((id, start) in parts) PART_NAMES.getValue(id).let { (zh, en) -> TabButton(Modifier.weight(1f).testTag("mj-part-$id"), zh, en, part.first == id) { go(start) } }
    }
    Text(if (n < hers) "${n + 1} of $hers" else "Extra ${n - hers + 1}", color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.testTag("mj-practice-place"))
    Card("mj-practice") {
        Line(q.zh, GuideText(q.zh, q.pinyin, q.en), voice, tag = "mj-question")
        val owner = if (s.winner == "me") "你的牌 nǐ de pái" else MahjongGuide.PLAYER_NAMES.getValue(s.winner).let { "${it.zh}的牌 ${it.pinyin} de pái" }
        Text(owner, color = Lab.colors.muted, fontSize = 13.sp)
        val winAt = hand.concealed.lastIndexOf(hand.win)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) { hand.concealed.forEachIndexed { i, t -> WinTile(t, i == winAt) } }
        if (hand.melds.isNotEmpty() || hand.flowers.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Melds(hand.melds, 21)
            if (hand.flowers.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) { for (t in hand.flowers) MahjongTileView(t, 21.dp) }
        }
    }
    q.asks.forEachIndexed { i, ask ->
        if (i > picked.size) return@forEachIndexed
        val text = MahjongGuide.askText(ask, s)
        val right = if (ask == "who") MahjongGuide.whoAnswer(s) else MahjongGuide.answer(ask, r).toString()
        val chosen = picked.getOrNull(i)
        val options = if (ask == "who") MahjongGuide.WHO_OPTIONS.map { Triple(it.first, it.second.zh, it.second.pinyin) } else MahjongGuide.choices(ask, r).map { Triple("$it", "$it", "块") }
        Column(
            Modifier.fillMaxWidth().then(if (i == q.asks.lastIndex) Modifier.onGloballyPositioned { askY = it.positionInParent().y.toInt() } else Modifier).testTag("mj-ask-$ask"),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column {
                Text(text.zh, color = Lab.colors.ink, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(text.pinyin, color = Lab.colors.accent, fontSize = 14.sp)
                    EnglishTap(text.en)
                }
            }
            for (row in options.chunked(if (ask == "who") 2 else 3)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((value, zh, small) in row) {
                    val isRight = chosen != null && value == right
                    val isWrong = chosen == value && value != right
                    // Never colour alone: the right one is filled with a ✓, a wrong pick is crossed out with a ✗.
                    Row(
                        Modifier.weight(1f).heightIn(min = 56.dp).clip(RoundedCornerShape(14.dp)).background(if (isRight) TileGreen else Lab.colors.card)
                            .border(2.dp, if (isRight) TileGreen else if (isWrong) TileRed else Lab.colors.outline.copy(alpha = if (chosen != null) 0.4f else 1f), RoundedCornerShape(14.dp))
                            .clickable(enabled = chosen == null) { answer(ask, value, value == right) }.testTag("mj-option-$value"),
                        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
                    ) {
                        val fg = if (isRight) Color.White else Lab.colors.ink.copy(alpha = if (chosen != null && !isWrong) 0.45f else 1f)
                        Text(zh, color = fg, fontSize = if (ask == "who") 18.sp else 22.sp, fontWeight = FontWeight.ExtraBold, textDecoration = if (isWrong) TextDecoration.LineThrough else null)
                        Text(" $small" + if (isRight) " ✓" else if (isWrong) " ✗" else "", color = fg, fontSize = 13.sp)
                    }
                }
            }
        }
    }
    if (done) Card("mj-working") {
        val a = MahjongGuide.answerText(s, r)
        Line(a.zh, a, voice, tag = "mj-answer")
        val payers = listOf("next" to 1, "across" to 2, "prev" to 3, "me" to 0).filter { r.deltas[it.second] < 0 }.map { (p, _) ->
            if (p == "me") Payer("我", "wǒ", "You") else MahjongGuide.PLAYER_NAMES.getValue(p).let { Payer(it.zh, it.pinyin, MahjongMoney.capital(it.en)) }
        }
        MoneySteps(r.score, payers, r.total, sheetMoneyColors(), voice, say = false)
    }
}
