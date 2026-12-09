package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityWord
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.ErrandDeal
import dev.jeromeswannack.chineselearning.lab.core.calls.ErrandField
import dev.jeromeswannack.chineselearning.lab.core.calls.ErrandFieldCheck
import dev.jeromeswannack.chineselearning.lab.core.calls.ErrandLine
import dev.jeromeswannack.chineselearning.lab.core.calls.Errands
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 🚕 打滴滴 · 🏨 酒店入住 / 退房 — web components/calls/activities/ErrandView.tsx; docs/VIDEO_CALLS.md "Errands".
 * The student (a) has the task card in ENGLISH (💡 中文 peeks, per task) and notes what he finds out; the
 * tutor (b) has the console in Chinese (the order, the car and a map / the arrivals, the room, the bill) and
 * her form. ✓ Done (either) checks both forms on both screens; the card then shows its Chinese (the answer key).
 *
 * The details are dealt from the session (Errands.deal) — the same as the web and the room. Never crashes the
 * call: every lookup is bounded (getOrNull / orEmpty) and every action goes through the controller.
 */

private val E_RIGHT = Palette.Good
private val E_WRONG = Palette.Again
private val E_ACCENT = Color(0xFF4F46E5)
private val E_PAPER = Color(0xFFFFFBEB)
private val E_PAPER_EDGE = Color(0xFFFCD34D)
private val E_PAPER_INK = Color(0xFF78350F)
private val E_CONSOLE = Color(0xFF1E293B)

/** How long typing waits before it goes to the room (one action per pause, not per key). */
private const val E_TYPE_DEBOUNCE_MS = 300L

