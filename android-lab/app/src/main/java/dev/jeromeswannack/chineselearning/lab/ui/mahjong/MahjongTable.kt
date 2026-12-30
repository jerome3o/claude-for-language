package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongAction
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongAnnouncement
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongNeeds
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongPhrase
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongPhrases
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTableKit
import dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion
import androidx.compose.foundation.horizontalScroll
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView
import dev.jeromeswannack.chineselearning.lab.core.mahjong.Meld
import dev.jeromeswannack.chineselearning.lab.core.mahjong.ScoreItem
import dev.jeromeswannack.chineselearning.lab.core.mahjong.WinRecord
import kotlinx.coroutines.delay

/**
 * 🀄 The table — port of the web's `components/mahjong/MahjongTable.tsx`: one player's [MahjongView] drawn as a real
 * table ([MahjongFelt]) with their own hand as the rack along its bottom edge, every move said in a bubble (🔊 reads
 * it aloud) and a strip of things to say. Buttons show only for what the view offers (turn options / my claim options), so the screen and the
 * engine agree. 吃 chī / 碰 pèng / 杠 gàng / 胡 hú / 过 guò / 听 tīng / 打 dǎ on the buttons; hold a tile for its name;
 * the win screen names the hand and each scoring item in Chinese + pinyin + English — or, at the default money table,
 * works the money out step by step ([MoneySteps]). 📖 opens the 胡牌 guide over the game.
 */
internal val Felt = Color(0xFF1E5C45)
internal val FeltDark = Color(0xFF174A37)
private val Panel = Color(0x14FFFFFF)
private val InkLight = Color(0xFFF4F1E8)
private val MutedLight = Color(0xFFB9D1C4)
internal val Gold = Color(0xFFF0C24B)
private val WIND = listOf("东", "南", "西", "北")

private fun windOf(v: MahjongView, seat: Int) = WIND.getOrElse(v.seat[seat].wind - 27) { "" }
private fun say(t: String) = MahjongTiles.tileName(t).let { "${it.zh} ${it.pinyin}" }

