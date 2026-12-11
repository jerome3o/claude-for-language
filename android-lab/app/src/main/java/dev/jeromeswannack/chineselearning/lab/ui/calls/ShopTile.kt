package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.Numbers
import dev.jeromeswannack.chineselearning.lab.core.calls.Shop
import dev.jeromeswannack.chineselearning.lab.core.calls.ShopItem
import dev.jeromeswannack.chineselearning.lab.core.calls.ShopList
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/*
 * 🛒 Shopkeeper (卖东西) — web components/calls/activities/ShopView.tsx; docs/VIDEO_CALLS.md "In-call activities →
 * Shopkeeper". The seller (b) types a thing's name in Chinese and its price → it goes up on the shared price board;
 * the buyer (a) has his list (EN / 中文), the budget and the aim, buys at the price or counters; a bought thing gets a
 * line of his list; ✓ Done shopping scores the trip on both screens. Never crashes the call: bounded lookups.
 */

private val GOOD = Color(0xFF15803D)

@Composable
internal fun ShopBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val lists = spec.lists.orEmpty()
    val list = lists.getOrNull(s.round)
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    fun act(a: ActivityAction) {
        actions.feel(ActivityFeel.TICK)
        actions.act(a)
    }
    var ending by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, s.round) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && ending == key && list != null) {
            ending = null
            val sc = Shop.score(list, s.data.items.orEmpty())
            actions.feel(if (sc.stars > 0) ActivityFeel.CORRECT else ActivityFeel.DONE)
            Analytics.track(
                "call.shop_end",
                mapOf("round" to s.round, "stars" to sc.stars, "off" to sc.off, "items" to s.data.items.orEmpty().count { it.sold != null }, "all" to (sc.all && sc.within), "role" to if (solo) "solo" else if (role == "a") "buyer" else "seller"),
            )
        }
    }
    if (list == null) {
        Text("No shopping list here.", color = Lab.colors.muted)
        return
    }
    Column(Modifier.fillMaxWidth().testTag("shop-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "🛒 Trip ${s.round + 1} of ${lists.size}: ${list.title.english}${if (solo || role == "b" || reveal) " · ${list.title.hanzi}" else ""} · budget ¥${list.budget}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        if (reveal) {
            ShopResult(s, list, ::can) { act(ActivityAction.Next) }
            return@Column
        }
        if (solo) {
            val buyer: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🛍 Buyer"); BuyerList(s, list) } }
            val seller: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🏪 Seller"); SellerConsole(s, list, ::can, ::act) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                buyer(Modifier.weight(1f))
                seller(Modifier.weight(1f))
            } else {
                buyer(Modifier.fillMaxWidth())
                seller(Modifier.fillMaxWidth())
            }
        } else if (role == "a") BuyerList(s, list)
        else SellerConsole(s, list, ::can, ::act)
        PriceBoard(s, list, role, solo, ::can, ::act)
        if (can(ActivityAction.Reveal)) PrimaryPill("✓ Done shopping", Modifier.heightIn(min = 52.dp).testTag("shop-done")) {
            ending = "${s.sessionId}:${s.round}"
            act(ActivityAction.Reveal)
        }
    }
}

@Composable
private fun BuyerList(s: ActivitySession, list: ShopList) {
    var lang by rememberCardLanguage("a")
    val sc = Shop.score(list, s.data.items.orEmpty())
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("shop-card"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (lang == CardLanguage.EN) "🧾 Your shopping list" else "🧾 购物单", color = MK_INK, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            CardLangToggle(lang, "shop-lang") { lang = it }
        }
        list.wants.forEachIndexed { k, w ->
            val got = sc.covered.getOrElse(k) { false }
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(if (got) Color(0xFFF0FDF4) else Color.White)
                    .border(1.dp, if (got) Color(0xFF86EFAC) else Color(0xFFFDE68A), RoundedCornerShape(10.dp)).padding(8.dp).testTag("shop-want-$k"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(w.emoji, fontSize = 20.sp)
                Column(Modifier.weight(1f)) {
                    if (lang == CardLanguage.EN) Text(w.english, color = Color(0xFF1F2937), fontSize = 16.sp) else ZhLine(w.word, size = 17)
                }
                if (got) Text("✓", color = GOOD, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
            }
        }
        Text("Budget ¥${list.budget} · spent ¥${sc.spent} · aim: ${list.aimPct}% off overall", color = if (sc.within) MK_INK else Color(0xFFB91C1C), fontSize = 14.sp, modifier = Modifier.testTag("shop-money"))
        Text("Ask what things cost in Chinese, haggle, buy one thing for each line — then ✓ Done shopping.", color = MK_INK.copy(alpha = 0.85f), fontSize = 13.sp)
    }
}

