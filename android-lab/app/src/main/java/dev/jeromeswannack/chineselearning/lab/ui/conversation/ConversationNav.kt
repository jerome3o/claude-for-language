package dev.jeromeswannack.chineselearning.lab.ui.conversation

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.PickerDecks
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationPopups
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSessions
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSpeech
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.core.conversation.SpeakerRole
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationProposeBody
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSessionDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSummaryDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody
import dev.jeromeswannack.chineselearning.lab.data.api.SentenceChunkDto
import dev.jeromeswannack.chineselearning.lab.data.api.callListenSession
import dev.jeromeswannack.chineselearning.lab.data.api.checkStruggle
import dev.jeromeswannack.chineselearning.lab.data.api.checkSearching
import dev.jeromeswannack.chineselearning.lab.data.api.findConversationWord
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationDing
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationEngine
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationLexicon
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationListener
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationMic
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationStore
import dev.jeromeswannack.chineselearning.lab.data.conversation.KeptAudioRecorder
import dev.jeromeswannack.chineselearning.lab.data.conversation.ShownPopup
import dev.jeromeswannack.chineselearning.lab.data.conversation.notesForWord
import dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore
import dev.jeromeswannack.chineselearning.lab.ui.connections.factory
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.readers.AddWordActions
import dev.jeromeswannack.chineselearning.lab.ui.readers.AddWordSheet
import dev.jeromeswannack.chineselearning.lab.ui.readers.DeckChoice
import dev.jeromeswannack.chineselearning.lab.ui.study.CardTools
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.util.UUID

/** `/conversation` (the live screen, immersive), `/conversation/history`, `/conversation/history/:id` (web App.tsx). */
fun NavGraphBuilder.conversationGraph(nav: LabNav) {
    composable(Routes.route("/conversation")) { ConversationRoute(nav) }
    composable(Routes.route("/conversation/history")) {
        val app = nav.app
        var sessions by remember { mutableStateOf<List<ConversationSummaryDto>?>(null) }
        LaunchedEffect(Unit) {
            val list = app.safely("conversation list") { ConversationStore.list(app) } ?: emptyList()
            sessions = list
            app.analytics.track("conversation.open", mapOf("sessions" to list.size))
        }
        ConversationHistoryScreen(sessions, onBack = nav::back, onNew = { nav.open("/conversation") }, onOpen = { nav.open("/conversation/history/${Routes.seg(it)}") })
    }
    // 🔔 A call's popped words (the call review page's "Words that popped up").
    composable(Routes.route("/calls/{id}/words")) { entry ->
        val app = nav.app
        val id = entry.arguments?.getString("id").orEmpty()
        var words by remember { mutableStateOf<List<ConversationWordDto>?>(null) }
        LaunchedEffect(id) { words = app.safely("call words") { ConversationStore.callWords(app, id) } ?: emptyList() }
        words?.let { list ->
            ConversationWordsRoute(
                app, list, where = "call", title = "🔔 Words that popped up", onBack = nav::back, onRemove = { w -> words = list.filter { it.id != w.id } },
                target = ConversationProposeBody(call_id = id),
            )
        }
    }
    composable(Routes.route("/conversation/history/{id}")) { entry ->
        val app = nav.app
        val id = entry.arguments?.getString("id").orEmpty()
        var session by remember { mutableStateOf<ConversationSessionDto?>(null) }
        val scope = rememberCoroutineScope()
        LaunchedEffect(id) { session = app.safely("conversation") { ConversationStore.load(app, id) } }
        session?.let { s ->
            ConversationWordsRoute(
                app, s.words, where = "history",
                title = sessionTitle(ConversationSummaryDto(s.id, s.kind, s.call_id, s.started_at, s.ended_at, s.minutes, s.words.size, s.transcript != null, s.has_audio)),
                target = ConversationProposeBody(session_id = s.id),
                transcript = s.transcript?.map { (if (it.role == "me") "You  " else if (it.role == "them") "Them  " else "…  ") + it.text } ?: emptyList(),
                onBack = nav::back,
                onRemove = { w -> scope.launch { session = ConversationStore.removeWord(app, s.id, w.id) ?: s.copy(words = s.words.filter { it.id != w.id }) } },
                onDelete = { scope.launch { ConversationStore.remove(app, s.id); nav.back() } },
            )
        }
    }
}

