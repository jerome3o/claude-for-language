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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityWord
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.Haggle
import dev.jeromeswannack.chineselearning.lab.core.calls.HaggleGood
import dev.jeromeswannack.chineselearning.lab.core.calls.Numbers
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 💰 Haggling at a market (讨价还价) — web components/calls/activities/HaggleView.tsx; docs/VIDEO_CALLS.md
 * "In-call activities → Haggling". The buyer (a) has an ENGLISH card (the thing, an aim, a walk-away price, a
 * tactic; 💡 中文 peeks at the Chinese); the vendor (b) has a Chinese console (the opening price, the secret
 * lowest price, what makes them drop). Both see ONE live price board: each side types its offer; either takes
 * the other side's last offer (🤝) or the buyer walks away. The round ends with the score and the answer key.
 * Solo: both sides at once, the offer row taking turns. Never crashes the call: every lookup is bounded and
 * every action goes through the controller (sent in `app.safely`).
 */

internal val MK_PAPER = Color(0xFFFFFBEB)
internal val MK_EDGE = Color(0xFFFCD34D)
internal val MK_INK = Color(0xFF78350F)
internal val MK_CONSOLE = Color(0xFF1E293B)
internal val MK_ACCENT = Color(0xFF4F46E5)
private val GOOD = Palette.Good

/** "一百二十块" — how a price is said. */
private fun said(n: Int) = Numbers.priceReading(n * 10).hanzi

@Composable
internal fun HaggleBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val goods = spec.goods.orEmpty()
    val good = goods.getOrNull(s.round)
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val result = s.results.firstOrNull { it.round == s.round }
    // Analytics: once, from the device whose action ended the round.
    var ending by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, result) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && ending == key && result != null && good != null) {
            ending = null
            val price = Haggle.dealPrice(result)
            actions.haggleEnded(s.round, if (price == null) "walk" else "deal", Haggle.stars(good, price), price?.let { Haggle.pct(good, it) } ?: 0, if (solo) "solo" else if (role == "a") "buyer" else "vendor")
        }
    }
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    if (good == null) {
        Text("Nothing to haggle for here.", color = Lab.colors.muted)
        return
    }
    val market = spec.market ?: ActivityWord()
    Column(Modifier.fillMaxWidth().testTag("haggle-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "💰 ${if (solo || role == "b" || reveal) market.hanzi else market.english.replaceFirstChar { it.uppercase() }} · Thing ${s.round + 1} of ${goods.size}: ${good.emoji} ${good.item.english}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        PriceBoard(s, good, role, solo, ::can, ::act) { a -> ending = "${s.sessionId}:${s.round}"; act(a) }
        if (reveal && result != null) HaggleResult(s, good)
        if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= goods.size) "Finish ▸" else "Next thing ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        if (solo) {
            val buyer: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🛍 Buyer"); BuyerCard(s, good, reveal) } }
            val vendor: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🏪 Vendor"); VendorConsole(s, good) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                buyer(Modifier.weight(1f))
                vendor(Modifier.weight(1f))
            } else {
                buyer(Modifier.fillMaxWidth())
                vendor(Modifier.fillMaxWidth())
            }
        } else if (role == "a") BuyerCard(s, good, reveal)
        else VendorConsole(s, good)
    }
}

internal fun Modifier.mkPanel() = this.clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.04f)).border(1.dp, Color(0x22000000), RoundedCornerShape(14.dp)).padding(8.dp)

@Composable
internal fun MkPanelTitle(t: String) = Text(t, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)

/** One Chinese line with its pinyin (and English). */
@Composable
internal fun ZhLine(w: ActivityWord, en: Boolean = false, size: Int = 18, color: Color = Color(0xFF1F2937)) {
    Column {
        Text(w.hanzi, color = color, fontSize = size.sp)
        if (w.pinyin.isNotEmpty()) Text(w.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
        if (en && w.english.isNotEmpty()) Text(w.english, color = Lab.colors.muted, fontSize = 12.sp)
    }
}

/** 💡 中文 (per device). */
@Composable
internal fun PeekButton(on: Boolean, tag: String, label: String = "💡 中文", onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp).clip(RoundedCornerShape(22.dp))
            .background(if (on) MK_ACCENT else Color.White)
            .border(1.dp, if (on) MK_ACCENT else Color(0xFFC7D2FE), RoundedCornerShape(22.dp))
            .bouncyClickable(onClick = onClick).padding(horizontal = 12.dp).testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (on) Color.White else MK_ACCENT, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
}

