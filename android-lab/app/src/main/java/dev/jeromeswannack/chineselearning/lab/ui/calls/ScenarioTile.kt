package dev.jeromeswannack.chineselearning.lab.ui.calls

import android.content.Context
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
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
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
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.ScenarioField
import dev.jeromeswannack.chineselearning.lab.core.calls.ScenarioFieldCheck
import dev.jeromeswannack.chineselearning.lab.core.calls.ScenarioLine
import dev.jeromeswannack.chineselearning.lab.core.calls.ScenarioRound
import dev.jeromeswannack.chineselearning.lab.core.calls.Scenarios
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/*
 * 🎬 Scenario games — web components/calls/activities/ScenarioView.tsx; docs/VIDEO_CALLS.md "Scenario games".
 * The student (a) has his secret card and his notes, the tutor (b) her console and her form. Each side has an
 * EN / 中文 switch (remembered on this device per side): the student starts in EN — English ONLY, no hanzi, no
 * pinyin — the tutor in 中文 (hanzi with pinyin). ✓ Check (either) marks every field on both screens with stars;
 * then both cards and every field show in Chinese + pinyin + English (the answer key).
 *
 * Dealt from the session (Scenarios.dealOf) — the same as the web and the room. Never crashes the call: every
 * lookup is bounded and every action goes through the controller.
 */

private val S_RIGHT = Palette.Good
private val S_WRONG = Palette.Again
private val S_ACCENT = Color(0xFF4F46E5)
private val S_PAPER = Color(0xFFFFFBEB)
private val S_PAPER_EDGE = Color(0xFFFCD34D)
private val S_PAPER_INK = Color(0xFF78350F)
private val S_CONSOLE = Color(0xFF1E293B)
private val S_STAR = Color(0xFFF59E0B)

/** How long typing waits before it goes to the room (one action per pause, not per key). */
private const val S_TYPE_DEBOUNCE_MS = 300L

/** EN | 中文 | both (the answer key after the check). */
internal enum class GameLang { EN, ZH, BOTH }

/** The EN / 中文 switch per side, remembered on this device (web useScenarioLang: student EN, tutor 中文 by default). */
internal object ScenarioLangStore {
    private const val PREFS = "call_games"
    private val mem = mutableStateMapOf<String, GameLang>()

    fun default(role: String) = if (role == "a") GameLang.EN else GameLang.ZH

    fun get(ctx: Context?, role: String): GameLang = mem[role] ?: run {
        val saved = runCatching { ctx?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getString("lang_$role", null) }.getOrNull()
        when (saved) { "en" -> GameLang.EN; "zh" -> GameLang.ZH; else -> default(role) }
    }

    fun set(ctx: Context?, role: String, l: GameLang) {
        mem[role] = l
        runCatching { ctx?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putString("lang_$role", if (l == GameLang.EN) "en" else "zh")?.apply() }
    }
}

/** ★★☆ */
@Composable
internal fun StarsText(n: Int, size: Int = 18, modifier: Modifier = Modifier) {
    val k = n.coerceIn(0, 3)
    Row(modifier) {
        Text("★".repeat(k), color = S_STAR, fontSize = size.sp)
        Text("☆".repeat(3 - k), color = Color(0xFFD1D5DB), fontSize = size.sp)
    }
}

