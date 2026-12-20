package dev.jeromeswannack.chineselearning.lab.ui.inperson

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGames
import dev.jeromeswannack.chineselearning.lab.core.calls.InPerson
import dev.jeromeswannack.chineselearning.lab.data.api.InPersonGameDto
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityActions
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityPickerSheet
import dev.jeromeswannack.chineselearning.lab.ui.calls.ActivityTile
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabBottomSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ToggleRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.teaching.QrCode
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/*
 * 🤝 Games in person — the host's screens (web: pages/InPersonPage.tsx, pages/InPersonGamePage.tsx,
 * components/inPerson/InPersonParts.tsx; docs/IN_PERSON_GAMES.md). Stateless: the ViewModels are in InPersonNav.kt.
 */

// ------------------------------------------------------------------ the list

data class InPersonListUi(
    val games: List<InPersonGameDto> = emptyList(),
    val loading: Boolean = true,
    val error: String? = null,
    val bests: Map<String, CallGames.GameBest> = emptyMap(),
    /** 🕘 My game history in the games menu. */
    val gameHistory: dev.jeromeswannack.chineselearning.lab.ui.calls.GameHistoryUi? = null,
    val starting: Boolean = false,
    val startError: String? = null,
)

data class InPersonListActions(
    val onBack: () -> Unit = {},
    val onStart: (activityId: String, record: Boolean, chineseOnly: Boolean) -> Unit = { _, _, _ -> },
    val onOpen: (InPersonGameDto) -> Unit = {},
    val onCategory: (String, Int) -> Unit = { _, _ -> },
    /** The games menu opened (🕘 refresh the history). */
    val onOpenGames: () -> Unit = {},
)

