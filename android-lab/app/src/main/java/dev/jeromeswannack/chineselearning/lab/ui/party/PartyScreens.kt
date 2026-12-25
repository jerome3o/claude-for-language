package dev.jeromeswannack.chineselearning.lab.ui.party

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.party.Party
import dev.jeromeswannack.chineselearning.lab.core.party.PartyPlayer
import dev.jeromeswannack.chineselearning.lab.core.party.PartyReveal
import dev.jeromeswannack.chineselearning.lab.core.party.PartyScore
import dev.jeromeswannack.chineselearning.lab.core.party.PartySubtitle
import dev.jeromeswannack.chineselearning.lab.core.party.PartyView
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabBottomSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.teaching.QrCode
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/*
 * 🎉 Family party games — HIS screens (web: components/party/PartyHost.tsx + PartyParts.tsx; docs/PARTY_GAMES.md).
 * Stateless: the ViewModels, the socket, the voice and the microphone are in PartyNav.kt. A party has its own lights:
 * one colour per moment, the same in light and dark mode.
 */

internal class Game(val id: String, val emoji: String, val name: String, val line: String, val colors: List<Color>)

private val HOT = listOf(Color(0xFFF97316), Color(0xFFDB2777))
private val CINEMA = listOf(Color(0xFF0B1023), Color(0xFF312E81))
private val LOBBY = listOf(Color(0xFF7C3AED), Color(0xFFDB2777))
private val GOOD = listOf(Color(0xFF16A34A), Color(0xFF0D9488))
private val BAD = listOf(Color(0xFFDC2626), Color(0xFF7F1D1D))
private val MEH = listOf(Color(0xFFD97706), Color(0xFFB45309))
private val END = listOf(Color(0xFF4F46E5), Color(0xFFC026D3))
private val Sun = Color(0xFFFDE047)
private val SunInk = Color(0xFF422006)
private val Ink = Color(0xFF1E1B4B)
private val Violet = Color(0xFF7C3AED)
private val Confetti = listOf(Color(0xFF22C55E), Color(0xFF3B82F6), Color(0xFFF97316), Color(0xFFEF4444), Color(0xFFA855F7), Sun)

internal val GAMES = listOf(
    Game("remote", "🎮", "Remote control", "They tap a silly command. Your phone says it in Chinese. You do it.", HOT),
    Game("subs", "🎬", "Bad subtitles", "You describe a secret in Chinese. They read it word for word, and guess.", CINEMA),
)

// ------------------------------------------------------------------ /party-games

data class PartyStartUi(val openRoom: String? = null, val busy: Boolean = false, val error: String? = null)

@Composable
fun PartyStartScreen(ui: PartyStartUi, onBack: () -> Unit, onStart: () -> Unit, onResume: (String) -> Unit) {
    LabScreen(title = "🎉 Family party games", onBack = onBack) {
        item { Text("For you and people who speak no Chinese. They scan a code and play in English on their own phones — you do all the Chinese.", color = Lab.colors.ink, fontSize = 17.sp) }
        items(GAMES.size) { i ->
            val g = GAMES[i]
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Brush.linearGradient(g.colors)).padding(18.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Text(g.emoji, fontSize = 46.sp)
                Column {
                    Text(g.name, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Black)
                    Text(g.line, color = Color.White, fontSize = 16.sp)
                }
            }
        }
        if (ui.openRoom != null) item { Chunky("▶ Back to your party", Modifier.testTag("party-resume")) { onResume(ui.openRoom) } }
        item {
            Chunky(
                if (ui.busy) "Starting…" else if (ui.openRoom != null) "Start a new party" else "Start a party",
                Modifier.testTag("party-create"), enabled = !ui.busy,
                color = if (ui.openRoom != null) Violet else Sun, ink = if (ui.openRoom != null) Color.White else SunInk, onClick = onStart,
            )
        }
        if (ui.error != null) item { InlineNotice(ui.error, kind = NoticeKind.Error) }
    }
}

// ------------------------------------------------------------------ the room

data class PartyRoomUi(
    val view: PartyView? = null,
    /** 🎬 the line he is saying right now. */
    val live: PartySubtitle? = null,
    val link: String? = null,
    /** A new link: "busy" | "done" (for a moment) | "failed". */
    val renewing: String? = null,
    val connected: Boolean = true,
    val online: Boolean = true,
    /** "over" | "elsewhere" */
    val gone: String? = null,
    /** ConversationListener states + denied / no_mic. */
    val mic: String = "off",
    val voiceProblem: String? = null,
    val flying: List<Flying> = emptyList(),
)

data class Flying(val id: Long, val i: Int)

