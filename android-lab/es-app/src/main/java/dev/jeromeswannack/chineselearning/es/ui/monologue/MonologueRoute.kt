package dev.jeromeswannack.chineselearning.es.ui.monologue

import androidx.activity.compose.BackHandler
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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.audio.EsRecorder
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.audio.rememberMicPermission
import dev.jeromeswannack.chineselearning.es.ui.roleplay.unsureWords
import dev.jeromeswannack.chineselearning.es.ui.takeVia
import dev.jeromeswannack.chineselearning.lab.core.StudyDay
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.util.UUID

/**
 * 一分钟独白 wired to the app: today's topic (the same rotation as the server, offline), a take of up to 75 s on the
 * shared [EsRecorder] (Soniox live, Spanish hints; the meter and her words as she speaks), then the take is kept on
 * the phone ([MonologueStore], the outbox) and uploaded: the server keeps the recording, computes the fluency and
 * asks Claude for the feedback (one request, ~10–30 s). Offline, the take waits and goes up when the screen is next
 * opened online (or 上传 on its row). Her history comes from the server (+ what is still on the phone) with the
 * words-per-minute trend and "听听进步" (a week ago against her latest).
 */
@Composable
fun MonologueRoute(app: EsApp, onExit: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val backend = remember { ApiMonologueBackend(app.repo.api) }
    val store = remember { MonologueStore(context.filesDir) }
    val recorder = remember {
        EsRecorder(context.applicationContext, app.repo.api, app.scope, languageHints = listOf("es"), maxTakeMs = MonologueZh.MAX_MS)
    }
    val zone = remember { ZoneId.systemDefault() }
    val today = remember { StudyDay.key(System.currentTimeMillis(), app.repo.rolloverHour, zone) }
    var skip by remember { mutableStateOf(0) }
    var ui by remember { mutableStateOf(MonologueHomeUi(topic = MonologueZh.topicFor(today), offline = !EsRecorder.isOnline(context))) }
    var server by remember { mutableStateOf<List<MonologueDto>?>(null) }
    var result by remember { mutableStateOf<MonologueResultUi?>(null) }
    var startedAt by remember { mutableStateOf(0L) }
    var stopping by remember { mutableStateOf(false) }
    var playingId by remember { mutableStateOf<String?>(null) }
    val playingMine by recorder.playing.collectAsState()
    val phase by recorder.phase.collectAsState()
    val levelState = recorder.level.collectAsState()
    val liveState = recorder.partial.collectAsState()

    DisposableEffect(Unit) { onDispose { recorder.release() } }
    // Leaving the app mid-take throws the take away: nothing records in the background.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        if (recorder.recording) {
            recorder.cancel()
            ui = ui.copy(phase = RecPhase.IDLE)
        }
        recorder.stopPlayback()
    }
    LaunchedEffect(playingMine) { if (!playingMine) playingId = null }

    fun historyNow() = MonologueRules.history(server, store.all())

    suspend fun refresh() {
        val online = EsRecorder.isOnline(context)
        ui = ui.copy(offline = !online, historyLoading = online, history = if (online) ui.history else historyNow().takeIf { it.isNotEmpty() })
        if (!online) return
        val list = try {
            backend.list()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
        if (list != null) server = list
        ui = ui.copy(history = if (list != null || server != null) historyNow() else historyNow().takeIf { it.isNotEmpty() }, historyLoading = false)
    }

    fun resultOf(dto: MonologueDto, notice: String? = null): MonologueResultUi {
        val fb = dto.feedback
        val added = dto.added.toSet()
        return MonologueResultUi(
            id = dto.id,
            topic = MonologueZh.topic(dto.topic_id),
            whenLabel = MonologueRules.whenLabel(dto.recorded_at, zone),
            status = dto.status,
            fluency = dto.fluency,
            transcript = dto.transcript.orEmpty(),
            unsure = dto.unsure,
            overall = fb?.overall.orEmpty(),
            items = fb?.corrections.orEmpty().mapIndexed { i, c -> CorrectionItemUi(c, if (i in added) CardAdd.ADDED else CardAdd.IDLE) },
            notice = notice ?: if (dto.status == "ready") null else (dto.error ?: MonologueZh.FAILED),
            canRetry = dto.status != "ready",
            canPlay = dto.has_audio || store.fileOf(dto.id).exists(),
        )
    }

    /** A pending answer (another request is analysing it): read it again a few times. */
    suspend fun waitReady(id: String): MonologueDto? {
        repeat(10) {
            delay(3_000)
            val d = runCatching { backend.detail(id) }.getOrNull()
            if (d != null && d.status != "pending") return d
        }
        return null
    }

    /** Sends one take (or 重试 / 上传 of one waiting) and shows what came back. Returns the outcome's result screen, or null + a notice. */
    suspend fun send(entry: LocalMonologue, show: Boolean) {
        val file = store.fileOf(entry.id)
        val outcome = try {
            if (entry.uploaded) backend.retry(entry.id) else backend.upload(entry, file)
        } catch (e: CancellationException) {
            throw e
        } catch (e: UnauthorizedException) {
            ui = ui.copy(phase = RecPhase.IDLE, notice = MonologueZh.SIGNED_OUT, noticeKind = NoticeKind.Warning)
            return
        } catch (e: IOException) {
            // No connection, or the answer was lost (a resend of the same id is safe: the server answers with the one it has).
            app.analytics.track("es.monologue_feedback", mapOf("result" to "offline", "corrections" to 0, "wpm" to -1, "pauses" to -1))
            ui = ui.copy(phase = RecPhase.IDLE, notice = MonologueZh.OFFLINE_SAVED, noticeKind = NoticeKind.Info)
            if (show) result = null
            return
        }
        val dto: MonologueDto? = when (outcome) {
            is MonologueOutcome.Ready -> outcome.monologue
            is MonologueOutcome.Busy -> waitReady(entry.id)
            is MonologueOutcome.Failed -> null
            is MonologueOutcome.Refused -> {
                store.update(entry.id) { it.copy(refused = outcome.message ?: MonologueZh.FAILED_SHORT) }
                null
            }
        }
        // Only an answer that carries the monologue means the server has the recording (a 429 / bodiless 5xx: it stays
        // in the outbox and goes up again later).
        if (MonologueWire.storedOnServer(outcome)) store.update(entry.id) { it.copy(uploaded = true) }
        app.analytics.track("es.monologue_feedback", mapOf(
            "result" to if (dto?.status == "ready") "ok" else "failed",
            "corrections" to (dto?.feedback?.corrections?.size ?: 0),
            "wpm" to (dto?.fluency?.wpm ?: -1),
            "pauses" to (dto?.fluency?.pauses ?: -1),
        ))
        ui = ui.copy(phase = RecPhase.IDLE)
        if (dto != null && dto.status == "ready") {
            if (show) result = resultOf(dto)
            ui = ui.copy(notice = null)
        } else {
            val msg = (outcome as? MonologueOutcome.Failed)?.message ?: (outcome as? MonologueOutcome.Refused)?.message ?: MonologueZh.FAILED
            if (show) {
                val d = runCatching { backend.detail(entry.id) }.getOrNull()
                result = d?.let { resultOf(it, msg) } ?: result?.copy(notice = msg, retrying = false)
            }
            if (!show || result == null) ui = ui.copy(notice = msg, noticeKind = NoticeKind.Warning)
        }
        refresh()
    }

    /** What waited on the phone goes up when the screen opens online (one at a time; offline: stays). */
    suspend fun sendWaiting() {
        for (entry in store.pending()) {
            if (!EsRecorder.isOnline(context)) return
            send(entry, show = false)
        }
    }

    LaunchedEffect(Unit) {
        refresh()
        if (store.pending().isNotEmpty() && EsRecorder.isOnline(context)) sendWaiting()
    }

    // The take's clock (ten times a second while recording).
    LaunchedEffect(phase, startedAt) {
        while (phase == EsRecorder.Phase.RECORDING) {
            ui = ui.copy(elapsedMs = System.currentTimeMillis() - startedAt)
            delay(200)
        }
    }

    fun stopTake() {
        if (stopping || !recorder.recording) return
        stopping = true
        ui = ui.copy(phase = RecPhase.TRANSCRIBING)
        scope.launch {
            val take = try {
                app.safely("monologue take") { recorder.stop() }
            } finally {
                stopping = false
            }
            if (take == null) {
                ui = ui.copy(phase = RecPhase.IDLE, notice = MonologueZh.MIC_FAILED, noticeKind = NoticeKind.Warning)
                app.analytics.track("es.monologue_take", mapOf("duration_ms" to 0, "via" to "none", "result" to "failed"))
                return@launch
            }
            val via = takeVia(take.transcript)
            if (MonologueRules.tooShort(take.durationMs) || take.transcript == EsTranscript.Silent) {
                take.file.delete()
                val short = MonologueRules.tooShort(take.durationMs)
                ui = ui.copy(phase = RecPhase.IDLE, notice = if (short) MonologueZh.TOO_SHORT else MonologueZh.SILENT, noticeKind = NoticeKind.Info)
                app.analytics.track("es.monologue_take", mapOf("duration_ms" to take.durationMs, "via" to via, "result" to if (short) "too_short" else "silent"))
                return@launch
            }
            val text = (take.transcript as? EsTranscript.Text)
            val entry = store.add(
                LocalMonologue(
                    id = UUID.randomUUID().toString(),
                    topicId = ui.topic.id,
                    studyDay = today,
                    recordedAt = Instant.now().toString(),
                    durationMs = take.durationMs,
                    transcript = text?.text,
                    unsure = text?.let { unsureWords(it.text, it.unclear) }.orEmpty(),
                ),
                take.file,
            )
            val online = EsRecorder.isOnline(context)
            app.analytics.track("es.monologue_take", mapOf("duration_ms" to take.durationMs, "via" to via, "result" to if (online) "sent" else "queued"))
            if (!online) {
                ui = ui.copy(phase = RecPhase.IDLE, notice = MonologueZh.OFFLINE_SAVED, noticeKind = NoticeKind.Info, history = historyNow())
                return@launch
            }
            ui = ui.copy(phase = RecPhase.ANALYZING, notice = null)
            send(entry, show = true)
        }
    }
    // 75 s: the recorder closed the microphone by itself — as if she tapped 说完了.
    androidx.compose.runtime.SideEffect { recorder.onLimit = { scope.launch { stopTake() } } }

    fun startTake() {
        recorder.stopPlayback()
        if (recorder.start()) {
            startedAt = System.currentTimeMillis()
            ui = ui.copy(phase = RecPhase.RECORDING, elapsedMs = 0, notice = null)
        } else {
            ui = ui.copy(notice = MonologueZh.MIC_FAILED, noticeKind = NoticeKind.Warning)
        }
    }

    val askMic = rememberMicPermission { granted ->
        app.analytics.track("es.mic_permission", mapOf("granted" to granted))
        if (granted) startTake() else ui = ui.copy(notice = MonologueZh.MIC_NEEDED, noticeKind = NoticeKind.Warning)
    }

    /** ▶ one of her recordings: the phone's copy, else downloaded with her session (offline and not here: a notice). */
    fun play(id: String, which: String) {
        if (playingId == id && playingMine) {
            recorder.stopPlayback()
            return
        }
        scope.launch {
            val local = store.fileOf(id)
            val file = if (local.exists()) local else {
                val cached = File(context.cacheDir, "es-monologue-play").apply { mkdirs() }.let { File(it, "$id.wav") }
                if (!cached.exists()) runCatching { backend.download(id, cached) }
                cached
            }
            val ok = file.exists() && recorder.play(file)
            playingId = if (ok) id else null
            app.analytics.track("es.monologue_play", mapOf("which" to which, "result" to if (ok) "ok" else "failed"))
            if (!ok) {
                if (result != null) result = result?.copy(notice = MonologueZh.PLAY_FAILED) else ui = ui.copy(notice = MonologueZh.PLAY_FAILED, noticeKind = NoticeKind.Warning)
            }
        }
    }

    fun openItem(h: HistoryItem) {
        recorder.stopPlayback()
        val local = store.all().firstOrNull { it.id == h.id }
        if (h.status == "local" || h.status == "refused") {
            val entry = local ?: return
            result = MonologueResultUi(
                id = h.id, topic = MonologueZh.topic(h.topicId), whenLabel = MonologueRules.whenLabel(h.recordedAt, zone), status = h.status,
                transcript = entry.transcript.orEmpty(), unsure = entry.unsure,
                notice = h.error ?: MonologueZh.WAITING_UPLOAD, canRetry = h.status == "local", canPlay = store.fileOf(h.id).exists(),
            )
            return
        }
        result = MonologueResultUi(id = h.id, topic = MonologueZh.topic(h.topicId), whenLabel = MonologueRules.whenLabel(h.recordedAt, zone), status = h.status, fluency = h.fluency, retrying = true)
        scope.launch {
            val d = runCatching { backend.detail(h.id) }.getOrNull()
            if (result?.id != h.id) return@launch
            result = if (d != null) resultOf(d) else result?.copy(retrying = false, notice = MonologueZh.HISTORY_OFFLINE)
        }
    }

    BackHandler(enabled = result != null) {
        recorder.stopPlayback()
        result = null
    }

    val r = result
    if (r != null) {
        MonologueResultScreen(
            r.copy(playing = playingMine && playingId == r.id),
            MonologueResultActions(
                onBack = {
                    recorder.stopPlayback()
                    result = null
                },
                onPlay = { play(r.id, if (r.whenLabel.isNotBlank() && ui.history?.firstOrNull()?.id == r.id) "latest" else "past") },
                onRetry = {
                    val entry = store.all().firstOrNull { it.id == r.id } ?: LocalMonologue(r.id, r.topic?.id.orEmpty(), today, "", 0, uploaded = true)
                    result = r.copy(retrying = true, notice = r.notice)
                    scope.launch { send(entry, show = true) }
                },
                onAdd = { i ->
                    val items = r.items.toMutableList()
                    if (i !in items.indices || items[i].add == CardAdd.ADDING || items[i].add == CardAdd.ADDED) return@MonologueResultActions
                    result = r.copy(items = items.also { it[i] = it[i].copy(add = CardAdd.ADDING) })
                    scope.launch {
                        val ok = try {
                            backend.addCard(r.id, i)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            false
                        }
                        app.analytics.track("es.monologue_card_added", mapOf("ok" to ok))
                        val now = result ?: return@launch
                        if (now.id != r.id) return@launch
                        result = now.copy(items = now.items.toMutableList().also { if (i in it.indices) it[i] = it[i].copy(add = if (ok) CardAdd.ADDED else CardAdd.FAILED) })
                        if (ok) app.safely("sync after card") { app.repo.sync() }
                    }
                },
                onDelete = {
                    recorder.stopPlayback()
                    scope.launch {
                        val local = store.all().firstOrNull { it.id == r.id }
                        val gone = if (local != null && !local.uploaded) true else runCatching { backend.delete(r.id) }.getOrDefault(false)
                        if (gone) {
                            store.remove(r.id)
                            server = server?.filter { it.id != r.id }
                            result = null
                            ui = ui.copy(history = historyNow())
                        } else {
                            result = result?.copy(notice = MonologueZh.HISTORY_OFFLINE)
                        }
                    }
                },
            ),
        )
        return
    }

    MonologueHomeScreen(
        ui.copy(playing = if (playingMine) playingId else null),
        levelOf = { levelState.value },
        liveOf = { liveState.value },
        actions = MonologueHomeActions(
            onBack = {
                recorder.cancel()
                onExit()
            },
            onNewTopic = {
                skip += 1
                ui = ui.copy(topic = MonologueZh.topicFor(today, skip))
            },
            onRecord = { if (EsRecorder.hasPermission(context)) startTake() else askMic() },
            onStop = { stopTake() },
            onOpen = { openItem(it) },
            onPlay = { id -> play(id, if (ui.history?.firstOrNull { it.status == "ready" }?.id == id) "latest" else "past") },
        ),
    )
}