@Composable
internal fun ErrandBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val deal = remember(s.sessionId, s.round, s.data.deal, spec.id) { Errands.deal(spec, s.sessionId, s.round, s.data.deal ?: 0) }
    val checks = if (reveal) Errands.checks(deal, s.data.form) else null
    val result = s.results.firstOrNull { it.round == s.round }
    val tasks = spec.tasks.orEmpty()
    val task = tasks.getOrNull(s.round)
    // My Done → the score, once, when the room answers.
    var pressed by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, result) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && pressed == key && result != null) {
            pressed = null
            actions.errandDone(s.round, result.itemsRight ?: 0, result.itemsTotal ?: 0, if (solo) "solo" else role)
        }
    }
    fun act(a: ActivityAction) {
        actions.feel(ActivityFeel.TICK)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    fun mayEdit(by: String) = s.phase == ActivityPhases.PLAY && CallActivities.mayAct(s, me, "errand_set") && s.roles.of(by) == me

    Column(Modifier.fillMaxWidth().testTag("errand-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            // The student sees no Chinese while playing (but names): the task's title in English only.
            "${if (spec.venue == "didi") "🚕" else "🏨"} Task ${s.round + 1} of ${tasks.size} · ${if (solo || role == "b" || reveal) "${task?.titleZh.orEmpty()} " else ""}${task?.title.orEmpty()}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        val student: @Composable (Modifier) -> Unit = { m -> Column(m, verticalArrangement = Arrangement.spacedBy(8.dp)) { StudentSide(s, deal, checks, mayEdit("a"), ::act) } }
        val tutor: @Composable (Modifier) -> Unit = { m -> Column(m, verticalArrangement = Arrangement.spacedBy(8.dp)) { TutorSide(s, deal, checks, mayEdit("b"), ::act) } }
        if (solo) {
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                student(Modifier.weight(2f))
                tutor(Modifier.weight(3f))
            } else {
                student(Modifier.fillMaxWidth())
                tutor(Modifier.fillMaxWidth())
            }
        } else if (role == "a") student(Modifier.fillMaxWidth()) else tutor(Modifier.fillMaxWidth())

        if (checks != null) CheckList(s, deal, checks)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (can(ActivityAction.Reveal)) PrimaryPill("✓ Done — check it", Modifier.heightIn(min = 52.dp).testTag("errand-done")) {
                pressed = "${s.sessionId}:${s.round}"
                act(ActivityAction.Reveal)
            }
            if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= tasks.size) "Finish ▸" else "Next task ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

private fun verdictOf(checks: List<ErrandFieldCheck>?, field: String) = if (field.isEmpty()) null else checks?.firstOrNull { it.field == field }?.verdict
private fun tintOf(v: String?) = when (v) { null -> Color.Transparent; Errands.RIGHT -> E_RIGHT.copy(alpha = 0.10f); else -> E_WRONG.copy(alpha = 0.10f) }

// ------------------------------------------------------------------ the student (English)

@Composable
private fun StudentSide(s: ActivitySession, deal: ErrandDeal, checks: List<ErrandFieldCheck>?, mayEdit: Boolean, act: (ActivityAction) -> Unit) {
    val spec = s.spec
    // The peek belongs to ONE task: a new task, a swap or a restart starts in English again.
    var hint by remember(s.sessionId, s.round, s.data.deal) { mutableStateOf(false) }
    val reveal = s.phase == ActivityPhases.REVEAL
    val zh = hint || reveal
    val title = spec.cardTitle ?: ActivityWord()
    val form = s.data.form.orEmpty()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(E_PAPER).border(1.dp, E_PAPER_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("errand-card"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title.english, color = E_PAPER_INK, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                if (zh) Text(title.hanzi, color = E_PAPER_INK.copy(alpha = 0.8f), fontSize = 13.sp)
            }
            if (!reveal) Box(
                Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp))
                    .background(if (hint) E_ACCENT else Color.White)
                    .border(1.dp, if (hint) E_ACCENT else Color(0xFFC7D2FE), RoundedCornerShape(22.dp))
                    .bouncyClickable { hint = !hint }.padding(horizontal = 12.dp).testTag("errand-toggle-zh"),
                contentAlignment = Alignment.Center,
            ) { Text("💡 中文", color = if (hint) Color.White else E_ACCENT, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        }
        deal.card.forEach { l ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(tintOf(verdictOf(checks, l.field))).padding(6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(l.icon, fontSize = 18.sp, modifier = Modifier.width(26.dp))
                Column {
                    Text(l.english, color = if (zh) Lab.colors.muted else Color(0xFF1F2937), fontSize = if (zh) 13.sp else 17.sp)
                    if (zh) Text(l.hanzi, color = Color(0xFF1F2937), fontSize = 19.sp)
                    if (zh && l.pinyin.isNotEmpty()) Text(l.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                }
            }
        }
        if (!reveal) Text("Anything else they ask — it’s up to you.", color = E_PAPER_INK.copy(alpha = 0.85f), fontSize = 13.sp)
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(8.dp).testTag("errand-notes"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("📝 Your notes — what you found out", color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        deal.fields.filter { it.by == "a" }.forEach { f ->
            FieldRow(s, f, form[f.id].orEmpty(), mayEdit, side = "a", zh = zh, py = zh, en = true, verdict = verdictOf(checks, f.id)) { v -> act(ActivityAction.ErrandSet(f.id, v)) }
        }
    }
    if (s.phase == ActivityPhases.PLAY) {
        val t = Errands.filled(deal, form, "b")
        Text("${firstName(s.names[s.roles.b] ?: spec.roleNames.b)} has filled in ${t.filled} / ${t.total} · press ✓ Done when you’ve both finished", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("errand-progress"))
    }
    Phrases("💬 Useful sentences", spec.callerPhrases.orEmpty(), englishFirst = true, zh = zh)
}

// ------------------------------------------------------------------ the tutor (Chinese console)

@Composable
private fun TutorSide(s: ActivitySession, deal: ErrandDeal, checks: List<ErrandFieldCheck>?, mayEdit: Boolean, act: (ActivityAction) -> Unit) {
    val spec = s.spec
    var py by remember { mutableStateOf(true) }
    var en by remember { mutableStateOf(false) }
    val form = s.data.form.orEmpty()
    val title = spec.consoleTitle ?: ActivityWord()
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(E_CONSOLE).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(if (spec.venue == "didi") "🚕" else "🛎", fontSize = 20.sp)
        Column(Modifier.weight(1f)) {
            Text(title.hanzi, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            val sub = listOfNotNull(title.pinyin.takeIf { py }, title.english.takeIf { en }).joinToString(" · ")
            if (sub.isNotEmpty()) Text(sub, color = Color(0xFFCBD5E1), fontSize = 12.sp)
        }
        listOf(Triple("拼", py) { py = !py }, Triple("EN", en) { en = !en }).forEach { (label, on, click) ->
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(22.dp)).background(if (on) E_ACCENT else Color(0xFF334155)).bouncyClickable(onClick = click),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) Color.White else Color(0xFFE2E8F0), fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
    if (deal.map != null) MapView(s, deal, py)
    if (deal.bill != null) BillView(deal, form, py, en)
    deal.console.forEach { sec ->
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp).testTag("errand-console-section"),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(sec.title.hanzi + (if (en) " · ${sec.title.english}" else ""), color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            sec.lines.forEach { ConsoleLine(it, py, en, verdictOf(checks, it.field)) }
        }
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(8.dp).testTag("errand-form"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("填写 · what they tell you", color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        deal.fields.filter { it.by == "b" }.forEach { f ->
            FieldRow(s, f, form[f.id].orEmpty(), mayEdit, side = "b", zh = true, py = py, en = en, verdict = verdictOf(checks, f.id)) { v -> act(ActivityAction.ErrandSet(f.id, v)) }
        }
        if (s.phase == ActivityPhases.PLAY) {
            val t = Errands.filled(deal, form, "a")
            if (t.total > 0) Text("${firstName(s.names[s.roles.a] ?: spec.roleNames.a)}’s notes: ${t.filled} / ${t.total}", color = Lab.colors.muted, fontSize = 13.sp)
        }
    }
    Phrases("💬 Phrasebook", spec.staffPhrases.orEmpty())
}

@Composable
private fun ConsoleLine(l: ErrandLine, py: Boolean, en: Boolean, v: String?) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(tintOf(v)).padding(4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(l.icon, fontSize = 16.sp, modifier = Modifier.width(24.dp))
        Column {
            Text(l.hanzi, color = Lab.colors.ink, fontSize = 16.sp)
            if (py && l.pinyin.isNotEmpty()) Text(l.pinyin, color = Lab.colors.muted, fontSize = 12.sp)
            if (en && l.english.isNotEmpty()) Text(l.english, color = Lab.colors.muted, fontSize = 12.sp)
        }
    }
}

/** didi: the place from above — its gates, the app's pin 📍, the car 🚗, where a car can't stop 🚫. */
@Composable
private fun MapView(s: ActivitySession, deal: ErrandDeal, py: Boolean) {
    val m = deal.map ?: return
    val place = s.spec.pickups.orEmpty().firstOrNull { it.id == m.place } ?: return
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text("地图 · Map", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        BoxWithConstraints(Modifier.widthIn(max = 360.dp).fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(8.dp)).background(Color(0xFFE5E7EB)).testTag("errand-map")) {
            val side = maxWidth
            Box(Modifier.offset(side * 0.16f, side * 0.16f).size(side * 0.68f).clip(RoundedCornerShape(6.dp)).background(Color(0xFFDCFCE7)).border(1.dp, Color(0xFF86EFAC), RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(place.name.hanzi, color = Color(0xFF166534), fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    if (py) Text(place.name.pinyin, color = Lab.colors.muted, fontSize = 11.sp)
                }
            }
            place.spots.forEach { sp ->
                val x = side * (sp.x / 100f)
                val y = side * (sp.y / 100f)
                Box(Modifier.offset(x - 6.dp, y - 6.dp).size(12.dp).clip(CircleShape).background(if (sp.stop) E_ACCENT else E_WRONG))
                val labelW = side * 0.42f
                val lx = when { sp.x < 30 -> x - 4.dp; sp.x > 70 -> x - labelW + 4.dp; else -> x - labelW / 2 }
                val ly = when { sp.y < 30 -> y + 8.dp; sp.y > 70 -> y - 26.dp; else -> y + 8.dp }
                val marks = (if (sp.id == m.pin) "📍" else "") + (if (sp.id == m.car) "🚗" else "") + (if (!sp.stop) "🚫" else "") + (if (sp.id == m.meet && m.meet != m.pin && sp.id != m.car && place.spots.firstOrNull { it.id == m.pin }?.stop == false) "🅿️" else "")
                Text(
                    "${sp.name.hanzi}$marks",
                    color = Lab.colors.ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                    textAlign = when { sp.x < 30 -> TextAlign.Start; sp.x > 70 -> TextAlign.End; else -> TextAlign.Center },
                    modifier = Modifier.offset(lx, ly).width(labelW),
                )
            }
        }
        Text("📍 where the app says the passenger is · 🚗 your car · 🚫 no stopping", color = Lab.colors.muted, fontSize = 12.sp)
    }
}

/** hotel: the bill (lines struck through when taken off, the minibar ticked in the form) and the live total. */
@Composable
private fun BillView(deal: ErrandDeal, form: Map<String, String>, py: Boolean, en: Boolean) {
    val b = deal.bill ?: return
    val removed = if (b.remove.isNotEmpty()) form[b.remove].orEmpty().split(",") else emptyList()
    val added = if (b.add.isNotEmpty()) form[b.add].orEmpty().split(",") else emptyList()
    val extras = Errands.field(deal, b.add)?.options.orEmpty().filter { it.id in added }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp).testTag("errand-bill"),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text("账单 · Bill", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        @Composable
        fun row(w: ActivityWord, amount: Int, off: Boolean) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(w.hanzi, color = if (off) Lab.colors.muted else Lab.colors.ink, fontSize = 15.sp, textDecoration = if (off) TextDecoration.LineThrough else null)
                    if (py) Text(w.pinyin, color = Lab.colors.muted, fontSize = 11.sp)
                    if (en) Text(w.english, color = Lab.colors.muted, fontSize = 11.sp)
                }
                Text("¥$amount", color = if (off) Lab.colors.muted else Lab.colors.ink, fontSize = 15.sp, textDecoration = if (off) TextDecoration.LineThrough else null)
            }
        }
        b.lines.forEach { row(it.item, it.amount, it.id in removed) }
        extras.forEach { row(ActivityWord("迷你吧：${it.hanzi}", "mínǐbā: ${it.pinyin}", "Minibar: ${it.english}"), it.price ?: 0, false) }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp)) {
            Text("一共 Total", color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Text("¥${Errands.total(deal, form)}", color = E_ACCENT, fontSize = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("errand-bill-total"))
        }
    }
}

