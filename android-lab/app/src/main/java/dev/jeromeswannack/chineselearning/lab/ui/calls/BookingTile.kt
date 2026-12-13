package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityWord
import dev.jeromeswannack.chineselearning.lab.core.calls.BookByPhone
import dev.jeromeswannack.chineselearning.lab.core.calls.BookingDeal
import dev.jeromeswannack.chineselearning.lab.core.calls.BookingField
import dev.jeromeswannack.chineselearning.lab.core.calls.BookingFieldCheck
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 📞 Book by phone (打电话预订) — web components/calls/activities/BookingView.tsx; docs/VIDEO_CALLS.md
 * "In-call activities → Book by phone". The caller (a) has a task card (book a table / a room with these
 * details) and makes the call in Chinese; the staff (b) has the booking console — the calendar with what
 * is full, seats / rooms, what to order ahead, a phrasebook — and fills in the form from what they hear,
 * then Confirm booking. Both then see the check, field by field. Solo: both sides at once.
 *
 * The details are dealt from the session (BookByPhone.deal) — the same as the web and the room. Never
 * crashes the call: every lookup is bounded (getOrNull / orEmpty) and every action goes through the
 * controller (which sends it in `app.safely`).
 */

private val RIGHT = Palette.Good
private val WRONG = Palette.Again
private val ACCENT = Color(0xFF4F46E5)
private val PAPER = Color(0xFFFFFBEB)
private val PAPER_EDGE = Color(0xFFFCD34D)
private val PAPER_INK = Color(0xFF78350F)
private val CONSOLE = Color(0xFF1E293B)
private val FREE = Color(0xFFECFDF5)
private val TAKEN = Color(0xFFE5E7EB)

/** An icon per field (by id, else by type) — the web's FIELD_ICON. */
private val FIELD_ICON = mapOf(
    "day" to "📅", "checkin" to "📅", "checkout" to "🧳", "time" to "🕖", "arrival" to "🕖", "party" to "👥", "guests" to "👥",
    "surname" to "👤", "phone" to "☎️", "seating" to "🪑", "room" to "🛏", "breakfast" to "🍳", "diet" to "🥗", "preorder" to "🦆", "extras" to "✨",
)
private fun iconOf(f: BookingField?) = f?.let { FIELD_ICON[it.id] ?: if (it.type == "multi") "✨" else "•" } ?: "•"

/** How long typing waits before it goes to the room (one action per pause, not per key). */
private const val TYPE_DEBOUNCE_MS = 300L

