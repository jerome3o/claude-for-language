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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.Twenty
import dev.jeromeswannack.chineselearning.lab.core.calls.TwentySecret
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay

/*
 * ❓ Twenty questions (猜猜我是谁) — web components/calls/activities/TwentyView.tsx; docs/VIDEO_CALLS.md "In-call
 * activities → Twenty questions". The answerer (b) sees the secret (EN / 中文) with a few facts and three big buttons
 * 是 / 不是 / 不一定 (↶ undo, ✓ they guessed it); the guesser (a) asks aloud in Chinese and sees what kind of thing it is,
 * the counter (of 20), every answer so far, a guess box (a wrong guess costs a question) and a question helper. At
 * the end both see the secret and how many questions it took. Never crashes the call: bounded lookups.
 */

private val YES = Color(0xFF16A34A)
private val NO = Color(0xFFDC2626)
private val MAYBE = Color(0xFFD97706)
private fun replyColor(r: String) = when (r) { "yes" -> YES; "no" -> NO; else -> MAYBE }
private fun replyFill(r: String) = when (r) { "yes" -> Color(0xFFDCFCE7); "no" -> Color(0xFFFEE2E2); else -> Color(0xFFFEF3C7) }

@Composable
internal fun TwentyBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val secret = Twenty.secretOf(s)
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    var ending by remember { mutableStateOf<Pair<String, String>?>(null) }
    fun act(a: ActivityAction, how: String? = null, feel: ActivityFeel? = ActivityFeel.TICK) {
        if (how != null) ending = "${s.sessionId}:${s.round}" to how
        feel?.let(actions.feel)
        actions.act(a)
    }
    // A new answer ticks on the guesser's phone; the end: a "correct" / "done" feel, analytics once from its device.
    val replies = s.data.replies.orEmpty().size
    var seen by remember { mutableStateOf<Pair<String, Int>?>(null) }
    LaunchedEffect(s.sessionId, s.round, replies, s.phase) {
        val key = "${s.sessionId}:${s.round}"
        val prev = seen
        seen = key to replies
        if (prev != null && prev.first == key && replies > prev.second && (solo || role == "a")) actions.feel(ActivityFeel.TICK)
        val e = ending
        if (s.phase == ActivityPhases.REVEAL && e != null && e.first == key) {
            ending = null
            val r = s.results.firstOrNull { it.round == s.round } ?: return@LaunchedEffect
            val won = r.correct == true
            val questions = Twenty.questionsOf(r)
            actions.feel(if (won) ActivityFeel.CORRECT else ActivityFeel.DONE)
            Analytics.track(
                "call.twenty_end",
                mapOf(
                    "round" to s.round, "won" to won, "questions" to questions, "stars" to Twenty.stars(questions, won),
                    "how" to if (!won && e.second == "typed") "out" else e.second,
                    "role" to if (solo) "solo" else if (role == "a") "guesser" else "answerer",
                ),
            )
        }
    }

    Column(Modifier.fillMaxWidth().testTag("twenty-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("❓ Secret ${s.round + 1} of ${spec.secrets.orEmpty().size}", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        if (s.phase == ActivityPhases.REVEAL) {
            TwentyResult(s, ::can) { act(ActivityAction.Next) }
            return@Column
        }
        if (secret == null) {
            Text("No secret here.", color = Lab.colors.muted)
            return@Column
        }
        TwentyCounter(s)
        if (solo) {
            val answerer: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🤫 Answerer"); AnswererPanel(s, secret, ::can, ::act) } }
            val guesser: @Composable (Modifier) -> Unit = { m -> Column(m.mkPanel(), verticalArrangement = Arrangement.spacedBy(8.dp)) { MkPanelTitle("🤔 Guesser"); GuesserPanel(s, secret, ::can, ::act) } }
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                answerer(Modifier.weight(1f))
                guesser(Modifier.weight(1f))
            } else {
                answerer(Modifier.fillMaxWidth())
                guesser(Modifier.fillMaxWidth())
            }
        } else if (role == "a") GuesserPanel(s, secret, ::can, ::act)
        else AnswererPanel(s, secret, ::can, ::act)
    }
}