// ------------------------------------------------------------------ a form field (either side)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FieldRow(s: ActivitySession, f: ErrandField, value: String, mayEdit: Boolean, side: String, zh: Boolean, py: Boolean, en: Boolean, verdict: String?, set: (String) -> Unit) {
    val bg = if (verdict != null) tintOf(verdict) else if (value.isNotEmpty()) Lab.colors.faint else Color.Transparent
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(bg).padding(6.dp).testTag("errand-field-${f.id}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (side == "a") {
                Text(f.label.english, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                if (zh) Text(f.label.hanzi, color = Lab.colors.muted, fontSize = 13.sp)
            } else {
                Text(f.label.hanzi, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                if (py) Text(f.label.pinyin, color = Lab.colors.muted, fontSize = 12.sp)
                if (en) Text(f.label.english, color = Lab.colors.muted, fontSize = 12.sp)
            }
        }
        fun label(o: ActivityWord): Pair<String, String?> = if (side == "a") o.english to (if (zh) o.hanzi else null)
        else o.hanzi to listOfNotNull(o.pinyin.takeIf { py && it.isNotEmpty() }, o.english.takeIf { en && it.isNotEmpty() }).joinToString(" · ").ifEmpty { null }
        when (f.type) {
            "choice" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                f.options.forEach { o ->
                    val (main, sub) = label(o.word)
                    ErrandChip(main, sub, value == o.id, mayEdit) { set(if (value == o.id) "" else o.id) }
                }
            }
            "multi" -> {
                val on = if (value.isEmpty()) emptyList() else value.split(",")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    f.options.forEach { o ->
                        val picked = o.id in on
                        val (main, sub) = label(o.word)
                        ErrandChip(if (picked) "✓ $main" else main, sub, picked, mayEdit) {
                            val next = if (picked) on - o.id else on + o.id
                            set(f.options.map { it.id }.filter { it in next }.joinToString(","))
                        }
                    }
                }
            }
            else -> ErrandTyped(s, f, value, mayEdit, set)
        }
    }
}

