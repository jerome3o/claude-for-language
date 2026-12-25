package dev.jeromeswannack.chineselearning.lab.ui.party

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.Config
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.PickerDecks
import dev.jeromeswannack.chineselearning.lab.core.party.Party
import dev.jeromeswannack.chineselearning.lab.core.party.PartyListen
import dev.jeromeswannack.chineselearning.lab.core.party.PartyScore
import dev.jeromeswannack.chineselearning.lab.core.party.PartyView
import dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody
import dev.jeromeswannack.chineselearning.lab.data.api.SentenceChunkDto
import dev.jeromeswannack.chineselearning.lab.data.api.createParty
import dev.jeromeswannack.chineselearning.lab.data.api.endParty
import dev.jeromeswannack.chineselearning.lab.data.api.joinParty
import dev.jeromeswannack.chineselearning.lab.data.api.newPartyLink
import dev.jeromeswannack.chineselearning.lab.data.api.openParty
import dev.jeromeswannack.chineselearning.lab.data.api.partyBetter
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.party.PartyMic
import dev.jeromeswannack.chineselearning.lab.data.party.PartySocket
import dev.jeromeswannack.chineselearning.lab.data.party.PartySpeech
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.readers.AddWordActions
import dev.jeromeswannack.chineselearning.lab.ui.readers.AddWordSheet
import dev.jeromeswannack.chineselearning.lab.ui.readers.DeckChoice
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 🎉 Family party games (docs/PARTY_GAMES.md) — HIS side in the Lab app: `/party-games` (start, or back to the open
 * party) and `/party-games/:id` (the room: QR, 🎮 listening and doing, 🎬 describing, the scores). The family is always
 * on the public web page `/party#<token>`. Web: pages/PartyGamesPage.tsx, pages/PartyRoomPage.tsx.
 */
fun NavGraphBuilder.partyGraph(nav: LabNav) {
    composable(Routes.route("/party-games")) { PartyStartRoute(nav) }
    composable(Routes.route("/party-games/{id}")) { entry -> PartyRoomRoute(nav, entry.arguments?.getString("id").orEmpty()) }
}

/** The open party's link on this phone (only its hash is on the server), so the QR is still there after a restart. */
private object PartyLinks {
    private fun prefs(app: LabApp) = app.getSharedPreferences("party", Context.MODE_PRIVATE)
    fun put(app: LabApp, id: String, link: String) = prefs(app).edit().clear().putString(id, link).apply()
    fun get(app: LabApp, id: String): String? = prefs(app).getString(id, null)
    fun clear(app: LabApp) = prefs(app).edit().clear().apply()
}

// ------------------------------------------------------------------ start

class PartyStartViewModel(private val app: LabApp) : ViewModel() {
    private val _ui = MutableStateFlow(PartyStartUi())
    val ui: StateFlow<PartyStartUi> = _ui

    init {
        viewModelScope.launch { runCatching { app.repo.api.openParty() }.onSuccess { r -> _ui.update { it.copy(openRoom = r?.id) } } }
    }

    fun start(go: (String) -> Unit) {
        if (_ui.value.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching { app.repo.api.createParty() }
                .onSuccess { r ->
                    PartyLinks.put(app, r.room.id, Party.link(r.app_url ?: Config.WEB_URL, r.token))
                    app.haptics.tick()
                    _ui.update { it.copy(busy = false) }
                    go(r.room.id)
                }
                .onFailure { e -> _ui.update { it.copy(busy = false, error = if (!app.online.value) "You’re offline — a party needs the internet on every phone." else e.userMessage()) } }
        }
    }

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = PartyStartViewModel(app) as T
    }
}

@Composable
private fun PartyStartRoute(nav: LabNav) {
    val vm: PartyStartViewModel = viewModel(factory = PartyStartViewModel.Factory(nav.app))
    val ui by vm.ui.collectAsStateWithLifecycle()
    val open = { id: String -> nav.open("/party-games/${Routes.seg(id)}") }
    PartyStartScreen(ui, onBack = nav::back, onStart = { vm.start(open) }, onResume = open)
}

// ------------------------------------------------------------------ the room