// ------------------------------------------------------------------ the price board (both)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PriceBoard(s: ActivitySession, good: HaggleGood, role: String, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit, end: (ActivityAction) -> Unit) {
    val offers = s.data.offers.orEmpty()
    val latest = Haggle.latest(offers)
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MK_PAPER).border(2.dp, Color(0xFFF59E0B), RoundedCornerShape(16.dp)).padding(10.dp).testTag("haggle-board"),
        verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            BoardCell(s, "b", latest?.by == "b", Modifier.weight(1f))
            Text("⇄", color = Color(0xFFB45309), fontSize = 18.sp)
            BoardCell(s, "a", latest?.by == "a", Modifier.weight(1f))
        }
        if (offers.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.testTag("haggle-trail")) {
            offers.forEach { o ->
                Text(
                    "${if (o.by == "a") "🛍" else "🏪"} ${o.price}",
                    color = if (o.by == "a") Color(0xFF3730A3) else MK_INK, fontSize = 12.sp,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (o.by == "a") Color(0xFFE0E7FF) else Color(0xFFFEF3C7)).padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
        }
        if (s.phase == ActivityPhases.PLAY) {
            // Which side I offer as: my role (solo: whoever didn't make the last offer — the vendor opens).
            val side = if (solo) (if (latest == null) "b" else if (latest.by == "a") "b" else "a") else role
            OfferRow(s, good, side, solo, can, act, end)
        }
    }
}

@Composable
private fun BoardCell(s: ActivitySession, side: String, live: Boolean, modifier: Modifier) {
    val o = Haggle.lastBy(s.data.offers, side)
    Column(
        modifier.clip(RoundedCornerShape(12.dp)).background(Color.White)
            .border(if (live) 2.dp else 1.dp, if (live) Color(0xFFF59E0B) else Color(0xFFFDE68A), RoundedCornerShape(12.dp))
            .padding(vertical = 8.dp, horizontal = 4.dp).testTag("haggle-board-$side"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(if (side == "a") "🛍 Buyer offers" else "🏪 Vendor asks", color = Color(0xFF92400E), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        Text(firstName(s.names[s.roles.of(side)] ?: ""), color = Color(0xFF78716C), fontSize = 12.sp, maxLines = 1)
        Text(o?.let { Haggle.yuan(it.price) } ?: "—", color = if (o != null) Color(0xFF111827) else Color(0xFFD1D5DB), fontSize = 28.sp, fontWeight = FontWeight.ExtraBold)
        if (o != null) Text(said(o.price), color = Color(0xFF6B7280), fontSize = 12.sp)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OfferRow(s: ActivitySession, good: HaggleGood, side: String, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit, end: (ActivityAction) -> Unit) {
    var text by remember(s.sessionId, s.round, side) { mutableStateOf("") }
    val offers = s.data.offers.orEmpty()
    val latest = Haggle.latest(offers)
    val price = text.trim().takeIf { Regex("[0-9]{1,5}").matches(it) }?.toInt()
    val offer = price?.let { ActivityAction.HaggleOfferAct(side, it.toDouble()) }
    val canOffer = offer != null && can(offer)
    fun send() {
        if (offer != null && canOffer) {
            act(offer, ActivityFeel.TICK)
            text = ""
        }
    }
    Column(Modifier.fillMaxWidth().testTag("haggle-offer-row"), verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(if (solo) (if (side == "a") "🛍 Buyer ¥" else "🏪 Vendor ¥") else if (side == "a") "Your offer ¥" else "Your price ¥", color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(
                value = text,
                onValueChange = { v -> text = v.filter { it in '0'..'9' }.take(5) },
                singleLine = true,
                placeholder = { Text(if (side == "a") "60" else good.list.toString(), color = Lab.colors.muted) },
                textStyle = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Lab.colors.ink, textAlign = TextAlign.Center),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { send() }, onDone = { send() }),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = MK_ACCENT),
                modifier = Modifier.width(110.dp).heightIn(min = 52.dp).testTag("haggle-input"),
            )
            PrimaryPill(if (side == "a") "我出 Offer" else "要价 Ask", Modifier.heightIn(min = 52.dp).testTag("haggle-offer"), enabled = canOffer) { send() }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (side == "b" && offers.isEmpty()) {
                val open = ActivityAction.HaggleOfferAct("b", good.list.toDouble())
                if (can(open)) SecondaryPill("开价 Open at ${Haggle.yuan(good.list)}", Modifier.testTag("haggle-open")) { act(open, ActivityFeel.TICK) }
            }
            if (latest != null && (solo || latest.by != side) && can(ActivityAction.HaggleDeal)) {
                PrimaryPill("🤝 成交 Deal at ${Haggle.yuan(latest.price)}", Modifier.heightIn(min = 52.dp).testTag("haggle-deal"), color = GOOD) { end(ActivityAction.HaggleDeal) }
            }
            if (side == "a" && can(ActivityAction.HaggleWalk)) SecondaryPill("🚶 Walk away — no deal", Modifier.testTag("haggle-walk")) { end(ActivityAction.HaggleWalk) }
        }
    }
}

// ------------------------------------------------------------------ the buyer's card (English)

@Composable
private fun BuyerCard(s: ActivitySession, good: HaggleGood, reveal: Boolean) {
    // EN (default) = English ONLY; 中文 = the Chinese (hanzi + pinyin); both after the deal (CardLanguage).
    var lang by rememberCardLanguage("a")
    val shown = cardShow(lang, reveal)
    val zh = shown != CardLanguage.EN
    val enOn = shown != CardLanguage.ZH
    val tactic = Haggle.tactic(s.spec, good.tactic)
    val market = s.spec.market ?: ActivityWord()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("haggle-card"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Buy it at ${market.english} — haggle in Chinese:", color = MK_INK, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Text("First ask how much it is.", color = MK_INK.copy(alpha = 0.8f), fontSize = 13.sp)
            }
            if (!reveal) CardLangToggle(lang, "haggle-lang") { lang = it }
        }
        CardLine(good.emoji, if (enOn) good.want.english else "") { if (zh) ZhLine(good.want) }
        CardLine("🎯", "Aim: ${Haggle.yuan(good.target)} or less", tag = "haggle-card-aim")
        CardLine("✋", "Never pay more than ${Haggle.yuan(good.limit)} — walk away instead", tag = "haggle-card-limit")
        if (tactic != null) CardLine(tactic.emoji, "Tactic: ${tactic.english}", tag = "haggle-card-tactic", bg = Color(0xFFFFF7ED)) {
            if (enOn) Text(tactic.hint, color = Lab.colors.muted, fontSize = 13.sp)
            if (zh) tactic.say.forEach { ZhLine(it) }
        }
        if (!reveal) Text("Then pay — cash or by phone, it’s up to you.", color = MK_INK.copy(alpha = 0.85f), fontSize = 13.sp)
    }
}

