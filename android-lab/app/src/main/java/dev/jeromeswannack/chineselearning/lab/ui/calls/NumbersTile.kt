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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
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
import dev.jeromeswannack.chineselearning.lab.core.calls.NumbersDone
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay

/*
 * 🔢 Numbers (听数字) — web components/calls/activities/NumbersView.tsx; docs/VIDEO_CALLS.md "In-call
 * activities → Numbers". The reader (b, the tutor) sees the number big with how to say it and reads it
 * aloud, sees what he typed and may Skip; the typer (a, the student) gets only a number keyboard. A round
 * races the room's clock (`data.ends_at`, read through ActivityActions.now — the room's time here).
 * Time up → a summary for both; Play again deals fresh numbers. Solo: both sides at once.
 *
 * The numbers are dealt from the session (Numbers.itemAt) — the same as the web and the room. Never
 * crashes the call: every lookup is bounded and every action goes through the controller.
 */

private val RIGHT = Palette.Good
private val WRONG = Palette.Again
private val ACCENT = Color(0xFF4F46E5)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun NumbersBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val level = Numbers.levelOf(s.data.level)
    val nums = s.data.nums.orEmpty()
    val right = nums.count { it.ok }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }

    // The countdown: re-read the room's clock while a round runs.
    var now by remember { mutableLongStateOf(actions.now()) }
    LaunchedEffect(s.sessionId, s.round, s.phase) {
        while (s.phase == ActivityPhases.PLAY) {
            now = actions.now()
            delay(250)
        }
    }
    val left = Numbers.secondsLeft(s, now)
    // Time up: tell the room (it checks its own clock), again every 1.5 s until it agrees.
    val currentS by rememberUpdatedState(s)
    LaunchedEffect(s.sessionId, s.round, s.phase, left == 0) {
        while (currentS.phase == ActivityPhases.PLAY && Numbers.secondsLeft(currentS, actions.now()) == 0) {
            if (currentS.roles.a == me || currentS.roles.b == me) actions.act(ActivityAction.NumbersEnd)
            delay(1500)
        }
    }
    // Right → a "correct" feel on both sides; time up → done (+ the analytics, once, from the typer's device).
    var seen by remember { mutableStateOf<Triple<String, Int, String>?>(null) }
    LaunchedEffect(s.sessionId, s.round, s.phase, right) {
        val key = "${s.sessionId}:${s.round}"
        val prev = seen
        seen = Triple(key, right, s.phase)
        if (prev == null || prev.first != key) return@LaunchedEffect
        if (s.phase == ActivityPhases.PLAY && right > prev.second) actions.feel(ActivityFeel.CORRECT)
        if (prev.third == ActivityPhases.PLAY && s.phase == ActivityPhases.REVEAL) {
            actions.feel(ActivityFeel.DONE)
            if (s.roles.a == me) actions.numbersRound(level, nums.size, right, solo)
        }
    }

    Column(Modifier.fillMaxWidth().testTag("numbers-view"), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        when (s.phase) {
            ActivityPhases.READY -> NumbersReady(s, me, role, solo, level, ::can, ::act)
            ActivityPhases.REVEAL -> NumbersSummaryBody(s, level, nums, ::can, ::act)
            else -> {
                ClockRow(left, (s.data.secs ?: s.spec.seconds ?: Numbers.SECONDS), right)
                if (solo && wide) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(Modifier.weight(1f)) { ReaderSide(s, true, ::can, ::act) }
                        Box(Modifier.weight(1f)) { TyperSide(s, true, ::can, ::act, actions) }
                    }
                } else {
                    if (solo || role == "b") ReaderSide(s, solo, ::can, ::act)
                    if (solo || role == "a") TyperSide(s, solo, ::can, ::act, actions)
                }
            }
        }
    }
}

