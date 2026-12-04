package dev.jeromeswannack.chineselearning.lab.ui.dates

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.RightMoment
import dev.jeromeswannack.chineselearning.lab.core.dates.DateField
import dev.jeromeswannack.chineselearning.lab.core.dates.DateGuess
import dev.jeromeswannack.chineselearning.lab.core.dates.DateItem
import dev.jeromeswannack.chineselearning.lab.core.dates.DateVerdict
import dev.jeromeswannack.chineselearning.lab.core.dates.Dates
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesCalendar
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRound
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesScore
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.resultSurface
import dev.jeromeswannack.chineselearning.lab.ui.study.rightMoment
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * 📅 Dates by ear (听日期) — the web's pages/DatesGamePage.tsx + components/dates/DatePicker.tsx: setup, 3-2-1, the
 * timed round with the tappable picker (never the OS date dialog), the end screen with confetti and the misses.
 * [DatesScreen] is stateless (screenshots); [DatesGame] runs a [DatesGameState] with the clocks.
 */

data class DatesUi(
    val phase: DatesPhase = DatesPhase.SETUP,
    val duration: Int = Dates.DEFAULT_DURATION,
    val level: Int = Dates.DEFAULT_LEVEL,
    val best: DatesScore? = null,
    val poolSize: Int? = null,
    val online: Boolean = true,
    val notice: String? = null,
    val count: Int = 3,
    val current: DateItem? = null,
    val guess: DateGuess = DateGuess(),
    val verdict: DateVerdict? = null,
    val score: DatesScore = DatesScore(0, 0),
    val secondsLeft: Double = 0.0,
    val stalled: Boolean = false,
    val newBest: Boolean = false,
    val answered: List<DatesAnswered> = emptyList(),
    /** One showing of an item (the right moment's key). */
    val showing: Int = 0,
)

data class DatesActions(
    val onBack: () -> Unit = {},
    val onDuration: (Int) -> Unit = {},
    val onLevel: (Int) -> Unit = {},
    val onStart: () -> Unit = {},
    val onPick: (DateGuess) -> Unit = {},
    val onCheck: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onReplay: () -> Unit = {},
    val onSlow: () -> Unit = {},
    val onEnd: () -> Unit = {},
    val onPlay: (DateItem) -> Unit = {},
    val onChange: () -> Unit = {},
    val onRetry: () -> Unit = {},
)

private val LEVEL_INFO = mapOf(
    1 to Triple("Month + day", "三月五号", "Bare dates: 号 and 日"),
    2 to Triple("+ Years and weekdays", "二〇二六年三月五号，星期四", "年, 星期 / 礼拜 / 周"),
    3 to Triple("In sentences", "下周三是几号？", "明天, 后天, 下个星期X — “today” on screen"),
)

/** The stateful round: the 3-2-1, the clock (never paused), waiting for a clip, the right answer's advance. */
@Composable
fun DatesGame(state: DatesGameState, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(state.phase, state.level) { if (state.phase == DatesPhase.SETUP) state.refreshPool() }
    LaunchedEffect(state.phase) {
        if (state.phase == DatesPhase.LOADING) {
            var waited = 0L
            while (!state.loadingDone(waited)) { delay(250); waited += 250 }
        }
    }
    LaunchedEffect(state.phase, state.count) {
        if (state.phase == DatesPhase.COUNTDOWN) { delay(DATES_COUNTDOWN_MS); state.countdownStep() }
    }
    LaunchedEffect(state.phase) {
        if (state.phase == DatesPhase.PLAY) while (true) { delay(200); state.tick() }
    }
    val waiting = state.phase == DatesPhase.PLAY && state.current == null
    LaunchedEffect(waiting) {
        if (waiting) state.source?.changes?.collect { if (state.current == null) state.showNext() }
    }
    val right = state.verdict?.right == true
    LaunchedEffect(state.showing, right) {
        if (right) { delay(DATES_RIGHT_ADVANCE_MS); state.showNext() }
    }
    DatesScreen(
        DatesUi(
            phase = state.phase, duration = state.duration, level = state.level, best = state.best, poolSize = state.poolSize,
            online = state.online, notice = state.notice, count = state.count, current = state.current, guess = state.guess,
            verdict = state.verdict, score = state.score, secondsLeft = state.secondsLeft, stalled = state.stalled,
            newBest = state.newBest, answered = state.answered.toList(), showing = state.showing,
        ),
        DatesActions(
            onBack = onBack,
            onDuration = { state.choose(duration = it) },
            onLevel = { state.choose(level = it) },
            onStart = { scope.launch { state.start() } },
            onPick = { state.guess = it },
            onCheck = state::check,
            onNext = state::showNext,
            onReplay = { state.replay() },
            onSlow = { state.replay(slow = true) },
            onEnd = state::finish,
            onPlay = state::play,
            onChange = state::toSetup,
            onRetry = state::retry,
        ),
    )
}