@Composable
internal fun CardLine(icon: String, english: String, tag: String? = null, bg: Color = Color.Transparent, extra: @Composable () -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(bg).padding(6.dp).let { if (tag != null) it.testTag(tag) else it },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(icon, fontSize = 18.sp, modifier = Modifier.width(26.dp))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (english.isNotEmpty()) Text(english, color = Color(0xFF1F2937), fontSize = 17.sp)
            extra()
        }
    }
}

// ------------------------------------------------------------------ the vendor's console (Chinese)

@Composable
private fun VendorConsole(s: ActivitySession, good: HaggleGood) {
    // EN / 中文 (CardLanguage, the tutor's side): 中文 = hanzi + pinyin, EN adds the English; both after the check.
    var lang by rememberCardLanguage("b")
    val shown = cardShow(lang, s.phase == ActivityPhases.REVEAL)
    val py = shown != CardLanguage.EN
    val en = shown != CardLanguage.ZH
    val market = s.spec.market ?: ActivityWord()
    Column(Modifier.fillMaxWidth().testTag("haggle-console"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ConsoleHead("🏪", market.hanzi, "你是老板 · you’re the vendor", lang.takeIf { s.phase != ActivityPhases.REVEAL }, "haggle-console-lang") { lang = it }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            PriceBox("商品", good.emoji, good.item.hanzi, Modifier.weight(1f))
            PriceBox("开价 · open at", Haggle.yuan(good.list), said(good.list), Modifier.weight(1f))
            PriceBox("最低价 · secret lowest", Haggle.yuan(good.floor), "不能再低了", Modifier.weight(1f).testTag("haggle-floor"), secret = true)
        }
        GlossList("他做什么，你就降价 · what makes you drop", good.drops, py, en)
        GlossList("你可以说 · say back", good.lines, py, en)
        PhraseBox("💬 Phrasebook", s.spec.vendorPhrases.orEmpty())
    }
}