@Composable
private fun ErrandChip(label: String, sub: String?, on: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
            .background(if (on) E_ACCENT else Lab.colors.card)
            .border(1.dp, if (on) E_ACCENT else Color(0xFFD1D5DB), RoundedCornerShape(10.dp))
            .then(if (enabled) Modifier.bouncyClickable(onClick = onClick) else Modifier)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 16.sp)
        sub?.let { Text(it, color = if (on) Color(0xFFE0E7FF) else Lab.colors.muted, fontSize = 11.sp) }
    }
}

/** Digits / a plate / a surname: typed (any IME), sent after a short pause; the room's value fills it in while I'm not in it. */
@Composable
private fun ErrandTyped(s: ActivitySession, f: ErrandField, value: String, mayEdit: Boolean, set: (String) -> Unit) {
    var text by remember(s.sessionId, s.round, s.data.deal, f.id) { mutableStateOf(value) }
    var focused by remember { mutableStateOf(false) }
    val latestValue by rememberUpdatedState(value)
    LaunchedEffect(value) { if (!focused) text = value }
    LaunchedEffect(text) {
        if (text == latestValue) return@LaunchedEffect
        kotlinx.coroutines.delay(E_TYPE_DEBOUNCE_MS)
        if (text != latestValue) set(text.take(Errands.MAX_TEXT))
    }
    val digits = f.type == "digits"
    OutlinedTextField(
        value = text,
        onValueChange = { text = it.take(Errands.MAX_TEXT) },
        enabled = mayEdit,
        singleLine = true,
        placeholder = { Text(when (f.type) { "plate" -> "A D7352"; "surname" -> "王"; else -> "" }, fontSize = 16.sp) },
        textStyle = androidx.compose.ui.text.TextStyle(fontSize = 18.sp, color = Lab.colors.ink),
        keyboardOptions = KeyboardOptions(
            keyboardType = if (digits) KeyboardType.Number else KeyboardType.Text,
            capitalization = if (f.type == "plate") KeyboardCapitalization.Characters else KeyboardCapitalization.None,
            imeAction = ImeAction.Done,
        ),
        keyboardActions = KeyboardActions(onDone = { if (text != value) set(text) }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = E_ACCENT),
        modifier = Modifier.widthIn(max = 320.dp).fillMaxWidth().onFocusChanged { focused = it.isFocused }.testTag("errand-input-${f.id}"),
    )
}