private fun nameOf(s: ActivitySession, r: String): String = firstName(s.names[s.roles.of(r)] ?: if (r == "a") "The typer" else "The reader")

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NumbersReady(
    s: ActivitySession, me: String, role: String, solo: Boolean, level: String,
    can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit,
) {
    var secs by remember(s.sessionId, s.round) { mutableIntStateOf(s.data.secs ?: s.spec.seconds ?: Numbers.SECONDS) }
    Text(
        when {
            solo -> "One reads each number out in Chinese, the other types it — as many as you can before the time is up."
            role == "b" -> "You read each number out in Chinese; ${nameOf(s, "a")} types it. As many as you can before the time is up."
            else -> "${nameOf(s, "b")} reads numbers out in Chinese — you type each one. As many as you can before the time is up."
        },
        color = Lab.colors.ink, fontSize = 16.sp, textAlign = TextAlign.Center,
    )
    val mayPick = CallActivities.mayAct(s, me, "numbers_level")
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Numbers.LEVELS.forEach { l ->
            val on = l == level
            val info = Numbers.LEVEL_INFO.getValue(l)
            Column(
                Modifier.widthIn(min = 150.dp).heightIn(min = 56.dp).clip(RoundedCornerShape(14.dp))
                    .background(if (on) ACCENT.copy(alpha = 0.10f) else Lab.colors.card)
                    .border(2.dp, if (on) ACCENT else Lab.colors.faint, RoundedCornerShape(14.dp))
                    .bouncyClickable(enabled = mayPick && !on) { act(ActivityAction.NumbersLevel(l), ActivityFeel.TICK) }
                    .padding(horizontal = 10.dp, vertical = 6.dp)
                    .testTag("numbers-level-$l"),
            ) {
                Text(info.label, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Text(info.hint, color = Lab.colors.muted, fontSize = 12.sp)
            }
        }
    }
    if (can(ActivityAction.NumbersGo())) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Numbers.TIMER_CHOICES.forEach { t ->
                val on = t == secs
                Text(
                    "⏱ ${t / 60} min",
                    color = if (on) Color.White else ACCENT, fontSize = 15.sp,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (on) ACCENT else ACCENT.copy(alpha = 0.08f))
                        .bouncyClickable { secs = t }.heightIn(min = 40.dp).padding(horizontal = 14.dp, vertical = 10.dp).testTag("numbers-timer-$t"),
                )
            }
        }
        PrimaryPill("Start ▸", Modifier.testTag("numbers-start")) { act(ActivityAction.NumbersGo(secs.toDouble()), ActivityFeel.TICK) }
    } else {
        Text("Waiting for the game to start…", color = Lab.colors.muted, fontSize = 14.sp)
    }
}

@Composable
private fun ClockRow(left: Int, total: Int, right: Int) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("⏱ ${Numbers.clock(left)}", color = if (left <= 10) WRONG else Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("numbers-clock"))
        val frac = if (total > 0) (left.toFloat() / total).coerceIn(0f, 1f) else 0f
        Box(Modifier.weight(1f).height(8.dp).clip(RoundedCornerShape(999.dp)).background(Lab.colors.faint)) {
            Box(Modifier.fillMaxWidth(frac).height(8.dp).background(ACCENT))
        }
        Text("✓ $right", color = RIGHT, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(RIGHT.copy(alpha = 0.14f)).padding(horizontal = 10.dp, vertical = 2.dp).testTag("numbers-right"))
    }
}

@Composable
private fun Card(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp)).padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
    ) { content() }
}

/** The reader: the number big, how to say it, what he typed, Skip. */
@Composable
private fun ReaderSide(s: ActivitySession, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit) {
    val seq = s.data.seq ?: 0
    val item = remember(s.sessionId, s.round, s.data.deal, s.data.level, seq) { Numbers.itemAt(s, seq) }
    val last = s.data.attempts.orEmpty().lastOrNull()
    val prev = s.data.nums.orEmpty().lastOrNull()
    Card {
        if (solo) Text("🗣 Reader", color = Lab.colors.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.fillMaxWidth())
        Text("Read it out in Chinese:", color = Lab.colors.muted, fontSize = 13.sp)
        Text(item.shown, color = Lab.colors.ink, fontSize = 48.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("numbers-shown"))
        Text(item.hanzi, color = Lab.colors.ink, fontSize = 24.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("numbers-hanzi"))
        Text(item.pinyin, color = Lab.colors.muted, fontSize = 16.sp, textAlign = TextAlign.Center)
        when {
            last != null -> Text("${nameOf(s, "a")} typed $last ✗", color = WRONG, fontSize = 16.sp, modifier = Modifier.testTag("numbers-typed"))
            prev != null -> {
                val p = Numbers.itemAt(s, prev.i)
                Text(if (prev.ok) "✓ ${p.shown} — got it" else "Skipped ${p.shown}", color = if (prev.ok) RIGHT else Lab.colors.muted, fontSize = 15.sp)
            }
        }
        if (can(ActivityAction.NumbersSkip)) {
            PrimaryPill("Skip ▸", Modifier.testTag("numbers-skip"), color = Lab.colors.muted) { act(ActivityAction.NumbersSkip, ActivityFeel.TICK) }
        }
    }
}

