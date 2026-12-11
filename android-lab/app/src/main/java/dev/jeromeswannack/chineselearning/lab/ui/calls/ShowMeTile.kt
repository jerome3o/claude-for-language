package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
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
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGames
import dev.jeromeswannack.chineselearning.lab.core.calls.Numbers
import dev.jeromeswannack.chineselearning.lab.core.calls.ShowMe
import dev.jeromeswannack.chineselearning.lab.core.calls.ShowMeLevel
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay

/*
 * 👉 Show me (指一指) — web components/calls/activities/ShowMeView.tsx; docs/VIDEO_CALLS.md "In-call activities →
 * Show me". The caller (b) has the level's card — the prompt on screen big (EN / 中文) — reads it out and marks it
 * ✓ Done it / ✗ Not quite against the clock; the doer (a) sees NOTHING but a big 👂 Listen screen (the clock, which
 * number it is, the marks so far). The end of a level shows every prompt in all three languages for both.
 * Never crashes the call: bounded lookups, actions through the controller.
 */

private val OK_GREEN = Color(0xFF16A34A)
private val NO_RED = Color(0xFFDC2626)
private val INDIGO = Color(0xFF4F46E5)

@Composable
internal fun ShowMeBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val level = ShowMe.level(spec, s.round)
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    var ending by remember { mutableStateOf<Pair<String, String>?>(null) }
    fun act(a: ActivityAction, ends: String? = null, feel: ActivityFeel? = ActivityFeel.TICK) {
        if (ends != null) ending = "${s.sessionId}:${s.round}" to ends
        feel?.let(actions.feel)
        actions.act(a)
    }

    // The clock: re-read the room's time while a level runs; time up → tell the room (again until it agrees).
    var now by remember { mutableLongStateOf(actions.now()) }
    LaunchedEffect(s.sessionId, s.round, s.phase) {
        while (s.phase == ActivityPhases.PLAY) {
            now = actions.now()
            delay(250)
        }
    }
    val left = ShowMe.secondsLeft(s, now)
    val currentS by rememberUpdatedState(s)
    LaunchedEffect(s.sessionId, s.round, s.phase, left == 0) {
        while (currentS.phase == ActivityPhases.PLAY && ShowMe.secondsLeft(currentS, actions.now()) == 0) {
            if (currentS.roles.a == me || currentS.roles.b == me) {
                ending = "${currentS.sessionId}:${currentS.round}" to "stop"
                actions.act(ActivityAction.ShowMeEnd)
            }
            delay(1500)
        }
    }
    // A ✓ feels right on both phones; the level's end, done; analytics once from the device that ended it.
    val right = s.data.marks.orEmpty().count { it }
    var seen by remember { mutableStateOf<Triple<String, Int, String>?>(null) }
    LaunchedEffect(s.sessionId, s.round, s.phase, right) {
        val key = "${s.sessionId}:${s.round}"
        val prev = seen
        seen = Triple(key, right, s.phase)
        if (prev != null && prev.first == key) {
            if (s.phase == ActivityPhases.PLAY && right > prev.second) actions.feel(ActivityFeel.CORRECT)
            if (prev.third == ActivityPhases.PLAY && s.phase == ActivityPhases.REVEAL) actions.feel(ActivityFeel.DONE)
        }
        val e = ending
        if (s.phase == ActivityPhases.REVEAL && e != null && e.first == key) {
            ending = null
            val r = s.results.firstOrNull { it.round == s.round }
            if (r != null) Analytics.track(
                "call.showme_end",
                mapOf(
                    "round" to s.round, "right" to (r.itemsRight ?: 0), "total" to (r.itemsTotal ?: 0),
                    "stars" to (CallGames.playScore(s.spec.kind, s.results, s.round)?.stars ?: 0), "ended" to e.second,
                    "role" to if (solo) "solo" else if (role == "a") "doer" else "caller",
                ),
            )
        }
    }

    if (level == null) {
        Text("No level here.", color = Lab.colors.muted)
        return
    }
    val levels = spec.levels.orEmpty()
    Column(Modifier.fillMaxWidth().testTag("showme-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "👉 Level ${s.round + 1} of ${levels.size}${if (solo || role == "b" || s.phase == ActivityPhases.REVEAL) ": ${level.title.english} · ${level.title.hanzi}" else ""}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
        )
        if (s.phase == ActivityPhases.REVEAL) ShowMeResult(s, level, ::can) { act(ActivityAction.Next) }
        else if (solo) {
            val caller: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🗣 Caller"); CallerPanel(s, level, left, ::can, ::act) } }
            val doer: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("👂 Doer"); DoerPanel(s, level, left, true, ::can, ::act) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                caller(Modifier.weight(1f))
                doer(Modifier.weight(1f))
            } else {
                caller(Modifier.fillMaxWidth())
                doer(Modifier.fillMaxWidth())
            }
        } else if (role == "a") DoerPanel(s, level, left, false, ::can, ::act)
        else CallerPanel(s, level, left, ::can, ::act)
    }
}