@Composable
fun InPersonListScreen(ui: InPersonListUi, actions: InPersonListActions, initialPicker: Boolean = false, initialChosen: String? = null) {
    var picking by remember { mutableStateOf(initialPicker) }
    var chosen by remember { mutableStateOf(initialChosen) }
    var record by remember { mutableStateOf(true) }
    // 🇨🇳 Chinese only in person: ON by default (the host turns it off here).
    var chineseOnly by remember { mutableStateOf(true) }
    LabScreen(title = "🤝 Games in person", onBack = actions.onBack) {
        item {
            Text(
                "Play any game for two with someone next to you — your tutor at a lesson, a friend at a café. Pick a game; they scan a QR code and play on their own phone, no app or account. Your phone records the audio.",
                color = Lab.colors.ink, fontSize = 16.sp,
            )
        }
        item { PrimaryPill("🎲 Pick a game", Modifier.fillMaxWidth().testTag("in-person-pick")) { picking = true } }
        item { Text("Your games", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp)) }
        when {
            ui.loading && ui.games.isEmpty() -> item { Text("Loading…", color = Lab.colors.muted) }
            ui.error != null && ui.games.isEmpty() -> item { InlineNotice(ui.error, kind = NoticeKind.Offline) }
            ui.games.isEmpty() -> item { Text("None yet — your games, their ★ and recordings will be here.", color = Lab.colors.muted) }
            else -> items(ui.games.size) { i ->
                val g = ui.games[i]
                NavRow(
                    g.emoji,
                    g.title + (g.guest_name?.let { " · with $it" } ?: ""),
                    desc = buildString {
                        append(if (g.status != "ended") "Open" else "Played")
                        if (g.has_audio) append(" · 🎙")
                        g.best_stars?.let { append(" · ${CallGames.starText(it)}") }
                    },
                    onClick = { actions.onOpen(g) },
                )
            }
        }
    }
    if (picking) {
        LabBottomSheet(onDismiss = { picking = false }, title = "🤝 Games in person") {
            LaunchedEffect(Unit) { actions.onOpenGames() }
            ActivityPickerSheet(running = null, bests = ui.bests, onCategory = actions.onCategory, review = false, history = ui.gameHistory, inPerson = true) { id ->
                picking = false
                chosen = id
            }
        }
    }
    chosen?.let { id ->
        val game = remember(id) { CallGames.menuGames().firstOrNull { it.id == id } }
        val spec = remember(id) { CallActivities.find(id) }
        if (game != null && spec != null) {
            LabBottomSheet(onDismiss = { if (!ui.starting) chosen = null }) {
                Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(game.emoji, fontSize = 34.sp)
                        Column {
                            Text(game.title, color = Lab.colors.ink, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                            game.titleZh?.let { Text(it, color = Lab.colors.muted, fontSize = 15.sp) }
                        }
                    }
                    Text(game.summary, color = Lab.colors.ink, fontSize = 16.sp)
                    val guestRole = spec.roleNames.of(spec.tutorRole)
                    val myRole = spec.roleNames.of(CallActivities.otherRole(spec.tutorRole))
                    Text("You play $myRole; they play $guestRole (swap any time).", color = Lab.colors.ink, fontSize = 16.sp)
                    ToggleRow("🎙", "Record the audio on this phone", record, desc = "They’re told before they press Ready. Only you can play it back.") { record = it }
                    val scored = spec.kind != dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.ROLEPLAY
                    if (scored) ToggleRow(
                        "🇨🇳", "Chinese only (English costs a star)", chineseOnly,
                        desc = "Your phone listens for English while you play — and gives you a quick ✓ / ● per round, with tips after the game in its 🕘 History. ${InPerson.ENGLISH_CAVEAT}",
                    ) { chineseOnly = it }
                    ui.startError?.let { InlineNotice(it, kind = NoticeKind.Error) }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SecondaryPill("Cancel", enabled = !ui.starting) { chosen = null }
                        PrimaryPill(if (ui.starting) "Starting…" else "Start · show the QR code", Modifier.weight(1f).testTag("in-person-start"), enabled = !ui.starting) { actions.onStart(id, record, chineseOnly && spec.kind != dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.ROLEPLAY) }
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------------ one game

data class InPersonGameUi(
    val game: InPersonGameDto? = null,
    val info: InPerson.GameInfo? = null,
    val lobby: InPerson.Lobby? = null,
    val session: ActivitySession? = null,
    val link: String? = null,
    val connected: Boolean = false,
    val fatal: String? = null,
    val loadError: String? = null,
    val ended: Boolean = false,
    /** The 🎙 is on (recording this game) and since when. */
    val recording: Boolean = false,
    val recordingSince: Long = 0,
    val recFailed: Boolean = false,
    /** A recording to play: on the phone or on the server. */
    val canPlay: Boolean = false,
    val playing: Boolean = false,
    val bests: Map<String, CallGames.GameBest> = emptyMap(),
    /** The new link's QR during the game (after "Remove guest · new link"). */
    val inviteOpen: Boolean = false,
    /** 🇬🇧 This phone's English check (off | connecting | listening | unavailable…) and 🎲 this round's ✓ / ●. */
    val englishCheck: String = "off",
    val roundVerdict: String? = null,
)

data class InPersonGameActions(
    val onBack: () -> Unit = {},
    val onEnd: () -> Unit = {},
    /** Remove the guest holding the seat AND make a new link (the old one stops working). */
    val onRelease: () -> Unit = {},
    val onCloseInvite: () -> Unit = {},
    val onNewLink: () -> Unit = {},
    val onCopy: (String) -> Unit = {},
    val onShare: (String) -> Unit = {},
    val onStartRecording: () -> Unit = {},
    val onStopRecording: () -> Unit = {},
    val onPlay: () -> Unit = {},
    val onAnother: () -> Unit = {},
    val onDelete: () -> Unit = {},
    val activity: ActivityActions = ActivityActions(),
)

@Composable
fun InPersonGameScreen(ui: InPersonGameUi, actions: InPersonGameActions, now: () -> Long = System::currentTimeMillis) {
    var confirmEnd by remember { mutableStateOf(false) }
    var confirmRelease by remember { mutableStateOf(false) }
    val game = ui.game
    val playing = ui.lobby?.status == "playing" && ui.session != null && !ui.ended
    Column(Modifier.fillMaxSize().background(Lab.colors.background).windowInsetsPadding(WindowInsets.safeDrawing).testTag("in-person-game")) {
        // The bar: back, the game, the connection dot, End / Cancel.
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("‹", fontSize = 28.sp, color = Lab.colors.ink, modifier = Modifier.size(48.dp).clip(CircleShape).bouncyClickable { actions.onBack() }.padding(top = 4.dp), textAlign = TextAlign.Center)
            Text("${game?.emoji ?: "🎲"} ${game?.title ?: ""}", color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (!ui.ended && game != null) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(if (ui.connected) Palette.Good else Color(0xFFF59E0B)))
                SecondaryPill(if (playing) "End" else "Cancel", danger = true, horizontalPadding = 14.dp, modifier = Modifier.testTag("in-person-end")) { if (playing) confirmEnd = true else actions.onEnd() }
            }
        }
        when {
            ui.loadError != null && game == null -> InlineNotice(ui.loadError, Modifier.padding(16.dp), kind = NoticeKind.Error)
            game == null -> Text("Loading…", color = Lab.colors.muted, modifier = Modifier.padding(16.dp))
            ui.ended -> Result(ui, actions)
            playing -> {
                if (game.record) RecordingBar(ui, actions, now)
                if (ui.lobby?.guestHere == false) Text(InPerson.lobbyLine(ui.lobby!!, game.record), color = Color(0xFF78350F), fontSize = 15.sp, modifier = Modifier.fillMaxWidth().background(Color(0xFFFEF3C7)).padding(horizontal = 16.dp, vertical = 8.dp))
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Playing with ${ui.lobby?.guestName?.ifEmpty { null } ?: "your partner"}", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.weight(1f))
                    Text(
                        "🔗 Remove guest · new link", color = Lab.colors.accent, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).bouncyClickable { confirmRelease = true }.padding(horizontal = 8.dp, vertical = 12.dp).testTag("in-person-replace-guest"),
                    )
                }
                ActivityTile(
                    ui.session!!, InPerson.HOST, actions.activity.copy(close = { confirmEnd = true }), Modifier.weight(1f), bests = ui.bests,
                    englishCheck = ui.englishCheck, roundVerdict = ui.roundVerdict, inPerson = true,
                )
            }
            else -> Lobby(ui, actions)
        }
        ui.fatal?.let { InlineNotice(it, Modifier.padding(16.dp), kind = NoticeKind.Warning) }
    }
    if (confirmRelease) ConfirmDialog(
        "Remove ${ui.lobby?.guestName?.ifEmpty { null } ?: "your partner"}?",
        "Their page is closed and the old link stops working. Show the new QR code to the right phone — the game carries on.",
        "Remove · new link",
        onConfirm = { confirmRelease = false; actions.onRelease() },
        onDismiss = { confirmRelease = false },
    )
    if (ui.inviteOpen && ui.link != null) {
        LabBottomSheet(onDismiss = actions.onCloseInvite, title = "The new link") {
            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("The game carries on — the phone that opens this link takes the seat.", color = Lab.colors.ink, textAlign = TextAlign.Center)
                QrCode(ui.link, sizeDp = 240.dp)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryPill("📋 Copy link") { actions.onCopy(ui.link) }
                    SecondaryPill("📤 Share") { actions.onShare(ui.link) }
                }
                PrimaryPill("Done", Modifier.fillMaxWidth()) { actions.onCloseInvite() }
            }
        }
    }
    if (confirmEnd) ConfirmDialog("End the game?", "It ends for both of you; the result and the recording are kept.", "End", onConfirm = { confirmEnd = false; actions.onEnd() }, onDismiss = { confirmEnd = false }, danger = true)
}