@Composable
fun DatesScreen(ui: DatesUi, actions: DatesActions) {
    when (ui.phase) {
        DatesPhase.SETUP -> DatesSetup(ui, actions)
        DatesPhase.LOADING, DatesPhase.COUNTDOWN -> DatesCountdown(ui)
        DatesPhase.PLAY -> DatesPlay(ui, actions)
        DatesPhase.DONE -> DatesDone(ui, actions)
    }
}

/** Title + scrolling body + a footer that never scrolls away. */
@Composable
private fun DatesFrame(title: String?, onBack: (() -> Unit)?, footer: (@Composable RowScope.() -> Unit)?, top: (@Composable () -> Unit)? = null, body: @Composable () -> Unit) {
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            if (title != null) ScreenTitle(title, onBack = onBack)
            top?.invoke()
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) { body() }
            if (footer != null) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), content = footer)
            }
        }
    }
}

@Composable
private fun Muted(text: String, modifier: Modifier = Modifier, size: Int = 15) =
    Text(text, modifier, color = Lab.colors.muted, fontSize = size.sp, lineHeight = (size * 1.4).sp)

@Composable
private fun Heading(text: String) =
    Text(text.uppercase(), color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp, modifier = Modifier.padding(top = 8.dp))

@Composable
private fun Choice(selected: Boolean, modifier: Modifier, tag: String, onClick: () -> Unit, content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    Box(
        modifier
            .heightIn(min = 48.dp)
            .bouncyClickable(onClick = onClick)
            .clip(shape)
            .background(if (selected) Lab.colors.accentSoft else Lab.colors.card)
            .border(if (selected) 2.dp else 1.dp, if (selected) Lab.colors.accent else Lab.colors.outline, shape)
            .testTag(tag),
        contentAlignment = Alignment.CenterStart,
    ) { content() }
}

@Composable
private fun DatesSetup(ui: DatesUi, actions: DatesActions) {
    val noPool = ui.poolSize == 0
    DatesFrame(
        "📅 Dates by ear",
        actions.onBack,
        footer = {
            PrimaryPill("▶ Start", Modifier.weight(1f).height(56.dp).testTag("dates-start"), enabled = ui.online || !noPool, onClick = actions.onStart)
        },
    ) {
        Text("听日期", color = Lab.colors.muted, fontSize = 17.sp)
        Muted("Listen to a date, tap it in. How many can you get right before the time runs out? The clock keeps going while the clip plays.", size = 16)
        Heading("How long")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (d in Dates.DURATIONS) {
                Choice(ui.duration == d, Modifier.weight(1f), "dates-duration-$d", { actions.onDuration(d) }) {
                    Text("${d / 60} min", Modifier.fillMaxWidth(), textAlign = TextAlign.Center, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                }
            }
        }
        Heading("Level")
        for (l in Dates.LEVELS) {
            val (title, sample, desc) = LEVEL_INFO.getValue(l)
            Choice(ui.level == l, Modifier.fillMaxWidth(), "dates-level-$l", { actions.onLevel(l) }) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(32.dp).clip(CircleShape).background(if (ui.level == l) Lab.colors.accent else Lab.colors.faint),
                        contentAlignment = Alignment.Center,
                    ) { Text("$l", color = if (ui.level == l) Lab.colors.onAccent else Lab.colors.ink, fontWeight = FontWeight.Bold) }
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Text(sample, color = Lab.colors.ink, fontSize = 17.sp)
                        Muted(desc, size = 13)
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        val best = ui.best
        Text(
            if (best != null) "🏆 Best at ${ui.duration / 60} min, level ${ui.level}: ${best.right} right (${DatesRound.accuracy(best)}%)"
            else "No best yet at ${ui.duration / 60} min, level ${ui.level}.",
            color = Lab.colors.ink, fontSize = 15.sp, modifier = Modifier.testTag("dates-best"),
        )
        if (!ui.online) Muted(if (noPool) "Needs a connection for new dates." else "Offline — playing the ${ui.poolSize ?: "…"} dates already on this phone.")
        ui.notice?.let { Text(it, color = ResultColors.ink(ResultState.WRONG), fontSize = 15.sp) }
    }
}

