package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.SentencePractise
import dev.jeromeswannack.chineselearning.lab.data.api.checkLessonAnswer
import dev.jeromeswannack.chineselearning.lab.data.api.checkSentenceRowAnswer
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationController
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import dev.jeromeswannack.chineselearning.lab.core.AnswerDiff
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.launch

/** Test tags of a sentence row's 🎤 and its result. */
object SentencePractiseTags {
    const val MIC = "sentence-practise-mic"
    const val LIVE = "sentence-practise-live"
    const val RESULT = "sentence-practise-result"
    const val CHECKING = "sentence-practise-checking"
    const val CHECK_ONLINE = "sentence-practise-check-online"
    const val VERDICT = "sentence-practise-verdict"
    const val RETRY = "sentence-practise-retry"
    const val EMPTY = "sentence-practise-empty"
    const val STOP_BAR = "sentence-stop-bar"
    const val STOP_RECORDING = "sentence-stop-recording"
}

/** Claude's check of a translate take that wasn't the row's sentence. */
sealed interface SentenceClaude {
    data object Checking : SentenceClaude
    data class Done(val check: AnswerCheck, val pills: dev.jeromeswannack.chineselearning.lab.data.api.ClaudePills? = null) : SentenceClaude
    data object Unavailable : SentenceClaude
    /** The server answered with its quiet instant read alone (a sentence row's `skip_if_quiet`): Claude never asked. */
    data object Skipped : SentenceClaude
}

/**
 * [row] = a sentence row's translate take (instant read first, docs/STUDY_SESSION.md "Instant read first"): Jev's read
 * and Claude's check, asked at once, and who decided (core [SentencePractise.rowStep]); null for a take the device settled.
 * [input] = the check's input (the instant read is the same request).
 */
data class SentenceRowTake(
    val mode: String,
    val take: SentencePractise.Take,
    val claude: SentenceClaude?,
    val row: SentencePractise.RowCheck? = null,
    val input: dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput? = null,
)

/**
 * One list's 🎤 (the web's `useSentencePractise`, components/study/SentencePractise.tsx; rules in core
 * [SentencePractise]): ONE microphone for every row of the list — the active row and its mode, the
 * takes per row, Claude's check of a translate take. A press or a scroll elsewhere NEVER stops a take:
 * the 🎤 again or the pinned [SentenceStopBar] does; 🎤 on another row only stops it (the take lands on
 * its own row first). Practice only: no recording is kept; [onResult] gets each judged take.
 */
@Stable
class SentencePractiseState internal constructor(
    internal val controller: VoiceDictationController?,
    private val dictationState: State<VoiceDictationUi>?,
    /** Screenshot tests: a fixed dictation state, no microphone. */
    private val preview: VoiceDictationUi? = null,
) {
    var activeKey by mutableStateOf<String?>(null)
        internal set
    var activeMode by mutableStateOf<String?>(null)
        internal set
    internal var activeRow: SentenceRow? = null
    val takes = mutableStateMapOf<String, SentenceRowTake>()
    internal var say: () -> Unit = {}
    /** Every take judged right / close / wrong (row key, mode, result): the sentence's practice history. */
    var onResult: ((key: String, mode: String, result: String) -> Unit)? = null
    /**
     * Rows with a judged take on this showing: a retake of a translate row is then "after the answer" (its Chinese
     * was shown) — it isn't written to the history.
     */
    val answerSeen = HashSet<String>()
    val dictation: VoiceDictationUi get() = preview ?: dictationState?.value ?: VoiceDictationUi()
    val listening: Boolean get() = dictation.phase == "listening"
    val finishing: Boolean get() = dictation.phase == "finishing"

    /** 🎤 on [row] in [mode]: stop this take, or start one (another row's take is only stopped). */
    fun onMic(row: SentenceRow, mode: String) {
        if (listening) { controller?.stop(); return }
        if (finishing) return
        takes.remove(row.key)
        activeRow = row
        activeKey = row.key
        activeMode = mode
        say()
    }

    /** A press anywhere while recording stops the take; true when it did. */
    fun stopIfListening(): Boolean {
        if (!listening) return false
        controller?.stop()
        return true
    }

    /** Something to show under [key]'s row: the live words, a failed take, or a result. */
    fun hasOutcome(key: String): Boolean =
        (activeKey == key && (listening || dictation.phase == "failed")) || takes.containsKey(key)

    /** A row hidden again: its result goes too. */
    fun clear(key: String) {
        takes.remove(key)
    }
}