@Composable
private fun SellerConsole(s: ActivitySession, list: ShopList, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    var lang by rememberCardLanguage("b")
    var name by remember(s.sessionId, s.round) { mutableStateOf("") }
    var price by remember(s.sessionId, s.round) { mutableStateOf("") }
    val clean = Shop.name(name)
    val a = ActivityAction.ShopItemAct(clean ?: name, price.toDoubleOrNull() ?: 0.0)
    val ok = clean != null && can(a)
    fun put() {
        if (!ok) return
        act(a)
        name = ""
        price = ""
    }
    Column(Modifier.fillMaxWidth().testTag("shop-console"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ConsoleHead("🏪", list.title.hanzi, "他的预算 ¥${list.budget}", lang, "shop-console-lang") { lang = it }
        Text("摆出来 · put a thing up (its name in Chinese)", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = name, onValueChange = { name = it.take(Shop.MAX_NAME) }, singleLine = true,
                placeholder = { Text("矿泉水", color = Lab.colors.muted) }, textStyle = TextStyle(fontSize = 18.sp, color = Lab.colors.ink),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Color(0xFF4F46E5)),
                modifier = Modifier.weight(1f).heightIn(min = 56.dp).testTag("shop-name"),
            )
            Text("¥", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            OutlinedTextField(
                value = price, onValueChange = { price = it.filter(Char::isDigit).take(5) }, singleLine = true,
                placeholder = { Text("5", color = Lab.colors.muted) }, textStyle = TextStyle(fontSize = 18.sp, color = Lab.colors.ink),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { put() }),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Color(0xFF4F46E5)),
                modifier = Modifier.width(96.dp).heightIn(min = 56.dp).testTag("shop-price"),
            )
        }
        PrimaryPill("Put it up", Modifier.heightIn(min = 52.dp).testTag("shop-put"), enabled = ok) { put() }
        if (name.isNotBlank() && clean == null) Text("Type the name in characters (up to 12).", color = Lab.colors.muted, fontSize = 13.sp)
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text("价格参考 · price ideas", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            list.tips.forEach { if (lang == CardLanguage.EN) Text(it.english, color = Lab.colors.ink, fontSize = 14.sp) else ZhLine(it, en = true, size = 15) }
            Text("The buyer’s list: ${list.wants.joinToString(" · ") { it.english }}", color = Lab.colors.muted, fontSize = 12.sp)
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MK_PAPER).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp)).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text("💬 Phrasebook", color = MK_INK, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            s.spec.vendorPhrases.orEmpty().forEach { if (lang == CardLanguage.EN) Text(it.english, color = Lab.colors.ink, fontSize = 14.sp) else ZhLine(it, en = true, size = 15) }
        }
    }
}