data class PartyRoomActions(
    val onBack: () -> Unit = {},
    val onNewParty: () -> Unit = {},
    val onStart: (game: String, level: String) -> Unit = { _, _ -> },
    /** An action with no fields of its own (done, random, swap, next, give_up, finish, lobby). */
    val send: (String) -> Unit = {},
    val onHint: (String) -> Unit = {},
    val onReplay: () -> Unit = {},
    val onPlay: (round: Int) -> Unit = {},
    val onTalk: () -> Unit = {},
    val onType: (String) -> Unit = {},
    val onKick: (String) -> Unit = {},
    val onAdd: (hanzi: String, pinyin: String, english: String, from: String) -> Unit = { _, _, _, _ -> },
    val onNewLink: () -> Unit = {},
    val onCopy: (String) -> Unit = {},
    val onShare: (String) -> Unit = {},
    val onEnd: () -> Unit = {},
)

@Composable
fun PartyRoomScreen(ui: PartyRoomUi, actions: PartyRoomActions, now: () -> Long) {
    var menu by remember { mutableStateOf(false) }
    var inviting by remember { mutableStateOf(false) }
    var ending by remember { mutableStateOf(false) }
    val v = ui.view
    Box(Modifier.fillMaxSize()) {
        when {
            ui.gone != null -> Stage(END) {
                Middle {
                    Text(if (ui.gone == "over") "👋" else "📱", fontSize = 90.sp)
                    Big(if (ui.gone == "over") "The party is over" else "Open on another device")
                    Plain(if (ui.gone == "over") "Everything that was typed or said in it is gone." else "You’re hosting from there now.")
                    Chunky("🎉 New party", onClick = actions.onNewParty)
                    Ghost("Done", onClick = actions.onBack)
                }
            }
            v == null -> Stage(LOBBY) {
                Middle {
                    Text(if (ui.online) "🎈" else "📡", fontSize = 90.sp)
                    Plain(if (ui.online) "Opening the party…" else "You’re offline. The party needs the internet on every phone.")
                    Ghost("Back", onClick = actions.onBack)
                }
            }
            else -> {
                Phase(v, ui, actions, now, onMenu = { menu = true }, onEnd = { ending = true })
                Column(Modifier.align(Alignment.TopCenter).windowInsetsPadding(WindowInsets.safeDrawing).padding(top = 58.dp)) {
                    if (!ui.connected) Text("No connection — the party needs the internet…", color = Color.White, fontWeight = FontWeight.Bold, modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(Color(0xFF111827)).padding(12.dp))
                }
                Reactions(ui.flying)
            }
        }
    }
    if (menu && v != null) {
        LabBottomSheet(onDismiss = { menu = false }) {
            Column(Modifier.padding(horizontal = 18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (v.phase != "lobby" && v.phase != "end") Crowd(v, Lab.colors.ink, actions.onKick)
                Chunky("➕ Invite someone else", Modifier.testTag("party-invite-more")) { menu = false; inviting = true }
                if (v.phase != "lobby" && v.phase != "end") Chunky("🏁 Stop this game · the scores", Modifier.testTag("party-finish"), color = Violet, ink = Color.White) { menu = false; actions.send("finish") }
                Chunky("👋 End the party", color = Color(0xFFE5E7EB), ink = Ink) { menu = false; ending = true }
            }
        }
    }
    if (inviting) LabBottomSheet(onDismiss = { inviting = false }) { Column(Modifier.fillMaxWidth().padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally) { Invite(ui.link, ui.renewing, 240.dp, Lab.colors.ink, actions) } }
    if (ending) ConfirmDialog(title = "End the party?", text = "Everyone’s page closes and nothing of it is kept.", confirmLabel = "End it", onConfirm = { ending = false; actions.onEnd() }, onDismiss = { ending = false })
}

@Composable
private fun Phase(v: PartyView, ui: PartyRoomUi, a: PartyRoomActions, now: () -> Long, onMenu: () -> Unit, onEnd: () -> Unit) {
    val top: @Composable (Long?) -> Unit = { total -> TopBar(v, now, total, onMenu) }
    when (v.phase) {
        "lobby" -> Lobby(v, ui, a, onEnd)
        "build" -> Stage(HOT, top = { top(null) }) {
            Middle {
                Wiggle { Face(v.player(v.remote?.setter), 148.dp, 82.sp) }
                Big(v.remote?.setter?.let { "${v.nameOf(it)} is plotting…" } ?: "Everyone’s phone is asleep")
                Plain(if (v.remote?.setter != null) "Get ready to listen. Do whatever your phone says!" else "The game goes on when somebody looks at theirs.")
                WhoIsWho(v)
            }
            Ghost("🎲 Too slow — surprise me", Modifier.align(Alignment.CenterHorizontally).testTag("party-host-random")) { a.send("random") }
        }
        "cue" -> Stage(HOT, top = { top(null) }) {
            Middle {
                Text("👂", fontSize = 96.sp)
                Big("Listen!")
                val n = PartyScore.secondsLeft(v.phaseAt + PartyScore.CUE_MS, now())
                Text(if (n > 0) "$n" else "GO!", color = Color.White, fontSize = 150.sp, fontWeight = FontWeight.Black)
            }
        }
        "act" -> Stage(HOT, top = { top(PartyScore.ACT_MS) }) { Acting(v, ui, a, now) }
        "ready" -> Stage(CINEMA, top = { top(null) }) {
            SecretCard(v, small = false)
            Plain("Describe it in Chinese. They read your exact words in English — and race to guess.")
            MicNote(ui.mic, live = false)
            Spacer(Modifier.weight(1f))
            Chunky("🎙 Start talking", Modifier.testTag("party-talk"), onClick = a.onTalk)
            if ((v.subs?.swapsLeft ?: 0) > 0) Ghost("🔄 Too hard — another one", Modifier.align(Alignment.CenterHorizontally).testTag("party-swap")) { a.send("swap") }
        }
        "talk" -> Stage(CINEMA, top = { top(PartyScore.TALK_MS) }) {
            SecretCard(v, small = true)
            MicNote(ui.mic, live = true)
            SubtitleScreen(Party.linesWith(v.subs?.lines.orEmpty(), ui.live))
            if (ui.mic in setOf("denied", "no_mic", "unavailable")) TypeInstead(a.onType)
            Guesses(v)
            Spacer(Modifier.weight(1f))
            Ghost("🏳️ Give up", Modifier.align(Alignment.CenterHorizontally)) { a.send("give_up") }
        }
        "reveal" -> v.reveal?.let { r ->
            Box {
                Stage(revealColors(r), top = { top(null) }, foot = { NextButton(v, now) { a.send("next") } }) {
                    RevealHead(v, r)
                    HisNotes(r, a, listed = false)
                    Scores(v, big = false)
                }
                if (r.verdict == "yes" || r.winner != null) ConfettiRain(key = "${v.game}-${r.round}", colors = Confetti)
            }
        }
        "end" -> Box {
            Stage(END) {
                Shout(Party.winnerLine(v))
                v.awards.forEach { aw ->
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color.White).padding(14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(aw.emoji, fontSize = 44.sp)
                        Column {
                            Text(aw.title, color = Violet, fontSize = 17.sp, fontWeight = FontWeight.Black)
                            Text(v.nameOf(aw.who), color = Ink, fontSize = 22.sp, fontWeight = FontWeight.Black)
                            Text(aw.why, color = Ink, fontSize = 16.sp)
                        }
                    }
                }
                Scores(v, big = true)
                val other = GAMES.first { it.id != v.game }
                Chunky("🔁 Again!", Modifier.testTag("party-again")) { a.onStart(v.game ?: "remote", v.level) }
                Chunky("${other.emoji} Play ${other.name}", Modifier.testTag("party-other"), color = Color.White, ink = Ink) { a.onStart(other.id, v.level) }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally)) {
                    Ghost("⚙️ Level · players") { a.send("lobby") }
                    Ghost("👋 End the party", onClick = onEnd)
                }
                if (v.log.isNotEmpty()) {
                    Text("Your Chinese from this game", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Black, modifier = Modifier.padding(top = 8.dp))
                    v.log.forEach { HisNotes(it, a, listed = true) }
                }
            }
            ConfettiRain(key = "end-${v.phaseAt}", colors = Confetti)
        }
    }
}