@Composable
private fun Lobby(ui: InPersonGameUi, actions: InPersonGameActions) {
    val game = ui.game ?: return
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            ui.lobby?.let { InPerson.lobbyLine(it, game.record) } ?: "Connecting…",
            color = Color(0xFF1E3A8A), fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFFEFF6FF)).padding(12.dp).testTag("in-person-lobby"),
        )
        if ((ui.lobby?.knocks ?: 0) > 0) {
            InlineNotice(
                "Someone else opened the link while ${ui.lobby?.guestName?.ifEmpty { null } ?: "your partner"} has the seat. Not the right phone? A new link closes their page and the old link stops working.",
                kind = NoticeKind.Warning, actionLabel = "Remove · new link", onAction = actions.onRelease,
            )
        }
        LabCard(Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                val link = ui.link
                if (link == null) {
                    Text("The link was shown when the game was made. Make a new one (the old link stops working).", color = Lab.colors.muted, textAlign = TextAlign.Center)
                    PrimaryPill("🔗 New link", Modifier.testTag("in-person-new-link")) { actions.onNewLink() }
                } else {
                    Text(
                        "Ask them to scan this with their phone’s camera — it opens a web page (no app, no account). They play ${ui.info?.guestRole ?: "the other side"}.",
                        color = Lab.colors.ink, fontSize = 16.sp, textAlign = TextAlign.Center,
                    )
                    QrCode(link, Modifier.testTag("in-person-qr"), sizeDp = 240.dp)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SecondaryPill("📋 Copy link") { actions.onCopy(link) }
                        SecondaryPill("📤 Share") { actions.onShare(link) }
                    }
                    Text("Anyone with this link can join as your partner until the game ends.", color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
                }
            }
        }
        if (game.record) Text("🎙 Your phone records the audio once the game starts — they’re told before they press Ready.", color = Lab.colors.muted, fontSize = 14.sp)
    }
}