/** The list's 🎤 state, wired to the app (recorder, live transcription, the answer check, analytics). [key] = one showing of the card. */
@Composable
fun rememberSentencePractise(key: Any?, word: String? = null): SentencePractiseState {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp
    val scope = rememberCoroutineScope()
    val controller = rememberVoiceDictation("sentence_practise", autoSubmit = true)
    val ui = controller.ui.collectAsState()
    val state = remember(key, controller) { SentencePractiseState(controller, ui) }
    val studyFeel = dev.jeromeswannack.chineselearning.lab.fx.rememberStudyFeel()
    fun report(rowKey: String, mode: String, result: String, via: String) {
        app?.analytics?.track("study.sentence_practise", mapOf("mode" to mode, "result" to result, "via" to via))
        val seen = !state.answerSeen.add(rowKey)
        if ((result == "right" || result == "close" || result == "wrong") && (mode == SentencePractise.READ || !seen)) state.onResult?.invoke(rowKey, mode, result)
        studyFeel(dev.jeromeswannack.chineselearning.lab.core.StudyFeel.sentenceTake(result))
    }
    val currentWord by rememberUpdatedState(word)

    /**
     * A card's sentence row, translate take (docs/STUDY_SESSION.md "Instant read first"; the web's `checkRow`): Jev's read
     * and Claude's check leave at the same moment; whichever is final first decides (core [SentencePractise.rowStep]). A
     * quiet read → green at once, Claude's verdict ignored when it lands (kept for "Explain more ›"); otherwise Claude's
     * verdict replaces the instant line. Nothing is cancelled: the server skips Claude itself on a quiet read
     * (`skip_if_quiet`), and a check already with Claude is paid for — its result is kept for the explanation.
     */
    fun checkRow(row: SentenceRow, mode: String, take: SentencePractise.Take) {
        val input = SentencePractise.checkInput(row.hanzi, row.pinyin, row.translation, take.practised.said, currentWord)
        state.takes[row.key] = SentenceRowTake(mode, take, SentenceClaude.Checking, SentencePractise.rowStart(), input)
        fun step(event: SentencePractise.RowEvent, claude: SentenceClaude? = null) {
            val cur = state.takes[row.key] ?: return
            if (cur.take !== take) return
            val before = cur.row ?: return
            val next = SentencePractise.rowStep(before, event)
            state.takes[row.key] = cur.copy(row = next, claude = claude ?: cur.claude)
            if (before.decided == null && next.decided != null) {
                report(row.key, mode, SentencePractise.rowResult(take.practised, next) ?: "failed", SentencePractise.rowVia(next))
            }
        }
        val body = instantBodyOf(input)
        val began = System.currentTimeMillis()
        scope.launch {
            val read = if (body != null && app != null && app.online.value) dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackCache.get(app.repo.api, body) else null
            if (read != null && body != null) {
                app?.analytics?.track("feedback.instant_shown", mapOf(
                    "surface" to body.surface, "outcome" to read.result.route, "flags" to read.result.flags.size,
                    "quiet" to dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.isQuiet(read.result), "cached" to read.cached,
                    "ms" to (System.currentTimeMillis() - began), "where" to "sentence_row",
                ))
            }
            step(SentencePractise.RowEvent("instant", read?.result))
        }
        scope.launch {
            val answer = runCatching { app!!.repo.api.checkSentenceRowAnswer(input, app.cache, app.online.value) }.getOrNull()
            when (answer) {
                is dev.jeromeswannack.chineselearning.lab.data.api.SentenceRowAnswer.Quiet ->
                    step(SentencePractise.RowEvent("claude_quiet", answer.instant), SentenceClaude.Skipped)
                is dev.jeromeswannack.chineselearning.lab.data.api.SentenceRowAnswer.Check ->
                    step(SentencePractise.RowEvent("claude", verdict = answer.result.check.verdict), SentenceClaude.Done(answer.result.check, answer.result.claude))
                null -> step(SentencePractise.RowEvent("claude_unavailable"), SentenceClaude.Unavailable)
            }
        }
    }
    val voice = rememberVoiceFirstActions(controller, value = "", onFill = {}) { answer ->
        val row = state.activeRow ?: return@rememberVoiceFirstActions
        val mode = state.activeMode ?: return@rememberVoiceFirstActions
        val take = SentencePractise.take(mode, answer.text, row.hanzi)
        // Not the row's sentence: the instant read and Claude's check (docs/STUDY_SESSION.md "Instant read first").
        if (take.askClaude) { checkRow(row, mode, take); return@rememberVoiceFirstActions }
        state.takes[row.key] = SentenceRowTake(mode, take, null)
        report(row.key, mode, SentencePractise.result(take.practised, null), "local")
    }
    state.say = voice.say
    // A take that gave nothing is reported once.
    val phase = ui.value.phase
    val failure = ui.value.failure
    LaunchedEffect(phase, failure) {
        val mode = state.activeMode
        if (phase == "failed" && mode != null) {
            app?.analytics?.track("study.sentence_practise", mapOf("mode" to mode, "result" to SentencePractise.result(null, null, failure), "via" to "local"))
        }
    }
    // Another showing: nothing carries over.
    DisposableEffect(key) { onDispose { controller.cancel() } }
    return state
}