// ------------------------------------------------------------------ the stage

@Composable
private fun Stage(colors: List<Color>, top: (@Composable () -> Unit)? = null, foot: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.fillMaxSize().background(Brush.linearGradient(colors)), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.windowInsetsPadding(WindowInsets.safeDrawing).imePadding().widthIn(max = 640.dp).fillMaxSize()) {
            if (top != null) top()
            BoxWithConstraints(Modifier.weight(1f)) {
                // At least a screen tall, so a Spacer(weight) can push the big button to the bottom; longer → it scrolls.
                Column(
                    Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).height(IntrinsicSize.Max).padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp), content = content,
                )
            }
            if (foot != null) Box(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) { foot() }
        }
    }
}

@Composable
private fun ColumnScope.Middle(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically), content = content)
}

@Composable
private fun TopBar(v: PartyView, now: () -> Long, total: Long?, onMenu: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        val left = v.deadline?.let { maxOf(0L, it - now()) }
        val secs = PartyScore.secondsLeft(v.deadline, now())
        val hot = total != null && left != null && secs <= 5
        Box(Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
            Text("${if (v.game == "subs") "🎬" else "🎮"} ${v.round} / ${v.rounds}", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Black, modifier = Modifier.align(Alignment.CenterStart))
            if (total != null && left != null) Text("$secs", color = if (hot) Sun else Color.White, fontSize = 36.sp, fontWeight = FontWeight.Black, modifier = Modifier.align(Alignment.Center).testTag("party-clock"))
            Row(
                Modifier.align(Alignment.CenterEnd).heightIn(min = 48.dp).bouncyClickable(onClick = onMenu).semantics { contentDescription = "Party menu" }.testTag("party-menu"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("${v.host.score}", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Black, modifier = Modifier.clip(CircleShape).background(Color(0x40000000)).padding(horizontal = 14.dp, vertical = 5.dp))
                Text("⋯", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Black)
            }
        }
        if (total != null && left != null) {
            Box(Modifier.fillMaxWidth().height(10.dp).clip(CircleShape).background(Color(0x40000000))) {
                Box(Modifier.fillMaxWidth((left.toFloat() / total).coerceIn(0f, 1f)).fillMaxHeight().clip(CircleShape).background(if (hot) Sun else Color.White))
            }
        }
    }
}

