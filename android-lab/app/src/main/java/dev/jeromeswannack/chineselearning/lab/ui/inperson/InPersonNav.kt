package dev.jeromeswannack.chineselearning.lab.ui.inperson

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaPlayer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.InPerson
import dev.jeromeswannack.chineselearning.lab.data.api.createInPersonGame
import dev.jeromeswannack.chineselearning.lab.data.api.deleteInPersonGame
import dev.jeromeswannack.chineselearning.lab.data.api.downloadInPersonAudio
import dev.jeromeswannack.chineselearning.lab.data.api.endInPersonGame
import dev.jeromeswannack.chineselearning.lab.data.api.inPersonBests
import dev.jeromeswannack.chineselearning.lab.data.api.inPersonGame
import dev.jeromeswannack.chineselearning.lab.data.api.inPersonGames
import dev.jeromeswannack.chineselearning.lab.data.api.joinInPersonGame
import dev.jeromeswannack.chineselearning.lab.data.api.newInPersonLink
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.inperson.InPersonRecorder
import dev.jeromeswannack.chineselearning.lab.data.inperson.PlayRoomSocket
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityActions
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityFeel
import dev.jeromeswannack.chineselearning.lab.ui.editor.LessonSpeaker
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/**
 * 🤝 Games in person (docs/IN_PERSON_GAMES.md) — the HOST's side in the Lab app: `/in-person` (pick a game,
 * past games) and `/in-person/:id` (QR / Copy / Share → the guest's web page; the game; 🎙 the recording;
 * the result). The guest is always the web page `/play#<token>`.
 */
fun NavGraphBuilder.inPersonGraph(nav: LabNav) {
    composable(Routes.route("/in-person")) { InPersonListRoute(nav) }
    composable(Routes.route("/in-person/{id}")) { entry -> InPersonGameRoute(nav, entry.arguments?.getString("id").orEmpty()) }
}

/** The guest link of a game made on this device in this run (only its hash is on the server). */
internal object InPersonLinks {
    private val links = mutableMapOf<String, String>()
    fun put(id: String, link: String) = synchronized(links) { links[id] = link }
    fun get(id: String): String? = synchronized(links) { links[id] }
}

/** The one recorder (a recording survives moving between screens). */
internal object InPersonRecorders {
    @Volatile private var r: InPersonRecorder? = null
    fun of(app: LabApp): InPersonRecorder = r ?: synchronized(this) { r ?: InPersonRecorder(app, app.outbox).also { r = it } }
}

// ------------------------------------------------------------------ the list

class InPersonListViewModel(private val app: LabApp) : ViewModel() {
    private val _ui = MutableStateFlow(InPersonListUi())
    val ui: StateFlow<InPersonListUi> = _ui

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            runCatching { app.repo.api.inPersonGames() }
                .onSuccess { g -> _ui.update { it.copy(games = g, loading = false, error = null) } }
                .onFailure { e -> _ui.update { it.copy(loading = false, error = if (!app.online.value) "You’re offline — games in person need the internet." else e.userMessage()) } }
            runCatching { app.repo.api.inPersonBests() }.onSuccess { b -> _ui.update { it.copy(bests = b.associateBy { x -> x.activityId }) } }
        }
    }

    fun start(activityId: String, record: Boolean, chineseOnly: Boolean = false, go: (String) -> Unit) {
        if (_ui.value.starting) return
        _ui.update { it.copy(starting = true, startError = null) }
        viewModelScope.launch {
            runCatching { app.repo.api.createInPersonGame(activityId, record, chineseOnly) }
                .onSuccess { r ->
                    InPersonLinks.put(r.game.id, InPerson.guestLink(r.app_url ?: DEFAULT_APP_URL, r.token))
                    app.analytics.track("in_person.start", mapOf("activity_kind" to r.game.kind, "record" to record, "chinese_only" to chineseOnly))
                    app.haptics.tick()
                    _ui.update { it.copy(starting = false) }
                    go(r.game.id)
                }
                .onFailure { e -> _ui.update { it.copy(starting = false, startError = if (!app.online.value) "You’re offline — an in-person game needs the internet on both phones." else e.userMessage()) } }
        }
    }

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = InPersonListViewModel(app) as T
    }

    companion object {
        /** Where the guest page is when the server didn't say (it always does). */
        const val DEFAULT_APP_URL = dev.jeromeswannack.chineselearning.lab.Config.WEB_URL
    }
}

