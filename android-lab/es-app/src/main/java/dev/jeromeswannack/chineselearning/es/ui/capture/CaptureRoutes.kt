package dev.jeromeswannack.chineselearning.es.ui.capture

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.EsAudio
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import dev.jeromeswannack.chineselearning.es.data.captures.Capture
import dev.jeromeswannack.chineselearning.es.data.captures.CaptureRecorder
import dev.jeromeswannack.chineselearning.es.data.captures.CaptureRules
import dev.jeromeswannack.chineselearning.es.data.captures.CaptureState
import dev.jeromeswannack.chineselearning.es.data.captures.CaptureStore
import dev.jeromeswannack.chineselearning.es.data.captures.CaptureTextDto
import dev.jeromeswannack.chineselearning.es.data.captures.captureJson
import dev.jeromeswannack.chineselearning.es.data.captures.errorOf
import dev.jeromeswannack.chineselearning.es.data.captures.transcribeCapture
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException
import java.time.ZoneId

/*
 * 「我没说出口的话」wired to the app: the capture input (typed or 🎤 said in Chinese), the list (今天的新句子 with ▶,
 * 今天用上了吗？, the ✓ count / streak), and what Home shows. Everything reads and writes the phone's CaptureStore
 * first (offline-first); uploads run in the background and again on every sync.
 */

/** A capture as a row (pure: the screenshot tests and the list use it). */
fun captureRowUi(c: Capture, nowMs: Long, rollover: Int, zone: ZoneId, expanded: Boolean = false): CaptureRowUi = CaptureRowUi(
    id = c.id,
    text = c.text,
    state = when {
        c.problem != null -> CaptureRowState.REFUSED
        c.awaitingTranscript -> CaptureRowState.AWAITING_TRANSCRIPT
        c.local -> CaptureRowState.LOCAL
        c.ready -> CaptureRowState.READY
        // Failed, or stuck pending (its job was lost): both offer 重试.
        c.status == Capture.STATUS_FAILED || c.stuck -> CaptureRowState.FAILED
        else -> CaptureRowState.PENDING
    },
    spanish = c.spanish,
    explanation = c.explanation,
    hasAudio = !c.audioUrl.isNullOrBlank(),
    used = c.used,
    whenLabel = CaptureZh.daysAgo(CaptureRules.daysSince(c, nowMs, rollover, zone)),
    problem = c.problem ?: if (c.stuck) CaptureStore.STUCK else c.error.takeIf { c.status == Capture.STATUS_FAILED },
    expanded = expanded,
)

/** Home's part (counts + the prompt), from the store's state ([usedTimes]: every ✓, CaptureStore.usedTimes). */
fun unsaidHomeUi(all: List<Capture>, usedTimes: List<Long>, putOff: Map<String, String>, nowMs: Long, rollover: Int, zone: ZoneId): UnsaidHomeUi = UnsaidHomeUi(
    today = CaptureRules.today(all, nowMs, rollover, zone).size,
    waiting = CaptureRules.waiting(all),
    used = CaptureRules.usedCount(usedTimes),
    streak = CaptureRules.streak(usedTimes, nowMs, rollover, zone),
    toAsk = CaptureRules.toAsk(all, nowMs, rollover, zone, putOff).map { captureRowUi(it, nowMs, rollover, zone) },
)

/**
 * Upload what waits and refresh the list (null = not signed in, or it failed). A 401 is the sync's to report
 * (the signed-out banner), never a crash here.
 */
suspend fun uploadCaptures(app: EsApp): dev.jeromeswannack.chineselearning.es.data.captures.CaptureSyncResult? {
    if (!app.repo.isSignedIn) return null
    return app.safely("captures sync") {
        try {
            app.repo.captures.sync(app.repo.api)
        } catch (e: dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException) {
            null
        }
    }
}

/** ✓ 用上了 / 还没 — from Home or the list. Kept on the phone at once, uploaded in the background. */
fun markCaptureUsed(app: EsApp, id: String, used: Boolean) {
    app.scope.launch {
        val store = app.repo.captures
        val c = store.all().firstOrNull { it.id == id }
        store.markUsed(id, used)
        if (used && c != null) {
            app.analytics.track("es.capture_used", mapOf("days" to CaptureRules.daysSince(c, System.currentTimeMillis(), app.repo.rolloverHour, ZoneId.systemDefault())))
        }
        uploadCaptures(app)
        app.scheduleBackgroundUpload()
    }
}