/** The typer: one big number-keyboard field; ✓ / Done sends it. Never the number. */
@Composable
private fun TyperSide(s: ActivitySession, solo: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit, actions: ActivityActions) {
    var text by remember(s.sessionId, s.round) { mutableStateOf("") }
    val seq = s.data.seq ?: 0
    val tries = s.data.attempts.orEmpty().size
    var flash by remember { mutableStateOf<String?>(null) }
    // Right → clear and say so; wrong → a "wrong" feel, keep what he typed to fix it.
    var last by remember(s.sessionId, s.round) { mutableStateOf(seq to tries) }
    LaunchedEffect(seq, tries) {
        val (pSeq, pTries) = last
        last = seq to tries
        if (seq > pSeq) {
            text = ""
            flash = if (s.data.nums.orEmpty().lastOrNull()?.ok == true) "✓ +1" else "Skipped"
        } else if (tries > pTries) {
            actions.feel(ActivityFeel.WRONG)
            flash = null
        }
    }
    LaunchedEffect(flash) {
        if (flash != null) { delay(1200); flash = null }
    }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (!solo) runCatching { focus.requestFocus() } }
    val value = Numbers.trim(text)
    val ok = value.isNotEmpty() && can(ActivityAction.NumbersAnswer(value))
    fun submit() {
        if (ok) act(ActivityAction.NumbersAnswer(value), null)
    }
    Card {
        if (solo) Text("⌨️ Typer", color = Lab.colors.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.fillMaxWidth())
        Text("Type the number you hear:", color = Lab.colors.muted, fontSize = 13.sp)
        Row(Modifier.widthIn(max = 420.dp).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it.take(Numbers.MAX_TYPED) },
                singleLine = true,
                textStyle = TextStyle(fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Lab.colors.ink, textAlign = TextAlign.Center),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { submit() }, onDone = { submit() }),
                isError = tries > 0,
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = ACCENT),
                modifier = Modifier.weight(1f).heightIn(min = 64.dp).focusRequester(focus).testTag("numbers-input"),
            )
            Text(
                "✓",
                color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                modifier = Modifier.clip(RoundedCornerShape(14.dp)).background(if (ok) ACCENT else ACCENT.copy(alpha = 0.35f))
                    .bouncyClickable(enabled = ok) { submit() }.widthIn(min = 64.dp).heightIn(min = 64.dp).padding(vertical = 14.dp).testTag("numbers-submit"),
            )
        }
        Text(
            flash ?: if (tries > 0) "✗ Not quite — try again" else " ",
            color = if (flash != null) RIGHT else WRONG, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("numbers-feedback"),
        )
    }
}

/** Time up: right / tried, every number with what he typed, the missed ones with their Chinese. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NumbersSummaryBody(s: ActivitySession, level: String, nums: List<NumbersDone>, can: (ActivityAction) -> Boolean, act: (ActivityAction, ActivityFeel?) -> Unit) {
    val key = Numbers.key(s)
    val right = nums.count { it.ok }
    val last = s.round + 1 >= (s.spec.maxRounds ?: 1)
    Text("⏰ Time!", color = Lab.colors.ink, fontSize = 26.sp, fontWeight = FontWeight.Bold)
    Text("$right / ${nums.size} right", color = RIGHT, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("numbers-result"))
    Text("${Numbers.LEVEL_INFO.getValue(level).label} · round ${s.round + 1}", color = Lab.colors.muted, fontSize = 13.sp)
    if (nums.isEmpty()) Text("No numbers this round.", color = Lab.colors.muted, fontSize = 14.sp)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        nums.forEach { n ->
            val it = Numbers.item(level, key, n.i)
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(if (n.ok) Lab.colors.card else WRONG.copy(alpha = 0.08f))
                    .border(1.dp, if (n.ok) Lab.colors.faint else WRONG.copy(alpha = 0.35f), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(it.shown, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Column(Modifier.weight(1f)) {
                    Text(it.hanzi, color = Lab.colors.ink, fontSize = 16.sp)
                    if (!n.ok) Text(it.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                }
                Text(
                    if (n.ok) "✓" else if (n.typed.isNotEmpty()) "typed ${n.typed} ✗" else "skipped ✗",
                    color = if (n.ok) RIGHT else WRONG, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        if (can(ActivityAction.Next)) PrimaryPill(if (last) "Finish ▸" else "Play again ▸", Modifier.testTag("numbers-again")) { act(ActivityAction.Next, ActivityFeel.TICK) }
        if (!last && can(ActivityAction.Finish)) PrimaryPill("Done", Modifier.testTag("numbers-finish"), color = Lab.colors.muted) { act(ActivityAction.Finish, ActivityFeel.TICK) }
    }
    // Another level for the next round, right here (web NumbersSummary): Next, then the level.
    if (!last && can(ActivityAction.Next)) {
        Text("Next round at another level:", color = Lab.colors.muted, fontSize = 13.sp)
        FlowRow(Modifier.fillMaxWidth().testTag("numbers-next-levels"), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Numbers.LEVELS.filter { it != level }.forEach { l ->
                Text(
                    Numbers.LEVEL_INFO.getValue(l).label, color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp)).background(Lab.colors.card)
                        .border(1.dp, Lab.colors.faint, RoundedCornerShape(22.dp))
                        .bouncyClickable { act(ActivityAction.Next, ActivityFeel.TICK); act(ActivityAction.NumbersLevel(l), null) }
                        .padding(horizontal = 14.dp, vertical = 12.dp).testTag("numbers-next-level-$l"),
                )
            }
        }
    }
}