/** The words of a conversation with + Add as card / ⚡ / ↑ Up next (web ConversationWordList). */
@Composable
fun ConversationWordsRoute(
    app: LabApp,
    words: List<ConversationWordDto>,
    where: String,
    title: String,
    onBack: () -> Unit,
    onRemove: (ConversationWordDto) -> Unit,
    transcript: List<String> = emptyList(),
    onHistory: (() -> Unit)? = null,
    onDelete: (() -> Unit)? = null,
    /** "✨ Make flashcards from this conversation": a session or a call (null = none). */
    target: ConversationProposeBody? = null,
) {
    val scope = rememberCoroutineScope()
    val cards = rememberConversationFlashcards(app, words, target, where)
    var notes by remember { mutableStateOf<Map<String, List<String>>>(emptyMap()) }
    var messages by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var adding by remember { mutableStateOf<ConversationWordDto?>(null) }
    LaunchedEffect(words) {
        notes = words.associate { it.hanzi to notesForWord(app, it.hanzi) }
    }
    val rows = words.map { WordRowUi(it, notes[it.hanzi], messages[it.id]) }
    ConversationAfterScreen(
        ConversationAfterUi(title, ConversationPopups.summaryLine(words.map { PopupReason.of(it.reason) }), rows, transcript),
        WordRowActions(
            onAdd = { adding = it },
            onBump = { r ->
                scope.launch {
                    val msg = BumpStore.bumpHanzi(app, listOf(r.word.hanzi), "conversation").message
                    messages = messages + (r.word.id to msg)
                    app.analytics.track("conversation.word_action", mapOf("action" to "bump", "where" to where, "reason" to r.word.reason))
                }
            },
            onUpNext = { r ->
                scope.launch {
                    val ids = r.noteIds.orEmpty().take(1)
                    if (ids.isEmpty()) return@launch
                    val msg = UpNextStore.add(app, ids, null, "conversation").message
                    messages = messages + (r.word.id to msg)
                    app.analytics.track("conversation.word_action", mapOf("action" to "up_next", "where" to where, "reason" to r.word.reason))
                }
            },
            onRemove = { w ->
                onRemove(w)
                app.analytics.track("conversation.word_action", mapOf("action" to "delete", "where" to where, "reason" to w.reason))
            },
        ),
        onBack = onBack, onHistory = onHistory, onDelete = onDelete,
        flashcards = cards?.let { c ->
            { ConversationFlashcardsCard(c.chosen, words, c.busy, c.error, c.done, onToggle = c::toggle, onMake = { scope.launch { c.propose() } }) }
        },
    )
    cards?.let { ConversationFlashcardsSheet(app, it) }
    adding?.let { w ->
        val tools = remember(app) { CardTools(app) }
        AddWordSheet(
            SentenceChunkDto(hanzi = w.hanzi, pinyin = w.pinyin, english = w.english),
            AddWordActions(
                sourceKey = "chats",
                alreadyHave = { h -> tools.decksHolding(h).isNotEmpty() },
                move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(tools, "add_chunk"),
                decks = { withContext(Dispatchers.IO) { PickerDecks.inQueueOrder(app.repo.dao.decks(), { it.studyPriority }, { it.createdAt }).map { DeckChoice(it.id, it.name, it.description) } } },
                isDuplicate = { deckId, h -> tools.deckHas(deckId, h) },
                add = { deckId, _ -> tools.addNote(deckId, NewNoteBody(w.hanzi, w.pinyin, w.english, sentence_clue = clueFor(w))) },
            ),
            onDismiss = { adding = null },
            onAdded = {
                app.analytics.track("conversation.word_action", mapOf("action" to "add", "where" to where))
                scope.launch { notes = notes + (w.hanzi to notesForWord(app, w.hanzi)) }
            },
            bumpSource = "conversation",
        )
    }
}