fun putOffCapture(app: EsApp, id: String) {
    app.scope.launch {
        app.repo.captures.putOff(id, CaptureRules.studyDayKey(System.currentTimeMillis(), app.repo.rolloverHour, ZoneId.systemDefault()))
    }
}

@Composable
fun CaptureInputRoute(app: EsApp, onBack: () -> Unit, onSaved: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val store = app.repo.captures
    val recorder = remember { CaptureRecorder(context.applicationContext, store.audioDir) }
    var ui by remember { mutableStateOf(CaptureInputUi()) }
    var kept by remember { mutableStateOf<File?>(null) }
    var usedMic by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose {
            recorder.cancel()
            // Left without saving: the recording goes with it.
            if (!saved) kept?.delete()
        }
    }
    LaunchedEffect(ui.recording) {
        while (ui.recording) {
            delay(1_000)
            ui = ui.copy(recordSeconds = ui.recordSeconds + 1)
            if (ui.recordSeconds * 1000L >= CaptureRecorder.MAX_MS) break
        }
    }

    fun startRecording() {
        try {
            recorder.start()
            ui = ui.copy(recording = true, recordSeconds = 0, notice = null)
        } catch (e: Exception) {
            dev.jeromeswannack.chineselearning.lab.data.CrashLog.recordNonFatal(app, app.version, e)
            ui = ui.copy(recording = false, notice = CaptureZh.MIC_FAILED, noticeKind = NoticeKind.Warning)
        }
    }

    fun stopRecording() {
        val file = recorder.stop()
        ui = ui.copy(recording = false)
        if (file == null) {
            ui = ui.copy(notice = CaptureZh.TOO_SHORT, noticeKind = NoticeKind.Warning)
            return
        }
        usedMic = true
        ui = ui.copy(transcribing = true, notice = null)
        scope.launch {
            val res = try {
                app.repo.api.transcribeCapture(file)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: IOException) {
                null // offline: the recording is kept and goes up with the capture
            } catch (e: Exception) {
                file.delete()
                ui = ui.copy(transcribing = false, notice = EsRepository.userMessage(e), noticeKind = NoticeKind.Warning)
                return@launch
            }
            when {
                res == null -> {
                    kept?.delete()
                    kept = file
                    ui = ui.copy(transcribing = false, recordingKept = true)
                }
                res.ok -> {
                    file.delete()
                    val heard = runCatching { captureJson.decodeFromString(CaptureTextDto.serializer(), res.body).text }.getOrDefault("").trim()
                    ui = ui.copy(transcribing = false, text = listOf(ui.text.trim(), heard).filter { it.isNotEmpty() }.joinToString(" "))
                }
                else -> {
                    file.delete()
                    ui = ui.copy(transcribing = false, notice = errorOf(res) ?: CaptureZh.TOO_SHORT, noticeKind = NoticeKind.Warning)
                }
            }
        }
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startRecording() else ui = ui.copy(notice = CaptureZh.MIC_DENIED, noticeKind = NoticeKind.Warning)
    }

    CaptureInputScreen(
        ui,
        CaptureInputActions(
            onText = { ui = ui.copy(text = it) },
            onMic = {
                when {
                    ui.recording -> stopRecording()
                    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> startRecording()
                    else -> permission.launch(Manifest.permission.RECORD_AUDIO)
                }
            },
            onRemoveRecording = {
                kept?.delete()
                kept = null
                ui = ui.copy(recordingKept = false)
            },
            onBack = onBack,
            onSave = {
                if (!ui.canSave) return@CaptureInputActions
                ui = ui.copy(saving = true)
                scope.launch {
                    val text = ui.text.trim()
                    val source = if (usedMic) "spoken" else "typed"
                    val saveResult = app.safely("capture save") {
                        if (text.isNotEmpty()) {
                            store.add(text, source)
                            kept?.delete()
                        } else {
                            store.add("", "spoken", audio = kept)
                        }
                    }
                    if (saveResult == null) {
                        ui = ui.copy(saving = false, notice = dev.jeromeswannack.chineselearning.es.ui.Zh.STUDY_SAVE_FAILED, noticeKind = NoticeKind.Error)
                        return@launch
                    }
                    saved = true
                    kept = null
                    // Up at once when there is a network; else the background upload / the next sync takes it.
                    app.scope.launch {
                        val r = uploadCaptures(app)
                        val offline = r == null || r.uploaded == 0
                        app.analytics.track("es.capture_saved", mapOf("source" to source, "offline" to offline))
                    }
                    app.scheduleBackgroundUpload()
                    onSaved()
                }
            },
        ),
    )
}