@Composable
private fun InPersonListRoute(nav: LabNav) {
    val vm: InPersonListViewModel = viewModel(factory = InPersonListViewModel.Factory(nav.app))
    val ui by vm.ui.collectAsStateWithLifecycle()
    // 🕘 My game history in the games menu.
    val gameHistory = dev.jeromeswannack.chineselearning.lab.ui.calls.rememberGameHistoryUi(nav.app)
    val historyScope = androidx.compose.runtime.rememberCoroutineScope()
    InPersonListScreen(
        ui.copy(gameHistory = gameHistory),
        InPersonListActions(
            onBack = nav::back,
            onStart = { id, record, chineseOnly -> vm.start(id, record, chineseOnly) { gameId -> nav.open("/in-person/${Routes.seg(gameId)}") } },
            onOpen = { g -> nav.open("/in-person/${Routes.seg(g.id)}") },
            onCategory = { c, n -> nav.app.analytics.track("call.games_menu_open", mapOf("category" to c, "count" to n)) },
            onOpenGames = { historyScope.launch { dev.jeromeswannack.chineselearning.lab.ui.calls.loadGameHistory(nav.app) } },
        ),
    )
}

// ------------------------------------------------------------------ one game

class InPersonGameViewModel(private val app: LabApp, private val id: String) : ViewModel() {
    private val _ui = MutableStateFlow(InPersonGameUi(link = InPersonLinks.get(id)))
    val ui: StateFlow<InPersonGameUi> = _ui
    val speaker = LessonSpeaker(app, viewModelScope)
    private val recorder = InPersonRecorders.of(app)
    private var socket: PlayRoomSocket? = null
    private var player: MediaPlayer? = null
    /** The host stopped the recording on purpose: don't start it again by itself. */
    var recStopped = false
        private set

    /**
     * 🇬🇧 / 🎲 Chinese only & game feedback in person (docs/IN_PERSON_GAMES.md): in a scored game this phone's mic — ONE mic
     * in a room, hearing both people — streams for the English check (the stricter rule; the room writes the flags as
     * "someone"'s) and each finished round's ✓ / ● (the details land in the game's 🕘 history). Its own capture
     * ([MicTap]'s AudioRecord), beside the recording; started once the microphone may be used ([micAllowed]).
     */
    private val mic = dev.jeromeswannack.chineselearning.lab.data.calls.rtc.MicTap()
    private val check = dev.jeromeswannack.chineselearning.lab.data.calls.GameEnglishCheck(app, mic, viewModelScope, send = { a -> act(a) }, inPersonGameId = id)
    val englishState: StateFlow<String> = check.state
    val verdicts: StateFlow<Map<String, String>> = check.verdicts
    private var micAllowed = false

    /** The microphone may be used now (RECORD_AUDIO granted): listen while a scored game is played. */
    fun allowMic(granted: Boolean) {
        micAllowed = granted
        listen()
    }

    private fun listen() {
        val u = _ui.value
        val s = u.session
        val playing = u.lobby?.status == "playing" && s != null && !u.ended
        val scored = s != null && s.spec.kind != dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.ROLEPLAY && s.spec.kind != dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.REVIEW
        check.update(s, live = playing && scored, micOn = micAllowed, myId = InPerson.HOST, student = true)
    }

    init {
        viewModelScope.launch {
            runCatching { app.repo.api.inPersonGame(id) }
                .onSuccess { g ->
                    _ui.update { it.copy(game = g, ended = g.status == "ended", canPlay = g.has_audio || recorder.localFile(id).exists()) }
                    if (g.status != "ended") connect()
                }
                .onFailure { e -> _ui.update { it.copy(loadError = if (!app.online.value) "You’re offline — the game needs the internet." else e.userMessage()) } }
            runCatching { app.repo.api.inPersonBests() }.onSuccess { b -> _ui.update { it.copy(bests = b.associateBy { x -> x.activityId }) } }
        }
        viewModelScope.launch {
            recorder.recording.collect { r -> _ui.update { it.copy(recording = r == id, recordingSince = if (r == id) recorder.startedAtMs else it.recordingSince) } }
        }
    }