@Composable
private fun Chunky(label: String, modifier: Modifier = Modifier, enabled: Boolean = true, color: Color = Sun, ink: Color = SunInk, onClick: () -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Box(
        modifier.fillMaxWidth().alpha(if (enabled) 1f else 0.6f).bouncyClickable(enabled, 0.95f, onClick = onClick).clip(shape).background(Color(0x47000000)).padding(bottom = 6.dp)
            .clip(shape).background(color).heightIn(min = 62.dp).padding(horizontal = 16.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = ink, fontSize = 21.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center) }
}

@Composable
private fun Ghost(label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier.bouncyClickable(onClick = onClick).clip(RoundedCornerShape(16.dp)).background(Color(0x33FFFFFF)).heightIn(min = 48.dp).padding(horizontal = 18.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
}

@Composable private fun Big(text: String) = Text(text, color = Color.White, fontSize = 32.sp, lineHeight = 36.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center)
@Composable private fun Shout(text: String) = Text(text, color = Color.White, fontSize = 44.sp, lineHeight = 46.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
@Composable private fun Plain(text: String, color: Color = Color.White) = Text(text, color = color, fontSize = 17.sp, lineHeight = 23.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
@Composable private fun Caps(text: String, color: Color = Color.White) = Text(text.uppercase(), color = color, fontSize = 14.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Black)

@Composable
private fun Wiggle(content: @Composable () -> Unit) {
    val r by rememberInfiniteTransition(label = "wiggle").animateFloat(-6f, 6f, infiniteRepeatable(tween(550), RepeatMode.Reverse), label = "wiggle")
    Box(Modifier.rotate(r)) { content() }
}

@Composable
private fun Face(p: PartyPlayer?, size: Dp, emoji: TextUnit) {
    val a = p?.let { Party.avatar(it.avatar) }
    Box(
        Modifier.size(size).alpha(if (p != null && !p.online) 0.45f else 1f).clip(CircleShape).background(a?.let { Color(it.color) } ?: Color(0xFF111827)).border(3.dp, Color(0xE6FFFFFF), CircleShape),
        contentAlignment = Alignment.Center,
    ) { Text(a?.emoji ?: "🎤", fontSize = emoji) }
}

/** 😂 👏 🔥 from the family, floating up over whatever is on. */
@Composable
private fun Reactions(flying: List<Flying>) {
    Box(Modifier.fillMaxSize()) {
        flying.forEach { f ->
            key(f.id) {
                val up = remember { Animatable(0f) }
                LaunchedEffect(Unit) { up.animateTo(1f, tween(2400)) }
                val x = ((f.id * 37) % 100) / 50f - 1f
                Text(Party.REACTIONS.getOrElse(f.i) { "👏" }, fontSize = 52.sp, modifier = Modifier.align(BiasAlignment(x * 0.85f, 1f - 2f * up.value)).alpha(1f - up.value * up.value))
            }
        }
    }
}

// ------------------------------------------------------------------ the lobby

@Composable
private fun Invite(link: String?, renewing: String?, size: Dp, ink: Color, a: PartyRoomActions) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val failed: @Composable () -> Unit = { if (renewing == "failed") Problem("Couldn’t make a new link. Try again.") }
        if (link == null) {
            Chunky("🔗 Show a QR code", Modifier.testTag("party-new-link"), enabled = renewing != "busy", onClick = a.onNewLink)
            failed()
            return@Column
        }
        QrCode(link, sizeDp = size)
        Text(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight.Black)) { append("Scan with the phone’s camera. ") }; append("No app, no account.") }, color = ink, fontSize = 16.sp, textAlign = TextAlign.Center)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PillOn(ink, "📋 Copy link") { a.onCopy(link) }
            PillOn(ink, "📤 Send") { a.onShare(link) }
        }
        PillOn(ink, "🔄 New link (the old one stops working)", Modifier.testTag("party-renew-link"), a.onNewLink)
        if (renewing == "done") Text("✓ New link. Phones already in stay in.", color = ink, fontSize = 16.sp, textAlign = TextAlign.Center)
        failed()
    }
}