/** A heard sentence is a card's sentence clue only when it is short, clean and has the word (web clueFor). */
fun clueFor(w: ConversationWordDto): String? {
    val s = w.sentence.trim()
    if (s.isEmpty() || !s.contains(w.hanzi) || s.codePointCount(0, s.length) > 40) return null
    if (s.any { it in "/()（）[]【】|…_" }) return null
    return s
}

data class ConversationRouteUi(
    val start: ConversationStartUi = ConversationStartUi(),
    val live: ConversationLiveUi = ConversationLiveUi(),
    val ended: Boolean = false,
    val listening: Boolean = false,
    val session: ConversationSessionDto? = null,
)

class ConversationViewModel(private val app: LabApp) : ViewModel() {
    private val _ui = MutableStateFlow(
        ConversationRouteUi(
            start = ConversationStartUi(
                ding = ConversationStore.readSwitch(app, ConversationSessions.DING_KEY, true),
                keepTranscript = ConversationStore.readSwitch(app, ConversationSessions.KEEP_TRANSCRIPT_KEY, false),
                keepAudio = ConversationStore.readSwitch(app, ConversationSessions.KEEP_AUDIO_KEY, false),
            ),
        ),
    )
    val ui: StateFlow<ConversationRouteUi> = _ui
    private var engine: ConversationEngine? = null
    private var listener: ConversationListener? = null
    private var mic: ConversationMic? = null
    private var ticker: Job? = null
    private var popupFade: Job? = null
    private var network: Job? = null
    private var session: ConversationSessionDto? = null
    /** "🎙 Keep the audio": the recording being written (null = off / no recorder). */
    private var kept: KeptAudioRecorder? = null

    fun setCalibrate(on: Boolean) = _ui.update { it.copy(start = it.start.copy(calibrate = on)) }
    fun setDing(on: Boolean) { ConversationStore.writeSwitch(app, ConversationSessions.DING_KEY, on); _ui.update { it.copy(start = it.start.copy(ding = on)) } }
    fun setKeep(on: Boolean) { ConversationStore.writeSwitch(app, ConversationSessions.KEEP_TRANSCRIPT_KEY, on); _ui.update { it.copy(start = it.start.copy(keepTranscript = on)) } }
    fun setKeepAudio(on: Boolean) { ConversationStore.writeSwitch(app, ConversationSessions.KEEP_AUDIO_KEY, on); _ui.update { it.copy(start = it.start.copy(keepAudio = on)) } }
    fun micDenied() = _ui.update { it.copy(start = it.start.copy(starting = false, error = "The app can’t use the microphone. Allow it in Android’s settings and try again.")) }

    private fun show(p: ShownPopup) {
        _ui.update { it.copy(live = it.live.copy(popup = p, words = engine?.wordsSnapshot()?.size ?: 0)) }
        if (_ui.value.start.ding) ConversationDing.play()
        app.haptics.tick()
        app.analytics.track("conversation.popup", mapOf("where" to "table", "reason" to p.reason.wire, "status" to p.status.wire, "repeats" to p.repeats))
        popupFade?.cancel()
        popupFade = viewModelScope.launch {
            delay(ConversationPopups.POPUP_SHOW_MS)
            _ui.update { u -> if (u.live.popup?.id == p.id) u.copy(live = u.live.copy(popup = null)) else u }
        }
        persist(false)
    }