@Composable
internal fun ScenarioBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, wide: Boolean) {
    val spec = s.spec
    val solo = s.roles.a == s.roles.b && s.roles.a == me
    val reveal = s.phase == ActivityPhases.REVEAL
    val deal = remember(s.sessionId, s.round, s.data.deal, s.phase, s.results, spec.id) { Scenarios.dealOf(s) }
    if (deal == null) {
        Text("This game has no rounds.", color = Lab.colors.muted, fontSize = 15.sp)
        return
    }
    val round = deal.round
    val checks = if (reveal) Scenarios.checks(round, s.data.form) else null
    val ctx = LocalContext.current
    fun act(a: ActivityAction) {
        actions.feel(ActivityFeel.TICK)
        actions.act(a)
    }
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    fun mayEdit(by: String) = s.phase == ActivityPhases.PLAY && CallActivities.mayAct(s, me, "scenario_set") && s.roles.of(by) == me
    val titleLang = if (solo || reveal) GameLang.BOTH else ScenarioLangStore.get(ctx, role)
    val rounds = spec.scenarioRounds.orEmpty()

    Column(Modifier.fillMaxWidth().testTag("scenario-view"), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            "${spec.emoji.orEmpty()} Round ${s.round + 1} of ${rounds.size} · ${line(round.title, titleLang)}",
            color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
            modifier = Modifier.testTag("scenario-round-title"),
        )
        val side: @Composable (String, Modifier) -> Unit = { r, m -> Column(m, verticalArrangement = Arrangement.spacedBy(8.dp)) { Side(s, round, r, checks, mayEdit(r), ::act) } }
        if (solo) {
            if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                side("a", Modifier.weight(1f))
                side("b", Modifier.weight(1f))
            } else {
                side("a", Modifier.fillMaxWidth())
                side("b", Modifier.fillMaxWidth())
            }
        } else side(role, Modifier.fillMaxWidth())

        if (checks != null) CheckList(s, round, checks)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (can(ActivityAction.Reveal)) PrimaryPill("✓ Check", Modifier.heightIn(min = 52.dp).testTag("scenario-check-btn")) { act(ActivityAction.Reveal) }
            if (reveal && can(ActivityAction.Next)) PrimaryPill(if (s.round + 1 >= rounds.size) "Finish ▸" else "Next round ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

/** One line of a word in a language: EN = English only; 中文 = hanzi (pinyin); both = all three. */
private fun line(w: ActivityWord, lang: GameLang): String = when (lang) {
    GameLang.EN -> w.english
    GameLang.ZH -> "${w.hanzi} ${w.pinyin}".trim()
    GameLang.BOTH -> listOf(w.hanzi, w.pinyin, w.english).filter { it.isNotEmpty() }.joinToString(" · ")
}

@Composable
private fun WordText(w: ActivityWord, lang: GameLang, size: Int = 17, color: Color = Lab.colors.ink, bold: Boolean = false) {
    Column {
        if (lang == GameLang.EN) Text(w.english, color = color, fontSize = size.sp, fontWeight = if (bold) FontWeight.Bold else null)
        else {
            Text(w.hanzi, color = color, fontSize = (size + 1).sp, fontWeight = if (bold) FontWeight.Bold else null)
            if (w.pinyin.isNotEmpty()) Text(w.pinyin, color = Lab.colors.muted, fontSize = (size - 4).sp)
            if (lang == GameLang.BOTH && w.english.isNotEmpty()) Text(w.english, color = Lab.colors.muted, fontSize = (size - 4).sp)
        }
    }
}

@Composable
private fun LangSwitch(lang: GameLang, dark: Boolean, set: (GameLang) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        listOf(GameLang.EN to "EN", GameLang.ZH to "中文").forEach { (l, label) ->
            val on = lang == l
            Box(
                Modifier.heightIn(min = 44.dp).widthIn(min = 52.dp).clip(RoundedCornerShape(22.dp))
                    .background(if (on) S_ACCENT else if (dark) Color(0xFF334155) else Color.White)
                    .border(1.dp, if (on) S_ACCENT else if (dark) Color(0xFF475569) else Color(0xFFC7D2FE), RoundedCornerShape(22.dp))
                    .bouncyClickable { set(l) }.padding(horizontal = 10.dp).testTag("scenario-lang-${if (l == GameLang.EN) "en" else "zh"}"),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) Color.White else if (dark) Color(0xFFE2E8F0) else S_ACCENT, fontSize = 14.sp, fontWeight = FontWeight.Bold) }
        }
    }
}

// ------------------------------------------------------------------ one side (card or console + form)

@Composable
private fun Side(s: ActivitySession, round: ScenarioRound, side: String, checks: List<ScenarioFieldCheck>?, mayEdit: Boolean, act: (ActivityAction) -> Unit) {
    val spec = s.spec
    val ctx = LocalContext.current
    val reveal = s.phase == ActivityPhases.REVEAL
    val chosen = ScenarioLangStore.get(ctx, side)
    val lang = if (reveal) GameLang.BOTH else chosen
    val student = side == "a"
    val form = s.data.form.orEmpty()
    val lines = if (student) round.card else round.console
    val roleWord = spec.roles?.of(side) ?: ActivityWord()
    val setup = spec.setup?.of(side) ?: ActivityWord()
    val ink = if (student) S_PAPER_INK else Color.White
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (student) S_PAPER else Lab.colors.card)
            .border(1.dp, if (student) S_PAPER_EDGE else Lab.colors.cardBorder, RoundedCornerShape(14.dp))
            .testTag(if (student) "scenario-card" else "scenario-console"),
    ) {
        Row(
            Modifier.fillMaxWidth().background(if (student) Color.Transparent else S_CONSOLE).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text("${if (student) "🙋" else "🗂"} ${line(roleWord, lang)}", color = ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Text(line(setup, lang), color = ink.copy(alpha = 0.85f), fontSize = 13.sp)
            }
            if (!reveal) LangSwitch(chosen, dark = !student) { ScenarioLangStore.set(ctx, side, it) }
        }
        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            lines.forEach { LineRow(it, lang) }
        }
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(12.dp)).padding(8.dp).testTag("scenario-form-$side"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(if (student) "📝 Your notes — what you find out" else "📝 填写 · what they tell you", color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        round.fields.filter { it.by == side }.forEach { f ->
            FieldRow(s, f, form[f.id].orEmpty(), mayEdit, lang, checks?.firstOrNull { it.field == f.id }?.verdict) { v -> act(ActivityAction.ScenarioSet(f.id, v)) }
        }
    }
    if (s.phase == ActivityPhases.PLAY) {
        val other = CallActivities.otherRole(side)
        val (filled, total) = Scenarios.filled(round, form, other)
        if (total > 0) Text(
            "${firstName(s.names[s.roles.of(other)] ?: spec.roleNames.of(other))} has filled in $filled / $total · press ✓ Check when you’ve both finished",
            color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("scenario-progress-$side"),
        )
    }
    val phrases = spec.scenarioPhrases?.of(side).orEmpty()
    if (phrases.isNotEmpty()) Phrases("💬 Useful sentences", phrases, englishFirst = lang == GameLang.EN, zh = lang != GameLang.EN)
}