private fun nameOf(s: ActivitySession, r: String): String = firstName(s.names[s.roles.of(r)] ?: "Your partner")

/** ⏱ the clock, its bar, one dot per prompt (✓ / ✗ / the one on now). */
@Composable
private fun ShowMeClock(s: ActivitySession, level: ShowMeLevel, left: Int) {
    val total = s.data.secs ?: 0
    val marks = s.data.marks.orEmpty()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("⏱ ${Numbers.clock(left)}", color = if (left <= 10) NO_RED else Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("showme-clock"))
            val frac = if (total > 0) (left.toFloat() / total).coerceIn(0f, 1f) else 0f
            Box(Modifier.weight(1f).height(8.dp).clip(RoundedCornerShape(999.dp)).background(Lab.colors.faint)) {
                Box(Modifier.fillMaxWidth(frac).height(8.dp).background(INDIGO))
            }
        }
        Row(Modifier.fillMaxWidth().testTag("showme-dots"), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
            level.prompts.indices.forEach { i ->
                val m = marks.getOrNull(i)
                val edge = when { m == true -> OK_GREEN; m == false -> NO_RED; i == marks.size -> INDIGO; else -> Color(0xFFD1D5DB) }
                Box(
                    Modifier.size(26.dp).clip(CircleShape).background(when (m) { true -> Color(0xFFDCFCE7); false -> Color(0xFFFEF2F2); null -> Color.White }).border(2.dp, edge, CircleShape),
                    contentAlignment = Alignment.Center,
                ) { if (m != null) Text(if (m) "✓" else "✗", color = edge, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
            }
        }
    }
}

@Composable
private fun CallerPanel(s: ActivitySession, level: ShowMeLevel, left: Int, can: (ActivityAction) -> Boolean, act: (ActivityAction, String?, ActivityFeel?) -> Unit) {
    var lang by rememberCardLanguage("b")
    val spec = s.spec
    val seq = s.data.seq ?: 0
    val n = level.prompts.size
    Column(Modifier.fillMaxWidth().testTag("showme-caller"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        if (s.phase == ActivityPhases.READY) {
            Text(
                "Read each one out in Chinese — ${nameOf(s, "a")} only hears it and does it (or shows it on camera). Tap ✓ when it’s done, ✗ to move on. $n things, ${Numbers.clock(spec.seconds ?: 0)} on the clock.",
                color = Lab.colors.ink, fontSize = 16.sp, textAlign = TextAlign.Center,
            )
            if (can(ActivityAction.ShowMeGo)) PrimaryPill("▶ Start · ${Numbers.clock(spec.seconds ?: 0)}", Modifier.heightIn(min = 56.dp).testTag("showme-go")) { act(ActivityAction.ShowMeGo, null, ActivityFeel.TICK) }
            return@Column
        }
        ShowMeClock(s, level, left)
        val prompt = level.prompts.getOrNull(seq)
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("showme-card"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Say it: ${seq + 1} of $n", color = MK_INK, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                CardLangToggle(lang, "showme-lang") { lang = it }
            }
            if (prompt != null) Column(Modifier.testTag("showme-prompt")) {
                if (lang != CardLanguage.EN) {
                    Text(prompt.hanzi, color = Color(0xFF111827), fontSize = 28.sp, fontWeight = FontWeight.SemiBold, lineHeight = 36.sp)
                    Text(prompt.pinyin, color = Lab.colors.muted, fontSize = 16.sp)
                } else Text(prompt.english, color = Color(0xFF111827), fontSize = 22.sp, lineHeight = 30.sp)
            }
        }
        val last = seq + 1 >= n
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MarkButton("✓ Done it", OK_GREEN, Color(0xFFDCFCE7), can(ActivityAction.ShowMeMark(true)), Modifier.weight(1f).testTag("showme-ok")) { act(ActivityAction.ShowMeMark(true), if (last) "all" else null, ActivityFeel.TICK) }
            MarkButton("✗ Not quite", NO_RED, Color.White, can(ActivityAction.ShowMeMark(false)), Modifier.weight(1f).testTag("showme-no")) { act(ActivityAction.ShowMeMark(false), if (last) "all" else null, ActivityFeel.TICK) }
        }
        SecondaryPill("■ Stop the level", Modifier.testTag("showme-stop"), enabled = can(ActivityAction.ShowMeEnd)) { act(ActivityAction.ShowMeEnd, "stop", ActivityFeel.TICK) }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MK_PAPER).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp)).padding(10.dp).testTag("showme-phrases"),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text("💬 You can say", color = MK_INK, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            spec.callerPhrases.orEmpty().forEach { w ->
                if (lang == CardLanguage.EN) Text(w.english, color = Lab.colors.ink, fontSize = 14.sp) else ZhLine(w, en = true, size = 16)
            }
        }
    }
}