@Composable
private fun DatesCountdown(ui: DatesUi) {
    LabScreenFrame {
        Column(Modifier.fillMaxSize().testTag("dates-countdown"), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            if (ui.phase == DatesPhase.LOADING) {
                Text("Getting the dates ready…", color = Lab.colors.ink, fontSize = 18.sp)
            } else {
                val pop = remember(ui.count) { Animatable(0.4f) }
                LaunchedEffect(ui.count) { pop.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow)) }
                Text("${ui.count}", Modifier.scale(pop.value), color = Lab.colors.accent, fontSize = 120.sp, fontWeight = FontWeight.ExtraBold)
            }
            Spacer(Modifier.height(12.dp))
            Muted("Level ${ui.level} · ${ui.duration / 60} min")
        }
    }
}

@Composable
private fun DatesPlay(ui: DatesUi, actions: DatesActions) {
    val item = ui.current
    DatesFrame(
        title = null,
        onBack = null,
        top = { PlayBar(ui, actions) },
        footer = if (item == null) null else ({
            if (ui.verdict != null) PrimaryPill("Next →", Modifier.weight(1f).height(56.dp).testTag("dates-next"), onClick = actions.onNext)
            else PrimaryPill("Check", Modifier.weight(1f).height(56.dp).testTag("dates-check"), enabled = DatesRound.guessComplete(item, ui.guess), onClick = actions.onCheck)
        }),
    ) {
        if (item == null) {
            Column(Modifier.fillMaxWidth().padding(top = 80.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (ui.stalled) {
                    Muted("Couldn’t get the next date — the connection dropped.")
                    SecondaryPill("Try again", onClick = actions.onRetry)
                } else Muted("Getting the next date…")
            }
            return@DatesFrame
        }
        Row(Modifier.fillMaxWidth().testTag("dates-item"), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill("▶  Replay", Modifier.weight(1f).height(52.dp).testTag("dates-replay"), onClick = actions.onReplay)
            SecondaryPill("🐢 ${Dates.SLOW_RATE}×", Modifier.height(52.dp).testTag("dates-slow"), onClick = actions.onSlow)
        }
        DatesRound.todayLine(item)?.let {
            Text(
                "📆 $it",
                Modifier.fillMaxWidth().resultSurface(ResultState.PENDING).padding(horizontal = 12.dp, vertical = 8.dp).testTag("dates-today"),
                color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp,
            )
        }
        ui.verdict?.let { v -> ResultBox(item, v, ui.showing) }
        DatePicker(item, ui.guess, actions.onPick, locked = ui.verdict != null, wrong = ui.verdict?.wrong.orEmpty())
    }
}

@Composable
private fun PlayBar(ui: DatesUi, actions: DatesActions) {
    val low = ui.secondsLeft <= 10
    val fraction by animateFloatAsState((ui.secondsLeft / ui.duration).toFloat().coerceIn(0f, 1f), label = "clock")
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(44.dp).bouncyClickable(onClick = actions.onEnd).clip(CircleShape).buttonBorder(CircleShape).testTag("dates-end"),
            contentAlignment = Alignment.Center,
        ) { Text("✕", color = Lab.colors.ink, fontSize = 18.sp) }
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                DatesRound.clockLabel(ui.secondsLeft), Modifier.testTag("dates-clock"),
                color = if (low) ResultColors.ink(ResultState.WRONG) else Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold,
            )
            Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Lab.colors.faint)) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).background(ResultColors.tone(if (low) ResultState.WRONG else ResultState.PENDING)))
            }
        }
        Text(
            "✓ ${ui.score.right} / ${ui.score.total}", Modifier.widthIn(min = 64.dp).testTag("dates-tally"),
            color = ResultColors.ink(ResultState.RIGHT), fontWeight = FontWeight.Bold, fontSize = 17.sp, textAlign = TextAlign.End,
        )
    }
}

@Composable
private fun ResultBox(item: DateItem, v: DateVerdict, showing: Int) {
    val state = if (v.right) ResultState.RIGHT else ResultState.WRONG
    val m = if (v.right) Modifier.rightMoment(RightMoment.QUESTION, key = showing, feel = true) else Modifier
    Column(
        m.fillMaxWidth().resultSurface(state).padding(horizontal = 12.dp, vertical = 8.dp).testTag(if (v.right) "dates-right" else "dates-wrong"),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (v.right) "✓" else "✗", color = ResultColors.ink(state), fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(8.dp))
            Text(DatesRound.dateLabel(item.answer), color = ResultColors.ink(state), fontSize = 17.sp, fontWeight = FontWeight.Bold)
        }
        Text(item.hanzi, color = Lab.colors.ink, fontSize = 22.sp)
        Text(item.pinyin, color = Lab.colors.muted, fontSize = 16.sp)
    }
}