/** Screenshot tests: the state drawn as given, no microphone. */
fun previewSentencePractise(
    dictation: VoiceDictationUi = VoiceDictationUi(),
    activeKey: String? = null,
    activeMode: String? = null,
    takes: Map<String, SentenceRowTake> = emptyMap(),
): SentencePractiseState =
    SentencePractiseState(null, null, dictation).apply {
        this.activeKey = activeKey
        this.activeMode = activeMode
        this.takes.putAll(takes)
    }

/**
 * Kept for callers, a no-op now: a press or a scroll elsewhere NEVER stops a take (Jerome: "when I tap anywhere
 * on the screen it finishes the audio recording, which is bad"). Only the 🎤 again or [SentenceStopBar].
 */
@Suppress("UNUSED_PARAMETER")
fun Modifier.sentencePractiseWatch(state: SentencePractiseState?): Modifier = this

/**
 * While a take is under way: ONE big red "■ Stop recording" pinned at the bottom (the graded reader's
 * read-aloud footer, [dev.jeromeswannack.chineselearning.lab.ui.readers.ReadAloudStopFooter]), then
 * "Checking what you said…" (core SentencePractise.stopBar). Null when no take is under way.
 */
@Composable
fun SentenceStopBar(state: SentencePractiseState, modifier: Modifier = Modifier) {
    val bar = SentencePractise.stopBar(state.listening, state.finishing)
    // The ONE stop on screen: rows of advancing buttons are held, never a second stop.
    dev.jeromeswannack.chineselearning.lab.ui.kit.PinnedStopBar(bar != null)
    if (bar == null) return
    Box(modifier.fillMaxWidth()) {
        dev.jeromeswannack.chineselearning.lab.ui.readers.ReadAloudStopFooter(
            recording = bar == "stop",
            onStop = { state.stopIfListening() },
            label = SentencePractise.STOP_RECORDING,
            checkingLabel = SentencePractise.CHECKING_TAKE,
            footerTag = SentencePractiseTags.STOP_BAR,
            stopTag = SentencePractiseTags.STOP_RECORDING,
        )
    }
}