@Composable
private fun PriceBox(label: String, big: String, sub: String, modifier: Modifier, secret: Boolean = false) {
    Column(
        modifier.clip(RoundedCornerShape(12.dp)).background(if (secret) Color(0xFFFEF2F2) else Color.White)
            .border(1.dp, if (secret) Color(0xFFFCA5A5) else Color(0xFFE5E7EB), RoundedCornerShape(12.dp)).padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(label, color = Color(0xFF6B7280), fontSize = 11.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Text(big, color = Color(0xFF111827), fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
        Text(sub, color = Color(0xFF4B5563), fontSize = 12.sp, textAlign = TextAlign.Center)
    }
}

/** The dark console header with 拼 / EN. */
@Composable
internal fun ConsoleHead(icon: String, title: String, sub: String, lang: String?, tag: String, onLang: (String) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MK_CONSOLE).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(icon, fontSize = 20.sp)
        Column(Modifier.weight(1f)) {
            Text(title, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Text(sub, color = Color(0xFF86EFAC), fontSize = 12.sp)
        }
        // EN / 中文 (CardLanguage); none after the check (the answer key shows both).
        if (lang != null) CardLangToggle(lang, tag, onLang)
    }
}

@Composable
internal fun GlossList(title: String, words: List<ActivityWord>, py: Boolean, en: Boolean) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title, color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        words.forEach { w ->
            Text(w.hanzi, color = Lab.colors.ink, fontSize = 16.sp)
            if (py && w.pinyin.isNotEmpty()) Text(w.pinyin, color = Lab.colors.muted, fontSize = 12.sp)
            if (en && w.english.isNotEmpty()) Text(w.english, color = Lab.colors.muted, fontSize = 12.sp)
        }
    }
}

/** A phrasebook, closed until tapped. */
@Composable
internal fun PhraseBox(title: String, words: List<ActivityWord>) {
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MK_PAPER).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp))) {
        Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).bouncyClickable { open = !open }.padding(horizontal = 12.dp), contentAlignment = Alignment.CenterStart) {
            Text("${if (open) "▾" else "▸"} $title", color = MK_INK, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        }
        if (open) Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            words.forEach { ZhLine(it, en = true, size = 17, color = MK_INK) }
        }
    }
}

// ------------------------------------------------------------------ the result + answer key (both)

@Composable
private fun HaggleResult(s: ActivitySession, good: HaggleGood) {
    val r = s.results.firstOrNull { it.round == s.round }
    val price = Haggle.dealPrice(r)
    val stars = Haggle.stars(good, price)
    val pct = price?.let { Haggle.pct(good, it) } ?: 0
    val walk = price == null
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (walk) MK_PAPER else Color(0xFFF0FDF4)).border(1.dp, if (walk) Color(0xFFFDE68A) else Color(0xFFBBF7D0), RoundedCornerShape(14.dp))
            .padding(12.dp).testTag("haggle-result"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            if (walk) "🚶 Walked away — no deal" else "🤝 Deal at ${Haggle.yuan(price!!)}  ${"★".repeat(stars)}${"☆".repeat(3 - stars)}",
            color = Color(0xFF14532D), fontSize = 19.sp, fontWeight = FontWeight.Bold,
        )
        if (!walk) Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(999.dp)).background(Color(0xFFE5E7EB))) {
            Box(Modifier.fillMaxWidth(pct / 100f).height(8.dp).clip(RoundedCornerShape(999.dp)).background(GOOD))
        }
        val aim = if (price != null) (if (price <= good.target) " — on the aim ✓" else if (price > good.limit) " — over the limit ✗" else "") else ""
        Text(
            (if (price != null) "$pct% of the way down from ${Haggle.yuan(good.list)} to the vendor’s lowest, ${Haggle.yuan(good.floor)}. " else "The vendor would have gone down to ${Haggle.yuan(good.floor)}. ") +
                "Aim ${Haggle.yuan(good.target)} · limit ${Haggle.yuan(good.limit)}$aim",
            color = Color(0xFF374151), fontSize = 14.sp, modifier = Modifier.testTag("haggle-result-sub"),
        )
        Text("Answer key — what you could say", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Haggle.key(s.spec, s.round).forEach { w ->
            Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White).border(1.dp, Color(0xFFE5E7EB), RoundedCornerShape(10.dp)).padding(8.dp)) { ZhLine(w, en = true) }
        }
    }
}
