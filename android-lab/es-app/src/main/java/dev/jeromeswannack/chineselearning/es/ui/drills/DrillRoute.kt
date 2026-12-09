package dev.jeromeswannack.chineselearning.es.ui.drills

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.audio.EsRecorder
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.audio.rememberMicPermission
import dev.jeromeswannack.chineselearning.es.ui.SPEAKING_HINTS
import dev.jeromeswannack.chineselearning.lab.core.es.EsDrills
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch

/** What the result card shows for [item] after [result] (and the check, when her words came back). Pure. */
fun drillResultUi(item: EsDrills.DrillItem, result: DrillResult, check: EsDrills.Check?, unclear: Set<String> = emptySet(), timedOut: Boolean = false): DrillResultUi {
    val form = EsDrills.form(item)
    val saidAs = if (check != null && check.verdict == EsDrills.Verdict.OTHER_FORM && check.said != null) DrillZh.saidAs(check.said!!, check.saidAs) else null
    return DrillResultUi(
        result = result, answer = EsDrills.sentence(item), form = form, wanted = DrillZh.wanted(form, item.tenseOf, item.person),
        saidAs = saidAs, check = check, unclear = unclear, timedOut = timedOut,
        missing = check?.missing?.takeIf { check.verdict == EsDrills.Verdict.NO_PRONOUN },
    )
}

/** A take's words → the drill's result; null = no words came back (offline / failed / signed out): self-check. Pure. */
fun drillOutcome(transcript: EsTranscript, item: EsDrills.DrillItem, timedOut: Boolean): Pair<DrillResult, EsDrills.Check>? {
    val text = when (transcript) {
        is EsTranscript.Text -> transcript.text
        EsTranscript.Silent -> ""
        else -> return null
    }
    val check = EsDrills.check(text, item)
    val result = DrillResult.of(check.verdict).let { if (it == DrillResult.EMPTY && timedOut) DrillResult.TIMEOUT else it }
    return result to check
}

/**
 * 首页 → 动词变位: the set list, then a run through one set. Works offline: the engine and the sets are on the phone;
 * without transcription she checks herself (看答案 → 我说对了 / 没说对). Her takes are never uploaded except to be
 * transcribed (the shared EsRecorder, Spanish hints) and never stored on the server.
 */
@Composable
fun DrillsRoute(app: EsApp, onExit: () -> Unit) {
    val context = LocalContext.current
    val store = app.repo.drills
    val scope = rememberCoroutineScope()
    var stats by remember { mutableStateOf(DrillStore.State()) }
    var session by remember { mutableStateOf<DrillSession?>(null) }
    // The set list's scores: read (off the main thread) whenever it shows — on open, and back from a run, finished or not.
    LaunchedEffect(session == null) {
        if (session == null) stats = withContext(Dispatchers.IO) { store.state() }
    }
    BackHandler(enabled = session != null) { session = null }
    val running = session
    if (running == null) {
        DrillPickScreen(
            DrillPickUi(drillSetRows(stats.sets), stats.timerSeconds, offline = !EsRecorder.isOnline(context)),
            DrillPickActions(
                onBack = onExit,
                onTimer = { s ->
                    stats = stats.copy(timerSeconds = s)
                    scope.launch(Dispatchers.IO) { store.setTimer(s) }
                },
                onSet = { id -> EsDrills.set(id)?.let { session = DrillSession(it) } },
            ),
        )
    } else {
        key(running) {
            DrillRun(
                app, running, stats.timerSeconds,
                onBack = { session = null },
                onReplace = { session = it },
            )
        }
    }
}