class PartyRoomViewModel(private val app: LabApp, private val id: String) : ViewModel() {
    private val _ui = MutableStateFlow(PartyRoomUi(link = PartyLinks.get(app, id), online = app.online.value))
    val ui: StateFlow<PartyRoomUi> = _ui
    private val speech = PartySpeech(app, id, viewModelScope)
    private val mic: PartyMic = PartyMic(app, viewModelScope, lastId = ::lastLine, onLine = { l -> send(Party.line(l)) }, onState = { s -> _ui.update { it.copy(mic = s) } })
    private var typed = 0
    private var games = 0
    private var hints = 0
    private var lastTick = -1

    private val socket: PartySocket = PartySocket(
        join = { app.repo.api.joinParty(id) },
        http = app.repo.api.http,
        baseUrl = app.repo.api.baseUrl,
        scope = viewModelScope,
        onMessage = { m -> viewModelScope.launch(Dispatchers.Main) { hear(m) } },
        onStatus = { open -> _ui.update { it.copy(connected = open) } },
        onGone = { why -> viewModelScope.launch(Dispatchers.Main) { mic.stop(); _ui.update { it.copy(gone = why) } } },
    )

    init {
        socket.connect()
        viewModelScope.launch { app.online.collect { on -> _ui.update { it.copy(online = on) } } }
    }

    fun now(): Long = System.currentTimeMillis() + socket.clockOffset
    fun send(text: String): Boolean = socket.send(text)

    /** The room's last line: what he says after a restart or types comes after it. */
    private fun lastLine(): Int = _ui.value.let { PartyListen.lastLineId(it.view?.subs?.lines.orEmpty(), it.live) }

    private fun canListen() = ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    internal fun hear(m: Party.ServerMessage) {
        when (m) {
            is Party.ServerMessage.View -> {
                val before = _ui.value.view
                // The line being said is inside the view now.
                _ui.update { it.copy(view = m.view, live = null) }
                changed(before, m.view)
            }
            is Party.ServerMessage.Sub -> _ui.update { it.copy(live = m.line) }
            is Party.ServerMessage.React -> {
                val f = Flying(System.nanoTime() and 0xFFFFFF, m.i)
                _ui.update { it.copy(flying = it.flying.takeLast(12) + f) }
                viewModelScope.launch { delay(2500); _ui.update { u -> u.copy(flying = u.flying - f) } }
            }
            is Party.ServerMessage.Refused -> Unit
        }
    }

    private fun feel(sfx: Sounds.Sfx?, rate: Float = 1f, haptic: () -> Unit = app.haptics::tick) {
        haptic()
        // His microphone is open: the phone makes no sound.
        if (sfx != null && _ui.value.view?.phase != "talk") app.sounds.play(sfx, rate = rate)
    }

    /** What a new view starts: the voice, the microphone, the sounds, the counting. */
    private fun changed(old: PartyView?, v: PartyView) {
        v.remote?.let { hints = it.hints.size }
        val key = "${v.phase}:${v.round}:${v.phaseAt}"
        if (old != null && key == "${old.phase}:${old.round}:${old.phaseAt}") {
            if (v.phase == "talk") {
                if ((v.subs?.cheats ?: 0) > (old.subs?.cheats ?: 0)) app.haptics.wrong()
                else if (v.subs?.guesses?.size != old.subs?.guesses?.size) app.haptics.tick()
            }
            if (v.phase == "lobby" && v.players.size > old.players.size) feel(Sounds.Sfx.POP)
            return
        }
        if (old?.phase == "talk" && v.phase != "talk") {
            mic.stop()
            _ui.update { it.copy(mic = if (it.mic == "denied" || it.mic == "no_mic") it.mic else "off") }
        }
        when (v.phase) {
            "build" -> feel(Sounds.Sfx.POP)
            "cue" -> {
                _ui.update { it.copy(voiceProblem = null) }
                viewModelScope.launch {
                    if (!speech.ready(v.round)) _ui.update { it.copy(voiceProblem = "No voice right now — use a hint to read it.") }
                    send(Party.clipReady(v.round))
                }
            }
            // Only the start of it: a phone that reconnects in the middle stays quiet (👂 says it again).
            "act" -> if (now() - v.phaseAt < 4_000) say(v.round, slow = false)
            "ready" -> {
                typed = 0
                viewModelScope.launch { mic.warm() }
            }
            // Asked now, not remembered: this may be the room opened again in the middle of his turn.
            "talk" -> if (canListen()) mic.start() else _ui.update { it.copy(mic = "denied") }
            "reveal" -> v.reveal?.let { r ->
                val good = r.verdict == "yes" || r.winner != null
                when {
                    good -> feel(Sounds.Sfx.FANFARE, haptic = app.haptics::celebrate)
                    r.verdict == "close" -> feel(Sounds.Sfx.AGAIN)
                    else -> feel(Sounds.Sfx.WRONG, 0.7f, app.haptics::wrong)
                }
                // A reconnect in the middle of a reveal is not another round.
                if (old != null) app.analytics.track(
                    "party.round",
                    mapOf(
                        "game" to r.game, "level" to v.level,
                        "result" to (if (r.game == "remote") r.verdict ?: "none" else if (r.winner != null) "guessed" else "out"),
                        "seconds" to (r.ms / 1000).toInt(), "hints" to hints, "cheats" to r.cheats, "guests" to v.players.size,
                    ),
                )
                hints = 0
                if (r.betterState == "wanted") viewModelScope.launch { runCatching { app.repo.api.partyBetter(id, r.round) } }
            }
            "end" -> {
                feel(Sounds.Sfx.MILESTONE, haptic = app.haptics::celebrate)
                if (old != null) app.analytics.track("party.end", mapOf("game" to (v.game ?: "none"), "level" to v.level, "rounds" to v.log.size, "guests" to v.players.size))
            }
        }
    }

