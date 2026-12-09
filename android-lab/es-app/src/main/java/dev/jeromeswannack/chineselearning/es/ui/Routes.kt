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
fun HomeRoute(app: EsApp, onStudy: () -> Unit, onSettings: () -> Unit, onSignIn: () -> Unit) {
    val status by app.repo.status.collectAsState()
    val version by app.repo.dataVersion.collectAsState()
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
    HomeScreen(ui, HomeActions(onStudy = onStudy, onSettings = onSettings, onSignIn = onSignIn, onSync = { scope.launch { app.safely("sync") { app.repo.sync() } } }))
}

/** Map a card + its note to what the card shows (the Spanish app's use of the note columns). */
fun studyCardUi(card: QueueCard, note: NoteEntity?): StudyCardUi = StudyCardUi(
    cardType = card.cardType,
    spanish = note?.hanzi.orEmpty(),
    meaning = note?.english.orEmpty(),
    explanation = note?.funFacts,
    sentence = note?.sentenceClue,
    hasAudio = !note?.audioUrl.isNullOrBlank(),
)

@Composable
fun StudyRoute(app: EsApp, onExit: () -> Unit) {
    val scope = rememberCoroutineScope()
    val audio = remember { EsAudio(app.repo) }
    DisposableEffect(Unit) { onDispose { audio.stop() } }
    var session by remember { mutableStateOf<EsStudySession?>(null) }
    var notes by remember { mutableStateOf<Map<String, NoteEntity>>(emptyMap()) }
    var current by remember { mutableStateOf<QueueCard?>(null) }
    var ui by remember { mutableStateOf(StudyUi()) }
    var shownAt by remember { mutableStateOf(0L) }

    fun show(next: QueueCard?, s: EsStudySession) {
        current = next
        shownAt = System.currentTimeMillis()
        ui = if (next == null) StudyUi(done = true) else StudyUi(
            card = studyCardUi(next, notes[next.noteId]),
            intervals = CardScheduler.intervalPreviews(next.state, shownAt).map { Zh.interval(it.intervalText) },
            remaining = s.remaining,
        )
        // Listening cards play at once.
        if (next != null && next.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) {
            notes[next.noteId]?.audioUrl?.let { key -> scope.launch { runCatching { audio.play(key) } } }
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
                val key = current?.let { notes[it.noteId]?.audioUrl } ?: return@StudyActions
                scope.launch {
                    try {
                        audio.play(key)
                        ui = ui.copy(audioError = null)
                    } catch (e: Exception) {
                        ui = ui.copy(audioError = EsRepository.userMessage(e))
                    }
                }
            },
            onRate = { rating ->
                val card = current
                val s = session
                if (card != null && s != null) {
                    current = null
                    scope.launch {
                        val updated = app.safely("record rating") { app.repo.recordReview(card.id, rating, System.currentTimeMillis() - shownAt) }
                        s.rated(card, updated?.state())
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
                        Zh.debugSent(app.debugReports.send().summary)
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (e: Exception) {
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
