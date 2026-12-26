package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import dev.jeromeswannack.chineselearning.lab.LabApp
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongCall
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongRulesKit
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.serialization.json.JsonObject

/**
 * 🀄 Mahjong as an in-call activity — the web's `MahjongActivity.tsx`: the lobby while setting up (either person),
 * then the table from MY view (the room sends each person only their own tiles). Every move goes to the room, which
 * checks it; a refused one just brings my view back.
 */
@Composable
fun MahjongActivityBody(
    s: ActivitySession,
    me: String,
    view: MahjongView?,
    send: (JsonObject) -> Unit,
    track: (String, Map<String, Any?>) -> Unit,
    now: () -> Long,
) {
    val pub = s.data.mahjong ?: MahjongCall.lobby()
    val ctx = LocalContext.current
    val voice = remember(ctx) { (ctx.applicationContext as? LabApp)?.let { MahjongVoice.of(it) } }
    val myRoles = CallActivities.rolesOf(s, me)
    val names = MahjongCall.seatRoles(pub.seats).map { role ->
        if (role in myRoles && myRoles.size == 1) "You"
        else (if (role == "a") s.roles.a else s.roles.b)?.let { s.names[it] } ?: if (role == "a") "Player A" else "Player B"
    }
    LaunchedEffect(view?.id, view?.handNo, view?.phase) {
        val v = view ?: return@LaunchedEffect
        val r = v.result
        if (v.phase == "over" && r != null) {
            val mine = r.wins.any { it.seat in v.me }
            track("mahjong.hand_end", mapOf("result" to (if (r.wins.isEmpty()) "draw" else if (mine) "win" else "lose"), "fan" to (r.wins.maxOfOrNull { it.score.fan } ?: 0), "seats" to v.seats, "in_call" to true))
        }
    }
    if (pub.status == "lobby" || view == null) {
        if (pub.status == "playing") {
            Box(Modifier.fillMaxSize().testTag("mj-dealing"), contentAlignment = Alignment.Center) { Text("Dealing… 洗牌 xǐpái", color = Lab.colors.muted) }
            return
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(4.dp)) {
            MahjongLobby(
                pub.seats, pub.rules,
                onChange = { n, r -> send(MahjongCall.configOp(n, r)) },
                onStart = {
                    send(MahjongCall.startOp())
                    track("mahjong.start", mapOf("mode" to pub.seats, "preset" to MahjongRulesKit.presetKey(pub.rules), "in_call" to true))
                },
                inCall = true, log = pub.log, voice = voice, track = track,
            )
        }
        return
    }
    MahjongTable(
        view, names,
        act = { seat, action -> send(MahjongCall.actOp(seat, action, view.id, view.handNo, view.v)) },
        nextHand = { send(MahjongCall.nextHandOp(view.id, view.handNo)) },
        toLobby = { send(MahjongCall.lobbyOp()) },
        inCall = true, now = now,
        onDeadline = { send(MahjongCall.tickOp()) },
        onTileName = { track("mahjong.tile_name", mapOf("in_call" to true)) },
        voice = voice,
        track = track,
    )
}
