package dev.jeromeswannack.chineselearning.lab.ui.shadow

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.shadow.Shadow
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/*
 * 🗣 Shadow — the loop (the web's components/shadow/useShadowLoop.ts; rules: core shadow/Shadow.kt, parity-tested;
 * docs/WATCH.md "Shadow"):
 *
 *   play line i (the screen's own audio: YouTube, the app voice, a 🎧 My audio clip) → it ends → the microphone opens
 *   by itself (hands-free) or waits for a tap on the big 🎤 → the take stops by itself (Shadow.shouldStop) or on a tap
 *   → checked like the Coach's "Practise saying it" (Shadow.take) → "You said" + a score → 🔁 · 🎤 · ➡, or straight on
 *   after a good take (Auto-advance).
 *
 * The take is the voice boxes' controller (rememberVoiceDictation: live Soniox, the upload fallback; the recorder opening
 * stops every clip on the PlaybackBus) — [ShadowSource.stopAudio] stops what isn't on the bus (the YouTube WebView) BEFORE
 * the microphone opens. Nothing is stored: per-line results live while the screen is open.
 */

/** One line for the loop: its Chinese and its length in the recording. */
data class ShadowLine(val zh: String, val durationMs: Long)

/** What a screen gives the loop. */
class ShadowSource(
    val surface: String,
    val count: Int,
    val line: (Int) -> ShadowLine?,
    /** Play line i; call `done` once its audio ended (or couldn't play). */
    val playLine: (Int, () -> Unit) -> Unit,
    /** Stop the line's audio now (before the microphone opens; leaving the loop). */
    val stopAudio: () -> Unit,
    /** The loop moved to line i. */
    val onLineChange: (Int) -> Unit = {},
)

/** The panel's state (stateless, so every state renders in screenshot tests). */
data class ShadowUi(
    val active: Boolean = false,
    val index: Int = 0,
    val count: Int = 0,
    /** playing | ready | listening | checking | result | failed | blocked */
    val phase: String = "ready",
    val finished: Boolean = false,
    val handsFree: Boolean = true,
    val autoAdvance: Boolean = false,
    val listenFirst: Boolean = false,
    val take: Shadow.Take? = null,
    val attempted: Boolean = false,
    val summary: Shadow.Summary = Shadow.Summary(0, 0, 0, 0),
    val liveFinal: String = "",
    val livePartial: String = "",
    val micEnabled: Boolean = true,
    val blockedNote: String? = null,
    val failure: String? = null,
)

class ShadowActions(
    val onMic: () -> Unit = {},
    val onHearAgain: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onDone: () -> Unit = {},
    /** hands_free | auto_advance | listen_first */
    val onPref: (String) -> Unit = {},
    val onRetryUpload: () -> Unit = {},
)

class ShadowLoop(val ui: ShadowUi, val actions: ShadowActions, val start: (Int) -> Unit, val goTo: (Int) -> Unit)

/** The loop's settings, remembered per device. */
class ShadowPrefs(context: Context) {
    private val p = context.getSharedPreferences("shadow", Context.MODE_PRIVATE)
    var handsFree: Boolean
        get() = p.getBoolean("hands_free", Shadow.handsFreeDefault("android"))
        set(v) = p.edit().putBoolean("hands_free", v).apply()
    var autoAdvance: Boolean
        get() = p.getBoolean("auto_advance", false)
        set(v) = p.edit().putBoolean("auto_advance", v).apply()
    var listenFirst: Boolean
        get() = p.getBoolean("listen_first", false)
        set(v) = p.edit().putBoolean("listen_first", v).apply()
}