    /** Once a second while a clock runs: 3 · 2 · 1, and the last five seconds. */
    fun tick() {
        val v = _ui.value.view ?: return
        val secs = when (v.phase) {
            "cue" -> PartyScore.secondsLeft(v.phaseAt + PartyScore.CUE_MS, now())
            "act", "talk" -> PartyScore.secondsLeft(v.deadline, now()).takeIf { it in 1..5 } ?: 0
            else -> 0
        }
        if (secs == lastTick) return
        lastTick = secs
        if (secs > 0) feel(if (v.phase == "cue") Sounds.Sfx.POP else Sounds.Sfx.TAP)
    }

    private fun say(round: Int, slow: Boolean) {
        viewModelScope.launch {
            val ok = speech.play(round, slow)
            _ui.update { it.copy(voiceProblem = if (ok) null else "No sound came out — tap the ear, or use a hint.") }
        }
    }

    fun play(round: Int) = say(round, slow = false)

    fun replay() {
        val v = _ui.value.view ?: return
        send(Party.act("replay"))
        app.analytics.track("party.replay", mapOf("round" to v.round))
        say(v.round, slow = "slow" in v.remote?.hints.orEmpty())
    }

    fun hint(kind: String) {
        val v = _ui.value.view ?: return
        app.haptics.tick()
        send(Party.hint(kind))
        if (kind == "slow") say(v.round, slow = true)
    }

    fun start(game: String, level: String) {
        val v = _ui.value.view ?: return
        games++
        speech.forget()
        app.haptics.tick()
        app.analytics.track("party.start", mapOf("game" to game, "level" to level, "guests" to v.players.size, "again" to (games > 1)))
        send(Party.start(game, level))
    }

    fun allowMic(granted: Boolean) {
        if (!granted) _ui.update { it.copy(mic = "denied") } else _ui.update { it.copy(mic = if (it.mic == "denied") "off" else it.mic) }
    }

    /** The microphone can't: he types his Chinese and it gets the same bad subtitles. */
    fun type(text: String) {
        val zh = PartyListen.chineseOnly(text).take(PartyListen.MAX_LINE_CHARS)
        if (zh.isEmpty()) return
        typed = maxOf(typed, lastLine()) + 1
        send(Party.line(PartyListen.Line(typed, zh, true)))
    }

    /** A new guest link; the old one stops working, phones already in stay in. */
    fun newLink() {
        if (_ui.value.renewing == "busy") return
        _ui.update { it.copy(renewing = "busy") }
        viewModelScope.launch {
            runCatching { app.repo.api.newPartyLink(id) }.onSuccess { r ->
                val link = Party.link(r.app_url ?: Config.WEB_URL, r.token)
                PartyLinks.put(app, id, link)
                _ui.update { it.copy(link = link, renewing = "done") }
                app.analytics.track("party.share", mapOf("method" to "new_link"))
            }.onFailure { _ui.update { it.copy(renewing = "failed") } }
            delay(6_000)
            _ui.update { if (it.renewing == "done") it.copy(renewing = null) else it }
        }
    }