    fun start() {
        val opts = _ui.value.start
        _ui.update { it.copy(start = it.start.copy(starting = true, error = null)) }
        viewModelScope.launch {
            val lexicon = ConversationLexicon.load(app)
            val eng = ConversationEngine(
                lexicon, viewModelScope,
                checkStruggle = { app.repo.api.checkStruggle(it) },
                online = { app.online.value },
                findWord = { app.repo.api.findConversationWord(it) },
                searching = { app.repo.api.checkSearching(it) },
                onWordSearch = { e -> app.analytics.track("conversation.word_search", e.props("table")) },
                onPopup = { p -> viewModelScope.launch { show(p) } },
                onPopupUpdate = { p -> _ui.update { u -> if (u.live.popup?.id == p.id) u.copy(live = u.live.copy(popup = p)) else u }; persist(false) },
                onLine = { role, text, speaker -> _ui.update { it.copy(live = it.live.copy(line = LiveLine(text, role, speaker, false))) } },
                onCalibrated = { r ->
                    app.analytics.track("conversation.calibrated", mapOf("result" to r))
                    _ui.update { it.copy(live = it.live.copy(calibrating = false)) }
                },
                onStruggleCheck = { kind, showIt, outcome, ms -> app.analytics.track("conversation.struggle_check", mapOf("where" to "table", "kind" to kind, "show" to showIt, "outcome" to outcome, "ms" to ms)) },
            )
            engine = eng
            session = ConversationSessionDto(id = "conv_${UUID.randomUUID()}", kind = "table", started_at = Instant.now().toString())
            val l = ConversationListener(
                app.repo.api.http, viewModelScope, { app.repo.api.callListenSession() }, ConversationMic.RATE, diarize = true,
                onUtterance = { u -> eng.hear(u) },
                onPartial = { text, speaker ->
                    if (text.isNotEmpty()) _ui.update { it.copy(live = it.live.copy(line = LiveLine(text, ConversationSpeech.role(speaker, eng.me), speaker, true))) }
                },
                onState = { s, reason ->
                    _ui.update { it.copy(live = it.live.copy(stream = s)) }
                    app.analytics.track("conversation.listen_state", mapOf("where" to "table", "state" to s, "reason" to (reason ?: "none")))
                },
            )
            listener = l
            // The kept recording counts the same samples the listener does, so the lines' times point into it.
            val rec = if (opts.keepAudio) withContext(Dispatchers.IO) { KeptAudioRecorder.open(app.outbox.stageFile("conversation-${session!!.id}"), ConversationMic.RATE) } else null
            kept = rec
            eng.recording = rec != null
            val m = ConversationMic { pcm, n ->
                l.feed(pcm, n)
                rec?.write(pcm, n)
            }
            if (!m.start()) {
                rec?.cancel()
                kept = null
                micDenied()
                return@launch
            }
            mic = m
            if (app.online.value) l.start() else l.pause()
            network = viewModelScope.launch {
                app.online.collect { on -> if (on) l.resume() else if (l.state != "idle") l.pause() }
            }
            ticker = viewModelScope.launch { while (isActive) { delay(1000); eng.tick() } }
            app.analytics.track("conversation.start", mapOf("calibrate" to opts.calibrate, "ding" to opts.ding, "keep_transcript" to opts.keepTranscript, "keep_audio" to (rec != null)))
            if (opts.calibrate) {
                eng.startCalibration()
                viewModelScope.launch {
                    delay(ConversationEngine.CALIBRATION_MAX_MS)
                    if (eng.calibrating) eng.finishCalibration()
                }
            } else app.analytics.track("conversation.calibrated", mapOf("result" to "skipped"))
            _ui.update { it.copy(listening = true, start = it.start.copy(starting = false), live = ConversationLiveUi(calibrating = opts.calibrate, stream = l.state, recording = rec != null)) }
        }
    }

    fun skipCalibration() {
        engine?.takeIf { it.calibrating }?.finishCalibration()
    }

    fun swap(to: SpeakerRole) {
        val eng = engine ?: return
        val line = _ui.value.live.line ?: return
        eng.me = if (to == SpeakerRole.ME) ConversationSpeech.markAsMe(eng.me, line.speaker) else ConversationSpeech.markAsThem(eng.me, line.speaker, eng.speakersSeen)
        _ui.update { it.copy(live = it.live.copy(line = line.copy(role = to))) }
        app.analytics.track("conversation.swap_speaker", mapOf("to" to to.wire))
    }

    fun dismissPopup() = _ui.update { it.copy(live = it.live.copy(popup = null)) }