/** The booking body: my side (solo: both, side by side when there is room). */
@Composable
internal fun BookingBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val deal = remember(s.sessionId, s.round, s.data.deal, spec.id) { BookByPhone.deal(spec, s.sessionId, s.round, s.data.deal ?: 0) }
    val checks = if (reveal) BookByPhone.checks(spec, deal, s.data.form) else null
    val result = s.results.firstOrNull { it.round == s.round }
    val calls = spec.calls.orEmpty()
    val call = calls.getOrNull(s.round)
    // My Confirm → the score, once, when the room answers.
    var confirmed by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, result) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && confirmed == key && result != null) {
            confirmed = null
            actions.bookingConfirmed(s.round, result.itemsRight ?: 0, result.itemsTotal ?: 0, if (solo) "solo" else "staff")
        }
    }
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    val mayEdit = s.phase == ActivityPhases.PLAY && CallActivities.mayAct(s, me, "booking_set")

    Column(Modifier.fillMaxWidth().testTag("booking-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            // The caller sees no Chinese while playing but the names: the call's title in English only.
            "📞 Call ${s.round + 1} of ${calls.size} · ${if (solo || role == "b" || reveal) "${call?.titleZh.orEmpty()} " else ""}${call?.title.orEmpty()}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        if (solo) {
            val caller: @Composable (Modifier) -> Unit = { m -> Column(m.panel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { PanelTitle("📞 Caller"); CallerSide(s, deal, checks) } }
            val staff: @Composable (Modifier) -> Unit = { m -> Column(m.panel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { PanelTitle("🗂 ${spec.business?.hanzi.orEmpty()}"); StaffSide(s, deal, checks, mayEdit, ::act) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                caller(Modifier.weight(2f))
                staff(Modifier.weight(3f))
            } else {
                caller(Modifier.fillMaxWidth())
                staff(Modifier.fillMaxWidth())
            }
        } else if (role == "a") CallerSide(s, deal, checks)
        else StaffSide(s, deal, checks, mayEdit, ::act)

        if (checks != null) CheckList(s, checks)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (can(ActivityAction.Reveal)) PrimaryPill("✓ Confirm booking", Modifier.heightIn(min = 52.dp).testTag("booking-confirm")) {
                confirmed = "${s.sessionId}:${s.round}"
                act(ActivityAction.Reveal)
            }
            if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= calls.size) "Finish ▸" else "Next call ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

internal fun Modifier.panel() = this.clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.04f)).border(1.dp, Color(0x22000000), RoundedCornerShape(14.dp)).padding(8.dp)

@Composable
internal fun PanelTitle(t: String) = Text(t, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)

/** 拼 / EN (per device). */
@Composable
private fun GlossToggles(py: Boolean, en: Boolean, onPy: () -> Unit, onEn: () -> Unit, dark: Boolean = false) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(Triple("拼", py, onPy), Triple("EN", en, onEn)).forEach { (label, on, click) ->
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(22.dp))
                    .background(if (on) ACCENT else if (dark) Color(0xFF334155) else Color.White)
                    .border(1.dp, if (on) ACCENT else Color(0xFFC7D2FE), RoundedCornerShape(22.dp))
                    .bouncyClickable(onClick = click),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) Color.White else if (dark) Color(0xFFE2E8F0) else ACCENT, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}

@Composable
private fun Words(w: ActivityWord, py: Boolean, en: Boolean, size: Int = 18, color: Color = Lab.colors.ink) {
    Column {
        Text(w.hanzi, color = color, fontSize = size.sp)
        if (py && w.pinyin.isNotEmpty()) Text(w.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
        if (en && w.english.isNotEmpty()) Text(w.english, color = Lab.colors.muted, fontSize = 12.sp)
    }
}

// ------------------------------------------------------------------ the caller

/**
 * The caller's card is ENGLISH while the call goes on (he works the Chinese out himself — web BookingView);
 * 💡 中文 peeks at the Chinese (per device, off); after Confirm every line shows its Chinese — the answer key.
 */
@Composable
private fun CallerSide(s: ActivitySession, deal: BookingDeal, checks: List<BookingFieldCheck>?) {
    val spec = s.spec
    // EN (default) = English ONLY; 中文 = hanzi + pinyin; both after Confirm (CardLanguage, remembered on this phone).
    var lang by rememberCardLanguage("a")
    val reveal = s.phase == ActivityPhases.REVEAL
    val shown = cardShow(lang, reveal)
    val zh = shown != CardLanguage.EN
    val enOn = shown != CardLanguage.ZH
    val business = spec.business ?: ActivityWord()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(PAPER).border(1.dp, PAPER_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("booking-card"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                if (enOn) Text("Call ${business.english} and book — in Chinese", color = PAPER_INK, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                if (zh) Text("${business.hanzi} · ${business.pinyin}", color = PAPER_INK.copy(alpha = 0.8f), fontSize = if (enOn) 13.sp else 17.sp)
            }
            if (!reveal) CardLangToggle(lang, "booking-lang") { lang = it }
        }
        deal.card.forEach { l ->
            val v = checks?.firstOrNull { it.field == l.field }?.verdict
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                    .background(when (v) { null -> Color.Transparent; BookByPhone.RIGHT -> RIGHT.copy(alpha = 0.10f); else -> WRONG.copy(alpha = 0.10f) })
                    .padding(6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(iconOf(BookByPhone.field(spec, l.field)), fontSize = 18.sp, modifier = Modifier.width(26.dp))
                Column {
                    if (enOn) Text(l.english, color = if (zh) Lab.colors.muted else Color(0xFF1F2937), fontSize = if (zh) 13.sp else 17.sp)
                    if (zh) Text(l.hanzi, color = Color(0xFF1F2937), fontSize = 19.sp)
                    if (zh && l.pinyin.isNotEmpty()) Text(l.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                }
            }
        }
        if (!reveal) Text("Anything else they ask — it’s up to you.", color = PAPER_INK.copy(alpha = 0.85f), fontSize = 13.sp)
    }
    if (s.phase == ActivityPhases.PLAY) {
        val f = BookByPhone.filled(spec, s.round, s.data.form)
        Text("${if (enOn) business.english else business.hanzi} is filling in your booking · ${f.filled} / ${f.total} — they press ✓ Confirm when it’s booked", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("booking-progress"))
    }
    // The caller's useful sentences follow the card's language too.
    Phrases("💬 Useful sentences", spec.callerPhrases.orEmpty(), englishFirst = true, zh = zh, en = enOn)
}

/**
 * A phrase list. [englishFirst] (the student's side): each phrase shows its English, and its Chinese + pinyin
 * only while [zh] (the 💡 peek, or the answer key after the check) — he makes the Chinese himself (Dec 2026).
 */
@Composable
internal fun Phrases(title: String, words: List<ActivityWord>, englishFirst: Boolean = false, zh: Boolean = true, en: Boolean = true) {
    var open by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFFFFFBEB)).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp)),
    ) {
        Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).bouncyClickable { open = !open }.padding(horizontal = 12.dp), contentAlignment = Alignment.CenterStart) {
            Text("${if (open) "▾" else "▸"} $title", color = PAPER_INK, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        }
        if (open) Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            words.forEach {
                if (englishFirst) Column(Modifier.testTag("phrase-en")) {
                    if (en) Text(it.english, color = PAPER_INK, fontSize = 16.sp)
                    if (zh) Text(it.hanzi, color = PAPER_INK, fontSize = 17.sp)
                    if (zh && it.pinyin.isNotEmpty()) Text(it.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                } else Words(it, py = true, en = true, size = 17, color = PAPER_INK)
            }
        }
    }
}

