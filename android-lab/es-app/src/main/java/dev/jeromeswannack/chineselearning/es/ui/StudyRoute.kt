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
import androidx.compose.ui.platform.LocalContext
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.EsAudio
import dev.jeromeswannack.chineselearning.es.audio.EsRecorder
import dev.jeromeswannack.chineselearning.es.audio.EsSoniox
import dev.jeromeswannack.chineselearning.es.audio.EsTake
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.audio.rememberMicPermission
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import dev.jeromeswannack.chineselearning.es.data.EsStudySession
import dev.jeromeswannack.chineselearning.lab.core.BuiltQueue
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import kotlinx.coroutines.launch
import java.time.ZoneId

/**
 * 首页 → 口语卡片: today's queue (the same `StudyQueue.build`) with only its Chinese → Spanish cards — but never a
 * brand-new word's: a NEW speaking card of a note she has never seen comes only when it is that note's lead card
 * (`BuiltQueue.leadCards`, or the note has no other card in today's queue) or it was bumped ⚡ (「我没说出口的话」
 * puts a capture's speaking card first); otherwise the word is introduced first in the normal session.
 */
fun speakingQueue(queue: BuiltQueue): BuiltQueue {
    val cardsOfNote = queue.dueCards.groupingBy { it.noteId }.eachCount()
    val bumped = queue.bumped.mapTo(HashSet()) { it.id }
    return queue.copy(dueCards = queue.dueCards.filter { c ->
        c.cardType == CardTypes.MEANING_TO_HANZI && (
            c.queue != dev.jeromeswannack.chineselearning.lab.core.CardQueue.NEW || c.noteId in queue.reviewedNoteIds || c.id in bumped ||
                queue.leadCards[c.noteId] == CardTypes.MEANING_TO_HANZI || cardsOfNote[c.noteId] == 1
            )
    })
}

/**
 * The speaking card's Soniox hints: Spanish ONLY. The answer is a Spanish sentence, and with an A2 accent a 'zh'
 * hint can turn her Spanish words into Chinese.
 */
val SPEAKING_HINTS = listOf("es")

/** What a take came to, as the card shows it: her words checked against the card's Spanish, or why there are none. */
fun heardUi(transcript: EsTranscript, expected: String): HeardUi = when (transcript) {
    is EsTranscript.Text -> HeardUi(text = transcript.text, check = EsAnswer.check(transcript.text, expected), unclear = transcript.unclear.toSet())
    EsTranscript.Offline -> HeardUi(problem = HeardProblem.OFFLINE)
    EsTranscript.Failed -> HeardUi(problem = HeardProblem.FAILED)
    EsTranscript.SignedOut -> HeardUi(problem = HeardProblem.SIGNED_OUT)
    // Nothing said: "没听到你说的话" (the check of nothing), never sent to be transcribed.
    EsTranscript.Silent -> HeardUi(check = EsAnswer.check("", expected))
}

/** The analytics' `via` of a take. */
fun takeVia(transcript: EsTranscript): String = when (transcript) {
    is EsTranscript.Text -> transcript.via
    EsTranscript.Offline -> "offline"
    EsTranscript.Failed -> "failed"
    EsTranscript.SignedOut -> "signed_out"
    EsTranscript.Silent -> "silent"
}

/**
 * The study session (all of today's cards, or — [speakingOnly] — only the speaking cards). Ratings are review
 * events (FSRS replay, :core) exactly as before; a speaking card's rating carries her transcribed words as the
 * event's `user_answer`. The take stays on the phone (the recorder's cache); it goes to the server only to be
 * transcribed when the live stream gave nothing, and is never stored there.
 */