    private fun persist(ended: Boolean, after: (suspend () -> Unit)? = null) {
        val eng = engine ?: return
        val s = session ?: return
        val endedAt = if (ended) (s.ended_at ?: Instant.now().toString()) else s.ended_at
        val next = s.copy(
            ended_at = endedAt,
            minutes = ConversationSessions.minutes(s.started_at, endedAt ?: Instant.now().toString()),
            words = eng.wordsSnapshot(),
            transcript = if (_ui.value.start.keepTranscript || eng.recording) eng.transcript() else null,
        )
        session = next
        _ui.update { it.copy(session = next) }
        app.scope.launch {
            app.safely("conversation save") { ConversationStore.save(app, next, upload = ended) }
            after?.let { app.safely("conversation audio") { it() } }
        }
    }

    private fun release() {
        ticker?.cancel(); network?.cancel(); popupFade?.cancel()
        mic?.stop(); mic = null
        listener?.stop(); listener = null
    }

    fun stop() {
        release()
        val rec = kept
        kept = null
        viewModelScope.launch {
            engine?.collectLeftovers()
            val file = rec?.let { r -> withContext(Dispatchers.IO) { r.finish() } }
            val sid = session?.id
            if (file != null && sid != null) session = session?.copy(has_audio = true)
            // The recording is queued right after the session (the Outbox keeps order).
            persist(true, after = if (file != null && sid != null) ({ ConversationStore.saveAudio(app, sid, file, rec.mime) }) else null)
            val s = session
            val eng = engine
            if (s != null && eng != null) {
                val words = eng.wordsSnapshot()
                app.analytics.track("conversation.end", mapOf("where" to "table", "minutes" to s.minutes, "words" to words.size, "asked" to words.count { it.reason != "unknown" }, "searching" to words.count { it.reason == "searching" }))
            }
            _ui.update { it.copy(ended = true, listening = false, live = it.live.copy(popup = null)) }
        }
    }

    fun removeWord(w: ConversationWordDto) {
        engine?.removeWord(w.id)
        persist(_ui.value.ended)
    }

    override fun onCleared() {
        if (_ui.value.listening) {
            release()
            // Left mid-conversation: the words are saved, the half-made recording is not.
            kept?.cancel()
            kept = null
            persist(true)
        }
    }
}

@Composable
private fun ConversationRoute(nav: LabNav) {
    val app = nav.app
    val vm: ConversationViewModel = viewModel(factory = factory { ConversationViewModel(app) })
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> if (granted) vm.start() else vm.micDenied() }
    // Keep the screen on while it listens (the phone lies on the table).
    val view = LocalView.current
    DisposableEffect(ui.listening) {
        view.keepScreenOn = ui.listening
        onDispose { view.keepScreenOn = false }
    }
    when {
        ui.ended -> ConversationWordsRoute(
            app, ui.session?.words ?: emptyList(), where = "table", title = "After the conversation",
            onBack = nav::back, onRemove = vm::removeWord, onHistory = { nav.open("/conversation/history") },
            target = ui.session?.let { ConversationProposeBody(session_id = it.id) },
        )
        ui.listening -> ConversationLiveScreen(
            ui.live,
            ConversationLiveActions(onSkipCalibration = vm::skipCalibration, onSwap = vm::swap, onDismissPopup = vm::dismissPopup, onStop = vm::stop),
        )
        else -> {
            LaunchedEffect(Unit) { app.analytics.track("conversation.open", mapOf("sessions" to 0)) }
            ConversationStartScreen(
                ui.start,
                ConversationStartActions(
                    onBack = nav::back,
                    onCalibrate = vm::setCalibrate,
                    onDing = vm::setDing,
                    onKeep = vm::setKeep,
                    onKeepAudio = vm::setKeepAudio,
                    onStart = {
                        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) vm.start()
                        else permission.launch(Manifest.permission.RECORD_AUDIO)
                    },
                    onHistory = { nav.open("/conversation/history") },
                ),
            )
        }
    }
}