@Composable
fun CapturesRoute(app: EsApp, justSaved: Boolean, onBack: () -> Unit, onAdd: () -> Unit) {
    val scope = rememberCoroutineScope()
    val store = app.repo.captures
    val state: CaptureState by store.state.collectAsState()
    val audio = remember { EsAudio(app.repo) }
    var toggled by remember { mutableStateOf(mapOf<String, Boolean>()) }
    var confirm by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf(if (justSaved) CaptureZh.SAVED else null) }
    DisposableEffect(Unit) { onDispose { audio.stop() } }

    val all = store.all(state)
    val waiting = CaptureRules.waiting(all)
    // While something is on its way to Spanish: refresh every few seconds; a newly ready one pulls its card (+ bump).
    LaunchedEffect(waiting > 0) {
        var ready = store.all().count { it.ready }
        repeat(if (waiting > 0) POLLS else 1) {
            val r = uploadCaptures(app)
            val now = store.all()
            val readyNow = now.count { it.ready }
            if (readyNow > ready) {
                ready = readyNow
                app.scope.launch { app.safely("sync") { app.repo.sync() } }
            }
            if (CaptureRules.waiting(now) == 0) return@LaunchedEffect
            delay(if (r?.stoppedBy is IOException) 15_000 else 5_000)
        }
    }

    val nowMs = System.currentTimeMillis()
    val rollover = app.repo.rolloverHour
    val zone = ZoneId.systemDefault()
    val today = CaptureRules.today(all, nowMs, rollover, zone)
    val ui = CapturesUi(
        today = today.map { captureRowUi(it, nowMs, rollover, zone, expanded = toggled[it.id] ?: true) },
        earlier = CaptureRules.earlier(all, nowMs, rollover, zone).take(MAX_EARLIER).map { captureRowUi(it, nowMs, rollover, zone, expanded = toggled[it.id] ?: false) },
        toAsk = CaptureRules.toAsk(all, nowMs, rollover, zone, state.putOff).map { captureRowUi(it, nowMs, rollover, zone) },
        usedCount = CaptureRules.usedCount(store.usedTimes(state)),
        streak = CaptureRules.streak(store.usedTimes(state), nowMs, rollover, zone),
        notice = notice,
        confirmDelete = confirm,
    )

    CapturesScreen(
        ui,
        CapturesActions(
            onBack = onBack,
            onAdd = onAdd,
            onPlay = { id ->
                val key = all.firstOrNull { it.id == id }?.audioUrl ?: return@CapturesActions
                scope.launch {
                    val ok = runCatching { audio.play(key) }
                    app.analytics.track("es.capture_play", mapOf("result" to if (ok.isSuccess) "ok" else "failed"))
                    notice = ok.exceptionOrNull()?.let { EsRepository.userMessage(it) }
                }
            },
            onToggle = { id ->
                val isToday = today.any { it.id == id }
                toggled = toggled + (id to !(toggled[id] ?: isToday))
            },
            onUsed = { id, used -> markCaptureUsed(app, id, used) },
            onNotYet = { id -> putOffCapture(app, id) },
            onRetry = { id ->
                scope.launch {
                    val ok = try {
                        store.retry(app.repo.api, id)
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        notice = EsRepository.userMessage(e)
                        return@launch
                    }
                    notice = if (ok) null else CaptureZh.RETRY_FAILED
                }
            },
            onDelete = { id -> confirm = id },
            onCancelDelete = { confirm = null },
            onConfirmDelete = {
                val id = confirm ?: return@CapturesActions
                confirm = null
                app.scope.launch {
                    app.safely("capture delete") { store.delete(id) }
                    uploadCaptures(app)
                }
                app.scheduleBackgroundUpload()
            },
        ),
    )
}

/** ~5 minutes of refreshing while a capture is on its way (then the next visit / sync picks it up). */
private const val POLLS = 60
private const val MAX_EARLIER = 100