@Composable
private fun LineRow(l: ScenarioLine, lang: GameLang) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(l.icon ?: "•", fontSize = 18.sp, modifier = Modifier.width(26.dp))
        WordText(l.word, lang, size = 17, color = Color(0xFF1F2937))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FieldRow(s: ActivitySession, f: ScenarioField, value: String, mayEdit: Boolean, lang: GameLang, verdict: String?, set: (String) -> Unit) {
    val bg = when (verdict) {
        null -> if (value.isNotEmpty()) Lab.colors.faint else Color.Transparent
        Scenarios.RIGHT -> S_RIGHT.copy(alpha = 0.10f)
        else -> S_WRONG.copy(alpha = 0.10f)
    }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(bg).padding(6.dp).testTag("scenario-field-${f.id}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        WordText(f.label, lang, size = 16, bold = true)
        fun label(o: ActivityWord): Pair<String, String?> = when (lang) {
            GameLang.EN -> o.english to null
            GameLang.ZH -> o.hanzi to o.pinyin.ifEmpty { null }
            GameLang.BOTH -> o.hanzi to listOf(o.pinyin, o.english).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { null }
        }
        val opts = f.options.orEmpty()
        when (f.type) {
            "choice" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                opts.forEach { o ->
                    val (main, sub) = label(o.word)
                    Chip(main, sub, value == o.id, mayEdit) { set(if (value == o.id) "" else o.id) }
                }
            }
            "multi" -> {
                val on = if (value.isEmpty()) emptyList() else value.split(",")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    opts.forEach { o ->
                        val picked = o.id in on
                        val (main, sub) = label(o.word)
                        Chip(if (picked) "✓ $main" else main, sub, picked, mayEdit) {
                            val next = if (picked) on - o.id else on + o.id
                            set(opts.map { it.id }.filter { it in next }.joinToString(","))
                        }
                    }
                }
            }
            else -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Typed(s, f, value, mayEdit, set)
                f.unit?.let { Text(line(it, if (lang == GameLang.BOTH) GameLang.ZH else lang), color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
            }
        }
    }
}

@Composable
private fun Chip(label: String, sub: String?, on: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
            .background(if (on) S_ACCENT else Lab.colors.card)
            .border(1.dp, if (on) S_ACCENT else Color(0xFFD1D5DB), RoundedCornerShape(10.dp))
            .then(if (enabled) Modifier.bouncyClickable(onClick = onClick) else Modifier)
            .padding(horizontal = 12.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 17.sp)
        sub?.let { Text(it, color = if (on) Color(0xFFE0E7FF) else Lab.colors.muted, fontSize = 11.sp) }
    }
}

/** "1530" → "15:30" (a phone keypad has no colon). */
private fun timeDraft(raw: String): String {
    val d = raw.filter { it in '0'..'9' }.take(4)
    return if (d.length <= 2) d else "${d.dropLast(2)}:${d.takeLast(2)}"
}