// ------------------------------------------------------------------ the staff's console

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StaffSide(s: ActivitySession, deal: BookingDeal, checks: List<BookingFieldCheck>?, mayEdit: Boolean, act: (ActivityAction, ActivityFeel?) -> Unit) {
    val spec = s.spec
    // EN / 中文 (CardLanguage, the tutor's side): 中文 = hanzi + pinyin, EN adds the English; both after the check.
    var lang by rememberCardLanguage("b")
    val shown = cardShow(lang, s.phase == ActivityPhases.REVEAL)
    val py = shown != CardLanguage.EN
    val en = shown != CardLanguage.ZH
    val form = s.data.form.orEmpty()
    val set: (String, String) -> Unit = { f, v -> act(ActivityAction.BookingSet(f, v), ActivityFeel.TICK) }
    val business = spec.business ?: ActivityWord()
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(CONSOLE).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("📞", fontSize = 20.sp)
        Column(Modifier.weight(1f)) {
            Text(business.hanzi, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Text(listOfNotNull(business.pinyin.takeIf { py }, business.english.takeIf { en }, "incoming call").joinToString(" · "), color = Color(0xFFCBD5E1), fontSize = 12.sp)
        }
        if (s.phase != ActivityPhases.REVEAL) CardLangToggle(lang, "booking-console-lang") { lang = it }
    }
    Availability(s, deal, form, mayEdit, set)
    val notes = spec.fields.orEmpty().flatMap { f -> f.options.orEmpty().filter { it.note != null } }
    if (notes.isNotEmpty()) Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text("Good to know", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        notes.forEach { o ->
            val note = o.note ?: ActivityWord()
            Text("${o.hanzi}  ${note.hanzi}", color = Lab.colors.ink, fontSize = 15.sp)
            val sub = listOfNotNull("${o.pinyin} · ${note.pinyin}".takeIf { py }, "${o.english}: ${note.english}".takeIf { en }).joinToString(" — ")
            if (sub.isNotEmpty()) Text(sub, color = Lab.colors.muted, fontSize = 12.sp)
        }
    }
    Phrases("💬 Phrasebook", spec.staffPhrases.orEmpty())
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(10.dp).testTag("booking-form"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("Booking 预订单", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        BookByPhone.formFields(spec, s.round).forEach { f ->
            FormRow(s, f, deal, form, mayEdit, py, en, checks?.firstOrNull { it.field == f.id }?.verdict, set)
        }
    }
}

/** The console's calendar: days × times (some full) plus the stock rows (seats / rooms taken that day). */
@Composable
private fun Availability(s: ActivitySession, deal: BookingDeal, form: Map<String, String>, mayEdit: Boolean, set: (String, String) -> Unit) {
    val spec = s.spec
    val fields = spec.fields.orEmpty()
    val grid = fields.firstOrNull { it.type == "time" && it.grid == true }
    val dayF = fields.firstOrNull { it.type == "day" }
    val outF = fields.firstOrNull { it.type == "checkout" }
    val stock = fields.filter { it.type == "choice" && it.stock == true }
    val day = dayF?.let { form[it.id]?.toIntOrNull() } ?: -1
    val out = outF?.let { form[it.id]?.toIntOrNull() } ?: -1
    fun inStay(n: Int) = day >= 0 && (if (out > day) n in day until out else n == day)
    val cell = 40.dp
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(8.dp).testTag("booking-calendar"),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(if (grid != null) "Tables free 订位情况" else "Rooms free 房态", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Row(Modifier.horizontalScroll(rememberScrollState())) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    Spacer(Modifier.width(48.dp))
                    deal.days.forEach { d ->
                        Column(Modifier.width(cell), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(if (d.offset == 0) "今天" else BookByPhone.SHORT_WEEKDAYS[d.weekday], color = if (inStay(d.offset)) ACCENT else Lab.colors.ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Text("${d.month}/${d.day}", color = Lab.colors.muted, fontSize = 10.sp)
                        }
                    }
                }
                grid?.slots.orEmpty().forEach { t ->
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(t, color = Lab.colors.ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.width(48.dp), textAlign = TextAlign.End)
                        deal.days.forEach { d ->
                            val full = "${d.offset}@$t" in deal.full
                            val sel = day == d.offset && form[grid!!.id] == t
                            Box(
                                Modifier.size(cell, 36.dp).clip(RoundedCornerShape(6.dp))
                                    .background(if (sel) Color(0xFFE0E7FF) else if (full) TAKEN else FREE)
                                    .border(if (sel) 2.dp else 0.dp, if (sel) ACCENT else Color.Transparent, RoundedCornerShape(6.dp))
                                    .then(if (mayEdit && dayF != null) Modifier.bouncyClickable { set(dayF.id, "${d.offset}"); set(grid!!.id, t) } else Modifier),
                                contentAlignment = Alignment.Center,
                            ) { Text(if (full) "满" else if (sel) "✓" else "", color = if (sel) ACCENT else Color(0xFF9CA3AF), fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                        }
                    }
                }
                stock.forEach { f ->
                    f.options.orEmpty().forEach { o ->
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(o.hanzi, color = PAPER_INK, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.width(48.dp), textAlign = TextAlign.End, maxLines = 1)
                            deal.days.forEach { d ->
                                val taken = "${f.id}:${o.id}@${d.offset}" in deal.soldOut
                                val sel = inStay(d.offset) && form[f.id] == o.id
                                Box(
                                    Modifier.size(cell, 28.dp).clip(RoundedCornerShape(6.dp))
                                        .background(if (sel) Color(0xFFE0E7FF) else if (taken) TAKEN else FREE)
                                        .border(if (sel) 2.dp else 0.dp, if (sel) ACCENT else Color.Transparent, RoundedCornerShape(6.dp)),
                                    contentAlignment = Alignment.Center,
                                ) { if (taken) Text("满", color = Color(0xFF9CA3AF), fontSize = 12.sp) }
                            }
                        }
                    }
                }
            }
        }
        Text("满 = full · ${if (grid != null) "tap a free time to book it" else "a stay needs the room free every night"}", color = Lab.colors.muted, fontSize = 11.sp)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FormRow(
    s: ActivitySession, f: BookingField, deal: BookingDeal, form: Map<String, String>, mayEdit: Boolean, py: Boolean, en: Boolean, verdict: String?,
    set: (String, String) -> Unit,
) {
    val value = form[f.id].orEmpty()
    fun choose(v: String) = set(f.id, if (value == v) "" else v)
    val bg = when (verdict) { null -> if (value.isNotEmpty()) Lab.colors.faint else Color.Transparent; BookByPhone.RIGHT -> RIGHT.copy(alpha = 0.10f); else -> WRONG.copy(alpha = 0.10f) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(bg).padding(6.dp).testTag("booking-field-${f.id}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(iconOf(f), fontSize = 16.sp)
            Text(f.label.hanzi, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            if (py) Text(f.label.pinyin, color = Lab.colors.muted, fontSize = 12.sp)
            if (en) Text(f.label.english, color = Lab.colors.muted, fontSize = 12.sp)
            Spacer(Modifier.weight(1f))
            if (value.isNotEmpty() && f.type != "surname" && f.type != "phone") Text(BookByPhone.valueText(f, value, deal.days), color = ACCENT, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        }
        // The console warns while she books something marked 满 that day (from the form alone).
        if (BookByPhone.valueFull(s.spec, deal, form, f.id)) {
            Text("⚠ 满 — already full that day", color = WRONG, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("booking-full-warning"))
        }
        when (f.type) {
            "day", "checkout" -> {
                val dayF = s.spec.fields.orEmpty().firstOrNull { it.type == "day" }
                val from = if (f.type == "checkout") dayF?.let { form[it.id]?.toIntOrNull() } ?: -1 else -1
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    deal.days.filter { f.type == "day" || it.offset > from }.forEach { d ->
                        FormChip(if (d.offset == 0) "今天" else BookByPhone.SHORT_WEEKDAYS[d.weekday], "${d.month}/${d.day}", value == "${d.offset}", mayEdit) { choose("${d.offset}") }
                    }
                }
            }
            "time" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                f.slots.orEmpty().forEach { t -> FormChip(t, null, value == t, mayEdit) { choose(t) } }
            }
            "count" -> {
                val lo = f.min ?: 1
                val hi = Math.min(f.max ?: 12, lo + 15)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (n in lo..hi) FormChip("$n", null, value == "$n", mayEdit) { choose("$n") }
                }
            }
            "surname", "phone" -> TypedField(s, f, value, mayEdit, set)
            "choice" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                f.options.orEmpty().forEach { o ->
                    FormChip(o.hanzi, listOfNotNull(o.pinyin.takeIf { py }, o.english.takeIf { en }).joinToString(" · ").ifEmpty { null }, value == o.id, mayEdit) { choose(o.id) }
                }
            }
            "multi" -> {
                val on = if (value.isEmpty()) emptyList() else value.split(",")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    f.options.orEmpty().forEach { o ->
                        val picked = o.id in on
                        FormChip(if (picked) "✓ ${o.hanzi}" else o.hanzi, listOfNotNull(o.pinyin.takeIf { py }, o.english.takeIf { en }).joinToString(" · ").ifEmpty { null }, picked, mayEdit) {
                            val next = if (picked) on - o.id else on + o.id
                            set(f.id, f.options.orEmpty().map { it.id }.filter { it in next }.joinToString(","))
                        }
                    }
                }
            }
        }
    }
}

