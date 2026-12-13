package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.LetsMeet
import dev.jeromeswannack.chineselearning.lab.core.calls.MeetDeal
import dev.jeromeswannack.chineselearning.lab.core.calls.MeetFieldCheck
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 📍 Let's meet (约个时间见面) — web components/calls/activities/MeetView.tsx; docs/VIDEO_CALLS.md "In-call activities →
 * Let's meet". The inviter (a) has a plan card (what, which day, what time, where, where exactly to meet, something to
 * bring) — English by default, EN / 中文 — and makes the plan in Chinese; the friend (b) has the diary (busy slots that
 * can clash with the first suggestion), the places they know with their meeting spots, a phrasebook and the form they
 * write the plan in; ✓ Confirm checks it field by field on both. Solo: both sides at once.
 *
 * Dealt from the session (LetsMeet.deal) like the web and the room. Never crashes the call: every lookup is bounded and
 * every action goes through the controller (`app.safely`). Book by phone's pieces (Chip, Phrases, FieldCheckList).
 */

private val RIGHT = Palette.Good
private val WRONG = Palette.Again
private val ACCENT = Color(0xFF4F46E5)
private val PAPER = Color(0xFFFFFBEB)
private val PAPER_EDGE = Color(0xFFFCD34D)
private val PAPER_INK = Color(0xFF78350F)
private val CONSOLE = Color(0xFF134E4A)
private val BUSY_BG = Color(0xFFFEE2E2)
private val BUSY_INK = Color(0xFF7F1D1D)
private val FREE_INK = Color(0xFF15803D)
private val WEEK_INK = Color(0xFF0F766E)

private val FIELD_ICON = mapOf("day" to "📅", "time" to "🕒", "place" to "📍", "spot" to "🚩", "bring" to "🎒")