@Composable
private fun MarkButton(label: String, edge: Color, fill: Color, enabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 64.dp).clip(RoundedCornerShape(16.dp)).background(fill).border(2.dp, edge, RoundedCornerShape(16.dp)).bouncyClickable(enabled) { onClick() },
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (enabled) edge else Lab.colors.muted, fontSize = 18.sp, fontWeight = FontWeight.Bold) }
}

@Composable
private fun DoerPanel(s: ActivitySession, level: ShowMeLevel, left: Int, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction, String?, ActivityFeel?) -> Unit) {
    val ready = s.phase == ActivityPhases.READY
    Column(Modifier.fillMaxWidth().testTag("showme-doer"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        if (!ready) ShowMeClock(s, level, left)
        Column(
            Modifier.fillMaxWidth().heightIn(min = if (ready) 220.dp else 320.dp).clip(RoundedCornerShape(24.dp))
                .background(Brush.verticalGradient(listOf(Color(0xFFEEF2FF), Color(0xFFC7D2FE)))).padding(20.dp).testTag("showme-listen"),
            verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("👂", fontSize = 64.sp)
            Text(if (ready) "Get ready to listen" else "Listen", color = Color(0xFF1E1B4B), fontSize = if (ready) 26.sp else 40.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center)
            Text(
                if (ready) "${nameOf(s, "b")} will say things to find or do — in Chinese. Do each one ${if (solo) "" else "in the room or on camera "}as soon as you understand it."
                else "Number ${Math.min((s.data.seq ?: 0) + 1, level.prompts.size)} of ${level.prompts.size} — then do it",
                color = Color(0xFF3730A3), fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.testTag("showme-doer-step"),
            )
        }
        if (!ready && !solo) SecondaryPill("■ Stop", Modifier.testTag("showme-doer-stop"), enabled = can(ActivityAction.ShowMeEnd)) { act(ActivityAction.ShowMeEnd, "stop", ActivityFeel.TICK) }
    }
}

@Composable
private fun ShowMeResult(s: ActivitySession, level: ShowMeLevel, can: (ActivityAction) -> Boolean, next: () -> Unit) {
    val r = s.results.firstOrNull { it.round == s.round }
    val marks = s.data.marks.orEmpty()
    val last = s.round + 1 >= s.spec.levels.orEmpty().size
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFFF0FDF4)).border(1.dp, Color(0xFFBBF7D0), RoundedCornerShape(14.dp)).padding(12.dp).testTag("showme-result"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("${r?.itemsRight ?: 0} / ${r?.itemsTotal ?: level.prompts.size} done", color = Color(0xFF14532D), fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("showme-result-head"))
        Text("Every one in Chinese", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        level.prompts.forEachIndexed { i, w ->
            val m = marks.getOrNull(i)
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White).border(1.dp, if (m == true) Color(0xFF86EFAC) else Color(0xFFE5E7EB), RoundedCornerShape(10.dp)).padding(8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(if (m == true) "✓" else if (m == false) "✗" else "·", color = if (m == true) OK_GREEN else if (m == false) NO_RED else Lab.colors.muted, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                ZhLine(w, en = true, size = 17)
            }
        }
        if (can(ActivityAction.Next)) PrimaryPill(if (last) "Finish ▸" else "Next level ▸", Modifier.heightIn(min = 52.dp).align(Alignment.CenterHorizontally).testTag("activity-next")) { next() }
    }
}