@Composable
fun StudyRoute(
    app: EsApp,
    onExit: () -> Unit,
    speakingOnly: Boolean = false,
    /** 我的常见错误 → 专项练习: only these notes' cards (with [speakingOnly]: their speaking cards, bumped to today). */
    onlyNoteIds: Set<String>? = null,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val audio = remember { EsAudio(app.repo) }
    val recorder = remember { EsRecorder(context.applicationContext, app.repo.api, app.scope, languageHints = SPEAKING_HINTS).also { r -> r.beforeMic = { audio.stop() } } }
    val mode = if (speakingOnly) "speaking" else "all"
    val startedAt = remember { System.currentTimeMillis() }
    var reviews by remember { mutableStateOf(0) }
    var finished by remember { mutableStateOf(false) }
    // es.study_end: when the screen goes, done (no cards left) or back.
    val endState = androidx.compose.runtime.rememberUpdatedState(Triple(reviews, finished, startedAt))
    DisposableEffect(Unit) {
        onDispose {
            audio.stop()
            recorder.release()
            val (n, done, t0) = endState.value
            app.analytics.track("es.study_end", mapOf("reviews" to n, "duration_ms" to System.currentTimeMillis() - t0, "reason" to if (done) "done" else "back", "mode" to mode))
        }
    }

    var session by remember { mutableStateOf<EsStudySession?>(null) }
    var notes by remember { mutableStateOf<Map<String, NoteEntity>>(emptyMap()) }
    var glosses by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var current by remember { mutableStateOf<QueueCard?>(null) }
    var ui by remember { mutableStateOf(StudyUi(speakingOnly = speakingOnly)) }
    var shownAt by remember { mutableStateOf(0L) }
    var take by remember { mutableStateOf<EsTake?>(null) }

    val phase by recorder.phase.collectAsState()
    // The meter and her live words change ~10 times a second: read only inside the small composables that show them.
    val levelState = recorder.level.collectAsState()
    val liveState = recorder.partial.collectAsState()
    val levelOf = remember { { levelState.value } }
    val liveOf = remember { { liveState.value } }
    val playingMine by recorder.playing.collectAsState()
    var stopping by remember { mutableStateOf(false) }

    // Leaving the app (Home, a call, another app) throws the take away: nothing records or streams in the background.
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_STOP) {
        recorder.cancel()
        recorder.stopPlayback()
        audio.stop()
    }

    suspend fun play(card: QueueCard, key: String, auto: Boolean): Boolean {
        recorder.stopPlayback()
        // A clip still downloading when the card changed is never started (stillWanted).
        val ok = runCatching { audio.play(key) { current?.id == card.id && !recorder.recording } }
        app.analytics.track("es.audio_play", mapOf("card_type" to card.cardType, "auto" to auto, "result" to if (ok.isSuccess) "ok" else "failed"))
        ok.exceptionOrNull()?.let { if (!auto) ui = ui.copy(audioError = EsRepository.userMessage(it)) }
        if (ok.isSuccess && !auto) ui = ui.copy(audioError = null)
        return ok.isSuccess
    }

    fun show(next: QueueCard?, s: EsStudySession) {
        recorder.cancel()
        recorder.stopPlayback()
        take = null
        current = next
        shownAt = System.currentTimeMillis()
        if (next == null) finished = true
        ui = if (next == null) StudyUi(done = true, speakingOnly = speakingOnly) else StudyUi(
            card = studyCardUi(next, notes[next.noteId], glosses[next.noteId]),
            intervals = CardScheduler.intervalPreviews(next.state, shownAt).map { Zh.interval(it.intervalText) },
            remaining = s.remaining,
            speakingOnly = speakingOnly,
        )
        when (next?.cardType) {
            // Listening cards play at once.
            CardTypes.AUDIO_TO_HANZI -> notes[next.noteId]?.audioUrl?.let { key -> scope.launch { play(next, key, auto = true) } }
            // Speaking cards: the live key is minted ahead, so 🎤 starts streaming at once.
            CardTypes.MEANING_TO_HANZI -> recorder.prefetch()
        }
    }

    fun startTake() {
        val ok = recorder.start()
        ui = ui.copy(speak = ui.speak.copy(notice = if (ok) null else Zh.MIC_FAILED))
    }

    val askMic = rememberMicPermission { granted ->
        app.analytics.track("es.mic_permission", mapOf("granted" to granted))
        if (granted) {
            startTake()
        } else {
            // Refused for good ("don't ask again"): the system shows no prompt any more — offer the app's settings.
            val forGood = (context as? android.app.Activity)?.shouldShowRequestPermissionRationale(EsRecorder.PERMISSION) == false
            ui = ui.copy(speak = ui.speak.copy(notice = Zh.MIC_DENIED, noticeSettings = forGood))
        }
    }

    /** ⏹ 说完了 (or the take reached its minute): stop, transcribe, turn the card. Once per take. */
    fun stopTake() {
        if (stopping || !recorder.recording) return
        val card = current ?: return
        val expected = notes[card.noteId]?.hanzi.orEmpty()
        stopping = true
        scope.launch {
            val t = try {
                app.safely("speaking take") { recorder.stop() }
            } finally {
                stopping = false
            }
            if (current?.id != card.id) return@launch
            if (t == null) {
                ui = ui.copy(speak = ui.speak.copy(notice = Zh.MIC_NOTHING))
                return@launch
            }
            take = t
            val heard = heardUi(t.transcript, expected)
            app.analytics.track("es.speaking_take", mapOf(
                "via" to takeVia(t.transcript),
                "verdict" to (heard.check?.verdict?.wire ?: "none"),
                "duration_ms" to t.durationMs,
                "live_error" to EsSoniox.errorKind(t.liveError),
            ))
            ui = ui.copy(revealed = true, speak = ui.speak.copy(heard = heard, notice = null, noticeSettings = false))
        }
    }
    // A take ends by itself after a minute (EsRecorder.MAX_TAKE_MS): the card turns as if she tapped 说完了.
    androidx.compose.runtime.SideEffect { recorder.onLimit = { scope.launch { stopTake() } } }

    LaunchedEffect(Unit) {
        app.safely("study queue") {
            val now = System.currentTimeMillis()
            val built = app.repo.todayQueue(now)
            if (built == null) {
                ui = StudyUi(done = true, speakingOnly = speakingOnly)
                return@safely
            }
            val queue = (if (speakingOnly) speakingQueue(built) else built).let { q ->
                if (onlyNoteIds == null) q else q.copy(dueCards = q.dueCards.filter { it.noteId in onlyNoteIds })
            }
            notes = app.repo.notesById(queue.dueCards.map { it.noteId }.toSet())
            glosses = app.repo.englishGlosses(notes.keys)
            val counts = StudyQueue.counts(queue.dueCards, queue.reviewedNoteIds)
            app.analytics.track("es.study_start", mapOf("due" to counts.total, "new_cards" to counts.new + counts.secondaryNew, "mode" to mode))
            val s = EsStudySession(queue, StudyQueue.cutoff(now, ZoneId.systemDefault(), app.repo.rolloverHour))
            session = s
            show(s.next(now), s)
        } ?: run { ui = StudyUi(done = true, speakingOnly = speakingOnly) }
    }

    val shown = ui.copy(speak = ui.speak.copy(phase = when (phase) {
        EsRecorder.Phase.IDLE -> SpeakPhase.IDLE
        EsRecorder.Phase.RECORDING -> SpeakPhase.RECORDING
        EsRecorder.Phase.TRANSCRIBING -> SpeakPhase.TRANSCRIBING
    }, levelOf = levelOf, liveOf = liveOf, hasTake = take != null, playingMine = playingMine))

    StudyScreen(
        shown,
        StudyActions(
            onReveal = {
                recorder.cancel()
                ui = ui.copy(revealed = true)
            },
            onBack = onExit,
            onPlay = {
                val card = current ?: return@StudyActions
                val key = notes[card.noteId]?.audioUrl ?: return@StudyActions
                if (ui.revealed && card.cardType == CardTypes.MEANING_TO_HANZI) app.analytics.track("es.speaking_play", mapOf("which" to "model"))
                scope.launch { play(card, key, auto = false) }
            },
            onMic = {
                if (EsRecorder.hasPermission(context)) startTake() else askMic()
            },
            onStopSpeaking = { stopTake() },
            onOpenSettings = {
                runCatching {
                    context.startActivity(
                        android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", context.packageName, null))
                            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            },
            onPlayMine = {
                val t = take ?: return@StudyActions
                if (recorder.playing.value) {
                    recorder.stopPlayback()
                } else {
                    audio.stop()
                    if (recorder.play(t.file)) app.analytics.track("es.speaking_play", mapOf("which" to "mine"))
                }
            },
            onRetryTranscribe = {
                val t = take ?: return@StudyActions
                val card = current ?: return@StudyActions
                val expected = notes[card.noteId]?.hanzi.orEmpty()
                ui = ui.copy(speak = ui.speak.copy(heard = ui.speak.heard?.copy(retrying = true)))
                scope.launch {
                    val again = app.safely("speaking retry") { recorder.transcribe(t) } ?: t.copy(transcript = EsTranscript.Failed)
                    if (current?.id != card.id) return@launch
                    take = again
                    ui = ui.copy(speak = ui.speak.copy(heard = heardUi(again.transcript, expected)))
                }
            },
            onMore = { ui = ui.copy(speak = ui.speak.copy(more = !ui.speak.more)) },
            onRate = { rating ->
                val card = current
                val s = session
                if (card != null && s != null) {
                    current = null
                    recorder.cancel()
                    recorder.stopPlayback()
                    val said = take?.text
                    scope.launch {
                        val timeMs = System.currentTimeMillis() - shownAt
                        val saved = runCatching { app.repo.recordReview(card.id, rating, timeMs, userAnswer = said) }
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