/** 🎤 left of ▶ (40dp like ▶, a 44dp target). Red with ⏹ while recording (shape + colour). */
@Composable
fun SentenceMicButton(state: SentencePractiseState, row: SentenceRow, mode: String) {
    val mine = state.activeKey == row.key
    val listening = mine && state.listening
    val finishing = mine && state.finishing
    val enabled = CoachPractise.micEnabled(state.dictation.blocked) && !(state.finishing && !mine)
    val pulse = rememberInfiniteTransition(label = "sentence-mic")
    val s by pulse.animateFloat(1f, if (listening) 1.08f else 1f, infiniteRepeatable(tween(650), RepeatMode.Reverse), label = "pulse")
    val label = if (listening) SentencePractise.STOP else "${SentencePractise.LABEL[mode]}: ${if (mode == SentencePractise.READ) row.hanzi else row.translation.orEmpty()}"
    Box(
        Modifier.size(44.dp).bouncyClickable(enabled, 0.9f, role = Role.Button) { state.onMic(row, mode) }
            .semantics { contentDescription = label }
            .testTag(SentencePractiseTags.MIC),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.size(40.dp).scale(s).clip(CircleShape)
                .background(if (listening) Palette.Again else Color.Transparent),
            contentAlignment = Alignment.Center,
        ) {
            when {
                finishing -> CircularProgressIndicator(Modifier.size(16.dp), color = Lab.colors.accent, strokeWidth = 2.dp)
                listening -> Text("⏹", color = Color.White, fontSize = 15.sp)
                else -> Text("🎤", fontSize = 16.sp, color = if (enabled) Lab.colors.ink else Lab.colors.muted)
            }
        }
    }
}

/**
 * Under the row's text: the live words while listening, then the result: the device's judgement is the compact
 * "You said" row; a translate take Claude / the instant read looks at is [SentenceRowOutcome].
 */