@Composable
private fun DrillRun(app: EsApp, session: DrillSession, timerSeconds: Int, onBack: () -> Unit, onReplace: (DrillSession) -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val recorder = remember { EsRecorder(context.applicationContext, app.repo.api, app.scope, languageHints = SPEAKING_HINTS, maxTakeMs = 30_000L) }
    val startedAt = remember { System.currentTimeMillis() }
    // The app is on screen: the microphone never opens and nothing moves on while it is in the background.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    val foreground = { lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) }

    var selfMode by remember { mutableStateOf(!EsRecorder.isOnline(context)) }
    val mode = { if (selfMode) "self" else "speech" }
    var phase by remember { mutableStateOf(DrillPhase.PROMPT) }
    var index by remember { mutableIntStateOf(session.index) }
    var result by remember { mutableStateOf<DrillResultUi?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var shownAt by remember { mutableLongStateOf(System.currentTimeMillis()) }
    /** Bumped by every take (再说一次 too): the timer and the auto-advance belong to one take. */
    var attempt by remember { mutableIntStateOf(0) }
    var timerFrom by remember { mutableLongStateOf(0L) }
    val timeLeft = remember { mutableFloatStateOf(1f) }
    var finished by remember { mutableStateOf(false) }
    var stopping by remember { mutableStateOf(false) }
    var asked by remember { mutableStateOf(false) }

    val recPhase by recorder.phase.collectAsState()
    val levelState = recorder.level.collectAsState()
    val liveState = recorder.partial.collectAsState()
    val levelOf = remember { { levelState.value } }
    val liveOf = remember { { liveState.value } }

    fun finish(done: Boolean) {
        if (finished) return
        finished = true
        val total = session.answers.size
        // Written at once (a tiny file, once a run): the set list reads it right after.
        app.repo.drills.finished(session.set.id, session.right, total, session.best)
        app.analytics.track("es.drill_end", mapOf(
            "set" to session.set.id, "answered" to total, "right" to session.right, "best_streak" to session.best,
            "duration_ms" to System.currentTimeMillis() - startedAt, "done" to done,
        ))
    }

    val finishState = rememberUpdatedState(::finish)
    DisposableEffect(Unit) {
        app.analytics.track("es.drill_start", mapOf("set" to session.set.id, "mode" to mode(), "timer" to timerSeconds))
        onDispose {
            recorder.release()
            if (session.answers.isNotEmpty()) finishState.value(false)
        }
    }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_STOP) {
        // Leaving the app: the take is thrown away; back in the app she taps 🎤 to say it again (the timer waits).
        recorder.cancel()
        timerFrom = 0L
    }

    // 下一个 (set below: the auto-advance after a right answer calls it).
    var goNext: () -> Unit = {}

    fun record(a: DrillResult, check: EsDrills.Check?, timedOut: Boolean, unclear: Set<String> = emptySet()) {
        val item = session.current ?: return
        val first = session.answer(a, check, System.currentTimeMillis() - shownAt) != null
        if (first) {
            app.analytics.track("es.drill_answer", mapOf(
                "set" to session.set.id, "tense" to item.tense, "result" to a.wire, "ms" to System.currentTimeMillis() - shownAt, "mode" to mode(),
            ))
        }
        if (a.ok) DrillChime.right() else if (a != DrillResult.SELF_WRONG) DrillChime.wrong()
        result = drillResultUi(item, a, check, unclear, timedOut)
        phase = DrillPhase.RESULT
        // A whole sentence right moves on by itself (the first take only): she keeps her rhythm.
        if (first && a == DrillResult.RIGHT) {
            val at = attempt
            scope.launch {
                delay(AUTO_NEXT_MS)
                // Not while she is away: back in the app, the result waits for 下一个.
                if (attempt == at && phase == DrillPhase.RESULT && session.index == index && foreground()) goNext()
            }
        }
    }

    fun startTake() {
        notice = null
        // In the background (she left during a delay or a prompt): no microphone; she taps 🎤 开始说 when back.
        if (!foreground()) return
        if (recorder.start()) {
            timerFrom = System.currentTimeMillis()
        } else {
            selfMode = true
            notice = DrillZh.NO_TRANSCRIPT
            timerFrom = System.currentTimeMillis()
        }
    }

    val askMic = rememberMicPermission { granted ->
        app.analytics.track("es.mic_permission", mapOf("granted" to granted))
        if (granted) startTake() else {
            selfMode = true
            notice = DrillZh.MIC_DENIED
            timerFrom = System.currentTimeMillis()
        }
    }

    fun begin() {
        attempt += 1
        phase = DrillPhase.PROMPT
        timeLeft.floatValue = 1f
        if (selfMode) {
            timerFrom = System.currentTimeMillis()
            return
        }
        if (EsRecorder.hasPermission(context)) startTake()
        else if (!asked) { asked = true; askMic() }
        else { selfMode = true; notice = DrillZh.MIC_DENIED; timerFrom = System.currentTimeMillis() }
    }

    /** ⏹ 说完了 or the time ran out: stop, transcribe, check. */
    fun stopTake(timedOut: Boolean) {
        if (stopping || !recorder.recording) return
        val item = session.current ?: return
        stopping = true
        timerFrom = 0L
        phase = DrillPhase.CHECKING
        scope.launch {
            val t = try { app.safely("drill take") { recorder.stop() } } finally { stopping = false }
            if (session.current?.id != item.id) return@launch
            val out = t?.let { drillOutcome(it.transcript, item, timedOut) }
            if (out == null) {
                // No words came back: she judges herself (offline: for the rest of the set).
                if (t?.transcript == EsTranscript.Offline || t?.transcript == EsTranscript.SignedOut) selfMode = true
                notice = DrillZh.NO_TRANSCRIPT
                result = drillResultUi(item, DrillResult.SELF_WRONG, null)
                phase = DrillPhase.SELF_REVEAL
                return@launch
            }
            val unclear = (t.transcript as? EsTranscript.Text)?.unclear?.toSet().orEmpty()
            record(out.first, out.second, timedOut, unclear)
        }
    }
    androidx.compose.runtime.SideEffect { recorder.onLimit = { scope.launch { stopTake(timedOut = false) } } }

    fun reveal(timedOut: Boolean) {
        val item = session.current ?: return
        recorder.cancel()
        timerFrom = 0L
        if (selfMode) {
            result = drillResultUi(item, DrillResult.SELF_WRONG, null, timedOut = timedOut)
            phase = DrillPhase.SELF_REVEAL
        } else {
            // 不会，看答案: a miss, no buzz.
            record(DrillResult.SELF_WRONG, null, timedOut)
        }
    }

    fun goNextImpl() {
        recorder.cancel()
        notice = null
        result = null
        session.next()
        index = session.index
        if (session.done) {
            finish(true)
            phase = DrillPhase.DONE
            return
        }
        shownAt = System.currentTimeMillis()
        begin()
    }
    goNext = { goNextImpl() }

    LaunchedEffect(Unit) {
        if (session.done) phase = DrillPhase.DONE else begin()
        recorder.prefetch()
    }

    // The timer of the current take (none when timerSeconds = 0); time up → the take is checked as it is.
    LaunchedEffect(timerFrom, attempt) {
        val from = timerFrom
        if (timerSeconds <= 0 || from == 0L) return@LaunchedEffect
        val total = timerSeconds * 1000L
        while (true) {
            val left = 1f - (System.currentTimeMillis() - from).toFloat() / total
            timeLeft.floatValue = left.coerceAtLeast(0f)
            if (left <= 0f) break
            delay(100)
        }
        if (phase != DrillPhase.PROMPT) return@LaunchedEffect
        if (recorder.recording) stopTake(timedOut = true) else reveal(timedOut = true)
    }

    val item = session.current
    DrillScreen(
        DrillUi(
            setTitle = session.set.title,
            phase = phase,
            index = index.coerceAtMost((session.items.size - 1).coerceAtLeast(0)),
            total = session.items.size,
            streak = session.streak,
            prompt = item?.let { DrillPromptUi(it.zh, it.verb, if (session.set.hideTense) null else it.tenseOf.zh) },
            selfMode = selfMode,
            recording = recPhase == EsRecorder.Phase.RECORDING,
            timer = timerSeconds,
            timeLeft = { timeLeft.floatValue },
            levelOf = levelOf,
            liveOf = liveOf,
            result = result,
            notice = notice,
            last = session.index >= session.items.size - 1,
            done = if (phase == DrillPhase.DONE) DrillDoneUi(session.right, session.answers.size, session.best, session.missed().map { it.zh to EsDrills.sentence(it) }) else null,
        ),
        DrillActions(
            onBack = onBack,
            onStart = { begin() },
            onStop = { stopTake(timedOut = false) },
            onReveal = { reveal(timedOut = false) },
            onSelf = { right ->
                val a = if (right) DrillResult.SELF_RIGHT else DrillResult.SELF_WRONG
                val it = session.current
                if (it != null && session.answer(a, null, System.currentTimeMillis() - shownAt) != null) {
                    app.analytics.track("es.drill_answer", mapOf("set" to session.set.id, "tense" to it.tense, "result" to a.wire, "ms" to System.currentTimeMillis() - shownAt, "mode" to mode()))
                }
                if (right) DrillChime.right()
                goNextImpl()
            },
            onOverrule = {
                session.overrule()?.let { a ->
                    result = result?.copy(result = a.result, saidAs = null, missing = null)
                    app.analytics.track("es.drill_overruled", mapOf("set" to session.set.id, "tense" to a.item.tense))
                }
            },
            onAgain = { begin() },
            onNext = { goNextImpl() },
            onRetryMissed = { onReplace(DrillSession(session.set, session.missed())) },
            onRestart = { onReplace(DrillSession(session.set)) },
        ),
    )
}

/** The auto-advance after a whole sentence right. */
private const val AUTO_NEXT_MS = 1_600L