private fun nameOf(s: ActivitySession, r: String): String = firstName(s.names[s.roles.of(r)] ?: "Your partner")

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TwentyCounter(s: ActivitySession) {
    val used = Twenty.used(s.data)
    val max = s.spec.maxQuestions ?: 20
    val replies = s.data.replies.orEmpty()
    val guesses = s.data.guesses.orEmpty()
    Column(Modifier.fillMaxWidth().testTag("twenty-counter"), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("$used", color = if (used >= max) NO else if (used >= max - 5) MAYBE else Lab.colors.ink, fontSize = 36.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("twenty-used"))
            Text("/ $max questions", color = Lab.colors.muted, fontSize = 16.sp)
            replies.lastOrNull()?.let { r ->
                Text(
                    Twenty.REPLY_TEXT[r]?.zh.orEmpty(), color = replyColor(r), fontSize = 22.sp, fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(replyFill(r)).padding(horizontal = 12.dp, vertical = 2.dp).testTag("twenty-last"),
                )
            }
        }
        if (replies.isNotEmpty() || guesses.isNotEmpty()) FlowRow(
            Modifier.fillMaxWidth().testTag("twenty-log"),
            horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            replies.forEachIndexed { i, r ->
                Text("${i + 1} ${Twenty.REPLY_TEXT[r]?.zh.orEmpty()}", color = replyColor(r), fontSize = 13.sp, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(replyFill(r)).padding(horizontal = 8.dp, vertical = 2.dp))
            }
            guesses.forEach { g ->
                Text("$g ✗", color = Lab.colors.ink, fontSize = 13.sp, textDecoration = TextDecoration.LineThrough, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color(0xFFF3F4F6)).padding(horizontal = 8.dp, vertical = 2.dp))
            }
        }
    }
}

@Composable
private fun GuesserPanel(s: ActivitySession, secret: TwentySecret, can: (ActivityAction) -> Boolean, act: (ActivityAction, String?, ActivityFeel?) -> Unit) {
    var lang by rememberCardLanguage("a")
    var text by remember(s.sessionId, s.round) { mutableStateOf("") }
    var helper by remember { mutableStateOf(false) }
    val guesses = s.data.guesses.orEmpty().size
    var wrongAt by remember(s.sessionId, s.round) { mutableIntStateOf(guesses) }
    var wrong by remember { mutableStateOf(false) }
    LaunchedEffect(guesses) {
        if (guesses > wrongAt) {
            wrong = true
            wrongAt = guesses
            delay(1500)
            wrong = false
        }
    }
    val g = Twenty.GROUP_TEXT[secret.group]
    val guess = ActivityAction.TwentyGuess(text)
    fun submit() {
        if (!can(guess)) return
        act(guess, "typed", ActivityFeel.TICK)
        text = ""
    }
    Column(Modifier.fillMaxWidth().testTag("twenty-guesser"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("twenty-group"),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    if (lang == CardLanguage.EN) Text("${g?.emoji.orEmpty()} ${g?.en.orEmpty()}", color = MK_INK, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    else {
                        Text("${g?.emoji.orEmpty()} ${g?.zh.orEmpty()}", color = MK_INK, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        Text(g?.pinyin.orEmpty(), color = Lab.colors.muted, fontSize = 13.sp)
                    }
                }
                CardLangToggle(lang, "twenty-lang") { lang = it }
            }
            Text("Ask yes / no questions out loud in Chinese — ${nameOf(s, "b")} taps 是 / 不是 / 不一定.", color = MK_INK, fontSize = 13.sp)
        }
        Text("Your guess (in characters)", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it.take(Twenty.MAX_GUESS) },
                singleLine = true,
                placeholder = { Text("熊猫？", color = Lab.colors.muted) },
                textStyle = TextStyle(fontSize = 20.sp, color = Lab.colors.ink),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { submit() }, onDone = { submit() }),
                isError = wrong,
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Color(0xFF4F46E5)),
                modifier = Modifier.weight(1f).heightIn(min = 56.dp).testTag("twenty-guess-input"),
            )
            PrimaryPill("Guess", Modifier.heightIn(min = 56.dp).testTag("twenty-guess"), enabled = can(guess)) { submit() }
        }
        if (wrong) Text("✗ Not it — that cost a question", color = NO, fontSize = 14.sp, modifier = Modifier.testTag("twenty-guess-wrong"))
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MK_PAPER).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(12.dp)).testTag("twenty-helper"),
        ) {
            Text(
                "${if (helper) "▾" else "▸"} 💡 Question helper", color = MK_INK, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).bouncyClickable { helper = !helper }.padding(horizontal = 12.dp, vertical = 12.dp),
            )
            if (helper) Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                s.spec.patterns.orEmpty().forEach { ZhLine(it, en = true, size = 17) }
            }
        }
        SecondaryPill("🏳 Give up", Modifier.align(Alignment.CenterHorizontally).testTag("twenty-give-up"), enabled = can(ActivityAction.TwentyGiveUp)) { act(ActivityAction.TwentyGiveUp, "gave_up", ActivityFeel.TICK) }
    }
}