    private fun connect() {
        val s = PlayRoomSocket(
            join = { app.repo.api.joinInPersonGame(id) },
            http = app.repo.api.http,
            baseUrl = app.repo.api.baseUrl,
            scope = viewModelScope,
            onMessage = { msg ->
                viewModelScope.launch(Dispatchers.Main) {
                    when (msg) {
                        is InPerson.ServerMessage.Welcome -> _ui.update { it.copy(info = msg.game ?: it.info, lobby = msg.lobby, session = msg.session, ended = it.ended || msg.lobby.status == "ended") }
                        is InPerson.ServerMessage.State -> _ui.update { u ->
                            val prev = u.session
                            val next = msg.session
                            val keep = next != null && prev != null && prev.sessionId == next.sessionId && next.v < prev.v
                            u.copy(lobby = msg.lobby, session = if (keep) prev else next, ended = u.ended || msg.lobby.status == "ended")
                        }
                        else -> Unit
                    }
                    listen()
                }
            },
            onStatus = { open, fatal -> _ui.update { it.copy(connected = open, fatal = fatal ?: it.fatal) } },
            onEnded = {
                viewModelScope.launch {
                    check.release()
                    recStopped = true
                    recorder.stop()
                    app.scheduleBackgroundUpload()
                    val g = runCatching { app.repo.api.inPersonGame(id) }.getOrNull()
                    _ui.update { it.copy(ended = true, game = g ?: it.game, canPlay = it.canPlay || recorder.localFile(id).exists()) }
                }
            },
        )
        socket = s
        s.connect()
    }

    fun now(): Long = System.currentTimeMillis() + (socket?.clockOffset ?: 0L)

    fun act(a: ActivityAction) {
        val s = _ui.value.session ?: return
        socket?.send(InPerson.action(s.sessionId, a))
    }

    /**
     * A new link (POST /in-person/:id/link): the old link stops working AND whoever holds the seat is removed — the
     * room frees it. During the game the new QR opens in a sheet ([showInvite]).
     */
    fun newLink(showInvite: Boolean = false) {
        viewModelScope.launch {
            runCatching { app.repo.api.newInPersonLink(id) }
                .onSuccess { r ->
                    val link = InPerson.guestLink(r.app_url ?: InPersonListViewModel.DEFAULT_APP_URL, r.token)
                    InPersonLinks.put(id, link)
                    _ui.update { it.copy(link = link, inviteOpen = showInvite || it.inviteOpen) }
                    app.analytics.track("in_person.share", mapOf("method" to "new_link"))
                }
                .onFailure { e -> _ui.update { it.copy(fatal = e.userMessage()) } }
        }
    }

    fun closeInvite() = _ui.update { it.copy(inviteOpen = false) }

    fun startRecording(): Boolean {
        recStopped = false
        val ok = recorder.start(id)
        _ui.update { it.copy(recFailed = !ok) }
        return ok
    }

    fun stopRecording() {
        recStopped = true
        viewModelScope.launch { recorder.stop(); _ui.update { it.copy(canPlay = recorder.localFile(id).exists() || it.canPlay) }; app.scheduleBackgroundUpload() }
    }

    fun end() {
        viewModelScope.launch {
            check.release()
            recStopped = true
            recorder.stop()
            app.scheduleBackgroundUpload()
            socket?.send(InPerson.end())
            val session = _ui.value.session
            val final = runCatching { app.repo.api.endInPersonGame(id) }.getOrNull()
            socket?.close()
            val best = session?.let { dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.sessionBest(it.spec.kind, it.results) }
            val started = final?.started_at ?: _ui.value.game?.started_at
            app.analytics.track(
                "in_person.end",
                mapOf(
                    "activity_kind" to (final?.kind ?: session?.spec?.kind ?: "unknown"),
                    "rounds" to (session?.let { CallActivities.summary(it).played } ?: 0),
                    "stars" to (best?.stars ?: 0),
                    "recorded" to (_ui.value.game?.record == true),
                    "minutes" to (started?.let { ((System.currentTimeMillis() - it) / 60_000).toInt() } ?: 0),
                ),
            )
            _ui.update { it.copy(game = final ?: it.game?.copy(status = "ended"), ended = true, canPlay = it.canPlay || recorder.localFile(id).exists()) }
        }
    }

    fun play() {
        player?.let { p ->
            runCatching { p.stop(); p.release() }
            player = null
            _ui.update { it.copy(playing = false) }
            return
        }
        viewModelScope.launch {
            val local = recorder.localFile(id)
            val file = if (local.exists()) local else withContext(Dispatchers.IO) {
                val dest = File(app.cacheDir, "in-person-$id.m4a")
                runCatching { app.repo.api.downloadInPersonAudio(id, dest) }.getOrNull()?.let { dest }
            }
            if (file == null || !file.exists()) {
                _ui.update { it.copy(fatal = "Couldn’t load the recording — are you online?") }
                return@launch
            }
            runCatching {
                MediaPlayer().apply {
                    setDataSource(file.absolutePath)
                    setOnCompletionListener { release(); player = null; _ui.update { u -> u.copy(playing = false) } }
                    prepare()
                    start()
                }
            }.onSuccess { p ->
                player = p
                _ui.update { it.copy(playing = true) }
                app.analytics.track("in_person.audio_play", mapOf("where" to "result"))
            }
        }
    }