@Composable
private fun PillOn(ink: Color, label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(modifier.bouncyClickable(onClick = onClick).clip(RoundedCornerShape(16.dp)).background(ink.copy(alpha = 0.18f)).heightIn(min = 48.dp).padding(horizontal = 16.dp), contentAlignment = Alignment.Center) {
        Text(label, color = ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
    }
}

/** Who is in; a tap removes that phone: in the lobby, and in the ⋯ sheet during a game. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Crowd(v: PartyView, ink: Color, onKick: (String) -> Unit) {
    var kicking by remember { mutableStateOf<PartyPlayer?>(null) }
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        v.players.forEach { p ->
            Column(Modifier.widthIn(max = 100.dp).bouncyClickable { kicking = p }.semantics { contentDescription = "Remove ${p.name}" }.testTag("party-player"), horizontalAlignment = Alignment.CenterHorizontally) {
                Box {
                    Face(p, 60.dp, 32.sp)
                    Box(Modifier.align(Alignment.TopEnd).size(24.dp).clip(CircleShape).background(Color(0xCC111827)), contentAlignment = Alignment.Center) { Text("✕", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                }
                Text(p.name, color = ink, fontSize = 16.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            }
        }
    }
    kicking?.let { p -> ConfirmDialog(title = "Remove ${p.name}?", text = "Their phone leaves the party. They can scan the code again, unless you make a new link.", confirmLabel = "Remove", onConfirm = { onKick(p.id); kicking = null }, onDismiss = { kicking = null }) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Lobby(v: PartyView, ui: PartyRoomUi, a: PartyRoomActions, onEnd: () -> Unit) {
    var game by remember { mutableStateOf(if (v.game == "remote") "subs" else "remote") }
    var level by remember { mutableStateOf(v.level) }
    val here = v.onlineCount
    Stage(
        LOBBY,
        top = {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("🎉 Party", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Black)
                Ghost("End", onClick = onEnd)
            }
        },
        foot = {
            Chunky(if (here == 0) "Get someone in first" else "Start with $here ${if (here == 1) "phone" else "phones"}", Modifier.testTag("party-start"), enabled = here > 0) { a.onStart(game, level) }
        },
    ) {
        Invite(ui.link, ui.renewing, if (here > 0) 176.dp else 240.dp, Color.White, a)
        if (v.players.isEmpty()) Plain("Waiting for the first phone…")
        Crowd(v, Color.White, a.onKick)
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            GAMES.forEach { g ->
                val on = game == g.id
                Column(
                    Modifier.weight(1f).fillMaxHeight().alpha(if (on) 1f else 0.65f).bouncyClickable { game = g.id }.clip(RoundedCornerShape(22.dp)).background(Brush.linearGradient(g.colors))
                        .border(4.dp, if (on) Sun else Color.Transparent, RoundedCornerShape(22.dp)).padding(14.dp).testTag("party-game-${g.id}"),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(g.emoji, fontSize = 38.sp)
                    Text(g.name, color = Color.White, fontSize = 19.sp, lineHeight = 21.sp, fontWeight = FontWeight.Black)
                    Text(g.line, color = Color.White, fontSize = 15.sp, lineHeight = 19.sp)
                }
            }
        }
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color(0x38000000)).padding(4.dp)) {
            listOf("easy" to "Easy Chinese", "harder" to "Harder").forEach { (l, label) ->
                Box(Modifier.weight(1f).bouncyClickable { level = l }.clip(RoundedCornerShape(13.dp)).background(if (level == l) Color.White else Color.Transparent).heightIn(min = 48.dp).testTag("party-level-$l"), contentAlignment = Alignment.Center) {
                    Text(label, color = if (level == l) Ink else Color.White, fontSize = 17.sp, fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

// ------------------------------------------------------------------ 🎮

/** Who is which animal: his phone calls people by it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WhoIsWho(v: PartyView) {
    FlowRow(Modifier.fillMaxWidth().testTag("party-who"), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        v.players.forEach { p ->
            val a = Party.avatar(p.avatar)
            Text(
                buildAnnotatedString {
                    append("${a.emoji} ")
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(a.zh) }
                    append(" ${a.py} = ${p.name}")
                },
                color = Color.White, fontSize = 16.sp, modifier = Modifier.clip(CircleShape).background(Color(0x38000000)).padding(horizontal = 12.dp, vertical = 6.dp),
            )
        }
    }
}

@Composable
private fun ColumnScope.Acting(v: PartyView, ui: PartyRoomUi, a: PartyRoomActions, now: () -> Long) {
    val r = v.remote ?: return
    val slow = "slow" in r.hints
    val pulse by rememberInfiniteTransition(label = "ear").animateFloat(1f, 1.08f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "ear")
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.scale(pulse).bouncyClickable(onClick = a.onReplay).size(164.dp).clip(CircleShape).background(Color(0x38FFFFFF)).semantics { contentDescription = "Hear it again" }.testTag("party-replay"), contentAlignment = Alignment.Center) {
            Text("👂", fontSize = 86.sp)
        }
        Text(if (slow) "🐢 tap to hear it again" else "tap to hear it again", color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
    }
    if (ui.voiceProblem != null) Problem(ui.voiceProblem)
    if (r.zh != null || r.py != null || r.en != null) {
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color(0x38000000)).padding(12.dp).testTag("party-hints-shown"), horizontalAlignment = Alignment.CenterHorizontally) {
            r.zh?.let { Text(it, color = Color.White, fontSize = 26.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center) }
            r.py?.let { Text(it, color = Color.White, fontSize = 18.sp, textAlign = TextAlign.Center) }
            r.en?.let { Text("${r.pic.orEmpty()} $it", color = Color.White, fontSize = 18.sp, textAlign = TextAlign.Center) }
        }
    }
    if (r.done || r.timeUp) Plain("They’re deciding…")
    else Text(
        buildAnnotatedString { append("worth "); withStyle(SpanStyle(fontSize = 28.sp, fontWeight = FontWeight.Black)) { append("${PartyScore.remotePoints(maxOf(0L, now() - (r.startedAt ?: now())), r.hints)}") } },
        color = Color.White, fontSize = 18.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
    )
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PartyScore.HINTS.forEach { h ->
            val on = h.kind !in r.hints && !r.done
            Column(
                Modifier.weight(1f).alpha(if (on) 1f else 0.35f).bouncyClickable(enabled = on) { a.onHint(h.kind) }.clip(RoundedCornerShape(16.dp)).background(Color(0x33FFFFFF)).padding(vertical = 10.dp).testTag("party-hint-${h.kind}"),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(h.emoji, color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.Bold)
                Text(h.label, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Text("−${h.cost}", color = Color.White, fontSize = 14.sp)
            }
        }
    }
    WhoIsWho(v)
    Spacer(Modifier.weight(1f))
    Chunky(if (r.done) "${r.voted.size} of ${v.onlineCount} voted" else "✋ Done!", Modifier.testTag("party-done"), enabled = !r.done) { a.send("done") }
    Ghost("🏳️ No idea", Modifier.align(Alignment.CenterHorizontally).testTag("party-give-up")) { a.send("give_up") }
}

@Composable
private fun Problem(text: String) = Text(text, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xD97F1D1D)).padding(12.dp))

// ------------------------------------------------------------------ 🎬

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SecretCard(v: PartyView, small: Boolean) {
    val s = v.subs?.secret ?: return
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Color.White).padding(if (small) 12.dp else 18.dp).testTag("party-secret"), verticalArrangement = Arrangement.spacedBy(if (small) 6.dp else 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(s.emoji, fontSize = if (small) 40.sp else 76.sp)
            Column {
                Text(s.en, color = Ink, fontSize = if (small) 19.sp else 27.sp, fontWeight = FontWeight.Black)
                Text(s.zh, color = Ink, fontSize = if (small) 21.sp else 33.sp, fontWeight = FontWeight.Bold)
                if (!small) Text(s.py, color = Color(0xFF4B5563), fontSize = 17.sp)
            }
        }
        val red = Color(0xFF991B1B)
        FlowRow(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color(0xFFFEE2E2)).padding(horizontal = 14.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp), maxItemsInEachRow = if (small) Int.MAX_VALUE else 1) {
            Text("🚫 Don’t say", color = red, fontSize = 17.sp, fontWeight = FontWeight.Black)
            Text(s.zh, color = red, fontSize = if (small) 18.sp else 22.sp, fontWeight = FontWeight.Bold)
            s.no.forEach { w ->
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold, fontSize = if (small) 18.sp else 22.sp)) { append(w.zh) }
                        if (!small) append("  ${w.py} · ${w.en}")
                    },
                    color = red, fontSize = 16.sp,
                )
            }
        }
    }
}

@Composable
private fun MicNote(mic: String, live: Boolean) {
    val text = when {
        mic == "denied" -> "🎙 The app can’t use the microphone. Allow it in Android’s settings, or type."
        mic == "no_mic" -> "🎙 The microphone didn’t open — type instead."
        mic == "unavailable" -> "🎙 Live subtitles aren’t working right now — type instead."
        mic == "paused" -> "🎙 No connection…"
        live && mic == "listening" -> "🔴 Talk!"
        live -> "🎙 Opening the microphone…"
        else -> return
    }
    Text(text, color = Color.White, fontSize = if (mic == "listening") 24.sp else 17.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().testTag("party-mic"))
}

private const val CHEATING = "🚨 CHEATING"

/** 🚨 CHEATING on red. */
private fun subtitleText(en: String): AnnotatedString = buildAnnotatedString {
    en.split(CHEATING).forEachIndexed { i, part ->
        if (i > 0) withStyle(SpanStyle(background = Color(0xFFDC2626), color = Color.White)) { append(" $CHEATING ") }
        append(part)
    }
}

@Composable
private fun SubtitleScreen(lines: List<PartySubtitle>) {
    Column(
        Modifier.fillMaxWidth().heightIn(min = 110.dp).clip(RoundedCornerShape(20.dp)).background(Color.Black).border(3.dp, Color(0x29FFFFFF), RoundedCornerShape(20.dp)).padding(14.dp).testTag("party-subtitles"),
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.Bottom), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (lines.isEmpty()) Text("Your subtitles appear here…", color = Color(0xFFCBD5E1), fontSize = 17.sp, fontWeight = FontWeight.Bold)
        val shown = lines.takeLast(3)
        shown.forEachIndexed { i, l ->
            val last = i == shown.lastIndex
            Text(subtitleText(l.en), color = if (l.final) Sun else Color(0xFFFEF9C3), fontSize = if (last) 20.sp else 16.sp, lineHeight = if (last) 25.sp else 20.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center, modifier = Modifier.alpha(if (last) 1f else 0.65f))
        }
    }
}