@Composable
internal fun MeetBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val deal = remember(s.sessionId, s.round, s.data.deal, spec.id) { LetsMeet.deal(spec, s.sessionId, s.round, s.data.deal ?: 0) }
    val checks = if (reveal) LetsMeet.checks(spec, deal, s.data.form) else null
    val result = s.results.firstOrNull { it.round == s.round }
    val levels = spec.meetLevels.orEmpty()
    val level = levels.getOrNull(s.round)
    // My Confirm → the score, once, when the room answers (`call.meet_confirm`).
    var confirmed by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reveal, result) {
        val key = "${s.sessionId}:${s.round}"
        if (reveal && confirmed == key && result != null && checks != null) {
            confirmed = null
            val solved = deal.clash && checks.count { (it.field == "day" || it.field == "time") && it.verdict == LetsMeet.RIGHT } == 2
            Analytics.track(
                "call.meet_confirm",
                mapOf("round" to s.round, "right" to (result.itemsRight ?: 0), "total" to (result.itemsTotal ?: 0), "clash" to deal.clash, "solved" to solved, "role" to if (solo) "solo" else "friend"),
            )
        }
    }
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    val mayEdit = s.phase == ActivityPhases.PLAY && CallActivities.mayAct(s, me, "booking_set")

    Column(Modifier.fillMaxWidth().testTag("meet-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "📍 Level ${s.round + 1} of ${levels.size} · ${if (solo || role == "b" || reveal) "${level?.title?.hanzi.orEmpty()} " else ""}${level?.title?.english.orEmpty()}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        if (solo) {
            val inviter: @Composable (Modifier) -> Unit = { m -> Column(m.panel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { PanelTitle("🙋 Inviter"); InviterSide(s, deal, checks) } }
            val friend: @Composable (Modifier) -> Unit = { m -> Column(m.panel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { PanelTitle("📅 Friend"); FriendSide(s, deal, checks, mayEdit, ::act) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                inviter(Modifier.weight(2f))
                friend(Modifier.weight(3f))
            } else {
                inviter(Modifier.fillMaxWidth())
                friend(Modifier.fillMaxWidth())
            }
        } else if (role == "a") InviterSide(s, deal, checks)
        else FriendSide(s, deal, checks, mayEdit, ::act)

        if (checks != null) {
            val right = checks.count { it.verdict == LetsMeet.RIGHT }
            FieldCheckList(
                score = "${if (right == checks.size) "🎉 " else ""}$right / ${checks.size} agreed right",
                allRight = right == checks.size,
                tag = "meet",
                rows = checks.map { c ->
                    FieldCheckRow(c.field, c.verdict == LetsMeet.RIGHT, LetsMeet.FIELD_LABEL[c.field] ?: dev.jeromeswannack.chineselearning.lab.core.calls.ActivityWord(c.field), "It works" to c.asked, "Agreed" to c.agreed, LetsMeet.REASON[c.verdict])
                },
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (can(ActivityAction.Reveal)) PrimaryPill("✓ Confirm the plan — 就这么定了", Modifier.heightIn(min = 52.dp).testTag("meet-confirm")) {
                confirmed = "${s.sessionId}:${s.round}"
                act(ActivityAction.Reveal)
            }
            if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= levels.size) "Finish ▸" else "Next level ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

// ------------------------------------------------------------------ the inviter

private fun lineIcon(s: ActivitySession, deal: MeetDeal, field: String): String = when (field) {
    "plan" -> s.spec.plans.orEmpty().firstOrNull { it.id == deal.plan }?.emoji ?: "🎉"
    "place" -> LetsMeet.place(s.spec, deal.place)?.emoji ?: "📍"
    "bring" -> LetsMeet.thing(s.spec, deal.thing)?.emoji ?: "🎒"
    else -> FIELD_ICON[field] ?: "•"
}

/** The plan card: EN by default (English only — he says it in Chinese himself), 中文 = hanzi + pinyin, both after Confirm. */
@Composable
private fun InviterSide(s: ActivitySession, deal: MeetDeal, checks: List<MeetFieldCheck>?) {
    var lang by rememberCardLanguage("a")
    val reveal = s.phase == ActivityPhases.REVEAL
    val shown = cardShow(lang, reveal)
    val zh = shown != CardLanguage.EN
    val enOn = shown != CardLanguage.ZH
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(PAPER).border(1.dp, PAPER_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("meet-card"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                if (enOn) Text("Invite your friend out — in Chinese", color = PAPER_INK, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                if (zh) Text("约朋友出去玩 · yuē péngyou chūqù wán", color = PAPER_INK.copy(alpha = 0.8f), fontSize = if (enOn) 13.sp else 17.sp)
            }
            if (!reveal) CardLangToggle(lang, "meet-lang") { lang = it }
        }
        deal.card.forEach { l ->
            val v = checks?.firstOrNull { it.field == l.field }?.verdict
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                    .background(when (v) { null -> Color.Transparent; LetsMeet.RIGHT -> RIGHT.copy(alpha = 0.10f); else -> WRONG.copy(alpha = 0.10f) })
                    .padding(6.dp).testTag("meet-card-line"),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(lineIcon(s, deal, l.field), fontSize = 18.sp, modifier = Modifier.width(26.dp))
                Column {
                    if (enOn) Text(l.english, color = if (zh) Lab.colors.muted else Color(0xFF1F2937), fontSize = if (zh) 13.sp else 17.sp)
                    if (zh) Text(l.hanzi, color = Color(0xFF1F2937), fontSize = 19.sp)
                    if (zh && l.pinyin.isNotEmpty()) Text(l.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                }
            }
        }
        if (!reveal) Text("If your friend is busy, find another time on your card.", color = PAPER_INK.copy(alpha = 0.85f), fontSize = 13.sp)
    }
    if (s.phase == ActivityPhases.PLAY) {
        val f = LetsMeet.filled(deal, s.data.form)
        Text("Your friend is writing the plan down · ${f.filled} / ${f.total} — they press ✓ Confirm when it’s settled", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("meet-progress"))
    }
    Phrases("💬 Useful sentences", s.spec.inviterPhrases.orEmpty(), englishFirst = true, zh = zh, en = enOn)
}

// ------------------------------------------------------------------ the friend

@Composable
private fun FriendSide(s: ActivitySession, deal: MeetDeal, checks: List<MeetFieldCheck>?, mayEdit: Boolean, act: (ActivityAction, ActivityFeel?) -> Unit) {
    var lang by rememberCardLanguage("b")
    val shown = cardShow(lang, s.phase == ActivityPhases.REVEAL)
    val py = shown != CardLanguage.EN
    val en = shown != CardLanguage.ZH
    val form = s.data.form.orEmpty()
    val set: (String, String) -> Unit = { f, v -> act(ActivityAction.BookingSet(f, v), ActivityFeel.TICK) }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(CONSOLE).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("💬", fontSize = 20.sp)
        Column(Modifier.weight(1f)) {
            Text("朋友约你", color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Text(listOfNotNull("péngyou yuē nǐ".takeIf { py }, "your friend wants to meet up").joinToString(" · "), color = Color(0xFF99F6E4), fontSize = 12.sp)
        }
        if (s.phase != ActivityPhases.REVEAL) CardLangToggle(lang, "meet-console-lang") { lang = it }
    }
    Diary(s, deal, form, mayEdit, py, en, set)
    Phrases("💬 Phrasebook", s.spec.friendPhrases.orEmpty())
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(10.dp).testTag("meet-form"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("The plan 约定", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        deal.fields.forEach { f -> FormRow(s, f, deal, form, mayEdit, py, en, checks?.firstOrNull { it.field == f }?.verdict, set) }
    }
}

/** The diary: a row per day ("本周" / "下周" when it runs into next week), busy slots with what they are; a row picks the day. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Diary(s: ActivitySession, deal: MeetDeal, form: Map<String, String>, mayEdit: Boolean, py: Boolean, en: Boolean, set: (String, String) -> Unit) {
    val busyWords = s.spec.busy.orEmpty()
    val twoWeeks = deal.days.any { it.week == 1 }
    val day = form["day"]?.toIntOrNull() ?: -1
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(8.dp).testTag("meet-diary"),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text("My diary 我的日程", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        deal.days.forEach { d ->
            val busy = deal.busy.filter { it.day == d.offset }
            val head = if (twoWeeks && (d.offset == 0 || (d.week == 1 && deal.days.getOrNull(d.offset - 1)?.week == 0))) (if (d.week == 0) "本周 · this week" else "下周 · next week") else null
            if (head != null) Text(head, color = WEEK_INK, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            val sel = day == d.offset
            Row(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
                    .background(if (sel) Color(0xFFEEF2FF) else if (d.offset == 0) Lab.colors.faint else Color.Transparent)
                    .border(if (sel) 2.dp else 1.dp, if (sel) ACCENT else Lab.colors.cardBorder, RoundedCornerShape(10.dp))
                    .then(if (mayEdit && d.offset > 0) Modifier.bouncyClickable { set("day", if (sel) "" else "${d.offset}") } else Modifier)
                    .padding(horizontal = 8.dp, vertical = 4.dp)
                    .testTag("meet-diary-day-${d.offset}"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(Modifier.width(52.dp)) {
                    Text(if (d.offset == 0) "今天" else LetsMeet.SHORT_WEEKDAYS.getOrElse(d.weekday - 1) { "" }, color = if (d.offset == 0) Lab.colors.muted else Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Text("${d.month}/${d.day}", color = Lab.colors.muted, fontSize = 11.sp)
                }
                if (busy.isEmpty()) Text("free 空", color = FREE_INK, fontSize = 13.sp)
                else FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    busy.forEach { b ->
                        val what = busyWords.getOrNull(b.what)
                        Column(Modifier.clip(RoundedCornerShape(8.dp)).background(BUSY_BG).padding(horizontal = 6.dp, vertical = 2.dp)) {
                            Text("${b.from}–${b.to} ${what?.hanzi.orEmpty()}", color = BUSY_INK, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            val sub = listOfNotNull(what?.pinyin?.takeIf { py && it.isNotEmpty() }, what?.english?.takeIf { en && it.isNotEmpty() }).joinToString(" · ")
                            if (sub.isNotEmpty()) Text(sub, color = BUSY_INK.copy(alpha = 0.75f), fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FormRow(s: ActivitySession, f: String, deal: MeetDeal, form: Map<String, String>, mayEdit: Boolean, py: Boolean, en: Boolean, verdict: String?, set: (String, String) -> Unit) {
    val spec = s.spec
    val value = form[f].orEmpty()
    fun choose(v: String) = set(f, if (value == v) "" else v)
    val label = LetsMeet.FIELD_LABEL[f]
    val bg = when (verdict) { null -> if (value.isNotEmpty()) Lab.colors.faint else Color.Transparent; LetsMeet.RIGHT -> RIGHT.copy(alpha = 0.10f); else -> WRONG.copy(alpha = 0.10f) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(bg).padding(6.dp).testTag("meet-field-$f"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(FIELD_ICON[f] ?: "•", fontSize = 16.sp)
            Text(label?.hanzi ?: f, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            if (py) Text(label?.pinyin.orEmpty(), color = Lab.colors.muted, fontSize = 12.sp)
            if (en) Text(label?.english.orEmpty(), color = Lab.colors.muted, fontSize = 12.sp)
            Spacer(Modifier.weight(1f))
            if (value.isNotEmpty()) Text(LetsMeet.valueText(spec, deal.days, f, value), color = ACCENT, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        }
        // The diary warns while the plan sits on a busy slot (the form alone, never the card).
        if (f == "time") LetsMeet.formBusy(deal, form)?.let { b ->
            Text("⚠ 我那时候有事 — ${spec.busy.orEmpty().getOrNull(b.what)?.hanzi.orEmpty()} ${b.from}–${b.to}", color = WRONG, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("meet-busy-warning"))
        }
        when (f) {
            "day" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                deal.days.filter { it.offset > 0 }.forEach { d ->
                    FormChip(LetsMeet.SHORT_WEEKDAYS.getOrElse(d.weekday - 1) { "" }, "${d.month}/${d.day}", value == "${d.offset}", mayEdit) { choose("${d.offset}") }
                }
            }
            "time" -> {
                val hh = value.substringBefore(":", "").toIntOrNull() ?: -1
                val mm = value.substringAfter(":", "").toIntOrNull() ?: -1
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (h in LetsMeet.FIRST_HOUR..LetsMeet.LAST_HOUR) {
                        FormChip("${h}点", null, hh == h, mayEdit) { set("time", if (hh == h) "" else "%02d:%02d".format(h, if (mm >= 0) mm else 0)) }
                    }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    LetsMeet.MINUTES.forEach { m ->
                        FormChip(":%02d".format(m) + when (m) { 15 -> " 一刻"; 30 -> " 半"; else -> "" }, null, mm == m && hh >= 0, mayEdit && hh >= 0) { set("time", "%02d:%02d".format(hh, m)) }
                    }
                }
            }
            "place" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                deal.places.forEach { id ->
                    val p = LetsMeet.place(spec, id) ?: return@forEach
                    val sub = listOfNotNull(p.pinyin.takeIf { py }, p.english.takeIf { en }, p.spots.joinToString(" · ") { it.hanzi }).joinToString("\n")
                    FormChip("${p.emoji} ${p.hanzi}", sub, value == id, mayEdit) {
                        // A spot at another place goes with the old place.
                        val spot = form["spot"]
                        if (spot != null && LetsMeet.spotPlace(spec, spot)?.id != id) set("spot", "")
                        choose(id)
                    }
                }
            }
            "spot" -> {
                val p = LetsMeet.place(spec, form["place"].orEmpty())
                if (p == null) Text("Pick the place first — then where there.", color = Lab.colors.muted, fontSize = 14.sp)
                else FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    p.spots.forEach { x -> FormChip(x.hanzi, listOfNotNull(x.pinyin.takeIf { py }, x.english.takeIf { en }).joinToString(" · ").ifEmpty { null }, value == x.id, mayEdit) { choose(x.id) } }
                }
            }
            "bring" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                spec.things.orEmpty().forEach { t -> FormChip("${t.emoji} ${t.hanzi}", listOfNotNull(t.pinyin.takeIf { py }, t.english.takeIf { en }).joinToString(" · ").ifEmpty { null }, value == t.id, mayEdit) { choose(t.id) } }
            }
        }
    }
}
