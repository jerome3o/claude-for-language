package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongAction
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongBot
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongEngine
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongGame
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRules
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongViews
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.util.UUID

/**
 * `/mahjong` — 🀄 solo practice against bots (docs/MAHJONG.md "Solo practice"), the web's `MahjongPage`: the same
 * engine (core/…/mahjong, parity-tested), fully offline. You sit at seat 0; 小明 小红 小刚 play the rest. The game is
 * kept in the JsonCache, so leaving and coming back resumes it.
 */
fun NavGraphBuilder.mahjongGraph(nav: LabNav) {
    composable(Routes.route("/mahjong")) {
        val vm: MahjongSoloViewModel = viewModel(factory = MahjongSoloViewModel.Factory(nav.app))
        MahjongSoloScreen(vm, onBack = nav::back)
    }
}

@Serializable
data class MahjongSolo(
    val seats: Int = 2,
    val rules: MahjongRules = MahjongRulesKit.preset(MahjongRulesKit.DEFAULT_PRESET),
    val game: MahjongGame? = null,
    /** 1 once saved by an app that has the money table: before that, the untouched old default moves to the new one. */
    val lobbyV: Int = 0,
)

const val MAHJONG_ME = 0
val MAHJONG_BOTS = listOf("小明", "小红", "小刚")

/** Holds the solo game; plays the bots one move at a time with a short pause. */
class MahjongSoloViewModel(private val app: LabApp?, private val botDelayMs: Long = 650) : ViewModel() {
    /** Plays phrases and reads moves aloud (null without the app: tests stay silent). */
    val voice: MahjongVoice? = app?.let { MahjongVoice.of(it) }

    fun track(event: String, props: Map<String, Any?>) = app?.analytics?.track(event, props)

    var state by mutableStateOf(MahjongSolo())
        private set

    init {
        viewModelScope.launch {
            runCatching { app?.cache?.get(KEY, MahjongSolo.serializer()) }.getOrNull()?.let { saved ->
                val seats = if (saved.seats == 4) 4 else 2
                state = saved.copy(seats = seats, rules = MahjongRulesKit.savedLobbyRules(saved.rules, seats, before = saved.lobbyV < 1), lobbyV = 1)
            }
            snapshotFlow { state.game }.collectLatest { g ->
                if (g == null || g.phase == "over") return@collectLatest
                if (MahjongEngine.seatsToAct(g).none { it != MAHJONG_ME }) return@collectLatest
                delay(if (g.phase == "claim") botDelayMs / 3 else botDelayMs)
                step()
            }
        }
    }

    private fun save() {
        val s = state
        app?.let { a -> a.scope.launch { runCatching { a.cache.put(KEY, "mahjong", s, MahjongSolo.serializer()) } } }
    }

    private fun set(next: MahjongSolo) {
        state = next.copy(lobbyV = 1)
        save()
    }

    /** One bot move (tests call it directly). */
    fun step(): Boolean {
        val g = state.game ?: return false
        val seat = MahjongEngine.seatsToAct(g).firstOrNull { it != MAHJONG_ME } ?: return false
        val a = MahjongBot.action(g, seat) ?: return false
        val next = MahjongEngine.apply(g, seat, a, System.currentTimeMillis()) ?: return false
        play(g, next)
        return true
    }

    fun configure(seats: Int, rules: MahjongRules) = set(state.copy(seats = seats, rules = rules))

    fun start(seed: String = UUID.randomUUID().toString()) {
        // Solo: a claim window waits for you (no clock).
        val g = MahjongEngine.newGame(UUID.randomUUID().toString(), seed, state.rules.copy(claimMs = 0), state.seats) ?: return
        set(state.copy(game = g))
        app?.analytics?.track("mahjong.start", mapOf("mode" to state.seats, "preset" to MahjongRulesKit.presetKey(state.rules), "in_call" to false))
    }

    fun act(seat: Int, action: MahjongAction) {
        val g = state.game ?: return
        val next = MahjongEngine.apply(g, seat, action, System.currentTimeMillis()) ?: return
        play(g, next)
    }

    /** The move that ends the hand reports it — never a finished hand looked at again (it would tick Today's plan). */
    private fun play(before: MahjongGame, next: MahjongGame) {
        set(state.copy(game = next))
        if (next.phase == "over" && before.phase != "over") trackHandEnd(app, MahjongViews.viewFor(next, listOf(MAHJONG_ME)), inCall = false)
    }

    fun toLobby() = set(state.copy(game = null))

    fun tileName() = app?.analytics?.track("mahjong.tile_name", mapOf("in_call" to false))

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = MahjongSoloViewModel(app) as T
    }

    companion object { const val KEY = "mahjong/solo" }
}

/** `mahjong.hand_end` from my side (result win | lose | draw, the winning 番). */
fun trackHandEnd(app: LabApp?, v: MahjongView, inCall: Boolean) {
    val r = v.result ?: return
    val mine = r.wins.any { it.seat in v.me }
    app?.analytics?.track("mahjong.hand_end", mapOf(
        "result" to (if (r.wins.isEmpty()) "draw" else if (mine) "win" else "lose"),
        "fan" to (r.wins.maxOfOrNull { it.score.fan } ?: 0),
        "seats" to v.seats,
        "in_call" to inCall,
    ))
}

@Composable
fun MahjongSoloScreen(vm: MahjongSoloViewModel, onBack: () -> Unit) {
    val s = vm.state
    val names = listOf("You") + MAHJONG_BOTS.take(s.seats - 1)
    val g = s.game
    val view = g?.let { MahjongViews.viewFor(it, listOf(MAHJONG_ME)) }
    LabScreenFrame {
        ScreenTitle("麻将 Mahjong", if (g == null) "Practise against bots — works offline" else null, onBack) {}
        Box(Modifier.fillMaxSize().padding(horizontal = 8.dp)) {
            if (view == null) {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    MahjongLobby(s.seats, s.rules, onChange = vm::configure, onStart = { vm.start() }, inCall = false, seatLabels = "You + 1 bot" to "You + 3 bots", voice = vm.voice, track = { e, p -> vm.track(e, p) })
                }
            } else {
                val botSeat = if (g.phase != "over") MahjongEngine.seatsToAct(g).firstOrNull { it != MAHJONG_ME } else null
                MahjongTable(
                    view, names, act = vm::act, nextHand = { vm.act(MAHJONG_ME, MahjongAction("next_hand")) }, toLobby = vm::toLobby,
                    inCall = false, note = botSeat?.takeIf { g.phase == "play" }?.let { "${names[it]} is thinking…" }, onTileName = { vm.tileName() },
                    voice = vm.voice, track = { e, p -> vm.track(e, p) },
                )
            }
        }
    }
}