// ---------------------------------------------------------------- the picker

private val DECADES = (Dates.YEAR_MIN / 10 * 10..Dates.YEAR_MAX step 10).toList()

@Composable
private fun PickCell(
    label: String,
    tag: String,
    selected: Boolean,
    modifier: Modifier,
    sub: String? = null,
    right: Boolean = false,
    wrong: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val haptic = LocalHapticFeedback.current
    val shape = RoundedCornerShape(8.dp)
    val bg = when {
        wrong -> ResultColors.tone(ResultState.WRONG)
        right && selected -> ResultColors.tone(ResultState.RIGHT)
        right -> ResultColors.tone(ResultState.RIGHT).copy(alpha = 0.16f)
        selected -> Lab.colors.accent
        else -> Lab.colors.card
    }
    val fg = when {
        wrong || selected -> Color.White
        right -> ResultColors.ink(ResultState.RIGHT)
        !enabled -> Lab.colors.muted
        else -> Lab.colors.ink
    }
    val border = when {
        wrong -> ResultColors.tone(ResultState.WRONG)
        right -> ResultColors.tone(ResultState.RIGHT)
        selected -> Lab.colors.accent
        else -> Lab.colors.cardBorder
    }
    Column(
        modifier
            .heightIn(min = 44.dp)
            .bouncyClickable(enabled, 0.92f) { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onClick() }
            .clip(shape)
            .background(bg)
            .border(1.dp, border, shape)
            .testTag(tag),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(label + if (wrong) " ✗" else "", color = fg.copy(alpha = if (enabled || right || wrong || selected) 1f else 0.45f), fontWeight = FontWeight.SemiBold, fontSize = 16.sp, maxLines = 1)
        if (sub != null) Text(sub, color = fg.copy(alpha = 0.75f), fontSize = 11.sp, maxLines = 1)
    }
}

