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
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongSeatView
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView
import dev.jeromeswannack.chineselearning.lab.core.mahjong.Meld
import dev.jeromeswannack.chineselearning.lab.core.mahjong.ScoreItem
import dev.jeromeswannack.chineselearning.lab.core.mahjong.WinRecord
import kotlinx.coroutines.delay

/**
 * 🀄 The table — port of the web's `components/mahjong/MahjongTable.tsx`: one player's [MahjongView] (their own tiles
 * + the table). Buttons show only for what the view offers (turn options / my claim options), so the screen and the
 * engine agree. 吃 chī / 碰 pèng / 杠 gàng / 胡 hú / 过 guò / 听 tīng / 打 dǎ on the buttons; hold a tile for its name;
 * the win screen names the hand and each scoring item in Chinese + pinyin + English.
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
private fun Melds(melds: List<Meld>, w: Int) {
    if (melds.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (m in melds) Row(horizontalArrangement = Arrangement.spacedBy(1.dp)) {
            val tiles: List<String?> = if (m.tiles.isEmpty()) listOf(null, null, null, null) else m.tiles
            tiles.forEachIndexed { j, t -> MahjongTileView(if (m.concealed && (j == 0 || j == 3)) null else t, w.dp) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun River(s: MahjongSeatView, w: Int, lastHere: Boolean, tag: String) {
    FlowRow(Modifier.testTag(tag), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        s.discards.forEachIndexed { i, t -> MahjongTileView(t, w.dp, dim = i in s.taken, highlight = lastHere && i == s.discards.size - 1) }
    }
}

@Composable
private fun SeatHead(v: MahjongView, seat: Int, name: String) {
    val s = v.seat[seat]
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
        Box(Modifier.size(24.dp).background(Color.White, CircleShape), contentAlignment = Alignment.Center) { Text(windOf(v, seat), color = Color(0xFF12352A), fontWeight = FontWeight.Bold, fontSize = 13.sp) }
        Text(name + if (v.dealer == seat) " 庄" else "", color = InkLight, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 160.dp))
        Text(if (s.won) "胡了" else "${s.handCount} 张", color = MutedLight, fontSize = 13.sp)
        if (s.ready) Text("听", color = Color.White, fontWeight = FontWeight.Bold, modifier = Modifier.background(TileRed, RoundedCornerShape(6.dp)).padding(horizontal = 5.dp))
        s.voidSuit?.let { Text("缺" + when (it) { "m" -> "万"; "p" -> "筒"; else -> "条" }, color = InkLight, fontSize = 12.sp) }
        Spacer(Modifier.weight(1f))
        Text((if (s.score > 0) "+" else "") + s.score, color = if (s.score < 0) Color(0xFFFFB3A7) else Color(0xFF8FF0B8), fontWeight = FontWeight.Bold)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SeatPanel(v: MahjongView, seat: Int, name: String, own: Boolean, onHold: (String) -> Unit) {
    val s = v.seat[seat]
    val turn = v.turn == seat && v.phase == "play"
    val lastHere = v.last?.seat == seat && (v.last?.type == "discard" || v.last?.type == "ready")
    Column(
        Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(10.dp)).then(if (turn) Modifier.border(2.dp, Gold, RoundedCornerShape(10.dp)) else Modifier).padding(6.dp).testTag("mj-seat-$seat"),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        SeatHead(v, seat, name)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            val hand = s.hand
            if (own && hand != null) MahjongTiles.sortTiles(hand).forEach { t -> MahjongTileView(t, 20.dp, onHold = { onHold(t) }) }
            else (hand ?: List(minOf(s.handCount, 14)) { null }).forEach { t -> MahjongTileView(t, 12.dp) }
        }
        Melds(s.melds, 20)
        if (s.flowers.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) { s.flowers.forEach { t -> MahjongTileView(t, 16.dp, onHold = { onHold(t) }) } }
        River(s, 20, lastHere, "mj-river-$seat")
    }
}

private fun handName(w: WinRecord): ScoreItem =
    w.score.items.filter { it.fan > 0 && it.id != "dealer" && it.id != "flower" }.maxByOrNull { it.fan } ?: w.score.items.first()

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WinScreen(v: MahjongView, names: List<String>, nextHand: () -> Unit, toLobby: (() -> Unit)?, inCall: Boolean) {
    val r = v.result ?: return
    val unit = if (v.rules.scoring == "guobiao") "分" else "番"
    Column(
        Modifier.fillMaxSize().background(Color(0xFF0D2B20), RoundedCornerShape(12.dp)).verticalScroll(rememberScrollState()).padding(14.dp).testTag("mj-over"),
        verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (r.outcome == "draw" || r.wins.isEmpty()) {
            Text("流局", color = Gold, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold)
            Text("liújú — nobody won, the wall ran out", color = MutedLight)
        } else for (w in r.wins) {
            val n = handName(w)
            Text("${names[w.seat]} 胡了！", color = Gold, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("mj-win"))
            Text("hú le! — " + (if (w.selfDraw) "自摸 zìmō, self-drawn" else "on ${if (names[w.from] == "You") "your" else names[w.from] + "’s"} discard") + " · " + say(w.tile), color = MutedLight, textAlign = TextAlign.Center)
            Text("${n.zh}  ${n.pinyin}  ${n.en}", color = InkLight, fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.testTag("mj-hand-name"))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                r.hands.getOrNull(w.seat)?.forEach { t -> MahjongTileView(t, 24.dp) }
            }
            Melds(v.seat[w.seat].melds, 20)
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
            r.deltas.forEachIndexed { s, d -> Text("${names[s]} ${windOf(v, s)} ${if (d > 0) "+" else ""}$d", color = if (d > 0) Color(0xFF8FF0B8) else if (d < 0) Color(0xFFFFB3A7) else InkLight, fontWeight = if (d > 0) FontWeight.Bold else FontWeight.Normal) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MjButton("下一局", "xià yì jú · Next hand", "primary", tag = "mj-next-hand", onClick = nextHand)
            if (toLobby != null) MjButton(if (inCall) "Change rules" else "New game", tag = "mj-to-lobby", onClick = toLobby)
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

/** The table. [onDeadline]: a claim window's time ran out on [now]'s clock (in a call the room is asked to close it). */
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
    val others = if (v.seats == 2) listOf((active + 1) % 2) else listOf((active + 2) % 4, (active + 3) % 4, (active + 1) % 4)
    val lastText = v.last?.let { l ->
        val who = names.getOrElse(l.seat) { "" }
        when (l.type) {
            "discard" -> l.tile?.let { "$who 打 ${say(it)}" }
            "ready" -> "$who 听 tīng!" + (l.tile?.let { " · 打 ${say(it)}" } ?: "")
            "pung" -> "$who 碰 pèng!"
            "chow" -> "$who 吃 chī!"
            "kong" -> "$who 杠 gàng!"
            "win" -> "$who 胡 hú!"
            "deal" -> "Hand ${v.handNo} · ${names.getOrElse(v.dealer) { "" }} ${if (names.getOrElse(v.dealer) { "" } == "You") "deal" else "deals"} (庄 zhuāng)"
            "draw_game" -> "流局 liújú"
            else -> null
        }
    } ?: if (v.phase == "play" && v.turn in me) "Your turn — 打 dǎ a tile" else ""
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

    Box(modifier.fillMaxSize().background(Brush.radialGradient(listOf(Felt, FeltDark)), RoundedCornerShape(12.dp)).testTag("mj-table")) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(MahjongRulesKit.PRESET_NAMES[v.rules.preset]?.zh ?: "麻将", color = InkLight, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Text("${WIND.getOrElse(v.roundWind - 27) { "东" }}风圈 · 第${v.handNo}局", color = MutedLight, fontSize = 13.sp)
                Text("牌墙 ${v.wallCount}", color = MutedLight, fontSize = 13.sp, modifier = Modifier.testTag("mj-wall"))
                if (v.baoSet) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("宝 ", color = Gold, fontWeight = FontWeight.Bold)
                    v.bao?.let { MahjongTileView(it, 14.dp) } ?: Text("?", color = Gold)
                }
            }
            for (o in others) SeatPanel(v, o, names.getOrElse(o) { "" }, o in me, hold)
            Column(Modifier.fillMaxWidth().background(Color(0x2E000000), RoundedCornerShape(10.dp)).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(lastText, color = InkLight, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("mj-last"))
                note?.let { Text(it, color = MutedLight, fontSize = 13.sp) }
                waiting?.let { Text(it, color = MutedLight, fontSize = 13.sp, modifier = Modifier.testTag("mj-waiting")) }
                if (v.phase != "over" && v.wins.isNotEmpty()) Text(v.wins.joinToString("  ") { "${names[it.seat]} 胡了 · ${handName(it).zh}" } + " — 血战, play on!", color = Gold, fontSize = 13.sp)
            }
            if (seat != null) Column(
                Modifier.fillMaxWidth().background(Color(0x33000000), RoundedCornerShape(12.dp)).then(if (v.turn == active && v.phase == "play") Modifier.border(2.dp, Gold, RoundedCornerShape(12.dp)) else Modifier).padding(8.dp).testTag("mj-me"),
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
                River(seat, 22, v.last?.seat == active && (v.last?.type == "discard" || v.last?.type == "ready"), "mj-river-$active")
                SeatHead(v, active, names.getOrElse(active) { "" })
                Melds(seat.melds, 28)
                if (seat.flowers.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) { seat.flowers.forEach { t -> MahjongTileView(t, 24.dp, onHold = { hold(t) }) } }
                val hand = seat.hand ?: emptyList()
                val drawn = seat.drawn?.takeIf { turnHere != null && it in hand }
                val rest = if (drawn != null) hand.toMutableList().also { it.remove(drawn) } else hand
                val sel = selected?.takeIf { it.first == active }?.second
                fun can(t: String) = turnHere != null && t in turnHere.discards
                fun tap(t: String) {
                    val th = turnHere ?: return
                    if (!can(t)) return
                    if (sel == t) {
                        act(active, if (ready && t in th.readyDiscards) MahjongAction("discard", tile = t, ready = true) else MahjongAction("discard", tile = t))
                        selected = null
                    } else selected = active to t
                }
                FlowRow(Modifier.padding(top = 10.dp).testTag("mj-hand"), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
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
            for (s in claimSeats) ClaimPrompt(v, s, names, act) { nowMs }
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
        if (v.phase == "over") WinScreen(v, names, nextHand, toLobby, inCall)
    }
}