/** A form chip (📞 Book by phone, 📍 Let's meet). */
@Composable
internal fun FormChip(label: String, sub: String?, on: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
            .background(if (on) ACCENT else Lab.colors.card)
            .border(1.dp, if (on) ACCENT else Color(0xFFD1D5DB), RoundedCornerShape(10.dp))
            .then(if (enabled) Modifier.bouncyClickable(onClick = onClick) else Modifier)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 16.sp)
        sub?.let { Text(it, color = if (on) Color(0xFFE0E7FF) else Lab.colors.muted, fontSize = 11.sp) }
    }
}

/** Surname / phone: typed (any IME), sent after a short pause; the room's value fills it in while I'm not in it. */
@Composable
private fun TypedField(s: ActivitySession, f: BookingField, value: String, mayEdit: Boolean, set: (String, String) -> Unit) {
    var text by remember(s.sessionId, s.round, s.data.deal, f.id) { mutableStateOf(value) }
    var focused by remember { mutableStateOf(false) }
    val latestValue by rememberUpdatedState(value)
    LaunchedEffect(value) { if (!focused) text = value }
    LaunchedEffect(text) {
        if (text == latestValue) return@LaunchedEffect
        kotlinx.coroutines.delay(TYPE_DEBOUNCE_MS)
        if (text != latestValue) set(f.id, text.take(BookByPhone.MAX_TEXT))
    }
    OutlinedTextField(
        value = text,
        onValueChange = { text = it.take(BookByPhone.MAX_TEXT) },
        enabled = mayEdit,
        singleLine = true,
        placeholder = { Text(if (f.type == "phone") "138 0000 0000" else "王", fontSize = 16.sp) },
        textStyle = androidx.compose.ui.text.TextStyle(fontSize = 18.sp, color = Lab.colors.ink),
        keyboardOptions = KeyboardOptions(keyboardType = if (f.type == "phone") KeyboardType.Phone else KeyboardType.Text, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { if (text != value) set(f.id, text) }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = ACCENT),
        modifier = Modifier.widthIn(max = 320.dp).fillMaxWidth().onFocusChanged { focused = it.isFocused }.testTag("booking-input-${f.id}"),
    )
}