/** A number / a time: typed on the number pad, sent after a short pause once it's a value the room takes. */
@Composable
private fun Typed(s: ActivitySession, f: ScenarioField, value: String, mayEdit: Boolean, set: (String) -> Unit) {
    var text by remember(s.sessionId, s.round, s.data.deal, f.id) { mutableStateOf(value) }
    var focused by remember { mutableStateOf(false) }
    val latestValue by rememberUpdatedState(value)
    val isTime = f.type == "time"
    fun toValue(v: String): String? = if (v.isEmpty()) "" else Scenarios.setValue(f, v)
    LaunchedEffect(value) { if (!focused) text = value }
    LaunchedEffect(text) {
        val out = toValue(text) ?: return@LaunchedEffect
        if (out == latestValue) return@LaunchedEffect
        kotlinx.coroutines.delay(S_TYPE_DEBOUNCE_MS)
        if (toValue(text) == out && out != latestValue) set(out)
    }
    fun clean(raw: String): String = when {
        isTime -> timeDraft(raw)
        f.digits == true -> raw.filter { it in '0'..'9' }.take(Scenarios.MAX_TEXT)
        else -> {
            val neg = raw.trim().startsWith("-") || raw.trim().startsWith("−")
            val t = raw.filter { it in '0'..'9' || it == '.' }
            val i = t.indexOf('.')
            ((if (neg) "-" else "") + (if (i < 0) t else t.substring(0, i + 1) + t.substring(i + 1).replace(".", ""))).take(Scenarios.MAX_TEXT)
        }
    }
    // ± — a phone's number pad has no minus (零下二十五度 → -25).
    if (f.type == "number" && f.digits != true) Box(
        Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).clip(RoundedCornerShape(10.dp)).background(Lab.colors.card)
            .border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(10.dp))
            .then(if (mayEdit) Modifier.bouncyClickable { text = if (text.startsWith("-")) text.drop(1) else "-$text" } else Modifier)
            .testTag("scenario-sign-${f.id}"),
        contentAlignment = Alignment.Center,
    ) { Text("±", color = S_ACCENT, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
    OutlinedTextField(
        value = text,
        onValueChange = { text = clean(it) },
        enabled = mayEdit,
        singleLine = true,
        placeholder = { Text(if (isTime) "15:30" else if (f.digits == true) "0425" else "0", fontSize = 16.sp) },
        textStyle = androidx.compose.ui.text.TextStyle(fontSize = 20.sp, color = Lab.colors.ink),
        keyboardOptions = KeyboardOptions(keyboardType = if (f.digits == true || isTime) KeyboardType.Number else KeyboardType.Decimal, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { toValue(text)?.let { if (it != value) set(it) } }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = S_ACCENT),
        modifier = Modifier.widthIn(max = 200.dp).onFocusChanged { focused = it.isFocused }.testTag("scenario-input-${f.id}"),
    )
}

// ------------------------------------------------------------------ the check + the answer key (both screens)

@Composable
private fun CheckList(s: ActivitySession, round: ScenarioRound, checks: List<ScenarioFieldCheck>) {
    val right = checks.count { it.verdict == Scenarios.RIGHT }
    val all = right == checks.size
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.testTag("scenario-score")) {
        StarsText(Scenarios.starsFor(right, checks.size), size = 28)
        Text("${if (all) "🎉 " else ""}$right / ${checks.size} right", color = if (all) S_RIGHT else S_WRONG, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    }
    val spec = s.spec
    Column(Modifier.fillMaxWidth().testTag("scenario-check"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for ((by, title) in listOf("a" to "What the ${spec.roleNames.a.lowercase()} found out", "b" to "What the ${spec.roleNames.b.lowercase()} noted")) {
            val rows = checks.filter { it.by == by }
            if (rows.isEmpty()) continue
            Text(title, color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            rows.forEach { c ->
                val f = Scenarios.field(round, c.field)
                val ok = c.verdict == Scenarios.RIGHT
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background((if (ok) S_RIGHT else S_WRONG).copy(alpha = 0.08f))
                        .border(1.dp, (if (ok) S_RIGHT else S_WRONG).copy(alpha = 0.45f), RoundedCornerShape(10.dp)).padding(8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(if (ok) "✓" else "✗", color = if (ok) S_RIGHT else S_WRONG, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(18.dp))
                    Column(Modifier.width(110.dp)) { f?.let { WordText(it.label, GameLang.BOTH, size = 15, bold = true) } }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Right  ${line(c.want, GameLang.BOTH)}", color = Lab.colors.ink, fontSize = 15.sp)
                        Text("Got  ${c.got?.let { if (it.english != it.hanzi) "${it.hanzi} · ${it.english}" else it.hanzi } ?: "—"}", color = Lab.colors.ink, fontSize = 15.sp)
                        if (!ok) Text(Scenarios.REASON[c.verdict].orEmpty(), color = S_WRONG, fontSize = 13.sp)
                    }
                }
            }
        }
        // 🔑 Both sides' cards, in both languages.
        Text("🔑 Both sides’ cards", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
        for (r in listOf("a", "b")) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(10.dp).testTag("scenario-answer-key-$r"),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text("${if (r == "a") "🙋" else "🗂"} ${firstName(s.names[s.roles.of(r)] ?: spec.roleNames.of(r))} · ${line(spec.roles?.of(r) ?: ActivityWord(), GameLang.BOTH)}", color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                (if (r == "a") round.card else round.console).forEach { LineRow(it, GameLang.BOTH) }
            }
        }
    }
}