@Composable
private fun TypeInstead(onType: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(Color.White).heightIn(min = 58.dp).padding(horizontal = 16.dp), contentAlignment = Alignment.CenterStart) {
            if (text.isEmpty()) Text("用中文写…", color = Color(0xFF6B7280), fontSize = 20.sp)
            BasicTextField(text, { text = it }, textStyle = TextStyle(color = Ink, fontSize = 20.sp, fontWeight = FontWeight.Bold), modifier = Modifier.fillMaxWidth().testTag("party-type"))
        }
        Ghost("Send") { if (text.isNotBlank()) onType(text); text = "" }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Guesses(v: PartyView) {
    FlowRow(Modifier.fillMaxWidth().testTag("party-guesses"), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        v.subs?.guesses.orEmpty().asReversed().take(10).forEach { g ->
            Row(Modifier.clip(CircleShape).background(Color(0x24FFFFFF)).padding(start = 4.dp, top = 4.dp, bottom = 4.dp, end = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Face(v.player(g.by), 34.dp, 17.sp)
                Text(g.text, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold, textDecoration = if (g.warm) null else TextDecoration.LineThrough)
                if (g.warm) Text("🔥 warm!", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Black)
            }
        }
    }
}

// ------------------------------------------------------------------ the reveal, the scores

private fun revealColors(r: PartyReveal): List<Color> = when {
    r.game == "subs" -> if (r.winner != null) GOOD else BAD
    r.verdict == "yes" -> GOOD
    r.verdict == "no" -> BAD
    else -> MEH
}

@Composable
private fun Plus(text: String, evil: Boolean = false) =
    Text(text, color = if (evil) Color.White else SunInk, fontSize = 18.sp, fontWeight = FontWeight.Black, modifier = Modifier.clip(CircleShape).background(if (evil) Ink else Sun).padding(horizontal = 16.dp, vertical = 7.dp))

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RevealHead(v: PartyView, r: PartyReveal) {
    Column(Modifier.fillMaxWidth().testTag("party-reveal"), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val remote = r.game == "remote"
        val (emoji, word) = when {
            !remote -> r.emoji to r.en.replaceFirstChar { it.uppercase() }
            r.verdict == "yes" -> "🎉" to "DID IT!"
            r.verdict == "close" -> "😂" to "SO CLOSE!"
            r.verdict == "no" -> "🙈" to "NOPE!"
            else -> "🤷" to "Nobody voted"
        }
        Text(emoji, fontSize = 88.sp)
        if (!remote) Caps(if (r.winner != null) "It was" else "Time’s up! It was")
        Shout(word)
        if (remote) Text("${r.emoji} ${r.en}", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (r.winner != null) Plus("🏆 ${v.nameOf(r.winner)} +${r.winnerPoints}")
            if (r.hostPoints > 0) Plus("${v.host.name} +${r.hostPoints}")
            if (r.setterPoints > 0) Plus("😈 ${v.nameOf(r.setter)} +${r.setterPoints}", evil = true)
            if (r.cheats > 0) Plus(if (r.cheats == 1) "🚨 cheated once" else "🚨 cheated ${r.cheats} times", evil = true)
        }
        if (r.votes.size > 1) Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            r.votes.forEach { x ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Face(v.player(x.by), 36.dp, 18.sp)
                    Text(when (x.v) { "yes" -> "✓"; "close" -> "😂"; else -> "✗" }, color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Black)
                }
            }
        }
        if (r.funniest.isNotEmpty()) {
            Caps("What they read")
            r.funniest.forEach { Text(subtitleText(it), color = Sun, fontSize = 18.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.Black).padding(12.dp)) }
        }
    }
}