// ------------------------------------------------------------------ the check

@Composable
private fun CheckList(s: ActivitySession, checks: List<BookingFieldCheck>) {
    val right = checks.count { it.verdict == BookByPhone.RIGHT }
    FieldCheckList(
        score = "${if (right == checks.size) "🎉 " else ""}$right / ${checks.size} booked right",
        allRight = right == checks.size,
        tag = "booking",
        rows = checks.map { c ->
            val f = BookByPhone.field(s.spec, c.field)
            FieldCheckRow(c.field, c.verdict == BookByPhone.RIGHT, f?.label ?: ActivityWord(c.field), "Asked" to c.asked, "Booked" to c.booked, BookByPhone.REASON[c.verdict])
        },
    )
}

/** One row of a field-by-field check (📞 Book by phone, 📍 Let's meet): ✓ / ✗, the label, two values, why it's wrong. */
internal data class FieldCheckRow(val field: String, val ok: Boolean, val label: ActivityWord, val first: Pair<String, String>, val second: Pair<String, String>, val why: String?)

/** The check under the card / console on both screens — the web's CheckList (BookingView.tsx). Tags: `$tag-score`, `$tag-check`. */
@Composable
internal fun FieldCheckList(score: String, allRight: Boolean, tag: String, rows: List<FieldCheckRow>) {
    Text(score, color = if (allRight) RIGHT else WRONG, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("$tag-score"))
    Column(Modifier.fillMaxWidth().testTag("$tag-check"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        rows.forEach { c ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background((if (c.ok) RIGHT else WRONG).copy(alpha = 0.08f))
                    .border(1.dp, (if (c.ok) RIGHT else WRONG).copy(alpha = 0.45f), RoundedCornerShape(10.dp)).padding(8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(if (c.ok) "✓" else "✗", color = if (c.ok) RIGHT else WRONG, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(18.dp))
                Column(Modifier.width(86.dp)) {
                    Text(c.label.hanzi, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Text(c.label.pinyin, color = Lab.colors.muted, fontSize = 12.sp)
                    Text(c.label.english, color = Lab.colors.muted, fontSize = 11.sp)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("${c.first.first}  ${c.first.second}", color = Lab.colors.ink, fontSize = 15.sp)
                    Text("${c.second.first}  ${c.second.second}", color = Lab.colors.ink, fontSize = 15.sp)
                    if (!c.ok && c.why != null) Text(c.why, color = WRONG, fontSize = 13.sp)
                }
            }
        }
    }
}