@Composable
fun rememberShadowLoop(source: ShadowSource): ShadowLoop {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp
    val prefs = remember { ShadowPrefs(context) }
    val scope = rememberCoroutineScope()
    val src by rememberUpdatedState(source)
    val controller = rememberVoiceDictation("shadow_${source.surface}", autoSubmit = true)
    val dictation by controller.ui.collectAsState()

    var active by remember { mutableStateOf(false) }
    var index by remember { mutableIntStateOf(0) }
    var phase by remember { mutableStateOf("ready") }
    var finished by remember { mutableStateOf(false) }
    var handsFree by remember { mutableStateOf(prefs.handsFree) }
    var autoAdvance by remember { mutableStateOf(prefs.autoAdvance) }
    var listenFirst by remember { mutableStateOf(prefs.listenFirst) }
    val takes = remember { mutableStateMapOf<Int, Shadow.Take>() }
    val results = remember { mutableStateMapOf<Int, Shadow.LineResult>() }
    val attempted = remember { mutableStateMapOf<Int, Boolean>() }
    // Bumped on every move: a line's end / a scheduled step from before never acts.
    var gen by remember { mutableIntStateOf(0) }
    var pending by remember { mutableStateOf<Job?>(null) }
    var handsFreeTake by remember { mutableStateOf(false) }
    var reachedEnd by remember { mutableStateOf(false) }

    fun track(name: String, props: Map<String, Any?>) = app?.analytics?.track(name, props)

    lateinit var go: (Int) -> Unit

    val voice = rememberVoiceFirstActions(controller, value = "", onFill = {}) { answer ->
        val i = index
        val l = src.line(i) ?: return@rememberVoiceFirstActions
        val t = Shadow.take(answer.text, l.zh)
        val tries = (results[i]?.tries ?: 0) + 1
        takes[i] = t
        results[i] = Shadow.record(results[i], t.accepted, t.score)
        attempted[i] = true
        phase = "result"
        if (t.accepted) app?.haptics?.correct() else app?.haptics?.tick()
        track("shadow.take", mapOf("surface" to src.surface, "result" to t.state, "score" to Shadow.scoreBucket(t.score), "try" to tries, "hands_free" to handsFreeTake))
        when (Shadow.afterTake(i, src.count, Shadow.good(t.accepted, t.score), autoAdvance)) {
            "next" -> {
                val g = gen
                pending = scope.launch {
                    delay(Shadow.ADVANCE_DELAY_MS)
                    if (g == gen) go(i + 1)
                }
            }
            "done" -> { reachedEnd = true; finished = true }
        }
    }

    // A take that gave nothing: say so, count it as a go, report it once.
    LaunchedEffect(dictation.phase, dictation.failure) {
        if (dictation.phase == "failed" && active) {
            val i = index
            attempted[i] = true
            phase = "failed"
            track("shadow.take", mapOf("surface" to src.surface, "result" to CoachPractise.outcome(null, dictation.failure), "score" to 0, "try" to (results[i]?.tries ?: 0) + 1, "hands_free" to handsFreeTake))
        }
    }

    val micEnabled = CoachPractise.micEnabled(dictation.blocked)

    fun beginTake(free: Boolean) {
        val d = controller.ui.value
        if (d.busy || !CoachPractise.micEnabled(d.blocked)) return
        src.stopAudio()
        pending?.cancel()
        handsFreeTake = free
        phase = "ready"
        voice.say()
    }

    fun playCurrent(i: Int) {
        if (controller.ui.value.busy) controller.cancel()
        pending?.cancel()
        val g = ++gen
        phase = "playing"
        src.playLine(i) {
            scope.launch {
                if (g != gen) return@launch
                phase = "ready"
                if (handsFree) {
                    delay(Shadow.MIC_DELAY_MS)
                    if (g == gen) beginTake(true)
                }
            }
        }
    }

    go = { i ->
        if (i in 0 until src.count) {
            index = i
            finished = false
            src.onLineChange(i)
            playCurrent(i)
        }
    }

    // A hands-free take stops by itself: the live words have gone quiet, or the line's time is up.
    LaunchedEffect(dictation.phase == "listening") {
        if (dictation.phase != "listening") return@LaunchedEffect
        val startedAt = System.currentTimeMillis()
        var lastText = ""
        var lastAt = startedAt
        while (isActive) {
            delay(200)
            val d = controller.ui.value
            if (d.phase != "listening") break
            val heard = d.finalText + d.partialText
            val now = System.currentTimeMillis()
            if (heard != lastText) { lastText = heard; lastAt = now }
            val l = src.line(index) ?: break
            if (Shadow.shouldStop(now - startedAt, now - lastAt, heard, l.zh, l.durationMs)) { controller.stop(); break }
        }
    }

    DisposableEffect(Unit) { onDispose { gen++; pending?.cancel() } }

    val summary = Shadow.summary(results.values)
    val shownPhase = when {
        dictation.phase == "listening" -> "listening"
        dictation.phase == "finishing" -> "checking"
        !micEnabled && phase == "ready" -> "blocked"
        else -> phase
    }
    val ui = ShadowUi(
        active = active, index = index, count = source.count, phase = shownPhase, finished = finished,
        handsFree = handsFree, autoAdvance = autoAdvance, listenFirst = listenFirst,
        take = takes[index], attempted = attempted[index] == true, summary = summary,
        liveFinal = dictation.finalText, livePartial = dictation.partialText,
        micEnabled = micEnabled, blockedNote = CoachPractise.blockNote(dictation.blocked), failure = dictation.failure,
    )
    val actions = ShadowActions(
        onMic = {
            val d = controller.ui.value
            when {
                d.phase == "listening" -> controller.stop()
                d.phase == "finishing" -> Unit
                else -> { gen++; beginTake(false) }
            }
        },
        onHearAgain = { go(index) },
        onNext = {
            if (index + 1 < src.count) go(index + 1) else { reachedEnd = true; finished = true }
        },
        onDone = {
            gen++
            pending?.cancel()
            controller.cancel()
            src.stopAudio()
            if (active) track("shadow.done", mapOf("surface" to src.surface, "tried" to summary.tried, "average" to summary.average, "good" to summary.good, "takes" to summary.takes, "reached_end" to reachedEnd))
            active = false
        },
        onPref = { key ->
            val on = when (key) {
                "hands_free" -> (!handsFree).also { handsFree = it; prefs.handsFree = it }
                "auto_advance" -> (!autoAdvance).also { autoAdvance = it; prefs.autoAdvance = it }
                else -> (!listenFirst).also { listenFirst = it; prefs.listenFirst = it }
            }
            app?.haptics?.tick()
            track("shadow.pref", mapOf("pref" to key, "on" to on))
        },
        onRetryUpload = controller::retryUpload,
    )
    return ShadowLoop(
        ui,
        actions,
        start = { i ->
            if (src.count > 0) {
                reachedEnd = false
                active = true
                track("shadow.start", mapOf("surface" to src.surface, "hands_free" to handsFree, "listen_first" to listenFirst, "auto_advance" to autoAdvance))
                go(i.coerceIn(0, src.count - 1))
            }
        },
        goTo = { i -> go(i) },
    )
}