@Composable
private fun NextButton(v: PartyView, now: () -> Long, onNext: () -> Unit) {
    val open = now() - v.phaseAt >= 2_600
    val secs = PartyScore.secondsLeft(v.deadline, now())
    Chunky((if (v.round >= v.rounds) "🏆 The scores" else "Next round") + if (v.deadline != null && secs in 1..9) "  $secs" else "", Modifier.testTag("party-next"), enabled = open, onClick = onNext)
}

/** The Chinese of a finished round — his phone only: ▶, + Add as card, what he said and one better way. */
@Composable
private fun HisNotes(r: PartyReveal, a: PartyRoomActions, listed: Boolean) {
    val zh = r.zh ?: return
    val soft = Color(0xFF4B5563)
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color.White).padding(16.dp).testTag("party-notes"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(zh, color = Ink, fontSize = if (listed) 21.sp else 25.sp, lineHeight = 32.sp, fontWeight = FontWeight.Bold)
        Text(r.py.orEmpty(), color = soft, fontSize = 17.sp)
        if (listed) Text("${r.emoji} ${r.en}", color = Ink, fontSize = 16.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (r.game == "remote") SoftButton("▶", "Play") { a.onPlay(r.round) }
            SoftButton("+ Add as card") { a.onAdd(if (r.game == "remote") zh else zh.removeSuffix("。"), r.py.orEmpty(), r.en, if (r.game == "remote") "command" else "secret") }
        }
        if (r.game == "subs" && r.said.isNotEmpty()) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(Color(0xFFE5E7EB)))
            Caps("You said", Violet)
            Text(r.said.joinToString(" ") { it.zh }, color = Ink, fontSize = 19.sp, lineHeight = 27.sp)
            val b = r.better
            if (b != null) {
                Text(b.english, color = Ink, fontSize = 16.sp)
                Caps("A better way", Violet)
                Text(b.zh, color = Ink, fontSize = 21.sp, lineHeight = 29.sp, fontWeight = FontWeight.Bold)
                Text(b.py, color = soft, fontSize = 16.sp)
                Text("💡 ${b.tip}", color = Ink, fontSize = 16.sp)
                SoftButton("+ Add as card") { a.onAdd(b.zh, b.py, b.english, "better") }
            } else if (r.betterState == "wanted") Text("✦ Finding a better way to say it…", color = soft, fontSize = 16.sp)
        }
    }
}

