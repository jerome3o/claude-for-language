package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.EsAudio
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import dev.jeromeswannack.chineselearning.es.data.EsStudySession
import dev.jeromeswannack.chineselearning.es.ui.capture.markCaptureUsed
import dev.jeromeswannack.chineselearning.es.ui.capture.putOffCapture
import dev.jeromeswannack.chineselearning.es.ui.capture.unsaidHomeUi
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import kotlinx.coroutines.launch
import java.time.ZoneId

/*
 * The screens wired to the app: each route reads Room through EsRepository (offline-first) and hands a
 * plain data class to its stateless screen (which is what the screenshot tests render).
 */

@Composable
fun HomeRoute(
    app: EsApp,
    onStudy: () -> Unit,
    onSettings: () -> Unit,
    onSignIn: () -> Unit,
    onCapture: () -> Unit = {},
    onCaptures: () -> Unit = {},
) {
    val status by app.repo.status.collectAsState()
    val version by app.repo.dataVersion.collectAsState()
    // 「我没说出口的话」: counts + 今天用上了吗？ straight from the phone's capture store.
    val captureState by app.repo.captures.state.collectAsState()
    val unsaid = remember(captureState, version) {
        unsaidHomeUi(app.repo.captures.all(captureState), app.repo.captures.usedTimes(captureState), captureState.putOff, System.currentTimeMillis(), app.repo.rolloverHour, ZoneId.systemDefault())
    }
    var ui by remember { mutableStateOf(HomeUi()) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(version, status.running) {
        app.safely("home counts") {
            val queue = app.repo.todayQueue()
            val counts = queue?.let { StudyQueue.counts(it.dueCards, it.reviewedNoteIds) }
            ui = HomeUi(
                due = counts?.let { DueCounts(it.new + it.secondaryNew, it.learning, it.review) },
                reviewedToday = app.repo.reviewedToday(),
                syncLine = Zh.syncLine(status.running, status.lastSyncAt, status.unsynced, status.error, System.currentTimeMillis()),
                signedOut = status.signedOut,
            )
        }
    }
    HomeScreen(
        ui.copy(unsaid = unsaid),
        HomeActions(
            onStudy = onStudy, onSettings = onSettings, onSignIn = onSignIn, onSync = { scope.launch { app.safely("sync") { app.repo.sync() } } },
            onCapture = onCapture, onCaptures = onCaptures,
            onCaptureUsed = { markCaptureUsed(app, it, true) }, onCaptureNotYet = { putOffCapture(app, it) },
        ),
    )
}

/** Map a card + its note (+ its English gloss) to what the card shows (the Spanish app's use of the note columns). */
fun studyCardUi(card: QueueCard, note: NoteEntity?, english: String? = null): StudyCardUi = StudyCardUi(
    cardType = card.cardType,
    spanish = note?.hanzi.orEmpty(),
    meaning = note?.english.orEmpty(),
    explanation = note?.funFacts,
    sentence = note?.sentenceClue,
    hasAudio = !note?.audioUrl.isNullOrBlank(),
    english = english,
)

@Composable
fun StudyRoute(app: EsApp, onExit: () -> Unit) {
    val scope = rememberCoroutineScope()
    val audio = remember { EsAudio(app.repo) }
    val startedAt = remember { System.currentTimeMillis() }
    var reviews by remember { mutableStateOf(0) }
    var finished by remember { mutableStateOf(false) }
    // es.study_end: when the screen goes, done (no cards left) or back.
    val endState = androidx.compose.runtime.rememberUpdatedState(Triple(reviews, finished, startedAt))
    DisposableEffect(Unit) {
        onDispose {
            audio.stop()
            val (n, done, t0) = endState.value
            app.analytics.track("es.study_end", mapOf("reviews" to n, "duration_ms" to System.currentTimeMillis() - t0, "reason" to if (done) "done" else "back"))
        }
    }

    var session by remember { mutableStateOf<EsStudySession?>(null) }
    var notes by remember { mutableStateOf<Map<String, NoteEntity>>(emptyMap()) }
    var glosses by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var current by remember { mutableStateOf<QueueCard?>(null) }
    var ui by remember { mutableStateOf(StudyUi()) }
    var shownAt by remember { mutableStateOf(0L) }

    suspend fun play(card: QueueCard, key: String, auto: Boolean): Boolean {
        // A clip still downloading when the card changed is never started (stillWanted).
        val ok = runCatching { audio.play(key) { current?.id == card.id } }
        app.analytics.track("es.audio_play", mapOf("card_type" to card.cardType, "auto" to auto, "result" to if (ok.isSuccess) "ok" else "failed"))
        ok.exceptionOrNull()?.let { if (!auto) ui = ui.copy(audioError = EsRepository.userMessage(it)) }
        if (ok.isSuccess && !auto) ui = ui.copy(audioError = null)
        return ok.isSuccess
    }

    fun show(next: QueueCard?, s: EsStudySession) {
        current = next
        shownAt = System.currentTimeMillis()
        if (next == null) finished = true
        ui = if (next == null) StudyUi(done = true) else StudyUi(
            card = studyCardUi(next, notes[next.noteId], glosses[next.noteId]),
            intervals = CardScheduler.intervalPreviews(next.state, shownAt).map { Zh.interval(it.intervalText) },
            remaining = s.remaining,
        )
        // Listening cards play at once.
        if (next != null && next.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) {
            notes[next.noteId]?.audioUrl?.let { key -> scope.launch { play(next, key, auto = true) } }
        }
    }

    LaunchedEffect(Unit) {
        app.safely("study queue") {
            val now = System.currentTimeMillis()
            val queue = app.repo.todayQueue(now)
            if (queue == null) {
                ui = StudyUi(done = true)
                return@safely
            }
            notes = app.repo.notesById(queue.dueCards.map { it.noteId }.toSet())
            glosses = app.repo.englishGlosses(notes.keys)
            val counts = StudyQueue.counts(queue.dueCards, queue.reviewedNoteIds)
            app.analytics.track("es.study_start", mapOf("due" to counts.total, "new_cards" to counts.new + counts.secondaryNew))
            val s = EsStudySession(queue, StudyQueue.cutoff(now, ZoneId.systemDefault(), app.repo.rolloverHour))
            session = s
            show(s.next(now), s)
        } ?: run { ui = StudyUi(done = true) }
    }

    StudyScreen(
        ui,
        StudyActions(
            onReveal = { ui = ui.copy(revealed = true) },
            onBack = onExit,
            onPlay = {
                val card = current ?: return@StudyActions
                val key = notes[card.noteId]?.audioUrl ?: return@StudyActions
                scope.launch { play(card, key, auto = false) }
            },
            onRate = { rating ->
                val card = current
                val s = session
                if (card != null && s != null) {
                    current = null
                    scope.launch {
                        val timeMs = System.currentTimeMillis() - shownAt
                        val saved = runCatching { app.repo.recordReview(card.id, rating, timeMs) }
                        val failure = saved.exceptionOrNull()
                        if (failure != null) {
                            if (failure is kotlinx.coroutines.CancellationException) throw failure
                            // Not saved: the card stays, the learner rates it again (reported, never a crash).
                            dev.jeromeswannack.chineselearning.lab.data.CrashLog.recordNonFatal(app, app.version, failure)
                            current = card
                            ui = ui.copy(error = Zh.STUDY_SAVE_FAILED)
                            return@launch
                        }
                        reviews += 1
                        app.analytics.track("es.card_rated", mapOf("rating" to rating, "card_type" to card.cardType, "queue" to card.queue, "time_ms" to timeMs))
                        s.rated(card, saved.getOrNull()?.state())
                        show(s.next(System.currentTimeMillis()), s)
                        // Upload in the background; offline it waits (and goes with the worker once online).
                        app.scope.launch { app.repo.pushEvents() }
                        app.scheduleBackgroundUpload()
                    }
                }
            },
        ),
    )
}

@Composable
fun SettingsRoute(app: EsApp, onBack: () -> Unit, onSignedOut: () -> Unit) {
    val status by app.repo.status.collectAsState()
    val scope = rememberCoroutineScope()
    var debugStatus by remember { mutableStateOf<String?>(null) }
    var debugSending by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Int?>(null) }

    fun signOut() {
        scope.launch {
            app.analytics.track("es.sign_out", mapOf("unsynced" to app.repo.unsynced().total))
            // Last upload while the session still works (nothing to send = nothing happens).
            app.safely("usage upload") { app.analytics.flush(app.repo.api) }
            app.safely("sign out") { app.repo.signOut() }
            onSignedOut()
        }
    }

    SettingsScreen(
        SettingsUi(
            name = app.prefs.userName,
            email = app.prefs.userEmail,
            version = app.version,
            syncLine = Zh.syncLine(status.running, status.lastSyncAt, status.unsynced, status.error, System.currentTimeMillis()),
            syncing = status.running,
            debugStatus = debugStatus,
            debugSending = debugSending,
            confirmSignOut = confirm,
        ),
        SettingsActions(
            onBack = onBack,
            onSync = { scope.launch { app.safely("sync") { app.repo.sync() } } },
            onSendDebugReport = {
                debugSending = true
                scope.launch {
                    debugStatus = try {
                        Zh.debugSent(app.debugReports.send().summary).also { app.analytics.track("es.debug_report", mapOf("ok" to true)) }
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        app.analytics.track("es.debug_report", mapOf("ok" to false))
                        Zh.debugFailed(EsRepository.userMessage(e))
                    }
                    debugSending = false
                }
            },
            onSignOut = {
                scope.launch {
                    val waiting = app.repo.unsynced().total
                    if (waiting > 0) confirm = waiting else signOut()
                }
            },
            onConfirmSignOut = { confirm = null; signOut() },
            onCancelSignOut = { confirm = null },
        ),
    )
}