@Composable
private fun AnswererPanel(s: ActivitySession, secret: TwentySecret, can: (ActivityAction) -> Boolean, act: (ActivityAction, String?, ActivityFeel?) -> Unit) {
    var lang by rememberCardLanguage("b")
    val en = lang == CardLanguage.EN
    Column(Modifier.fillMaxWidth().testTag("twenty-answerer"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MK_PAPER).border(1.dp, MK_EDGE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("twenty-secret"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🤫 Your secret", color = MK_INK, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                CardLangToggle(lang, "twenty-secret-lang") { lang = it }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(secret.emoji, fontSize = 44.sp)
                if (en) Text(secret.english, color = Color(0xFF111827), fontSize = 24.sp, fontWeight = FontWeight.Bold)
                else Column {
                    Text(secret.hanzi, color = Color(0xFF111827), fontSize = 30.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("twenty-secret-hanzi"))
                    Text(secret.pinyin, color = Lab.colors.muted, fontSize = 15.sp)
                }
            }
            secret.facts.forEach { f ->
                if (en) Text("• ${f.english}", color = Lab.colors.ink, fontSize = 15.sp)
                else Column {
                    Text("• ${f.hanzi}", color = Lab.colors.ink, fontSize = 16.sp)
                    Text("   ${f.pinyin}", color = Lab.colors.muted, fontSize = 12.sp)
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Twenty.REPLIES.forEach { r ->
                val a = ActivityAction.TwentyReply(r)
                val ok = can(a)
                val t = Twenty.REPLY_TEXT.getValue(r)
                Column(
                    Modifier.weight(1f).heightIn(min = 80.dp).clip(RoundedCornerShape(16.dp)).background(replyFill(r)).border(2.dp, replyColor(r), RoundedCornerShape(16.dp))
                        .bouncyClickable(ok) { act(a, null, ActivityFeel.TICK) }.padding(6.dp).testTag("twenty-reply-$r"),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                ) {
                    Text(t.zh, color = if (ok) replyColor(r) else Lab.colors.muted, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold)
                    Text("${t.pinyin} · ${t.en}", color = Lab.colors.ink, fontSize = 11.sp, textAlign = TextAlign.Center, lineHeight = 13.sp)
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
            SecondaryPill("↶ Undo", Modifier.testTag("twenty-undo"), enabled = can(ActivityAction.TwentyUndo)) { act(ActivityAction.TwentyUndo, null, ActivityFeel.TICK) }
            PrimaryPill("✓ They guessed it!", Modifier.heightIn(min = 52.dp).testTag("twenty-got"), enabled = can(ActivityAction.TwentyGot)) { act(ActivityAction.TwentyGot, "spoken", ActivityFeel.TICK) }
        }
        val guesses = s.data.guesses.orEmpty()
        if (guesses.isNotEmpty()) Text("They typed: ${guesses.joinToString("、")} — not it", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("twenty-their-guesses"))
    }
}

@Composable
private fun TwentyResult(s: ActivitySession, can: (ActivityAction) -> Boolean, next: () -> Unit) {
    val r = s.results.firstOrNull { it.round == s.round }
    val secret = r?.let { Twenty.secretOfResult(s.spec, it) }
    val won = r?.correct == true
    val n = Twenty.questionsOf(r)
    val last = s.round + 1 >= s.spec.secrets.orEmpty().size
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (won) Color(0xFFF0FDF4) else Color(0xFFFFFBEB))
            .border(1.dp, if (won) Color(0xFFBBF7D0) else Color(0xFFFDE68A), RoundedCornerShape(14.dp)).padding(12.dp).testTag("twenty-result"),
        verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(if (won) "🎉 Guessed in $n question${if (n == 1) "" else "s"}" else "😅 Not guessed this time", color = if (won) Color(0xFF14532D) else MK_INK, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("twenty-result-head"))
        if (secret != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.testTag("twenty-result-secret")) {
            Text(secret.emoji, fontSize = 44.sp)
            ZhLine(secret.word, en = true, size = 28)
        }
        r?.detail.orEmpty().drop(1).forEach { l ->
            Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White).border(1.dp, Color(0xFFE5E7EB), RoundedCornerShape(10.dp)).padding(8.dp)) {
                Text(l, color = Lab.colors.ink, fontSize = 14.sp)
            }
        }
        if (can(ActivityAction.Next)) PrimaryPill(if (last) "Finish ▸" else "Next secret ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { next() }
    }
}