@Composable
private fun SoftButton(label: String, describe: String? = null, onClick: () -> Unit) {
    Box(
        Modifier.bouncyClickable(onClick = onClick).clip(RoundedCornerShape(12.dp)).background(Color(0xFFEDE9FE)).heightIn(min = 48.dp).padding(horizontal = 16.dp).semantics { if (describe != null) contentDescription = describe },
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Color(0xFF5B21B6), fontSize = 16.sp, fontWeight = FontWeight.Black) }
}

@Composable
private fun Scores(v: PartyView, big: Boolean) {
    val rows = Party.scoreRows(v)
    val top = rows.first().score
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color(0x33000000)).padding(6.dp).testTag("party-scores")) {
        rows.forEach { r ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (r.id == v.you) Color(0x2EFFFFFF) else Color.Transparent).padding(horizontal = 8.dp, vertical = if (big) 8.dp else 5.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Face(r.player, if (big) 54.dp else 36.dp, if (big) 28.sp else 18.sp)
                Text(if (r.id == v.you) "${r.name} (you)" else r.name, color = Color.White, fontSize = if (big) 20.sp else 17.sp, fontWeight = FontWeight.Bold, maxLines = 1, modifier = Modifier.weight(1f))
                if (big && top > 0 && r.score == top) Text("👑", fontSize = 22.sp)
                Text("${r.score}", color = Color.White, fontSize = if (big) 20.sp else 17.sp, fontWeight = FontWeight.Black)
            }
        }
    }
}