@Composable
fun SentencePractiseOutcome(state: SentencePractiseState, row: SentenceRow) {
    val mine = state.activeKey == row.key
    val d = state.dictation
    if (mine && state.listening) {
        Box(
            Modifier.fillMaxWidth().padding(top = 6.dp).heightIn(min = 40.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
                .padding(horizontal = 12.dp, vertical = 8.dp).testTag(SentencePractiseTags.LIVE),
            contentAlignment = Alignment.CenterStart,
        ) {
            if (d.finalText.isEmpty() && d.partialText.isEmpty()) Text(SentencePractise.LISTENING[state.activeMode].orEmpty(), color = Lab.colors.muted, fontSize = 14.sp)
            else Text(
                buildAnnotatedString {
                    append(d.finalText)
                    withStyle(SpanStyle(color = Lab.colors.muted)) { append(d.partialText) }
                },
                color = Lab.colors.ink, fontSize = 18.sp,
            )
        }
        return
    }
    if (mine && d.phase == "failed") {
        Box(Modifier.padding(top = 6.dp)) {
            if (d.failure == "empty") Text(CoachPractise.EMPTY, color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag(SentencePractiseTags.EMPTY))
            else Box(Modifier.testTag(SentencePractiseTags.RETRY)) { YouSaidFailed("Or record it again", { state.controller?.retryUpload() }) }
        }
        return
    }
    val t = state.takes[row.key] ?: return
    if (mine && state.finishing) return
    if (t.row != null) {
        SentenceRowOutcome(t, t.row, row)
        return
    }
    val result = SentencePractise.result(t.take.practised, null)
    Box(
        Modifier.fillMaxWidth().padding(top = 6.dp)
            // Said right: the "right" moment over the result.
            .then(if (result == "right") Modifier.rightMoment(dev.jeromeswannack.chineselearning.lab.core.RightMoment.SENTENCE_ROW, key = "row-${row.key}-${t.take.practised.said}") else Modifier)
            .testTag("${SentencePractiseTags.RESULT}-$result"),
    ) {
        SpokenResultRow(t.take.practised.said, row.hanzi, t.take.practised.verdict)
    }
}

/** Test tags of a sentence row's instant-first result (docs/STUDY_SESSION.md "Instant read first"). */
object SentenceRowTags {
    const val NATURAL = "sentence-row-natural"
    const val INSTANT = "sentence-row-instant"
    const val ISSUE = "sentence-row-issue"
    const val EXPLAIN = "sentence-row-explain"
    const val EXPLAIN_MORE = "sentence-row-explain-more"
    const val EXPLAIN_DETAIL = "sentence-row-explain-detail"
}

/**
 * A card's sentence row, translate take, instant read first (core [SentencePractise.rowView]; the web's
 * `SentenceRowOutcome`): decided by a quiet read → "✓ Natural · Worded differently" + his take against the sentence +
 * "Explain more ›" (Claude on demand); decided by Claude → its slim verdict (+ the pills only when Claude reviewed them);
 * waiting / no check → "You said" + the instant line + "Checking your translation…" or why there is no check.
 * [online] = for the no-check note (null = the app's state).
 */
@Composable
internal fun SentenceRowOutcome(t: SentenceRowTake, check: SentencePractise.RowCheck, row: SentenceRow, online: Boolean? = null) {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp
    val appOnline = app?.online?.collectAsState()?.value ?: true
    val view = SentencePractise.rowView(check, online ?: appOnline)
    val practised = t.take.practised
    val result = SentencePractise.rowResult(practised, check)
    val claude = t.claude
    Column(
        Modifier.fillMaxWidth().padding(top = 6.dp)
            .then(if (result == "right") Modifier.rightMoment(dev.jeromeswannack.chineselearning.lab.core.RightMoment.SENTENCE_ROW, key = "row-${row.key}-${practised.said}") else Modifier)
            .testTag("${SentencePractiseTags.RESULT}-${result ?: "checking"}"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        when {
            view.kind == "natural" -> Column(Modifier.testTag(SentenceRowTags.NATURAL)) {
                AnswerDiffView(
                    practised.said, row.hanzi, showExpected = false, accepted = true,
                    verdict = "right" to SentencePractise.ROW_NATURAL, askable = false, whySurface = "sentence_row_instant",
                ) { SentenceRowExplainMore(t) }
            }
            view.kind == "claude" && claude is SentenceClaude.Done -> {
                Column(Modifier.testTag(SentencePractiseTags.VERDICT)) {
                    val verdict = claude.check.verdict
                    AnswerDiffView(
                        practised.said, row.hanzi, showExpected = false,
                        accepted = verdict == "correct" || verdict == "acceptable",
                        verdict = AnswerDiff.verdict(verdict), headline = claude.check.headline,
                        check = dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.of(claude.check), whySurface = "sentence_translate",
                        askPrompt = row.translation,
                    )
                }
                // The pills only with Claude's word on each: never an unreviewed instant chip beside Claude's grade.
                val input = t.input
                if (claude.pills != null && input != null) {
                    InstantWhileChecking(instantBodyOf(input), checking = false, where = "sentence_row", done = true, claude = claude.pills)
                }
            }
            else -> {
                val line = view.line
                if (line != null) {
                    // The instant line IS the verdict for now: his take against the sentence with quiet marks under it
                    // (never the device's red "✗ … instead of …" beside a yellow read — a translation may differ and be fine).
                    SentenceRowInstantLine(line)
                    AnswerDiffView(practised.said, row.hanzi, showExpected = false, accepted = true, hideLine = true, askable = false)
                } else SpokenResultRow(practised.said, row.hanzi, practised.verdict)
                if (view.checking) Text("  ${SentencePractise.CHECKING}", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag(SentencePractiseTags.CHECKING))
                view.note?.let { Text(it, color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.testTag(SentencePractiseTags.CHECK_ONLINE)) }
            }
        }
    }
}

/** The instant line: the main pill (icon + words, never colour alone) and the issue pills (plain labels). */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun SentenceRowInstantLine(line: SentencePractise.RowLine) {
    val state = when (line.tone) {
        "right" -> dev.jeromeswannack.chineselearning.lab.core.ResultState.RIGHT
        "close" -> dev.jeromeswannack.chineselearning.lab.core.ResultState.CLOSE
        else -> dev.jeromeswannack.chineselearning.lab.core.ResultState.WRONG
    }
    androidx.compose.foundation.layout.FlowRow(
        Modifier.fillMaxWidth().testTag("${SentenceRowTags.INSTANT}-${line.tone}").semantics(mergeDescendants = true) { liveRegion = androidx.compose.ui.semantics.LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            Modifier.clip(RoundedCornerShape(50)).background(ResultColors.chip(state))
                .border(1.dp, ResultColors.tone(state).copy(alpha = 0.45f), RoundedCornerShape(50))
                .padding(horizontal = 12.dp, vertical = 5.dp),
        ) {
            Text("${SentencePractise.ROW_ICON.getValue(line.tone)} ${line.label}", color = ResultColors.ink(state), fontSize = 14.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
        }
        for (p in line.pills) {
            Box(
                Modifier.clip(RoundedCornerShape(50)).background(Lab.colors.faint)
                    .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(50))
                    .padding(horizontal = 10.dp, vertical = 5.dp).testTag("${SentenceRowTags.ISSUE}-${p.id}"),
            ) {
                Text(p.label, color = Lab.colors.ink, fontSize = 13.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)
            }
        }
    }
}

/**
 * "Explain more ›" under a green row: Claude's check on demand — the one on hand (a check that reached Claude anyway, its
 * verdict ignored), the one still on its way, else asked now (cached on the device and for everyone).
 */
@Composable
private fun SentenceRowExplainMore(t: SentenceRowTake) {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp
    val scope = rememberCoroutineScope()
    var state by remember(t.take) { mutableStateOf("closed") }
    var fetched by remember(t.take) { mutableStateOf<AnswerCheck?>(null) }
    var asking by remember(t.take) { mutableStateOf(false) }
    val onHand = (t.claude as? SentenceClaude.Done)?.check
    val check = onHand ?: fetched
    val inFlight = t.claude == SentenceClaude.Checking
    LaunchedEffect(state, check, inFlight) {
        if (state != "wanted") return@LaunchedEffect
        if (check != null) { state = "open"; return@LaunchedEffect }
        val input = t.input
        if (inFlight || asking || input == null || app == null) return@LaunchedEffect
        asking = true
        scope.launch {
            val r = runCatching { app.repo.api.checkLessonAnswer(input, app.cache, app.online.value, instant = true) }
            asking = false
            r.onSuccess { fetched = it.check; if (state == "wanted") state = "open" }
            r.onFailure { e -> state = if ((e as? dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckUnavailable)?.offline == true) "offline" else "failed" }
        }
    }
    val whyCheck = dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.of(check)
    val why = whyCheck?.let { dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.why(null, it, null) ?: check?.headline?.ifBlank { null } }
    val more = whyCheck?.let { dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.more(it, why, t.take.practised.said, "") }
    Column(Modifier.fillMaxWidth().testTag(SentenceRowTags.EXPLAIN), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        val open = state == "open"
        Text(
            if (open) dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.LESS else dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.MORE,
            Modifier.heightIn(min = 36.dp).bouncyClickable(true, 0.95f, role = Role.Button) {
                val opening = state != "open" && state != "wanted"
                app?.analytics?.track("study.answer_why_more", mapOf("surface" to "sentence_row_instant", "action" to if (opening) "open" else "close"))
                state = if (opening) "wanted" else "closed"
            }.padding(vertical = 8.dp).testTag(SentenceRowTags.EXPLAIN_MORE),
            color = Lab.colors.accent, fontSize = 14.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold,
        )
        when (state) {
            "wanted" -> Text(SentencePractise.ROW_EXPLAINING, color = Lab.colors.muted, fontSize = 13.sp)
            "offline" -> Text(SentencePractise.ROW_EXPLAIN_OFFLINE, color = Lab.colors.muted, fontSize = 13.sp)
            "failed" -> Text(SentencePractise.ROW_EXPLAIN_FAILED, color = Lab.colors.muted, fontSize = 13.sp)
        }
        if (open && check != null) Column(Modifier.testTag(SentenceRowTags.EXPLAIN_DETAIL), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            why?.let { Text(it, color = Lab.colors.ink, fontSize = 14.sp) }
            more?.tips?.forEach { Text(it, color = Lab.colors.ink, fontSize = 14.sp) }
            more?.corrected?.let { Text("${dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.CORRECTED} $it", color = Lab.colors.ink, fontSize = 14.sp) }
            more?.alternative?.let { Text("${dev.jeromeswannack.chineselearning.lab.core.AnswerWhy.ALTERNATIVE} $it", color = Lab.colors.ink, fontSize = 14.sp) }
        }
    }
}
