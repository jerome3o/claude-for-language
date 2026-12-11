package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import dev.jeromeswannack.chineselearning.es.ui.capture.markCaptureUsed
import dev.jeromeswannack.chineselearning.es.ui.capture.putOffCapture
import dev.jeromeswannack.chineselearning.es.ui.capture.unsaidHomeUi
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
    onSpeaking: () -> Unit = {},
    onRolePlay: () -> Unit = {},
    onShadow: () -> Unit = {},
    onDrills: () -> Unit = {},
    onMonologue: () -> Unit = {},
    onErrors: () -> Unit = {},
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
                speakingDue = queue?.let { q -> speakingQueue(q).let { StudyQueue.counts(it.dueCards, it.reviewedNoteIds).total } },
                shadowSentences = app.safely("shadow count") { dev.jeromeswannack.chineselearning.es.ui.shadow.shadowItems(app).size },
            )
        }
    }
    // 一分钟独白: today's topic (the same rotation as the server; the study day turns at her rollover hour).
    val topic = remember(version) {
        val t = dev.jeromeswannack.chineselearning.es.ui.monologue.MonologueZh.topicFor(
            dev.jeromeswannack.chineselearning.lab.core.StudyDay.key(System.currentTimeMillis(), app.repo.rolloverHour, ZoneId.systemDefault()),
        )
        "今天：${t.zh}"
    }
    HomeScreen(
        ui.copy(unsaid = unsaid, monologueTopic = topic),
        HomeActions(
            onStudy = onStudy, onSettings = onSettings, onSignIn = onSignIn, onSync = { scope.launch { app.safely("sync") { app.repo.sync() } } },
            onCapture = onCapture, onCaptures = onCaptures, onRolePlay = onRolePlay,
            onCaptureUsed = { markCaptureUsed(app, it, true) }, onCaptureNotYet = { putOffCapture(app, it) },
            onSpeaking = onSpeaking,
            onShadow = onShadow, onDrills = onDrills,
            onMonologue = onMonologue, onErrors = onErrors,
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