    fun end() {
        mic.stop()
        socket.close()
        PartyLinks.clear(app)
        _ui.update { it.copy(gone = "over") }
        // Not the screen's scope: leaving at once must still close the party.
        app.scope.launch { app.safely("party end") { app.repo.api.endParty(id) } }
    }

    override fun onCleared() {
        mic.stop()
        speech.release()
        socket.close()
    }

    class Factory(private val app: LabApp, private val id: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = PartyRoomViewModel(app, id) as T
    }
}

private data class AddingCard(val hanzi: String, val pinyin: String, val english: String, val from: String)

@Composable
private fun PartyRoomRoute(nav: LabNav, id: String) {
    val app = nav.app
    val vm: PartyRoomViewModel = viewModel(key = "party-$id", factory = PartyRoomViewModel.Factory(app, id))
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val view = LocalView.current
    var adding by remember { mutableStateOf<AddingCard?>(null) }
    // The clocks: five times a second is smooth enough for a shrinking bar.
    var clock by remember { mutableLongStateOf(vm.now()) }
    LaunchedEffect(Unit) {
        while (isActive) {
            clock = vm.now()
            vm.tick()
            delay(200)
        }
    }
    DisposableEffect(Unit) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    fun granted() = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    var pending by remember { mutableStateOf<Pair<String, String>?>(null) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        pending?.let { (g, l) -> vm.start(g, l) }
        pending = null
        vm.allowMic(ok)
    }
    // Back from Android's settings with the microphone allowed.
    LaunchedEffect(ui.view?.phase) { if (ui.view?.phase == "ready" && granted()) vm.allowMic(true) }

    PartyRoomScreen(
        ui,
        PartyRoomActions(
            onBack = nav::back,
            onNewParty = { nav.back() },
            onStart = { game, level ->
                // 🎬 needs the microphone: asked for from this tap, before the game starts.
                if (game == "subs" && !granted()) {
                    pending = game to level
                    ask.launch(Manifest.permission.RECORD_AUDIO)
                } else vm.start(game, level)
            },
            send = { t -> app.haptics.tick(); vm.send(Party.act(t)) },
            onHint = vm::hint,
            onReplay = vm::replay,
            onPlay = vm::play,
            onTalk = { app.haptics.success(); vm.send(Party.act("talk")) },
            onType = vm::type,
            onKick = { vm.send(Party.kick(it)) },
            onAdd = { hanzi, pinyin, english, from -> adding = AddingCard(hanzi, pinyin, english, from) },
            onNewLink = vm::newLink,
            onCopy = { link ->
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Party link", link))
                app.haptics.tick()
                app.analytics.track("party.share", mapOf("method" to "copy"))
            },
            onShare = { link ->
                app.analytics.track("party.share", mapOf("method" to "share"))
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Play with me: $link")
                runCatching { context.startActivity(Intent.createChooser(send, "Send the party link")) }
            },
            onEnd = vm::end,
        ),
        now = { clock },
    )
    adding?.let { c ->
        val tools = remember(app) { dev.jeromeswannack.chineselearning.lab.ui.study.CardTools(app) }
        AddWordSheet(
            SentenceChunkDto(hanzi = c.hanzi, pinyin = c.pinyin, english = c.english),
            AddWordActions(
                sourceKey = "practice",
                alreadyHave = { h -> tools.decksHolding(h).isNotEmpty() },
                move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(tools, "add_chunk"),
                decks = { withContext(Dispatchers.IO) { PickerDecks.inQueueOrder(app.repo.dao.decks(), { it.studyPriority }, { it.createdAt }).map { DeckChoice(it.id, it.name, it.description) } } },
                isDuplicate = { deckId, h -> tools.deckHas(deckId, h) },
                add = { deckId, _ -> tools.addNote(deckId, NewNoteBody(c.hanzi, c.pinyin, c.english)) },
            ),
            onDismiss = { adding = null },
            onAdded = { app.analytics.track("party.add_card", mapOf("from" to c.from, "where" to (if (ui.view?.phase == "end") "end" else "reveal"))) },
            bumpSource = "other",
        )
    }
}