internal fun clock(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, (s % 3600) / 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

@Composable
private fun RecordingBar(ui: InPersonGameUi, actions: InPersonGameActions, now: () -> Long) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp).clip(RoundedCornerShape(24.dp))
            .background(if (ui.recording) Color(0xFFFEE2E2) else Lab.colors.faint).padding(start = 14.dp, end = 4.dp).heightIn(min = 48.dp).testTag("in-person-recording"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (ui.recording) {
            Box(Modifier.size(12.dp).clip(CircleShape).background(Palette.Again))
            Spacer(Modifier.width(10.dp))
            Text("🎙 Recording ${clock(now() - ui.recordingSince)}", color = Color(0xFF991B1B), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            SecondaryPill("■ Stop", horizontalPadding = 14.dp) { actions.onStopRecording() }
        } else {
            Text(if (ui.recFailed) "🎙 The microphone didn’t open." else "🎙 Not recording.", color = Lab.colors.ink, modifier = Modifier.weight(1f))
            SecondaryPill("● Record", horizontalPadding = 14.dp) { actions.onStartRecording() }
        }
    }
}

@Composable
private fun Result(ui: InPersonGameUi, actions: InPersonGameActions) {
    val game = ui.game ?: return
    val summary = game.summary as? JsonObject
    fun int(k: String) = (summary?.get(k) as? JsonPrimitive)?.intOrNull ?: 0
    val lines = (summary?.get("lines") as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.content }.orEmpty()
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("🎉 ${game.guest_name?.let { "Played with $it" } ?: "Game over"}", color = Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        LabCard(Modifier.fillMaxWidth().testTag("in-person-result")) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                game.best_stars?.let { Text(CallGames.starText(it), color = Color(0xFFF59E0B), fontSize = 28.sp) }
                if (summary == null) Text("Nothing was played.", color = Lab.colors.muted)
                else Text(if (int("scored") > 0) "${int("correct")} / ${int("scored")} right" else "${int("played")} of ${int("total_rounds")} rounds played", color = Lab.colors.ink, fontWeight = FontWeight.Bold)
                lines.forEach { Text("• $it", color = Lab.colors.ink, fontSize = 15.sp) }
            }
        }
        if (game.record) {
            Text("🎙 The recording", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            if (ui.canPlay) SecondaryPill(if (ui.playing) "■ Stop" else "▶ Play the recording", Modifier.testTag("in-person-play")) { actions.onPlay() }
            if (!game.has_audio) Text("Kept on this phone until it uploads (in the background, when you’re online).", color = Lab.colors.muted, fontSize = 14.sp)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PrimaryPill("🎲 Play another game", Modifier.weight(1f)) { actions.onAnother() }
            SecondaryPill("Delete", danger = true) { actions.onDelete() }
        }
    }
}