// ------------------------------------------------------------------ the check

@Composable
private fun CheckList(s: ActivitySession, deal: ErrandDeal, checks: List<ErrandFieldCheck>) {
    val right = checks.count { it.verdict == Errands.RIGHT }
    val all = right == checks.size
    Text(
        "${if (all) "🎉 " else ""}$right / ${checks.size} right",
        color = if (all) E_RIGHT else E_WRONG, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("errand-score"),
    )
    Column(Modifier.fillMaxWidth().testTag("errand-check"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for ((by, title) in listOf("b" to "What the ${s.spec.roleNames.b.lowercase()} got", "a" to "What the ${s.spec.roleNames.a.lowercase()} found out")) {
            val rows = checks.filter { it.by == by }
            if (rows.isEmpty()) continue
            Text(title, color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            rows.forEach { c ->
                val f = Errands.field(deal, c.field)
                val ok = c.verdict == Errands.RIGHT
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background((if (ok) E_RIGHT else E_WRONG).copy(alpha = 0.08f))
                        .border(1.dp, (if (ok) E_RIGHT else E_WRONG).copy(alpha = 0.45f), RoundedCornerShape(10.dp)).padding(8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(if (ok) "✓" else "✗", color = if (ok) E_RIGHT else E_WRONG, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(18.dp))
                    Column(Modifier.width(96.dp)) {
                        Text(f?.label?.hanzi ?: c.field, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        Text(f?.label?.pinyin.orEmpty(), color = Lab.colors.muted, fontSize = 12.sp)
                        Text(f?.label?.english.orEmpty(), color = Lab.colors.muted, fontSize = 11.sp)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Right  ${c.asked}", color = Lab.colors.ink, fontSize = 15.sp)
                        Text("Got  ${c.got}", color = Lab.colors.ink, fontSize = 15.sp)
                        if (!ok) Text(Errands.REASON[c.verdict].orEmpty(), color = E_WRONG, fontSize = 13.sp)
                    }
                }
            }
        }
    }
    Spacer(Modifier.heightIn(min = 4.dp))
}