@Composable
private fun PriceBoard(s: ActivitySession, list: ShopList, role: String, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    val items = s.data.items.orEmpty()
    if (items.isEmpty()) {
        Text(if (role == "b" && !solo) "Put the first thing up — its name in Chinese and a price." else "Waiting for the seller to put things up…", color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center, modifier = Modifier.testTag("shop-board-empty"))
        return
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(14.dp)).padding(8.dp).testTag("shop-board"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("🏷 Price board", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        items.forEach { BoardItem(it, list, role, solo, can, act) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BoardItem(it: ShopItem, list: ShopList, role: String, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    var counter by remember(it.id) { mutableStateOf("") }
    val last = Shop.latest(it)
    val sold = it.sold != null
    val side = if (solo) (if (last?.by == "a") "b" else "a") else role
    val offer = ActivityAction.ShopOffer(it.id, side, counter.toDoubleOrNull() ?: 0.0)
    val deal = ActivityAction.ShopDeal(it.id)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (sold) Color(0xFFF0FDF4) else Color.White)
            .border(1.dp, if (sold) Color(0xFF86EFAC) else Color(0xFFE5E7EB), RoundedCornerShape(12.dp)).padding(8.dp).testTag("shop-item-${it.name}"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(it.name, color = Color(0xFF111827), fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            if (sold) Text("✓ Bought ¥${it.sold}", color = GOOD, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            else if (last != null) Column(horizontalAlignment = Alignment.End) {
                Text("¥${last.price}", color = Color(0xFF111827), fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text(Numbers.priceReading(last.price * 10).hanzi, color = Lab.colors.muted, fontSize = 12.sp)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            it.offers.forEach { o ->
                Text("${if (o.by == "a") "🛍" else "🏪"} ¥${o.price}", fontSize = 13.sp, color = Lab.colors.ink, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (o.by == "a") Color(0xFFE0E7FF) else Color(0xFFFEF3C7)).padding(horizontal = 8.dp, vertical = 2.dp))
            }
        }
        if (!sold) {
            if (last != null && can(deal)) PrimaryPill(if ((solo && last.by == "b") || (!solo && role == "a")) "🤝 Buy at ¥${last.price}" else "🤝 Sell at ¥${last.price}", Modifier.heightIn(min = 48.dp).testTag("shop-deal-${it.name}")) { act(deal) }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("¥", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                OutlinedTextField(
                    value = counter, onValueChange = { v -> counter = v.filter(Char::isDigit).take(5) }, singleLine = true,
                    placeholder = { Text(if (role == "a" && !solo) "Offer" else "Price", color = Lab.colors.muted) },
                    textStyle = TextStyle(fontSize = 18.sp, color = Lab.colors.ink),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { if (can(offer)) { act(offer); counter = "" } }),
                    modifier = Modifier.weight(1f).heightIn(min = 52.dp).testTag("shop-counter-${it.name}"),
                )
                SecondaryPill(if (role == "a" && !solo) "Counter" else "New price", Modifier.testTag("shop-offer-${it.name}"), enabled = can(offer)) { act(offer); counter = "" }
                val remove = ActivityAction.ShopRemove(it.id)
                if (can(remove)) SecondaryPill("✕", Modifier.testTag("shop-remove-${it.name}"), danger = true, horizontalPadding = 12.dp) { act(remove) }
            }
        } else if (role == "b" && !solo) {
            val w = it.want?.let { k -> list.wants.getOrNull(k) }
            Text(if (w != null) "For: ${w.emoji} ${w.english}" else "He hasn’t put it on his list yet", color = Lab.colors.muted, fontSize = 13.sp)
        } else {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                list.wants.forEachIndexed { k, w ->
                    val on = it.want == k
                    val a = ActivityAction.ShopAssign(it.id, if (on) -1.0 else k.toDouble())
                    Text(
                        "${w.emoji} ${w.english}", color = if (on) Color.White else Color(0xFF3730A3), fontSize = 14.sp,
                        modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(999.dp)).background(if (on) Color(0xFF4F46E5) else Color.White)
                            .border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(999.dp)).bouncyClickable(can(a)) { act(a) }.padding(horizontal = 12.dp, vertical = 12.dp).testTag("shop-assign-${it.name}-$k"),
                    )
                }
            }
        }
    }
}

@Composable
private fun ShopResult(s: ActivitySession, list: ShopList, can: (ActivityAction) -> Boolean, next: () -> Unit) {
    val r = s.results.firstOrNull { it.round == s.round }
    val sc = Shop.score(list, s.data.items.orEmpty())
    val ok = sc.all && sc.within
    val last = s.round + 1 >= s.spec.lists.orEmpty().size
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (ok) Color(0xFFF0FDF4) else Color(0xFFFFFBEB))
            .border(1.dp, if (ok) Color(0xFFBBF7D0) else Color(0xFFFDE68A), RoundedCornerShape(14.dp)).padding(12.dp).testTag("shop-result"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            if (ok) "Everything bought for ¥${sc.spent} — ${sc.off}% off" else if (!sc.all) "Not everything on the list was bought ✗" else "Over budget: ¥${sc.spent} of ¥${list.budget} ✗",
            color = if (ok) Color(0xFF14532D) else MK_INK, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("shop-result-head"),
        )
        r?.detail.orEmpty().forEach { Text(it, color = Lab.colors.ink, fontSize = 14.sp) }
        Text("Useful for shopping", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 4.dp))
        s.spec.buyerPhrases.orEmpty().forEach { ZhLine(it, en = true, size = 16) }
        if (can(ActivityAction.Next)) PrimaryPill(if (last) "Finish ▸" else "Next trip ▸", Modifier.heightIn(min = 52.dp).align(Alignment.CenterHorizontally).testTag("activity-next")) { next() }
    }
}