@Composable
internal fun MjButton(label: String, sub: String? = null, kind: String = "plain", enabled: Boolean = true, tag: String? = null, onClick: () -> Unit) {
    val (bg, fg) = when (kind) {
        "primary" -> Gold to Color(0xFF3B2A00)
        "win" -> TileRed to Color.White
        "pass" -> Color.Transparent to InkLight
        "light" -> Color.White to TileInk
        else -> Color.White to Color(0xFF12352A)
    }
    var m = Modifier.heightIn(min = 48.dp).background(if (enabled) bg else bg.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
    if (kind == "pass") m = m.border(1.dp, InkLight.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
    if (tag != null) m = m.testTag(tag)
    if (enabled) m = m.clickable(onClick = onClick)
    Row(m.padding(horizontal = 14.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = fg, fontSize = 19.sp, fontWeight = FontWeight.Bold)
        if (sub != null) Text(" $sub", color = fg.copy(alpha = 0.85f), fontSize = 12.sp)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Melds(melds: List<Meld>, w: Int) {
    if (melds.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (m in melds) Row(horizontalArrangement = Arrangement.spacedBy(1.dp)) {
            val tiles: List<String?> = if (m.tiles.isEmpty()) listOf(null, null, null, null) else m.tiles
            tiles.forEachIndexed { j, t -> MahjongTileView(if (m.concealed && (j == 0 || j == 3)) null else t, w.dp) }
        }
    }
}

private fun handName(w: WinRecord): ScoreItem =
    w.score.items.filter { it.fan > 0 && it.id != "dealer" && it.id != "flower" }.maxByOrNull { it.fan } ?: w.score.items.first()

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WinScreen(v: MahjongView, names: List<String>, nextHand: () -> Unit, toLobby: (() -> Unit)?, inCall: Boolean, voice: MahjongVoice?, onPeek: () -> Unit) {
    val r = v.result ?: return
    val money = v.rules.scoring == "money"
    // Two hands each in a call: say which of the two pays, and what it comes to between the two people.
    val twoEach = inCall && v.seats == 4
    fun payer(s: Int): Payer {
        val you = names[s] == "You"
        if (twoEach) return Payer("${if (you) "你" else names[s]}（${windOf(v, s)}）", null, "${if (you) "your" else "${names[s]}’s"} ${windOf(v, s)} hand")
        return if (you) Payer("你", "nǐ", "You") else Payer(names[s], null, names[s])
    }
    val people = names.distinct().takeIf { twoEach && it.size == 2 }
    val unit = if (v.rules.scoring == "guobiao") "分" else "番"
    // The result scrolls; what to do next stays put.
    Column(Modifier.fillMaxSize().background(Color(0xFF0D2B20), RoundedCornerShape(12.dp)).testTag("mj-over"), horizontalAlignment = Alignment.CenterHorizontally) {
    Column(
        Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (r.outcome == "draw" || r.wins.isEmpty()) {
            Text("流局", color = Gold, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold)
            Text("liújú — nobody won, the wall ran out" + if (money) ". Nobody pays." else "", color = MutedLight)
        } else for (w in r.wins) {
            val n = handName(w)
            Text("${names[w.seat]} 胡了！", color = Gold, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("mj-win"))
            Text("hú le! — " + (if (w.selfDraw) "自摸 zìmō, self-drawn" else "on ${if (names[w.from] == "You") "your" else names[w.from] + "’s"} discard") + " · " + say(w.tile), color = MutedLight, textAlign = TextAlign.Center)
            Text("${n.zh}  ${n.pinyin}  ${n.en}", color = InkLight, fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.testTag("mj-hand-name"))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                r.hands.getOrNull(w.seat)?.forEach { t -> MahjongTileView(t, 24.dp) }
            }
            Melds(v.seat[w.seat].melds, 20)
            if (money && v.seat[w.seat].flowers.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) { for (t in v.seat[w.seat].flowers) MahjongTileView(t, 20.dp) }
            if (w.score.money != null) {
                MoneySteps(w.score, w.deltas.indices.filter { w.deltas[it] < 0 }.map(::payer), w.deltas[w.seat], WinMoneyColors, voice)
                continue
            }
            for (it in w.score.items) Row(
                Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 6.dp).testTag("mj-win-item"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(it.zh, color = InkLight, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                Text(it.pinyin, color = Gold, fontSize = 14.sp)
                Text(it.en, color = MutedLight, fontSize = 12.sp, modifier = Modifier.weight(1f))
                Text(if (it.fan > 0) (if (it.count > 1) "${it.count} × " else "") + "${it.fan} $unit" else if (it.id == "self_draw_base") "+1 each" else "—", color = InkLight, fontWeight = FontWeight.Bold)
            }
            Text("= ${w.score.fan} $unit" + if (w.score.rawFan > w.score.fan) " (capped from ${w.score.rawFan})" else "", color = InkLight, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.End)
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            r.deltas.forEachIndexed { s, d -> Text("${names[s]} ${windOf(v, s)} ${if (d > 0) "+" else ""}$d${if (money) " 块" else ""}", color = if (d > 0) Color(0xFF8FF0B8) else if (d < 0) Color(0xFFFFB3A7) else InkLight, fontWeight = if (d > 0) FontWeight.Bold else FontWeight.Normal) }
        }
        if (people != null) FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.testTag("mj-totals")) {
            Text("两手牌合计 liǎng shǒu pái héjì · both hands together", color = MutedLight, fontSize = 13.sp)
            for (p in people) {
                val d = r.deltas.filterIndexed { s, _ -> names[s] == p }.sum()
                Text("$p ${if (d > 0) "+" else ""}$d${if (money) " 块" else ""}", color = if (d > 0) Color(0xFF8FF0B8) else if (d < 0) Color(0xFFFFB3A7) else InkLight, fontWeight = FontWeight.Bold)
            }
        }
    }
        Column(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            MjButton("下一局", "xià yì jú · Next hand", "primary", tag = "mj-next-hand", onClick = nextHand)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MjButton("看牌", "kàn pái · the table", tag = "mj-peek", onClick = onPeek)
                if (toLobby != null) MjButton(if (inCall) "Change rules" else "New game", tag = "mj-to-lobby", onClick = toLobby)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ClaimPrompt(v: MahjongView, seat: Int, names: List<String>, act: (Int, MahjongAction) -> Unit, now: () -> Long) {
    val c = v.claim ?: return
    val mine = c.mine.firstOrNull { it.seat == seat } ?: return
    val o = mine.option
    Column(
        Modifier.fillMaxWidth().background(Color(0xFFFFFAF0), RoundedCornerShape(14.dp)).padding(10.dp).testTag("mj-claim"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MahjongTileView(c.tile, 40.dp)
            Column {
                Text(if (c.rob) "${names[c.from]} adds a kong — 抢杠? qiǎng gàng" else "${names[c.from]} threw ${MahjongTiles.tileName(c.tile).zh}", color = TileInk, fontWeight = FontWeight.Bold)
                Text(say(c.tile) + " · " + MahjongTiles.tileName(c.tile).en + if (v.seats == 4) " · for your ${windOf(v, seat)} hand" else "", color = Color(0xFF555555), fontSize = 13.sp)
            }
        }
        if (c.deadline > 0) {
            val left = (c.deadline - now()).coerceAtLeast(0)
            val frac = (left.toFloat() / maxOf(1, v.rules.claimMs)).coerceIn(0f, 1f)
            Box(Modifier.fillMaxWidth().heightIn(min = 4.dp).background(Color(0xFFEEE3C8), RoundedCornerShape(2.dp))) {
                Box(Modifier.fillMaxWidth(frac).heightIn(min = 4.dp).background(TileRed, RoundedCornerShape(2.dp)))
            }
        }
        val said = mine.response
        if (said != null) Text("You said ${if (said.type == "pass") "过 guò" else said.type} — waiting…", color = Color(0xFF555555))
        else FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (o.win) MjButton("胡", "hú", "win", tag = "mj-act-win") { act(seat, MahjongAction("win")) }
            if (o.kong) MjButton("杠", "gàng", "light", tag = "mj-act-kong") { act(seat, MahjongAction("kong")) }
            if (o.pung) MjButton("碰", "pèng", "light", tag = "mj-act-pung") { act(seat, MahjongAction("pung")) }
            for (ch in o.chows) {
                val three = MahjongTiles.sortTiles(ch + c.tile).joinToString("") { MahjongTiles.tileName(it).zh.take(1) } + MahjongTiles.tileName(c.tile).zh.drop(1)
                MjButton("吃", "chī $three", "light", tag = "mj-act-chow") { act(seat, MahjongAction("chow", tiles = ch)) }
            }
            MjButton("过", "guò · pass", "light", tag = "mj-act-pass") { act(seat, MahjongAction("pass")) }
        }
    }
}

/** Things to say now — the strip under the table (said out loud to the other player; nothing is sent). */
@Composable
private fun PhraseStrip(phrases: List<MahjongPhrase>, onPlay: (MahjongPhrase) -> Unit, quiet: String?) {
    if (phrases.isEmpty()) return
    Column(Modifier.fillMaxWidth().background(Color(0x38000000), RoundedCornerShape(12.dp)).padding(8.dp).testTag("mj-phrases"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("说", color = InkLight, fontWeight = FontWeight.Bold)
            Text("shuō · say it out loud", color = MutedLight, fontSize = 12.sp)
            Spacer(Modifier.weight(1f))
            quiet?.let { Text(it, color = Gold, fontSize = 12.sp) }
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (ph in phrases) Row(
                Modifier.heightIn(min = 48.dp).background(Color(0xFFFFFAF0), RoundedCornerShape(12.dp)).clickable { onPlay(ph) }.padding(horizontal = 10.dp, vertical = 4.dp).testTag("mj-phrase-${ph.id}"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column {
                    Text(ph.zh, color = TileInk, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                    Text(ph.pinyin, color = Color(0xFFB07400), fontSize = 12.sp)
                    Text(ph.en, color = Color(0xFF5A5A70), fontSize = 11.sp)
                }
                Box(Modifier.size(28.dp).background(TileGreen, CircleShape), contentAlignment = Alignment.Center) { Text("▶", color = Color.White, fontSize = 12.sp) }
            }
        }
    }
}

/**
 * The table. [onDeadline]: a claim window's time ran out on [now]'s clock (in a call the room is asked to close it).
 * [voice]: plays phrases and reads moves aloud (null in tests: silent). [track]: analytics.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MahjongTable(
    v: MahjongView,
    names: List<String>,
    act: (Int, MahjongAction) -> Unit,
    nextHand: () -> Unit,
    toLobby: (() -> Unit)?,
    inCall: Boolean,
    now: () -> Long = System::currentTimeMillis,
    onDeadline: (() -> Unit)? = null,
    note: String? = null,
    onTileName: () -> Unit = {},
    voice: MahjongVoice? = null,
    track: (String, Map<String, Any?>) -> Unit = { _, _ -> },
    modifier: Modifier = Modifier,
) {
    val me = v.me
    val firstToAct = v.toAct.firstOrNull { it in me }
    var active by remember { mutableStateOf(firstToAct ?: me.firstOrNull() ?: 0) }
    var switched by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<Pair<Int, String>?>(null) }
    var ready by remember { mutableStateOf(false) }
    var nameNote by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableLongStateOf(0L) }
    var announce by remember { mutableStateOf(voice?.announce(inCall) ?: !inCall) }
    var batch by remember { mutableStateOf<FeltBatch?>(null) }
    var prevView by remember { mutableStateOf<MahjongView?>(null) }
    var bubbles by remember { mutableStateOf<List<FeltBubble>>(emptyList()) }
    var bubbleKey by remember { mutableIntStateOf(0) }
    var said by remember { mutableStateOf<MahjongAnnouncement?>(null) }
    var showOver by remember { mutableStateOf(v.phase == "over") }
    var peek by remember { mutableStateOf(false) }
    var guide by remember { mutableStateOf(false) }
    var quiet by remember { mutableStateOf<String?>(null) }
    val reduce = rememberReduceMotion()

    LaunchedEffect(announce, v.rules) { if (announce) voice?.prefetch(v.rules) }
    // What happened since the last view: tiles fly (the felt), each seat says its move (a bubble; 🔊 reads it).
    LaunchedEffect(v) {
        val prev = prevView
        prevView = v
        val events = MahjongTableKit.events(prev, v)
        if (events.isEmpty()) return@LaunchedEffect
        batch = FeltBatch((batch?.n ?: 0) + 1, events, prev)
        val says = events.mapNotNull { MahjongPhrases.announcement(it) }
        if (says.isEmpty()) return@LaunchedEffect
        said = says.last()
        val kept = bubbles.filter { b -> says.none { it.seat == b.seat } }
        bubbles = (kept + says.map { FeltBubble(it.seat, it.zh, it.pinyin, ++bubbleKey) }).takeLast(4)
        val aloud = says.filter { it.seat !in me || it.zh.contains("胡") || it.zh.contains("自摸") }
        if (announce && aloud.isNotEmpty()) voice?.say(aloud.last().say)
    }
    LaunchedEffect(bubbles) { if (bubbles.isNotEmpty()) { delay(2600); bubbles = bubbles.drop(1) } }
    LaunchedEffect(v.phase, v.handNo) {
        if (v.phase != "over") { showOver = false; peek = false; return@LaunchedEffect }
        if (!reduce) delay(1600)
        showOver = true
    }
    LaunchedEffect(v.toAct, v.v) {
        if (firstToAct != null && firstToAct != active && firstToAct in me) {
            active = firstToAct
            selected = null
            if (me.size > 1) switched = "Your ${windOf(v, firstToAct)} hand now"
        }
        if (selected?.let { (s, t) -> v.seat.getOrNull(s)?.hand?.contains(t) != true } == true) selected = null
        ready = false
    }
    LaunchedEffect(switched) { if (switched != null) { delay(2500); switched = null } }
    LaunchedEffect(nameNote) { if (nameNote != null) { delay(2600); nameNote = null } }
    LaunchedEffect(quiet) { if (quiet != null) { delay(2200); quiet = null } }
    // The countdown, and a nudge when the pause or the time is up (the room's own clock decides; solo: the device's).
    val deadline = v.claim?.deadline ?: 0L
    val until = v.claim?.until ?: 0L
    LaunchedEffect(deadline, until, v.v) {
        if (deadline <= 0 && until <= 0) return@LaunchedEffect
        val fired = mutableSetOf<Long>()
        while (true) {
            delay(250)
            tick = now()
            for (at in listOf(until, deadline)) if (at > 0 && at !in fired && now() >= at) { fired.add(at); onDeadline?.invoke() }
        }
    }
    val hold: (String) -> Unit = { t ->
        val n = MahjongTiles.tileName(t)
        nameNote = "${n.zh} · ${n.pinyin} · ${n.en}" + (n.alt?.let { " (also $it)" } ?: "")
        onTileName()
    }

    val seat = v.seat.getOrNull(active)
    val turnHere = v.turnOptions?.takeIf { it.seat == active }
    val lastText = said?.takeIf { v.last?.type != "deal" }?.let { "${names.getOrElse(it.seat) { "" }}: ${it.zh} ${it.pinyin}" } ?: when (v.last?.type) {
        "deal" -> "Hand ${v.handNo} · ${names.getOrElse(v.dealer) { "" }} ${if (names.getOrElse(v.dealer) { "" } == "You") "deal" else "deals"} (庄 zhuāng)"
        "draw_game" -> "流局 liújú"
        else -> if (v.phase == "play" && v.turn in me) "Your turn — 打 dǎ a tile" else ""
    }
    val claimSeats = v.claim?.mine?.map { it.seat } ?: emptyList()
    val voidSeats = if (v.phase == "void") v.toAct.filter { it in me } else emptyList()
    val waiting = when {
        // Never a word about whether anyone else could claim a discard (in a call every discard pauses the same).
        v.phase == "play" && v.turn !in me -> "${names.getOrElse(v.turn) { "" }}’s turn…"
        v.phase == "void" && voidSeats.isEmpty() -> "Waiting for everyone to drop a suit…"
        else -> null
    }
    // Read every 250 ms while a claim window counts down (recomposes the countdown bar).
    val nowMs = if (tick >= 0L) now() else 0L
    val sel = selected?.takeIf { it.first == active }?.second
    val needs = remember(v, active) { MahjongNeeds.forSeat(v, active) }
    val phrases = remember(v, active, sel) { MahjongPhrases.suggested(v, active, sel) }

    Box(modifier.fillMaxSize().background(Brush.radialGradient(listOf(FeltDark, Color(0xFF0B241A))), RoundedCornerShape(12.dp)).testTag("mj-table")) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(MahjongRulesKit.presetName(v.rules).zh, color = InkLight, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Text("${WIND.getOrElse(v.roundWind - 27) { "东" }}风圈 · 第${v.handNo}局", color = MutedLight, fontSize = 13.sp)
                Text("牌墙 ${v.wallCount}", color = MutedLight, fontSize = 13.sp, modifier = Modifier.testTag("mj-wall"))
                if (v.baoSet) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("宝 ", color = Gold, fontWeight = FontWeight.Bold)
                    v.bao?.let { MahjongTileView(it, 14.dp) } ?: Text("?", color = Gold)
                }
                Spacer(Modifier.weight(1f))
                Box(
                    Modifier.heightIn(min = 40.dp).border(1.dp, InkLight.copy(alpha = 0.3f), RoundedCornerShape(20.dp)).clickable { guide = true }
                        .padding(horizontal = 10.dp).testTag("mj-open-guide").semantics { contentDescription = "How to win: the hands and the money" },
                    contentAlignment = Alignment.Center,
                ) { Text("📖", fontSize = 16.sp) }
                Box(
                    Modifier.heightIn(min = 40.dp).background(if (announce) Color.White else Color.Transparent, RoundedCornerShape(20.dp)).border(1.dp, InkLight.copy(alpha = 0.3f), RoundedCornerShape(20.dp))
                        .clickable {
                            announce = !announce
                            voice?.setAnnounce(inCall, announce)
                            track("mahjong.announce_toggle", mapOf("on" to announce, "in_call" to inCall))
                        }.padding(horizontal = 10.dp).testTag("mj-announce").semantics { contentDescription = if (announce) "Moves read aloud: on" else "Moves read aloud: off" },
                    contentAlignment = Alignment.Center,
                ) { Text(if (announce) "🔊" else "🔈", fontSize = 16.sp) }
            }
            MahjongFelt(v, active, names, batch, bubbles, onTileName = hold, reduceMotion = reduce)
            Column(Modifier.fillMaxWidth().widthIn(max = 720.dp).background(Color(0x2E000000), RoundedCornerShape(10.dp)).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(lastText, color = InkLight, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("mj-last"))
                note?.let { Text(it, color = MutedLight, fontSize = 13.sp) }
                waiting?.let { Text(it, color = MutedLight, fontSize = 13.sp, modifier = Modifier.testTag("mj-waiting")) }
                if (v.phase != "over" && v.wins.isNotEmpty()) Text(v.wins.joinToString("  ") { "${names[it.seat]} 胡了 · ${handName(it).zh}" } + " — 血战, play on!", color = Gold, fontSize = 13.sp)
            }
            if (seat != null) Column(
                Modifier.fillMaxWidth().widthIn(max = 720.dp).background(Brush.verticalGradient(listOf(Color(0xFF6B4220), Color(0xFF4E2F15))), RoundedCornerShape(bottomStart = 14.dp, bottomEnd = 14.dp))
                    .then(if (v.turn == active && v.phase == "play") Modifier.border(2.dp, Gold, RoundedCornerShape(bottomStart = 14.dp, bottomEnd = 14.dp)) else Modifier).padding(8.dp).testTag("mj-me"),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (me.size > 1) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (s in me) {
                        val on = s == active
                        Box(
                            Modifier.weight(1f).heightIn(min = 44.dp).background(if (on) Color.White else Color.Transparent, RoundedCornerShape(10.dp)).border(1.dp, InkLight.copy(alpha = 0.3f), RoundedCornerShape(10.dp))
                                .clickable { active = s; selected = null }.testTag("mj-tab-$s"),
                            contentAlignment = Alignment.Center,
                        ) { Text("Your ${windOf(v, s)} hand" + if (s in v.toAct) " ●" else "", color = if (on) Color(0xFF12352A) else InkLight, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal) }
                    }
                }
                val hand = seat.hand ?: emptyList()
                val drawn = seat.drawn?.takeIf { turnHere != null && it in hand }
                val rest = if (drawn != null) hand.toMutableList().also { it.remove(drawn) } else hand
                fun can(t: String) = turnHere != null && t in turnHere.discards
                fun tap(t: String) {
                    val th = turnHere ?: return
                    if (!can(t)) return
                    if (sel == t) {
                        act(active, if (ready && t in th.readyDiscards) MahjongAction("discard", tile = t, ready = true) else MahjongAction("discard", tile = t))
                        selected = null
                    } else selected = active to t
                }
                FlowRow(Modifier.fillMaxWidth().background(Color(0x2E000000), RoundedCornerShape(10.dp)).padding(start = 4.dp, end = 4.dp, top = 12.dp, bottom = 4.dp).testTag("mj-hand"), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    var marked = false
                    rest.forEach { t ->
                        val isSel = sel == t && !marked
                        if (isSel) marked = true
                        MahjongTileView(t, 44.dp, selected = isSel, dim = turnHere != null && !can(t), onTap = { tap(t) }, onHold = { hold(t) }, tag = "mj-hand-tile")
                    }
                    if (drawn != null) {
                        Spacer(Modifier.width(8.dp))
                        MahjongTileView(drawn, 44.dp, selected = sel == drawn && drawn !in rest, highlight = true, onTap = { tap(drawn) }, onHold = { hold(drawn) }, tag = "mj-drawn-tile")
                    }
                }
                needs.blocked?.let {
                    Text(
                        it, color = Color(0xFF4A3200), fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.fillMaxWidth().background(Color(0xFFFFF4D6), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 8.dp).testTag("mj-blocked"),
                    )
                }
                if (needs.needs.isNotEmpty()) FlowRow(Modifier.testTag("mj-needlist"), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("To win here:", color = Color(0xFFFFE9C4), fontSize = 13.sp)
                    for (n in needs.needs) Text(
                        "${if (n.ok) "✓" else "○"} ${n.zh} ${n.en}${if (n.detail.isNotEmpty()) " (${n.detail})" else ""}",
                        color = if (n.ok) Color(0xFFB9E8C4) else Color(0xFFFFE9C4), fontSize = 13.sp,
                    )
                }
                if (active in voidSeats) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("缺一门 quē yì mén — drop a suit:", color = InkLight, modifier = Modifier.align(Alignment.CenterVertically))
                    for ((su, label) in listOf("m" to "万 wàn", "p" to "筒 tǒng", "s" to "条 tiáo")) MjButton(label, tag = "mj-void-$su") { act(active, MahjongAction("void", suit = su)) }
                }
                if (turnHere != null) FlowRow(Modifier.testTag("mj-turn-actions"), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (turnHere.win) MjButton("胡", "hú · 自摸 zìmō", "win", tag = "mj-act-win") { act(active, MahjongAction("win")) }
                    for (t in turnHere.kongs) MjButton("杠", "gàng ${MahjongTiles.tileName(t).zh}", tag = "mj-act-kong") { act(active, MahjongAction("kong", tile = t)) }
                    MjButton("打", "dǎ" + (sel?.let { " ${MahjongTiles.tileName(it).zh}" } ?: " · tap a tile"), "primary", enabled = sel != null && can(sel), tag = "mj-act-discard") { sel?.let { tap(it) } }
                    if (turnHere.readyDiscards.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.testTag("mj-ting")) {
                        Checkbox(checked = ready, onCheckedChange = { ready = it }, enabled = sel != null && sel in turnHere.readyDiscards)
                        Text("听 tīng · declare ready", color = InkLight, fontWeight = FontWeight.Bold)
                    }
                }
            }
            Box(Modifier.fillMaxWidth().widthIn(max = 720.dp)) {
                PhraseStrip(phrases, onPlay = { ph ->
                    track("mahjong.phrase_play", mapOf("phrase" to ph.id, "in_call" to inCall))
                    if (voice == null) quiet = "No sound here — just say it!" else voice.say(ph.zh) { ok -> if (!ok) quiet = "No sound offline — just say it!" }
                }, quiet = quiet)
            }
            for (s in claimSeats) ClaimPrompt(v, s, names, act) { nowMs }
            if (v.phase == "over" && (!showOver || peek)) MjButton("看分", "kàn fēn · the score", "primary", tag = "mj-show-score") { showOver = true; peek = false }
            Spacer(Modifier.heightIn(min = 16.dp))
        }
        nameNote?.let {
            Text(it, color = TileInk, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 34.dp).background(Color(0xFFFFFAF0), RoundedCornerShape(10.dp)).padding(horizontal = 12.dp, vertical = 8.dp).testTag("mj-tile-name"))
        }
        switched?.let {
            Text("⇄ $it", color = Color(0xFF3B2A00), fontWeight = FontWeight.SemiBold,
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 72.dp).background(Gold, RoundedCornerShape(10.dp)).padding(horizontal = 12.dp, vertical = 8.dp).testTag("mj-switch-note"))
        }
        if (v.phase == "over" && showOver && !peek) WinScreen(v, names, nextHand, toLobby, inCall, voice, onPeek = { peek = true })
        if (guide) MahjongGuideSheet(
            onClose = { guide = false }, inCall = inCall, from = "table", voice = voice, track = track,
            initialTab = if (v.rules.scoring == "money" && v.phase == "over") "money" else "hands", myMove = v.toAct.any { it in me }, rules = v.rules,
        )
    }
}