@Composable
private fun <T> PickGrid(values: List<T>, columns: Int, cell: @Composable (T, Modifier) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (row in values.chunked(columns)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (v in row) cell(v, Modifier.weight(1f))
                repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
private fun PickLabel(text: String, value: String? = null) {
    Row(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        Text(text, color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        if (value != null) Text(value, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** Port of components/dates/DatePicker.tsx: only the fields the item asks for. */
@Composable
fun DatePicker(item: DateItem, guess: DateGuess, onChange: (DateGuess) -> Unit, locked: Boolean = false, wrong: List<DateField> = emptyList()) {
    val fields = DatesRound.dateFields(item.answer)
    var decade by remember(item.key) { mutableStateOf<Int?>(null) }
    val shownDecade = decade ?: guess.year?.let { it / 10 * 10 }
    fun set(g: DateGuess) { if (!locked) onChange(g) }
    val monthDays = guess.month?.let { if (it == 2) 29 else DatesCalendar.daysInMonth(2026, it) } ?: 31
    val answer = item.answer
    val answerYear = answer.year
    Column(Modifier.fillMaxWidth().testTag("date-picker"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (DateField.YEAR in fields) {
            PickLabel("YEAR  年", guess.year?.toString())
            PickGrid(DECADES, 7) { d, m ->
                PickCell(
                    "${d / 10}_", "dp-decade-$d", shownDecade == d, m,
                    right = locked && answerYear != null && answerYear / 10 * 10 == d, enabled = !locked,
                ) { decade = d; guess.year?.let { y -> set(guess.copy(year = d + y % 10)) } }
            }
            PickGrid((0..9).toList(), 10) { n, m ->
                val year = shownDecade?.let { it + n }
                PickCell(
                    "$n", "dp-year-digit-$n", year != null && guess.year == year, m,
                    right = locked && answerYear != null && answerYear % 10 == n,
                    wrong = locked && DateField.YEAR in wrong && year != null && guess.year == year,
                    enabled = !locked && year != null && year in Dates.YEAR_MIN..Dates.YEAR_MAX,
                ) { if (year != null) set(guess.copy(year = year)) }
            }
        }
        PickLabel("MONTH  月")
        PickGrid((1..12).toList(), 6) { mo, m ->
            PickCell(
                "${mo}月", "dp-month-$mo", guess.month == mo, m, sub = DatesRound.MONTH_SHORT[mo - 1],
                right = locked && answer.month == mo, wrong = locked && DateField.MONTH in wrong && guess.month == mo, enabled = !locked,
            ) {
                val max = if (mo == 2) 29 else DatesCalendar.daysInMonth(2026, mo)
                set(guess.copy(month = mo, day = guess.day?.takeIf { it <= max }))
            }
        }
        PickLabel("DAY  号")
        PickGrid((1..31).toList(), 7) { d, m ->
            PickCell(
                "$d", "dp-day-$d", guess.day == d, m,
                right = locked && answer.day == d, wrong = locked && DateField.DAY in wrong && guess.day == d, enabled = !locked && d <= monthDays,
            ) { set(guess.copy(day = d)) }
        }
        if (DateField.WEEKDAY in fields) {
            PickLabel("WEEKDAY  星期")
            PickGrid((1..7).toList(), 7) { w, m ->
                PickCell(
                    DatesRound.WEEKDAY_HANZI[w - 1], "dp-weekday-$w", guess.weekday == w, m, sub = DatesRound.WEEKDAY_SHORT[w - 1],
                    right = locked && answer.weekday == w, wrong = locked && DateField.WEEKDAY in wrong && guess.weekday == w, enabled = !locked,
                ) { set(guess.copy(weekday = w)) }
            }
        }
        Spacer(Modifier.height(4.dp))
    }
}

// ---------------------------------------------------------------- the end

private fun guessLabel(item: DateItem, g: DateGuess): String {
    val month = g.month ?: return "—"
    val day = g.day ?: return "—"
    return DatesRound.dateLabel(month, day, if (item.answer.year != null) g.year else null, if (item.answer.weekday != null) g.weekday else null)
}

@Composable
private fun DatesDone(ui: DatesUi, actions: DatesActions) {
    val misses = ui.answered.filter { !it.verdict.right }
    Box(Modifier.fillMaxSize()) {
        DatesFrame(
            title = null,
            onBack = null,
            footer = {
                SecondaryPill("Change", Modifier.height(56.dp).testTag("dates-change"), onClick = actions.onChange)
                PrimaryPill("↻ Play again", Modifier.weight(1f).height(56.dp).testTag("dates-again"), onClick = actions.onStart)
            },
        ) {
            Column(Modifier.fillMaxWidth().padding(top = 28.dp, bottom = 8.dp).testTag("dates-done"), horizontalAlignment = Alignment.CenterHorizontally) {
                Muted("⏱ Time!", size = 18)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("${ui.score.right}", color = ResultColors.ink(ResultState.RIGHT), fontSize = 72.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("dates-score"))
                    Text(" / ${ui.score.total}", color = Lab.colors.muted, fontSize = 40.sp, modifier = Modifier.padding(bottom = 10.dp))
                }
                Text("${DatesRound.accuracy(ui.score)}% right · level ${ui.level} · ${ui.duration / 60} min", color = Lab.colors.ink, fontSize = 16.sp)
                Spacer(Modifier.height(10.dp))
                val best = ui.best
                if (ui.newBest) {
                    Text(
                        "🏆 New best!",
                        Modifier.clip(RoundedCornerShape(50)).background(Palette.Gold.copy(alpha = 0.3f)).padding(horizontal = 16.dp, vertical = 6.dp).testTag("dates-new-best"),
                        color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 17.sp,
                    )
                } else if (best != null) {
                    Text("Best: ${best.right} right (${DatesRound.accuracy(best)}%)", color = Lab.colors.ink, fontSize = 16.sp)
                }
            }
            if (misses.isNotEmpty()) {
                Heading("Missed (${misses.size})")
                for (m in misses) {
                    Row(Modifier.fillMaxWidth().resultSurface(ResultState.WRONG).padding(10.dp).testTag("dates-miss"), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(
                            Modifier.size(44.dp).bouncyClickable { actions.onPlay(m.item) }.clip(CircleShape).background(Lab.colors.card).buttonBorder(CircleShape),
                            contentAlignment = Alignment.Center,
                        ) { Text("▶", color = Lab.colors.ink) }
                        Column(Modifier.weight(1f)) {
                            Text(m.item.hanzi, color = Lab.colors.ink, fontSize = 18.sp)
                            Text(m.item.pinyin, color = Lab.colors.muted, fontSize = 15.sp)
                            Text("✓ ${DatesRound.dateLabel(m.item.answer)}", color = ResultColors.ink(ResultState.RIGHT), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text("✗ You: ${guessLabel(m.item, m.guess)}", color = ResultColors.ink(ResultState.WRONG), fontSize = 14.sp)
                        }
                    }
                }
            }
        }
        if (ui.score.right > 0) ConfettiRain(key = "dates-${ui.score.right}-${ui.score.total}", colors = Palette.Confetti)
    }
}