    fun delete(done: () -> Unit) {
        viewModelScope.launch {
            runCatching { app.repo.api.deleteInPersonGame(id) }.onSuccess {
                recorder.localFile(id).delete()
                done()
            }.onFailure { e -> _ui.update { it.copy(fatal = e.userMessage()) } }
        }
    }

    override fun onCleared() {
        check.release()
        socket?.close()
        runCatching { player?.release() }
        // Leaving the game stops the recording (it is kept and uploaded).
        app.scope.launch { recorder.stop(); app.scheduleBackgroundUpload() }
    }

    class Factory(private val app: LabApp, private val id: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = InPersonGameViewModel(app, id) as T
    }
}

@Composable
private fun InPersonGameRoute(nav: LabNav, id: String) {
    val vm: InPersonGameViewModel = viewModel(key = "in-person-$id", factory = InPersonGameViewModel.Factory(nav.app, id))
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) vm.startRecording()
    }
    fun record() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) vm.startRecording()
        else permission.launch(Manifest.permission.RECORD_AUDIO)
    }
    // 🎙 Record from the moment the game starts (the guest was told before Ready).
    val playing = ui.lobby?.status == "playing" && ui.session != null && !ui.ended
    LaunchedEffect(playing, ui.game?.record) {
        if (playing && ui.game?.record == true && !ui.recording && !vm.recStopped) record()
    }
    // 🇬🇧 / 🎲 The English check and game feedback listen once the microphone may be used (asked with the recording, or
    // here for a game that doesn't record).
    val listenPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> vm.allowMic(granted) }
    LaunchedEffect(playing) {
        if (!playing) return@LaunchedEffect
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) vm.allowMic(true)
        else if (ui.game?.record != true) listenPermission.launch(Manifest.permission.RECORD_AUDIO)
    }
    LaunchedEffect(ui.recording) { if (ui.recording) vm.allowMic(true) }
    val englishState by vm.englishState.collectAsStateWithLifecycle()
    val verdicts by vm.verdicts.collectAsStateWithLifecycle()
    // The recording clock ticks once a second.
    var tick by remember { mutableLongStateOf(0L) }
    LaunchedEffect(ui.recording) {
        while (ui.recording && isActive) { delay(1000); tick++ }
    }
    InPersonGameScreen(
        ui.copy(englishCheck = englishState, roundVerdict = ui.session?.let { verdicts[dev.jeromeswannack.chineselearning.lab.data.calls.GameEnglishCheck.key(it.sessionId, it.round)] }),
        InPersonGameActions(
            onBack = nav::back,
            onEnd = vm::end,
            onRelease = { vm.newLink(showInvite = vm.ui.value.session != null) },
            onCloseInvite = vm::closeInvite,
            onNewLink = vm::newLink,
            onCopy = { link ->
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Game link", link))
                nav.app.haptics.tick()
                nav.app.analytics.track("in_person.share", mapOf("method" to "copy"))
            },
            onShare = { link ->
                nav.app.analytics.track("in_person.share", mapOf("method" to "share"))
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Open this to play the game with me: $link")
                runCatching { context.startActivity(Intent.createChooser(send, "Send the game link")) }
            },
            onStartRecording = ::record,
            onStopRecording = vm::stopRecording,
            onPlay = vm::play,
            onAnother = { nav.open("/in-person") },
            onDelete = { vm.delete { nav.back() } },
            activity = ActivityActions(
                act = vm::act,
                speak = { text -> vm.speaker.speak(text) },
                feel = { f ->
                    when (f) {
                        ActivityFeel.TICK -> nav.app.haptics.tick()
                        ActivityFeel.CORRECT -> { nav.app.haptics.correct(); nav.app.sounds.play(Sounds.Sfx.CORRECT) }
                        ActivityFeel.WRONG -> { nav.app.haptics.wrong(); nav.app.sounds.play(Sounds.Sfx.WRONG) }
                        ActivityFeel.DONE -> { nav.app.haptics.celebrate(); nav.app.sounds.play(Sounds.Sfx.FANFARE) }
                    }
                },
                now = vm::now,
                gameBest = { kind, stars, role -> nav.app.analytics.track("call.game_best", mapOf("activity_kind" to kind, "stars" to stars, "role" to role)) },
            ),
        ),
        now = { tick.let { System.currentTimeMillis() } },
    )
}
