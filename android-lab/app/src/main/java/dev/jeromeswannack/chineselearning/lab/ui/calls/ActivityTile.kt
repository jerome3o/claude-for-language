package dev.jeromeswannack.chineselearning.lab.ui.calls

import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.study.DiffMarkedText
import dev.jeromeswannack.chineselearning.lab.ui.study.cells
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySpec
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGames
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.study.AddChunkExisting
import dev.jeromeswannack.chineselearning.lab.ui.study.AddChunkSheet
import dev.jeromeswannack.chineselearning.lab.ui.study.Chunk
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceActions
import kotlinx.coroutines.launch
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabBottomSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.IntrinsicSize
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** A moment the activity tile wants felt (haptics + the Sounds fx, wired in CallRoute). */
enum class ActivityFeel { TICK, CORRECT, WRONG, DONE }

/** What the activity tile does (CallController's activity actions). */
data class ActivityActions(
    /** Act in the running session (the room runs the engine). */
    val act: (ActivityAction) -> Unit = {},
    /** 🀄 Mahjong: an op for the room (MahjongCall.*Op); the room answers with my own `mahjong` view. */
    val mahjong: (kotlinx.serialization.json.JsonObject) -> Unit = {},
    /** 🀄 Mahjong analytics (event, props). */
    val mahjongTrack: (String, Map<String, Any?>) -> Unit = { _, _ -> },
    /** ✕ — close it for both (its result is kept with the lesson). */
    val close: () -> Unit = {},
    /** Say a Chinese line on this device only (a dialogue line, a phrase, the answerer's replay). */
    val speak: (String) -> Unit = {},
    val feel: (ActivityFeel) -> Unit = {},
    /** "Words you needed" → + Add as card: the same AddChunkSheet calls as chat "Save as flashcard" (decks in queue order). */
    val cards: SentenceActions = SentenceActions(),
    /** The deck names already holding a hanzi (non-empty → "⚡ Study it today" first instead of a duplicate). */
    val decksHolding: suspend (String) -> List<String> = { emptyList() },
    /** A word from "Words you needed" was added ([wordKind] target | hint, [where] round | summary) — analytics. */
    val wordAdded: (wordKind: String, where: String) -> Unit = { _, _ -> },
    /** Arrange the room: I pressed Check and the score came back ([role] arranger | guide | solo) — analytics. */
    val arrangeChecked: (round: Int, right: Int, total: Int, role: String) -> Unit = { _, _, _, _ -> },
    /** Book by phone: my Confirm came back ([right] of [total] details; [role] staff | solo) — analytics. */
    val bookingConfirmed: (round: Int, right: Int, total: Int, role: String) -> Unit = { _, _, _, _ -> },
    /** 🔢 Numbers: a round ended on the typer's device ([tried] / [right] numbers) — analytics. */
    val numbersRound: (level: String, tried: Int, right: Int, solo: Boolean) -> Unit = { _, _, _, _ -> },
    /** 🚕 / 🏨 Errands: my Done came back ([right] of [total] details; [role] a | b | solo) — analytics. */
    val errandDone: (round: Int, right: Int, total: Int, role: String) -> Unit = { _, _, _, _ -> },
    /** 💰 Haggling: a round I ended came back ([outcome] deal | walk; [role] buyer | vendor | solo) — analytics. */
    val haggleEnded: (round: Int, outcome: String, stars: Int, pct: Int, role: String) -> Unit = { _, _, _, _, _ -> },
    /** 🧾 Paying the bill: a round I ended came back ([payer] a | b | aa; [role] friend | solo) — analytics. */
    val billEnded: (round: Int, payer: String, goalMet: Boolean, used: Int, total: Int, role: String) -> Unit = { _, _, _, _, _, _ -> },
    /** 🎬 Scenario games: the summary was reached on the host's device ([stars] over [rounds]; [role] a | b | solo) — analytics. */
    val scenarioEnded: (rounds: Int, right: Int, total: Int, stars: Int, role: String) -> Unit = { _, _, _, _, _ -> },
    /** The room's clock on this device (timed games: 🔢 Numbers). */
    val now: () -> Long = { System.currentTimeMillis() },
    /** 🎲 A new best was shown ([stars] 1–3; [role] a | b | solo) — analytics. */
    val gameBest: (kind: String, stars: Int, role: String) -> Unit = { _, _, _ -> },
    /** 🇬🇧 "That wasn't English" tapped ([mine] = my own flag; [phase] play | reveal | done) — analytics. */
    val englishDismissed: (kind: String, mine: Boolean, phase: String) -> Unit = { _, _, _ -> },
    /** 🗺️ China map, the basics: check what he said about a place (POST /api/geography/fact-check) → the claims as sent. */
    val geoFactCheck: suspend (region: String, text: String) -> Result<kotlinx.serialization.json.JsonElement> = { _, _ -> Result.failure(IllegalStateException("The check needs a connection — try again when you’re online.")) },
)

/** Kinds whose solo view shows both sides at once (no "viewing as" switch). */
private val BOTH_SIDES = setOf(ActivityKinds.ARRANGE, ActivityKinds.BOOKING, ActivityKinds.NUMBERS, ActivityKinds.ERRAND, ActivityKinds.HAGGLE, ActivityKinds.BILL, ActivityKinds.SCENARIO, ActivityKinds.SHOWME, ActivityKinds.TWENTY, ActivityKinds.SHOP, ActivityKinds.DRAW, ActivityKinds.MEET, ActivityKinds.GEOGRAPHY)

/** The room the activity tile leaves at its top for the faces box in a top corner (render-only, like the web's CallTiles). */
val LocalActivityInsetTop = compositionLocalOf { 0.dp }

/** TILE_HEADER.activity: the tile's header row; in a top corner the faces box sits below it. */
private val HEADER = 48.dp

private val Right = Palette.Good
private val Wrong = Palette.Again

/** Screenshots: render the tile as a solo player would after "Viewing as B" (null = the default). */
data class ActivityUiSeed(
    val viewAs: String? = null,
    val pickerOpen: Boolean = false,
    val cellSheet: String? = null,
    val hostMenu: Boolean = false,
    /** Show the "Roles swapped — now …" banner as if the roles had just swapped. */
    val swapNotice: Boolean = false,
    /** Arrange the room: this thing is selected (lifted in the tray / ringed in the room). */
    val arrangeSelected: String? = null,
)

/**
 * The in-call activity on the stage (web components/calls/ActivityTile.tsx): the room's session,
 * drawn from [me]'s side. Every control shows only when the engine would accept it from me
 * (`reduce(session, action, me) != null`), so the buttons always follow the rules exactly.
 */
@Composable
fun ActivityTile(
    s: ActivitySession,
    me: String,
    actions: ActivityActions,
    modifier: Modifier = Modifier,
    topInset: Dp = 0.dp,
    endInset: Dp = 0.dp,
    compact: Boolean = false,
    seed: ActivityUiSeed = ActivityUiSeed(),
    /** The tutor's "Show for student", in the header before ✕. */
    headerAction: (@Composable () -> Unit)? = null,
    /** 🎲 The student's best per game (GET /api/calls/:id/game-bests): the ★ before this session decides "New best!". */
    bests: Map<String, CallGames.GameBest> = emptyMap(),
    /** 🇬🇧 My mic's English check (Chinese only): "unavailable" shows a quiet note; the game is never blocked. */
    englishCheck: String = "off",
    /** 🎲 Game feedback: this round's chip (good | later | checking | none; null = none) — the student's phone. */
    roundVerdict: String? = null,
    /** 🤝 In person: ONE phone in a room listens — the flags carry the caveat; the ● says the tips come in the game's history. */
    inPerson: Boolean = false,
    /** 🀄 Mahjong: my view of the game from the room (only my own tiles); null = the lobby / dealing. */
    mahjongView: dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView? = null,
    /** The room's clock on this phone (mahjong claim countdowns). */
    roomNow: () -> Long = System::currentTimeMillis,
) {
    val mine = CallActivities.rolesOf(s, me)
    val solo = mine.size == 2
    // His best at this game BEFORE this session (taken once per session, while nothing is scored yet).
    var startBest by remember(s.sessionId) { mutableStateOf<Int?>(bests[s.spec.id]?.bestStars) }
    if (startBest == null && s.results.isEmpty() && bests[s.spec.id] != null) startBest = bests[s.spec.id]?.bestStars
    var viewAs by rememberSaveable(s.sessionId) { mutableStateOf(seed.viewAs ?: s.spec.tutorRole) }
    // The role whose screen I see: mine; both in a solo call (switchable); a stranger sees B's.
    val role = when {
        solo -> viewAs
        mine.isNotEmpty() -> mine.first()
        else -> "b"
    }
    val v = ActivityView(s, me, role, actions)

    // "Roles swapped — now you guess": my role changed within the same session (never solo, never on first sight).
    var swapNotice by remember { mutableStateOf(if (seed.swapNotice) CallActivities.rolesSwappedNotice(s.spec, role) else null) }
    var lastRole by remember { mutableStateOf<Pair<String, String>?>(null) }
    val myRole = if (!solo && mine.isNotEmpty()) mine.first() else null
    LaunchedEffect(s.sessionId, myRole) {
        val prev = lastRole
        lastRole = myRole?.let { s.sessionId to it }
        if (myRole != null && prev != null && prev.first == s.sessionId && prev.second != myRole) {
            swapNotice = CallActivities.rolesSwappedNotice(s.spec, myRole)
            actions.feel(ActivityFeel.TICK)
        }
    }
    LaunchedEffect(swapNotice) {
        if (swapNotice != null && !seed.swapNotice) {
            kotlinx.coroutines.delay(SWAP_NOTICE_MS)
            swapNotice = null
        }
    }

    // Feel the reveals and the end (both devices), never on first sight.
    var seen by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(s.sessionId, s.round, s.phase) {
        val key = "${s.sessionId}:${s.round}:${s.phase}"
        val first = seen == null
        seen = key
        if (first) return@LaunchedEffect
        when (s.phase) {
            ActivityPhases.REVEAL -> when (s.results.firstOrNull { it.round == s.round }?.correct) {
                true -> actions.feel(ActivityFeel.CORRECT)
                false -> actions.feel(ActivityFeel.WRONG)
                null -> actions.feel(ActivityFeel.TICK)
            }
            ActivityPhases.DONE -> actions.feel(ActivityFeel.DONE)
        }
    }

    if (compact) {
        Column(modifier.fillMaxSize().background(Lab.colors.background).padding(10.dp), verticalArrangement = Arrangement.Center) {
            Text("${CallActivities.KIND_INFO[s.spec.kind]?.icon ?: "🎲"} ${s.spec.title}", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(progressLabel(s), color = Lab.colors.muted, fontSize = 12.sp)
        }
        return
    }

    if (s.spec.kind == ActivityKinds.MAHJONG) {
        Column(modifier.fillMaxSize().background(Lab.colors.background).testTag("activity-tile")) {
            ActivityHeader(v, false, onViewAs = {}, endInset = endInset, initialMenu = false, action = headerAction)
            Box(Modifier.fillMaxWidth().weight(1f).padding(top = topInset).padding(4.dp)) {
                dev.jeromeswannack.chineselearning.lab.ui.mahjong.MahjongActivityBody(s, me, mahjongView, actions.mahjong, actions.mahjongTrack, roomNow)
            }
        }
        return
    }

    Column(modifier.fillMaxSize().background(Lab.colors.background).testTag("activity-tile")) {
        ActivityHeader(v, solo && s.spec.kind !in BOTH_SIDES, onViewAs = { viewAs = it; actions.feel(ActivityFeel.TICK) }, endInset = endInset, initialMenu = seed.hostMenu, action = headerAction)
        BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
            val wide = maxWidth >= 600.dp
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = topInset).padding(horizontal = if (wide) 32.dp else 16.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    swapNotice?.let { SwapBanner(it) }
                    // What I do, big: the badge for my role (solo: the role I'm viewing as); none for a stranger or at the end.
                    if ((solo || mine.isNotEmpty()) && s.phase != ActivityPhases.DONE && !(solo && s.spec.kind in BOTH_SIDES)) RoleBadge(s.spec, role)
                    AnimatedContent(
                        // Review together: selecting an item is not a new round (the list stays put).
                        targetState = Triple(s.sessionId, if (s.spec.kind == ActivityKinds.REVIEW) 0 else s.round, s.phase == ActivityPhases.DONE),
                        transitionSpec = { (fadeIn() + scaleIn(spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow), initialScale = 0.96f)) togetherWith fadeOut() },
                        label = "activity-round",
                    ) { _ ->
                        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            val side = if (solo) "solo" else role
                            if (s.phase == ActivityPhases.REVEAL && !CallGames.playIsSession(s.spec.kind)) PlayStars(s, startBest, side, whole = false, actions)
                            if (s.phase == ActivityPhases.REVEAL && (roundVerdict == "good" || roundVerdict == "later")) RoundVerdict(roundVerdict, inPerson)
                            if (s.chineseOnly == true && s.phase != ActivityPhases.DONE) {
                                EnglishFlags(v, if (CallGames.playIsSession(s.spec.kind)) null else s.round, inPerson)
                                if (englishCheck == "unavailable") Hint("🇬🇧 English check unavailable right now — the game plays on as normal.", Modifier.testTag("game-english-unavailable"))
                            }
                            if (s.phase == ActivityPhases.DONE) {
                                PlayStars(s, startBest, side, whole = true, actions)
                                if (s.chineseOnly == true) EnglishFlags(v, null, inPerson)
                                DoneBody(v)
                            }
                            else when (s.spec.kind) {
                                ActivityKinds.DESCRIBE -> DescribeBody(v)
                                ActivityKinds.INFO_GAP -> InfoGapBody(v, seed.cellSheet)
                                ActivityKinds.ROLEPLAY -> RoleplayBody(v)
                                ActivityKinds.BUILD -> BuildBody(v)
                                ActivityKinds.QUIZ -> QuizBody(v)
                                ActivityKinds.DICTATION -> DictationBody(v)
                                ActivityKinds.REVIEW -> ReviewBody(v, wide)
                                ActivityKinds.ARRANGE -> ArrangeBody(v.s, v.me, v.role, v.actions, wide, seed.arrangeSelected)
                                ActivityKinds.BOOKING -> BookingBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.NUMBERS -> NumbersBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.ERRAND -> ErrandBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.HAGGLE -> HaggleBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.BILL -> BillBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.SCENARIO -> ScenarioBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.SHOWME -> ShowMeBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.TWENTY -> TwentyBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.SHOP -> ShopBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.DRAW -> DrawBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.MEET -> MeetBody(v.s, v.me, v.role, v.actions, wide)
                                ActivityKinds.GEOGRAPHY -> GeographyBody(v.s, v.me, v.role, v.actions, wide)
                                in ActivityKinds.WEB_ONLY -> WebOnlyBody(v)
                                else -> UnknownBody(v)
                            }
                        }
                    }
                    Spacer(Modifier.height(24.dp))
                }
            }
        }
    }
}

/** Everything a body needs: the session, whose view it is, and what I may do. */
private class ActivityView(val s: ActivitySession, val me: String, val role: String, val actions: ActivityActions) {
    val spec: ActivitySpec get() = s.spec
    val other: String get() = CallActivities.otherRole(role)
    val phase: String get() = s.phase
    /** The engine would take [a] from me now. */
    fun can(a: ActivityAction): Boolean = CallActivities.reduce(s, a, me, 0) != null
    fun act(a: ActivityAction, feel: ActivityFeel? = ActivityFeel.TICK) {
        feel?.let(actions.feel)
        actions.act(a)
    }
    fun name(role: String): String = firstName(s.names[s.roles.of(role)] ?: "Someone")
    /** The other person's name — "your partner" in a solo call (I'm both). */
    fun otherName(): String = if (s.roles.a == s.roles.b) "your partner" else name(other)
    val result get() = s.results.firstOrNull { it.round == s.round }
}

internal fun firstName(n: String) = n.trim().substringBefore(' ').ifEmpty { n }

private fun progressLabel(s: ActivitySession): String {
    val total = CallActivities.totalRounds(s.spec)
    if (s.phase == ActivityPhases.DONE) return "Finished"
    return when (s.spec.kind) {
        ActivityKinds.ROLEPLAY -> "Line ${s.round + 1} / $total"
        ActivityKinds.INFO_GAP -> if (s.phase == ActivityPhases.REVEAL) "Checked" else "Fill in the table"
        ActivityKinds.REVIEW -> if (total == 0) "Nothing to review" else "${s.results.size} of $total reviewed"
        ActivityKinds.NUMBERS -> "Round ${s.round + 1} · ${dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.LEVEL_INFO[dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.levelOf(s.data.level)]?.label.orEmpty()}"
        else -> "Round ${s.round + 1} / $total"
    }
}

// ------------------------------------------------------------------ header

@Composable
private fun ActivityHeader(v: ActivityView, solo: Boolean, onViewAs: (String) -> Unit, endInset: Dp, initialMenu: Boolean, action: (@Composable () -> Unit)? = null) {
    val s = v.s
    val info = CallActivities.KIND_INFO[s.spec.kind]
    val score = CallActivities.scoreOf(s)
    var menu by remember { mutableStateOf(initialMenu) }
    val controls = listOf(
        ActivityAction.Skip to "⏭ Skip this round",
        ActivityAction.ResetRound to "↺ Reset the round",
        ActivityAction.SwapRoles to "⇄ Swap roles",
        ActivityAction.Restart to "⟲ Start again",
        ActivityAction.Finish to "🏁 End the activity",
    ).filter { (a, _) -> v.can(a) }
    Row(
        Modifier.fillMaxWidth().height(HEADER).background(Lab.colors.card).padding(start = 12.dp, end = 4.dp + endInset),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(if (s.spec.kind == ActivityKinds.ERRAND && s.spec.venue == "hotel") "🏨" else if (s.spec.kind == ActivityKinds.SCENARIO || s.spec.kind == ActivityKinds.SHOWME || s.spec.kind == ActivityKinds.TWENTY || s.spec.kind == ActivityKinds.SHOP || s.spec.kind == ActivityKinds.DRAW || s.spec.kind == ActivityKinds.MEET || s.spec.kind == ActivityKinds.GEOGRAPHY) s.spec.emoji ?: info?.icon ?: "🎲" else info?.icon ?: "🎲", fontSize = 20.sp)
        Column(Modifier.weight(1f)) {
            Text(s.spec.title, color = Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(progressLabel(s), color = Lab.colors.muted, fontSize = 11.sp, maxLines = 1)
        }
        if (s.spec.kind == ActivityKinds.ARRANGE || s.spec.kind == ActivityKinds.BOOKING || s.spec.kind == ActivityKinds.NUMBERS || s.spec.kind == ActivityKinds.ERRAND || s.spec.kind == ActivityKinds.SCENARIO || s.spec.kind == ActivityKinds.SHOWME || s.spec.kind == ActivityKinds.DRAW || s.spec.kind == ActivityKinds.MEET) {
            // Arrange the room / Book by phone / Numbers score things / details / numbers, not rounds.
            val t = if (s.spec.kind == ActivityKinds.ARRANGE) dev.jeromeswannack.chineselearning.lab.core.calls.ArrangeRoom.tally(s.results).let { it.right to it.total }
            else if (s.spec.kind == ActivityKinds.NUMBERS) dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.tally(s.results).let { it.right to it.total }
            else if (s.spec.kind == ActivityKinds.ERRAND) dev.jeromeswannack.chineselearning.lab.core.calls.Errands.tally(s.results).let { it.right to it.total }
            else if (s.spec.kind == ActivityKinds.SCENARIO) dev.jeromeswannack.chineselearning.lab.core.calls.Scenarios.tally(s.results).let { it.right to it.total }
            else if (s.spec.kind == ActivityKinds.SHOWME) dev.jeromeswannack.chineselearning.lab.core.calls.ShowMe.tally(s.results)
            else if (s.spec.kind == ActivityKinds.DRAW) dev.jeromeswannack.chineselearning.lab.core.calls.Draw.tally(s.results)
            else dev.jeromeswannack.chineselearning.lab.core.calls.BookByPhone.tally(s.results).let { it.right to it.total }
            if (t.second > 0) Pill("✓ ${t.first}/${t.second}", if (t.first > 0) Right.copy(alpha = 0.14f) else Lab.colors.faint, if (t.first > 0) Right else Lab.colors.muted)
        } else if (score.scored > 0) Pill("✓ ${score.correct}/${score.scored}", if (score.correct > 0) Right.copy(alpha = 0.14f) else Lab.colors.faint, if (score.correct > 0) Right else Lab.colors.muted)
        // My role is the big badge in the body; solo keeps the viewing-as switch here.
        if (solo) RoleSwitch(v, onViewAs)
        if (controls.isNotEmpty()) Box {
            HeaderButton("⋯", "Activity menu") { menu = true }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                controls.forEach { (a, label) ->
                    DropdownMenuItem(text = { Text(label, fontSize = 15.sp) }, onClick = { menu = false; v.act(a) }, modifier = Modifier.heightIn(min = 48.dp))
                }
            }
        }
        action?.invoke()
        HeaderButton("✕", "Close the activity") { v.actions.feel(ActivityFeel.TICK); v.actions.close() }
    }
}

@Composable
private fun RoleSwitch(v: ActivityView, onViewAs: (String) -> Unit) {
    Row(Modifier.clip(RoundedCornerShape(10.dp)).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(10.dp)).semantics { contentDescription = "Viewing as" }) {
        listOf("a", "b").forEach { r ->
            val on = v.role == r
            Box(
                Modifier.heightIn(min = 36.dp).background(if (on) Lab.colors.accent else Color.Transparent).bouncyClickable { onViewAs(r) }.padding(horizontal = 10.dp).testTag("view-as-$r"),
                contentAlignment = Alignment.Center,
            ) { Text(if (r == "a") "A" else "B", color = if (on) Color.White else Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}

@Composable
private fun HeaderButton(label: String, description: String, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).bouncyClickable(onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Lab.colors.ink, fontSize = 18.sp) }
}

@Composable
private fun Pill(text: String, bg: Color, fg: Color, modifier: Modifier = Modifier) {
    Text(
        text, color = fg, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = modifier.clip(RoundedCornerShape(999.dp)).background(bg).padding(horizontal = 9.dp, vertical = 4.dp),
    )
}

// ------------------------------------------------------------------ role badge, swap banner

/** How long "Roles swapped — now …" stays (web: ~4 s). */
private const val SWAP_NOTICE_MS = 4_000L

/** The icon in front of [CallActivities.roleBadge]: 🗣 You describe / 🤔 You guess… */
internal fun roleBadgeIcon(kind: String, role: String): String = when (kind) {
    ActivityKinds.DESCRIBE -> if (role == "a") "🗣" else "🤔"
    ActivityKinds.QUIZ -> if (role == "a") "🎤" else "✋"
    ActivityKinds.DICTATION -> if (role == "a") "📢" else "✍️"
    ActivityKinds.ROLEPLAY -> "🎭"
    ActivityKinds.INFO_GAP -> "🧩"
    ActivityKinds.BUILD -> "🧱"
    ActivityKinds.ARRANGE -> if (role == "a") "🧺" else "🗣"
    ActivityKinds.BOOKING -> if (role == "a") "📞" else "🗂"
    ActivityKinds.NUMBERS -> if (role == "a") "⌨️" else "🗣"
    ActivityKinds.ERRAND -> if (role == "a") "🙋" else "🗂"
    ActivityKinds.HAGGLE -> if (role == "a") "🛍" else "🏪"
    ActivityKinds.BILL -> if (role == "a") "🧾" else "🍽"
    ActivityKinds.SCENARIO -> if (role == "a") "🙋" else "🗂"
    ActivityKinds.SHOWME -> if (role == "a") "👂" else "🗣"
    ActivityKinds.TWENTY -> if (role == "a") "🤔" else "🤫"
    ActivityKinds.SHOP -> if (role == "a") "🛍" else "🏪"
    ActivityKinds.DRAW -> if (role == "a") "🗣" else "✏️"
    ActivityKinds.MEET -> if (role == "a") "🙋" else "📅"
    ActivityKinds.GEOGRAPHY -> if (role == "a") "🙋" else "🧭"
    else -> "🎲"
}

/** One colour per role, so "you describe" and "you guess" never look alike. */
private fun roleColor(role: String): Color = if (role == "a") Palette.Hard else Palette.Secondary

/** The big "what I do" pill at the top of the body (web `.activity-role-badge`). */
@Composable
private fun RoleBadge(spec: ActivitySpec, role: String) {
    val c = roleColor(role)
    Row(
        Modifier.clip(RoundedCornerShape(999.dp)).background(c).padding(horizontal = 20.dp, vertical = 10.dp).testTag("activity-role-badge"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(roleBadgeIcon(spec.kind, role), fontSize = 24.sp)
        Text(CallActivities.roleBadge(spec, role), color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** "Roles swapped — now you guess", for a few seconds after the host swaps. */
@Composable
private fun SwapBanner(text: String) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.accentSoft).border(1.5.dp, Lab.colors.accent, RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp).testTag("activity-swap-banner"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("⇄", color = Lab.colors.accent, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(text, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
    }
}

// ------------------------------------------------------------------ shared pieces

@Composable
private fun Hint(text: String, modifier: Modifier = Modifier) {
    Text(text, color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center, modifier = modifier.fillMaxWidth())
}

@Composable
private fun Waiting(text: String) {
    val pulse by animateFloatAsState(1f, label = "waiting")
    Row(Modifier.alpha(pulse).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("⏳", fontSize = 16.sp)
        Text(text, color = Lab.colors.muted, fontSize = 15.sp, fontStyle = FontStyle.Italic)
    }
}

@Composable
private fun Card(modifier: Modifier = Modifier, border: Color = Lab.colors.cardBorder, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).border(1.dp, border, RoundedCornerShape(18.dp)).padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        content = content,
    )
}

/** A big choice button: neutral, picked (accent), right (green) or wrong (red). */
@Composable
private fun OptionButton(label: String, state: OptionState, enabled: Boolean, modifier: Modifier = Modifier, big: Boolean = true, eight: Boolean = false, onClick: () -> Unit) {
    val bg by animateColorAsState(
        when (state) {
            OptionState.RIGHT -> Right.copy(alpha = 0.16f)
            OptionState.WRONG -> Wrong.copy(alpha = 0.14f)
            OptionState.PICKED -> Lab.colors.accentSoft
            else -> Lab.colors.card
        },
        label = "option",
    )
    val border = when (state) {
        OptionState.RIGHT -> Right
        OptionState.WRONG -> Wrong
        OptionState.PICKED -> Lab.colors.accent
        else -> Lab.colors.cardBorder
    }
    val pop by animateFloatAsState(if (state == OptionState.RIGHT || state == OptionState.PICKED) 1.03f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy), label = "pop")
    Box(
        modifier.scale(pop).heightIn(min = if (big) 72.dp else if (eight) 60.dp else 52.dp).clip(RoundedCornerShape(16.dp)).background(bg)
            .border(if (state == OptionState.NONE) 1.dp else 2.dp, border, RoundedCornerShape(16.dp))
            .bouncyClickable(enabled = enabled, onClick = onClick).padding(horizontal = 10.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        val mark = when (state) { OptionState.RIGHT -> "✓ "; OptionState.WRONG -> "✗ "; else -> "" }
        Text(mark + label, color = Lab.colors.ink, fontSize = if (big) 26.sp else if (eight) 23.sp else 17.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
    }
}

private enum class OptionState { NONE, PICKED, RIGHT, WRONG }

@Composable
private fun OptionGrid(options: List<String>, big: Boolean, state: (Int, String) -> OptionState, enabled: Boolean, eight: Boolean = false, onPick: (Int, String) -> Unit) {
    // Two columns (four options of a describe round, a measure-word quiz); one when the labels are long.
    val cols = if (options.size >= 3 && options.all { it.length <= 6 }) 2 else 1
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        options.withIndex().chunked(cols).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                row.forEach { (i, o) -> OptionButton(o, state(i, o), enabled, Modifier.weight(1f), big, eight) { onPick(i, o) } }
                repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
private fun RowScope.Grow() = Spacer(Modifier.weight(1f))

@Composable
private fun Actions(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically, content = content)
}

@Composable
private fun SpeakButton(text: String, speak: (String) -> Unit, label: String = "▶") {
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(Lab.colors.accentSoft).bouncyClickable { speak(text) }.semantics { contentDescription = "Play $text" },
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Lab.colors.accent, fontSize = 16.sp) }
}

@Composable
private fun NextButton(v: ActivityView, label: String = "Next ▸") {
    if (v.can(ActivityAction.Next)) PrimaryPill(label, Modifier.height(52.dp).testTag("activity-next")) { v.act(ActivityAction.Next) }
    else if (v.phase == ActivityPhases.REVEAL) Waiting("${nextPressers(v.s, v.me)} moves on when you’re both ready")
}

/**
 * Who may press Next besides me (mayAct: the host or whoever's turn it is), by first name —
 * "Jerome", "Minghui or Jerome"; "Your partner" when nobody else is named.
 */
internal fun nextPressers(s: ActivitySession, me: String): String {
    val people = (listOf(s.host) + CallActivities.turnRoles(s).map { s.roles.of(it) })
        .filter { it.isNotEmpty() && it != me && CallActivities.mayAct(s, it, "next") }.distinct()
    return people.mapNotNull { s.names[it]?.let(::firstName) }.joinToString(" or ").ifEmpty { "Your partner" }
}

@Composable
private fun Verdict(correct: Boolean?, right: String, wrong: String) {
    if (correct == null) return
    Text(
        if (correct) "✓ $right" else "✗ $wrong", color = if (correct) Right else Wrong,
        fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
    )
}

// ------------------------------------------------------------------ describe & guess

@Composable
private fun DescribeBody(v: ActivityView) {
    val item = v.spec.itemList.getOrNull(v.s.round) ?: return
    val options = v.s.data.options.orEmpty()
    // The describer never sees the options (not while describing, not at the reveal) — only the guesser picks.
    val describer = v.role == "a"
    // Eight options: a tighter grid so four rows fit a folded Pixel.
    val big = options.size <= 4
    if (v.phase == ActivityPhases.REVEAL) {
        Card(border = if (v.result?.correct == true) Right else Wrong) {
            Text(item.emoji.orEmpty(), fontSize = 56.sp)
            Text(item.hanzi.orEmpty(), color = Lab.colors.ink, fontSize = 34.sp, fontWeight = FontWeight.Bold)
            Text("${item.pinyin} · ${item.english}", color = Lab.colors.muted, fontSize = 15.sp)
        }
        // The verdict names whoever PICKED (data.pick_by), never the role.
        val picker = v.s.data.pickBy?.let { v.s.names[it] }?.let(::firstName) ?: v.name("b")
        Verdict(v.result?.correct, "$picker got it!", "$picker picked ${v.s.data.pick}")
        if (!describer) OptionGrid(options, big = big, state = { _, o -> if (o == item.hanzi) OptionState.RIGHT else if (o == v.s.data.pick) OptionState.WRONG else OptionState.NONE }, enabled = false, eight = !big) { _, _ -> }
        WordsNeeded(v, CallActivities.wordsYouNeeded(v.s, v.s.round), where = "round")
        Actions { NextButton(v) }
        return
    }
    if (describer) {
        Card {
            Text(item.emoji.orEmpty(), fontSize = 72.sp)
            Text(item.hanzi.orEmpty(), color = Lab.colors.ink, fontSize = 38.sp, fontWeight = FontWeight.Bold)
            Text(item.pinyin, color = Lab.colors.muted, fontSize = 16.sp)
            Text(item.english, color = Lab.colors.muted, fontSize = 15.sp)
        }
        Hint("Describe it in Chinese — don’t say the word")
        item.hints?.takeIf { it.isNotEmpty() }?.let { hints ->
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                hints.forEach { h ->
                    Text(h, color = Lab.colors.ink, fontSize = 17.sp, modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).buttonBorder(RoundedCornerShape(12.dp)).bouncyClickable { v.actions.speak(h) }.padding(horizontal = 12.dp, vertical = 8.dp))
                }
            }
        }
        Waiting("${v.otherName().replaceFirstChar { it.uppercase() }} is guessing from ${options.size}…")
    } else {
        Hint("Listen to ${v.name("a")}’s description and pick")
        OptionGrid(options, big = big, state = { _, _ -> OptionState.NONE }, enabled = v.can(ActivityAction.Pick(options.firstOrNull() ?: "")), eight = !big) { _, o -> v.act(ActivityAction.Pick(o)) }
    }
}

/**
 * "Words you needed" (web: under a describe round's verdict and on the summary): the answer, then
 * the hint words — hanzi · pinyin · english — each with + Add as card (the shared AddChunkSheet:
 * deck chips with the top of the queue preselected, ⚡ Study it today when he already has it).
 */
@Composable
private fun WordsNeeded(v: ActivityView, words: List<CallActivities.NeededWord>, where: String) {
    if (words.isEmpty()) return
    var adding by remember { mutableStateOf<CallActivities.NeededWord?>(null) }
    var existing by remember { mutableStateOf<List<String>>(emptyList()) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    Card(Modifier.testTag("activity-words-needed")) {
        Text("Words you needed", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.fillMaxWidth())
        words.forEach { w ->
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(w.hanzi, color = Lab.colors.ink, fontSize = if (w.kind == "target") 20.sp else 18.sp, fontWeight = if (w.kind == "target") FontWeight.Bold else FontWeight.Medium)
                        if (w.pinyin.isNotEmpty()) Text(w.pinyin, color = Lab.colors.accent, fontSize = 14.sp)
                    }
                    if (w.english.isNotEmpty()) Text(w.english, color = Lab.colors.muted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    "+ Add as card", color = Lab.colors.accent, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.accentSoft)
                        .bouncyClickable {
                            v.actions.feel(ActivityFeel.TICK)
                            scope.launch {
                                existing = runCatching { v.actions.decksHolding(w.hanzi) }.getOrDefault(emptyList())
                                adding = w
                            }
                        }
                        .padding(horizontal = 12.dp, vertical = 12.dp).testTag("add-word-${w.hanzi}"),
                )
            }
        }
    }
    adding?.let { w ->
        AddChunkSheet(
            Chunk(w.hanzi, w.pinyin, w.english),
            preferredDeck = "",
            actions = v.actions.cards,
            onDismiss = { adding = null },
            bumpSource = "other",
            sourceKey = "practice",
            existing = if (existing.isEmpty()) null else AddChunkExisting(existing),
            onAdded = { v.actions.wordAdded(w.kind, where) },
        )
    }
}

// ------------------------------------------------------------------ information gap

@Composable
private fun InfoGapBody(v: ActivityView, seedCell: String?) {
    val spec = v.spec
    val answers = v.s.data.answers.orEmpty()
    val reveal = v.phase == ActivityPhases.REVEAL
    var sheetFor by remember { mutableStateOf(seedCell) }
    val choices = spec.choices.orEmpty()
    fun pinyinOf(h: String) = choices.firstOrNull { it.hanzi == h }?.pinyin
    spec.prompt?.takeIf { it.isNotBlank() }?.let { Hint(it) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp)).background(Lab.colors.card)) {
        Row(Modifier.fillMaxWidth().background(Lab.colors.faint).padding(vertical = 8.dp)) {
            Spacer(Modifier.weight(0.9f))
            spec.columns.orEmpty().forEach { c -> Text(c, Modifier.weight(1f), color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, fontSize = 15.sp) }
        }
        spec.rowList.forEachIndexed { ri, row ->
            Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(row.label, Modifier.weight(0.9f).padding(start = 10.dp), color = Lab.colors.muted, fontSize = 14.sp)
                row.cells.forEachIndexed { ci, cell ->
                    val key = CallActivities.cellKey(ri, ci)
                    val got = answers[key]
                    Box(Modifier.weight(1f).padding(4.dp), contentAlignment = Alignment.Center) {
                        when {
                            reveal -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(cell.value, color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Medium)
                                val ok = got == cell.value
                                Text(
                                    if (got.isNullOrEmpty()) "✗ blank" else if (ok) "✓ ${v.name(CallActivities.otherRole(cell.owner))}" else "✗ $got",
                                    color = if (ok) Right else Wrong, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                                )
                            }
                            cell.owner == v.role -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(cell.value, color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Medium)
                                pinyinOf(cell.value)?.let { Text(it, color = Lab.colors.muted, fontSize = 11.sp) }
                                if (!got.isNullOrEmpty()) Text("they put: $got", color = Lab.colors.muted.copy(alpha = 0.8f), fontSize = 11.sp, fontStyle = FontStyle.Italic)
                            }
                            else -> {
                                val canFill = v.can(ActivityAction.Fill(key, null)) || v.can(ActivityAction.Fill(key, choices.firstOrNull()?.hanzi ?: ""))
                                Box(
                                    Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp))
                                        .background(if (got.isNullOrEmpty()) Lab.colors.faint else Lab.colors.accentSoft)
                                        .border(1.5.dp, if (got.isNullOrEmpty()) Lab.colors.outline else Lab.colors.accent, RoundedCornerShape(12.dp))
                                        .bouncyClickable(enabled = canFill) { sheetFor = key; v.actions.feel(ActivityFeel.TICK) }
                                        .testTag("cell-$key"),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(if (got.isNullOrEmpty()) "？" else got, color = if (got.isNullOrEmpty()) Lab.colors.muted else Lab.colors.accent, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (reveal) {
        Verdict(v.result?.correct, "Every blank right!", "${v.result?.answer ?: ""} right")
        Actions { NextButton(v, "Finish ▸") }
    } else {
        val blanks = CallActivities.blanksFor(spec, v.role)
        val filled = blanks.count { !answers[it].isNullOrEmpty() }
        Hint("Your blanks: $filled / ${blanks.size} filled — ask ${v.otherName()} in Chinese")
        if (v.can(ActivityAction.Reveal)) PrimaryPill("Check answers", Modifier.height(52.dp)) { v.act(ActivityAction.Reveal) }
    }
    spec.phrases?.takeIf { it.isNotEmpty() }?.let { phrases ->
        Card {
            Text("Useful phrases", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.fillMaxWidth())
            phrases.forEach { p ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(p.hanzi, color = Lab.colors.ink, fontSize = 17.sp)
                        Text(p.pinyin, color = Lab.colors.muted, fontSize = 13.sp)
                        Text(p.english, color = Lab.colors.muted, fontSize = 13.sp)
                    }
                    SpeakButton(p.hanzi, v.actions.speak)
                }
            }
        }
    }
    sheetFor?.let { key ->
        LabBottomSheet(onDismiss = { sheetFor = null }, title = "Fill in the blank") {
            choices.forEach { c ->
                val on = answers[key] == c.hanzi
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).background(if (on) Lab.colors.accentSoft else Color.Transparent)
                        .bouncyClickable(pressedScale = 0.99f) { sheetFor = null; v.act(ActivityAction.Fill(key, c.hanzi)) }.padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(c.hanzi, color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.Medium)
                    Column(Modifier.weight(1f)) {
                        Text(c.pinyin, color = Lab.colors.muted, fontSize = 14.sp)
                        Text(c.english, color = Lab.colors.muted, fontSize = 13.sp)
                    }
                    if (on) Text("✓", color = Lab.colors.accent, fontWeight = FontWeight.Bold)
                }
            }
            if (!answers[key].isNullOrEmpty()) SecondaryPill("Clear", Modifier.padding(16.dp).fillMaxWidth(), danger = true) { sheetFor = null; v.act(ActivityAction.Fill(key, null)) }
            Spacer(Modifier.height(16.dp))
        }
    }
}

// ------------------------------------------------------------------ role-play

@Composable
private fun RoleplayBody(v: ActivityView) {
    val spec = v.spec
    val lines = spec.lineList
    val line = lines.getOrNull(v.s.round) ?: return
    var pinyin by rememberSaveable(v.s.sessionId) { mutableStateOf(true) }
    var english by rememberSaveable(v.s.sessionId) { mutableStateOf(false) }
    spec.setting?.takeIf { it.isNotBlank() }?.let { Text("📍 $it", color = Lab.colors.muted, fontSize = 14.sp, fontStyle = FontStyle.Italic, textAlign = TextAlign.Center) }
    // The lines so far, dimmed (the last three).
    lines.take(v.s.round).takeLast(3).forEach { l ->
        Row(Modifier.fillMaxWidth().alpha(0.5f), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(spec.speakers?.of(l.speaker).orEmpty(), color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.width(56.dp))
            Text(l.hanzi, color = Lab.colors.ink, fontSize = 15.sp)
        }
    }
    val myLine = CallActivities.holds(v.s, v.me, line.speaker)
    Card(border = if (myLine) Lab.colors.accent else Lab.colors.cardBorder) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Pill("${spec.speakers?.of(line.speaker).orEmpty()} · ${v.name(line.speaker)}", if (myLine) Lab.colors.accentSoft else Lab.colors.faint, if (myLine) Lab.colors.accent else Lab.colors.ink)
            Grow()
            SpeakButton(line.hanzi, v.actions.speak)
        }
        Text(line.hanzi, color = Lab.colors.ink, fontSize = 26.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
        if (pinyin) Text(line.pinyin, color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center)
        if (english) Text(line.english, color = Lab.colors.muted, fontSize = 15.sp, fontStyle = FontStyle.Italic, textAlign = TextAlign.Center)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
            ToggleChip("拼", pinyin) { pinyin = !pinyin; v.actions.feel(ActivityFeel.TICK) }
            ToggleChip("EN", english) { english = !english; v.actions.feel(ActivityFeel.TICK) }
        }
    }
    Hint(if (myLine) "Your line — read it aloud" else "${v.name(line.speaker)}’s line")
    Actions {
        if (v.can(ActivityAction.LineBack)) SecondaryPill("◂ Back") { v.act(ActivityAction.LineBack) }
        if (v.can(ActivityAction.LineDone)) PrimaryPill("Done ▸", Modifier.height(52.dp).testTag("line-done")) { v.act(ActivityAction.LineDone) }
    }
    Text("Line ${v.s.round + 1} of ${lines.size}", color = Lab.colors.muted, fontSize = 12.sp)
}

@Composable
private fun ToggleChip(label: String, on: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 40.dp).widthIn(min = 52.dp).clip(RoundedCornerShape(12.dp))
            .background(if (on) Lab.colors.accent else Lab.colors.faint).bouncyClickable(onClick = onClick).padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (on) Color.White else Lab.colors.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
}

// ------------------------------------------------------------------ sentence building

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BuildBody(v: ActivityView) {
    val item = v.spec.itemList.getOrNull(v.s.round) ?: return
    val tiles = item.tiles.orEmpty()
    val placed = v.s.data.placed.orEmpty()
    val pool = v.s.data.pool.orEmpty()
    if (v.phase == ActivityPhases.REVEAL) {
        Card(border = if (v.result?.correct == true) Right else Wrong) {
            Text(tiles.joinToString(""), color = Lab.colors.ink, fontSize = 28.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(item.pinyin, color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center)
            Text(item.english, color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center)
        }
        Verdict(v.result?.correct, "You built it right", "You built: ${v.result?.answer?.ifEmpty { "(nothing)" } ?: ""}")
        Text("🗣 Now both say it aloud", color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        val said = v.s.data.said.orEmpty()
        val people = listOf(v.s.roles.a, v.s.roles.b).distinct()
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            people.forEach { uid ->
                val done = uid in said
                val who = firstName(v.s.names[uid] ?: "Someone")
                if (uid == v.me && !done && v.can(ActivityAction.Said)) PrimaryPill("I said it ✓", Modifier.height(48.dp)) { v.act(ActivityAction.Said, ActivityFeel.CORRECT) }
                else Pill(if (done) "✓ $who said it" else "$who…", if (done) Right.copy(alpha = 0.14f) else Lab.colors.faint, if (done) Right else Lab.colors.muted)
            }
        }
        Actions { NextButton(v) }
        return
    }
    Card {
        Text(item.english, color = Lab.colors.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    }
    // The answer row: placed tiles (tap to take one back).
    FlowRow(
        Modifier.fillMaxWidth().heightIn(min = 72.dp).clip(RoundedCornerShape(16.dp)).border(2.dp, Lab.colors.accent.copy(alpha = 0.5f), RoundedCornerShape(16.dp)).padding(10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (placed.isEmpty()) Text("Tap the words below in order", color = Lab.colors.muted, fontSize = 15.sp, modifier = Modifier.padding(10.dp))
        placed.forEach { t -> TileChip(tiles.getOrNull(t).orEmpty(), true, v.can(ActivityAction.Unplace(t))) { v.act(ActivityAction.Unplace(t)) } }
    }
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        pool.filter { it !in placed }.forEach { t -> TileChip(tiles.getOrNull(t).orEmpty(), false, v.can(ActivityAction.Place(t))) { v.act(ActivityAction.Place(t)) } }
    }
    Actions {
        if (v.can(ActivityAction.ClearTiles)) SecondaryPill("Clear") { v.act(ActivityAction.ClearTiles) }
        if (v.can(ActivityAction.Reveal)) PrimaryPill("Reveal answer", Modifier.height(52.dp)) { v.act(ActivityAction.Reveal) }
    }
    if (!v.can(ActivityAction.Reveal)) Hint("Build it together — ${v.name(if (v.s.host == v.s.roles.a) "a" else "b")} reveals the answer")
}

@Composable
private fun TileChip(label: String, placed: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 52.dp).widthIn(min = 52.dp).clip(RoundedCornerShape(12.dp))
            .background(if (placed) Lab.colors.accentSoft else Lab.colors.card)
            .border(1.5.dp, if (placed) Lab.colors.accent else Lab.colors.outline, RoundedCornerShape(12.dp))
            .bouncyClickable(enabled = enabled, onClick = onClick).padding(horizontal = 14.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.Medium) }
}

// ------------------------------------------------------------------ quick quiz

@Composable
private fun QuizBody(v: ActivityView) {
    val q = v.spec.questionList.getOrNull(v.s.round) ?: return
    val asker = v.role == "a"
    val pick = v.s.data.pick?.toIntOrNull()
    val audio = q.audio?.takeIf { it.isNotBlank() }
    when (v.phase) {
        ActivityPhases.READY -> if (asker) {
            Card {
                if (q.prompt.isNotBlank()) Text(q.prompt, color = Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                audio?.let { Text("🔊 plays: $it", color = Lab.colors.muted, fontSize = 16.sp) }
            }
            OptionGrid(q.options, big = false, state = { i, _ -> if (i == q.answer) OptionState.RIGHT else OptionState.NONE }, enabled = false) { _, _ -> }
            Hint(if (audio != null) "It plays on both phones when you ask" else "Read it out, or just ask")
            if (v.can(ActivityAction.Ask)) PrimaryPill("Ask ▸", Modifier.height(52.dp).testTag("quiz-ask")) { v.act(ActivityAction.Ask) }
        } else {
            Card { Text("❓", fontSize = 44.sp); Waiting("${v.name("a")} is about to ask…") }
        }
        ActivityPhases.PLAY -> {
            Card {
                if (q.prompt.isNotBlank()) Text(q.prompt, color = Lab.colors.ink, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                else Text("🔊 Listen", color = Lab.colors.ink, fontSize = 24.sp, fontWeight = FontWeight.SemiBold)
                if (audio != null) {
                    if (asker && v.can(ActivityAction.PlayAudio)) SecondaryPill("🔊 Play for both") { v.act(ActivityAction.PlayAudio) }
                    else if (!asker) SecondaryPill("🔊 Hear it again") { v.actions.speak(audio) }
                    if (asker) Text("plays: $audio", color = Lab.colors.muted, fontSize = 13.sp)
                }
            }
            if (asker) {
                OptionGrid(q.options, big = false, state = { i, _ -> if (i == pick) OptionState.PICKED else OptionState.NONE }, enabled = false) { _, _ -> }
                if (pick != null) Text("${v.s.data.pickBy?.let { v.s.names[it] }?.let(::firstName) ?: v.name("b")} picked: ${q.options.getOrNull(pick).orEmpty()}", color = Lab.colors.accent, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                else Waiting("Waiting for ${v.otherName()} to pick…")
                if (v.can(ActivityAction.Reveal)) PrimaryPill("Reveal", Modifier.height(52.dp)) { v.act(ActivityAction.Reveal) }
            } else {
                OptionGrid(q.options, big = false, state = { i, _ -> if (i == pick) OptionState.PICKED else OptionState.NONE }, enabled = v.can(ActivityAction.Pick("0"))) { i, _ -> v.act(ActivityAction.Pick(i.toString())) }
                if (pick != null) Hint("${v.name("a")} sees your pick — wait for the reveal")
            }
        }
        else -> {
            Card(border = if (v.result?.correct == true) Right else Wrong) {
                if (q.prompt.isNotBlank()) Text(q.prompt, color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                audio?.let { Text("🔊 $it", color = Lab.colors.ink, fontSize = 22.sp) }
            }
            OptionGrid(q.options, big = false, state = { i, _ -> if (i == q.answer) OptionState.RIGHT else if (i == pick) OptionState.WRONG else OptionState.NONE }, enabled = false) { _, _ -> }
            Verdict(v.s.data.mark, "Right", if (pick == null) "No answer" else "Not quite")
            q.explanation?.let { Text(it, color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center) }
            MarkAndNext(v)
        }
    }
}

@Composable
private fun MarkAndNext(v: ActivityView) {
    Actions {
        if (v.can(ActivityAction.Mark(true))) {
            val mark = v.s.data.mark
            SecondaryPill(if (mark == true) "✓ Marked right" else "Mark right") { v.act(ActivityAction.Mark(true), ActivityFeel.CORRECT) }
            SecondaryPill(if (mark == false) "✗ Marked wrong" else "Mark wrong", danger = true) { v.act(ActivityAction.Mark(false), ActivityFeel.WRONG) }
        }
    }
    Actions { NextButton(v) }
}

// ------------------------------------------------------------------ dictation

@Composable
private fun DictationBody(v: ActivityView) {
    val item = v.spec.itemList.getOrNull(v.s.round) ?: return
    val asker = v.role == "a"
    val d = v.s.data
    when (v.phase) {
        ActivityPhases.READY -> if (asker) {
            Card {
                Text(item.hanzi.orEmpty(), color = Lab.colors.ink, fontSize = 40.sp, fontWeight = FontWeight.Bold)
                Text(item.pinyin, color = Lab.colors.muted, fontSize = 16.sp)
                Text(item.english, color = Lab.colors.muted, fontSize = 15.sp)
            }
            Hint("Say it aloud, then Start")
            if (v.can(ActivityAction.Ask)) PrimaryPill("Start ▸", Modifier.height(52.dp).testTag("dictation-start")) { v.act(ActivityAction.Ask) }
        } else {
            Card { Text("✍️", fontSize = 44.sp); Waiting("Get ready… ${v.name("a")} will say a word") }
        }
        ActivityPhases.PLAY -> if (asker) {
            Card {
                Text(item.hanzi.orEmpty(), color = Lab.colors.ink, fontSize = 32.sp, fontWeight = FontWeight.Bold)
                Text(item.pinyin, color = Lab.colors.muted, fontSize = 15.sp)
            }
            if (v.can(ActivityAction.PlayAudio)) SecondaryPill("🔊 Play for both") { v.act(ActivityAction.PlayAudio) }
            val draft = d.draft.orEmpty()
            Card(border = Lab.colors.accent.copy(alpha = 0.5f)) {
                Text(if (d.submitted == true) "${v.name("b")} wrote:" else "${v.name("b")} is typing:", color = Lab.colors.muted, fontSize = 13.sp)
                Text(draft.ifEmpty { "…" }, color = Lab.colors.ink, fontSize = 28.sp, fontWeight = FontWeight.Medium, modifier = Modifier.testTag("live-draft"))
            }
            if (v.can(ActivityAction.Reveal)) PrimaryPill("Reveal", Modifier.height(52.dp)) { v.act(ActivityAction.Reveal) }
        } else WriterField(v)
        else -> {
            // The slim answer diff, judged by the characters (a homophone is wrong — this is writing).
            val diff = dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.of(d.draft.orEmpty(), item.hanzi.orEmpty(), written = true)
            Card(border = if (d.mark == true) Right else Wrong) {
                Text(item.hanzi.orEmpty(), color = Lab.colors.ink, fontSize = 36.sp, fontWeight = FontWeight.Bold)
                Text("${item.pinyin} · ${item.english}", color = Lab.colors.muted, fontSize = 15.sp)
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Written", color = Lab.colors.muted, fontSize = 13.sp)
                if (diff.empty) Text("(nothing)", color = Lab.colors.muted, fontSize = 30.sp, modifier = Modifier.testTag("dictation-diff"))
                else DiffMarkedText(diff.cells(), 30.sp, tag = "dictation-diff")
            }
            Verdict(d.mark, "Right", "Not quite")
            MarkAndNext(v)
        }
    }
}

/** The writer's box: any IME; what I type stays mine while I type (the room's echo only fills it in when I'm not in it). */
@Composable
private fun WriterField(v: ActivityView) {
    val d = v.s.data
    var text by remember(v.s.sessionId, v.s.round) { mutableStateOf(d.draft.orEmpty()) }
    var focused by remember { mutableStateOf(false) }
    LaunchedEffect(d.draft) { if (!focused) text = d.draft.orEmpty() }
    val submitted = d.submitted == true
    Card { Text("🎧", fontSize = 40.sp); Text("Write what ${v.name("a")} says", color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
    OutlinedTextField(
        value = text,
        onValueChange = { t ->
            val cut = t.take(CallActivities.MAX_DRAFT_CHARS)
            text = cut
            v.actions.act(ActivityAction.Draft(cut))
        },
        enabled = !submitted && v.can(ActivityAction.Submit),
        singleLine = true,
        placeholder = { Text("汉字…", fontSize = 24.sp) },
        textStyle = androidx.compose.ui.text.TextStyle(fontSize = 28.sp, color = Lab.colors.ink, textAlign = TextAlign.Center),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { if (v.can(ActivityAction.Submit)) v.act(ActivityAction.Submit) }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lab.colors.accent),
        modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused }.testTag("dictation-field"),
    )
    if (submitted) Waiting("Sent ✓ — waiting for ${v.name("a")}")
    else if (v.can(ActivityAction.Submit)) PrimaryPill("Submit", Modifier.height(52.dp), enabled = text.isNotBlank()) { v.act(ActivityAction.Submit) }
}

// ------------------------------------------------------------------ review together

private val SOURCE_ICON = mapOf("recording" to "🎤", "flag" to "🚩", "needs_work" to "🔁")
private val WEAK_LABEL = mapOf("tone" to "tone", "sound" to "sound", "missing" to "missed", "extra" to "extra")

/**
 * Review together (web ReviewView.tsx; docs/RECORDING_REVIEW.md "In the call"): the student's recordings
 * that need the tutor's ear, cards they flagged and the tutor's recent needs-work marks. Both see the same
 * list and selected item; either selects and plays — "play for both" bumps the room's counter and each
 * device plays the clip itself (CallController). Only the tutor marks (a real mark, written by the room).
 */
@Composable
private fun ReviewBody(v: ActivityView, wide: Boolean) {
    val items = v.spec.itemList
    if (items.isEmpty()) {
        Card(Modifier.testTag("review-empty")) {
            Text("🎧", fontSize = 44.sp)
            Hint("Nothing needs your ear right now — no recordings in the queue, no flagged cards.")
        }
        return
    }
    if (wide) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            ReviewList(v, Modifier.weight(0.4f), maxHeight = 420.dp)
            Column(Modifier.weight(0.6f), verticalArrangement = Arrangement.spacedBy(10.dp)) { ReviewDetail(v) }
        }
    } else {
        ReviewList(v, Modifier.fillMaxWidth(), maxHeight = 232.dp)
        ReviewDetail(v)
    }
}

@Composable
private fun ReviewList(v: ActivityView, modifier: Modifier, maxHeight: Dp) {
    val s = v.s
    Column(
        modifier.heightIn(max = maxHeight).verticalScroll(rememberScrollState()).semantics { contentDescription = "To review" },
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        v.spec.itemList.forEachIndexed { i, it ->
            val on = i == s.round
            val m = CallActivities.reviewMarkOf(s, i) ?: it.mark
            val canSelect = !on && v.can(ActivityAction.Select(i))
            val bg by animateColorAsState(if (on) Lab.colors.accentSoft else Lab.colors.card, label = "review-row")
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(bg)
                    .border(if (on) 2.dp else 1.dp, if (on) Lab.colors.accent else Lab.colors.outline, RoundedCornerShape(12.dp))
                    .bouncyClickable(enabled = canSelect, pressedScale = 0.98f) { v.act(ActivityAction.Select(i)) }
                    .padding(horizontal = 12.dp, vertical = 6.dp).testTag("review-row-$i"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(SOURCE_ICON[it.source] ?: "•", fontSize = 16.sp)
                Text(it.hanzi.orEmpty(), color = Lab.colors.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                Text(it.labels.orEmpty().firstOrNull().orEmpty(), color = Lab.colors.muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (m != null) MarkBadge(m.status)
            }
        }
    }
}

@Composable
private fun MarkBadge(status: String) {
    val listened = status == "listened"
    Pill(if (listened) "✓" else "✎", (if (listened) Right else Palette.Hard).copy(alpha = 0.16f), if (listened) Right else Palette.Hard)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReviewDetail(v: ActivityView) {
    val s = v.s
    val item = v.spec.itemList.getOrNull(s.round) ?: return
    val sessionMark = CallActivities.reviewMarkOf(s, s.round)
    val mark = sessionMark ?: item.mark
    val weak = item.weak.orEmpty().associate { it.char to it.kind }
    Card(Modifier.testTag("review-detail")) {
        Text(
            buildAnnotatedString {
                // Code points, like the web's Array.from(hanzi).
                var i = 0
                val h = item.hanzi.orEmpty()
                while (i < h.length) {
                    val ch = String(Character.toChars(h.codePointAt(i)))
                    i += ch.length
                    when (weak[ch]) {
                        "tone" -> withStyle(SpanStyle(color = Palette.Hard, background = Palette.Hard.copy(alpha = 0.18f))) { append(ch) }
                        "sound" -> withStyle(SpanStyle(color = Wrong, background = Wrong.copy(alpha = 0.14f))) { append(ch) }
                        "missing" -> withStyle(SpanStyle(color = Lab.colors.muted, textDecoration = TextDecoration.LineThrough)) { append(ch) }
                        null -> append(ch)
                        else -> withStyle(SpanStyle(color = Palette.Hard)) { append(ch) }
                    }
                }
            },
            color = Lab.colors.ink, fontSize = 36.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("review-hanzi"),
        )
        Text("${item.pinyin} · ${item.english}", color = Lab.colors.muted, fontSize = 15.sp, textAlign = TextAlign.Center)
        if (weak.isNotEmpty()) Text(
            item.weak.orEmpty().joinToString("  ") { "${it.char} ${WEAK_LABEL[it.kind] ?: it.kind}" },
            color = Lab.colors.muted, fontSize = 12.sp,
        )
        val labels = item.labels.orEmpty()
        if (labels.isNotEmpty()) FlowRow(
            Modifier.fillMaxWidth().padding(top = 2.dp).testTag("review-labels"),
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(6.dp),
        ) { labels.forEach { Pill(it, Lab.colors.faint, Lab.colors.ink, Modifier.widthIn(max = 300.dp)) } }
        item.transcript?.takeIf { it.isNotEmpty() }?.let { heard ->
            val marks = dev.jeromeswannack.chineselearning.lab.ui.teaching.RecordingQueueRules.heardMarks(item.hanzi.orEmpty(), heard)
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(color = Lab.colors.muted)) { append("Heard: ") }
                    marks.forEach { (ch, hit) ->
                        if (hit) append(ch)
                        else withStyle(SpanStyle(color = Wrong, fontWeight = FontWeight.Bold, textDecoration = TextDecoration.Underline)) { append(ch) }
                    }
                },
                color = Lab.colors.ink, fontSize = 17.sp, modifier = Modifier.testTag("review-heard"),
            )
        }
        item.flagMessage?.takeIf { it.isNotEmpty() }?.let {
            Text("🚩 “$it”", color = Lab.colors.ink, fontSize = 15.sp, fontStyle = FontStyle.Italic, textAlign = TextAlign.Center, modifier = Modifier.testTag("review-flag"))
        }
    }
    val canRec = v.can(ActivityAction.PlayClip("recording"))
    val canRef = v.can(ActivityAction.PlayClip("reference"))
    if (canRec || canRef) Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        if (canRec) PrimaryPill("🔊 Their recording — play for both", Modifier.fillMaxWidth().height(52.dp).testTag("review-play-recording")) { v.act(ActivityAction.PlayClip("recording")) }
        if (canRef) SecondaryPill("🔊 Reference", Modifier.fillMaxWidth().testTag("review-play-reference")) { v.act(ActivityAction.PlayClip("reference")) }
    }
    if (CallActivities.isHost(s, v.me)) {
        var comment by remember(s.sessionId, s.round, sessionMark?.comment) { mutableStateOf(sessionMark?.comment.orEmpty()) }
        OutlinedTextField(
            value = comment,
            onValueChange = { comment = it.take(CallActivities.MAX_REVIEW_COMMENT_CHARS) },
            minLines = 2,
            placeholder = { Text("A note for them (optional) — shown on the card", fontSize = 15.sp) },
            textStyle = androidx.compose.ui.text.TextStyle(fontSize = 16.sp, color = Lab.colors.ink),
            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lab.colors.accent),
            modifier = Modifier.fillMaxWidth().testTag("review-comment"),
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ReviewMarkButton("✓ Listened", mark?.status == "listened", Right, v.can(ActivityAction.MarkReview("listened", comment)), Modifier.weight(1f).testTag("review-listened")) {
                v.act(ActivityAction.MarkReview("listened", comment), ActivityFeel.CORRECT)
            }
            ReviewMarkButton("✎ Needs work", mark?.status == "needs_work", Palette.Hard, v.can(ActivityAction.MarkReview("needs_work", comment)), Modifier.weight(1f).testTag("review-needs-work")) {
                v.act(ActivityAction.MarkReview("needs_work", comment), ActivityFeel.TICK)
            }
        }
    } else if (mark != null) {
        val listened = mark.status == "listened"
        Text(
            (if (listened) "✓ Listened" else "✎ Needs work") + (mark.comment?.takeIf { it.isNotEmpty() }?.let { " — “$it”" } ?: ""),
            color = if (listened) Right else Palette.Hard, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().testTag("review-verdict"),
        )
    }
}

/** ✓ Listened / ✎ Needs work: tinted when it is the item's mark. */
@Composable
private fun ReviewMarkButton(label: String, on: Boolean, tint: Color, enabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val bg by animateColorAsState(if (on) tint.copy(alpha = 0.16f) else Lab.colors.card, label = "review-mark")
    Box(
        modifier.heightIn(min = 52.dp).clip(RoundedCornerShape(14.dp)).background(bg)
            .border(if (on) 2.dp else 1.dp, if (on) tint else Lab.colors.outline, RoundedCornerShape(14.dp))
            .alpha(if (enabled || on) 1f else 0.6f)
            .bouncyClickable(enabled = enabled, onClick = onClick).padding(horizontal = 10.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (on) tint else Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
}

// ------------------------------------------------------------------ done

@Composable
private fun DoneBody(v: ActivityView) {
    val sum = CallActivities.summary(v.s)
    Text("🎉", fontSize = 56.sp)
    Text("Well done!", color = Lab.colors.ink, fontSize = 24.sp, fontWeight = FontWeight.Bold)
    val arr = sum.arrange
    val bk = sum.booking
    val nm = sum.numbers
    val er = sum.errand
    val sc = sum.scenario
    // 🎬 One `call.scenario_end` from the host's device (or the solo player) when the summary is reached.
    if (sc != null) LaunchedEffect(v.s.sessionId) {
        if (v.s.host == v.me) v.actions.scenarioEnded(sc.rounds, sc.fieldsRight, sc.fieldsTotal, sc.stars, if (v.s.roles.a == v.s.roles.b) "solo" else v.role)
    }
    if (sc != null) Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.testTag("activity-done-score")) {
        StarsText(if (sc.rounds > 0) Math.round(sc.stars.toDouble() / sc.rounds).toInt() else 0, size = 32)
        Text("${sc.fieldsRight} / ${sc.fieldsTotal} details right · ${sc.stars} ★ over ${sc.rounds} round${if (sc.rounds == 1) "" else "s"}", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    }
    else if (er != null) Text("${er.fieldsRight} / ${er.fieldsTotal} details right", color = Right, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("activity-done-score"))
    else if (arr != null) Text("${arr.itemsRight} / ${arr.itemsTotal} things in the right place", color = Right, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("activity-done-score"))
    else if (bk != null) Text("${bk.fieldsRight} / ${bk.fieldsTotal} details booked right", color = Right, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("activity-done-score"))
    else if (nm != null) Text("${nm.right} / ${nm.tried} numbers right", color = Right, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("activity-done-score"))
    else if (sum.haggle != null) sum.haggle?.let { hg ->
        Text("${hg.deals} deal${if (hg.deals == 1) "" else "s"} · ${hg.onTarget} on the aim${if (hg.deals > 0) " · ${hg.avgPct}% of the way to the lowest price" else ""}", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.bill != null) sum.bill?.let { bl ->
        Text("${bl.won} / ${bl.rounds} ended your way · ${bl.used} / ${bl.total} strategies in Chinese", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.showme != null) sum.showme?.let { sm ->
        Text("${sm.right} / ${sm.total} done right over ${sm.rounds} level${if (sm.rounds == 1) "" else "s"}", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.twenty != null) sum.twenty?.let { tw ->
        Text("${tw.won} / ${tw.rounds} guessed${if (tw.won > 0) " · ${tw.questions} question${if (tw.questions == 1) "" else "s"} for those" else ""}", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.shop != null) sum.shop?.let { sh ->
        Text("${sh.done} / ${sh.rounds} trip${if (sh.rounds == 1) "" else "s"} with everything within budget · ${sh.avgOff}% off on average", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.meet != null) sum.meet?.let { mt ->
        Text("${mt.fieldsRight} / ${mt.fieldsTotal} details agreed right${if (mt.clashes > 0) " · ${mt.clashesSolved} / ${mt.clashes} diary clash${if (mt.clashes == 1) "" else "es"} sorted out" else ""}", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.draw != null) sum.draw?.let { dw ->
        Text("${dw.right} / ${dw.total} right over ${dw.rounds} picture${if (dw.rounds == 1) "" else "s"}", color = Right, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.testTag("activity-done-score"))
    }
    else if (sum.scored > 0) Text("${sum.correct} / ${sum.scored} right", color = Right, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
    Text(
        when (v.spec.kind) {
            ActivityKinds.ROLEPLAY -> "${sum.played} of ${sum.totalRounds} lines read"
            ActivityKinds.REVIEW -> "${sum.played} of ${sum.totalRounds} reviewed"
            else -> "${sum.played} of ${sum.totalRounds} rounds played"
        },
        color = Lab.colors.muted, fontSize = 14.sp,
    )
    WordsNeeded(v, CallActivities.wordsYouNeeded(v.s), where = "summary")
    // 🧾 The answer key for the whole game: every strategy with its Chinese.
    if (v.spec.kind == ActivityKinds.BILL) BillAnswerKey(v.spec, null, emptyList())
    if (sum.lines.isNotEmpty()) Card {
        sum.lines.take(24).forEach { l ->
            Text(
                l, fontSize = 14.sp, modifier = Modifier.fillMaxWidth(),
                color = when { l.contains(" ✓") -> Lab.colors.ink; l.contains(" ✗") -> Wrong; else -> Lab.colors.ink },
            )
        }
    }
    Actions {
        if (v.can(ActivityAction.Restart)) SecondaryPill("⟲ Play again") { v.act(ActivityAction.Restart) }
        PrimaryPill("Close", Modifier.height(52.dp)) { v.actions.feel(ActivityFeel.TICK); v.actions.close() }
    }
}

/**
 * ★ for the play that just ended — a round (most games) or the whole session (one-question kinds, on the
 * results) — with "New best!" and a burst when it beats his best before this session (web: PlayStars).
 */
@Composable
private fun PlayStars(s: ActivitySession, bestBefore: Int?, side: String, whole: Boolean, actions: ActivityActions) {
    val english = s.english.orEmpty()
    val score = (if (whole) CallGames.sessionBest(s.spec.kind, s.results, english) else CallGames.playScore(s.spec.kind, s.results, s.round, english)) ?: return
    val fresh = score.stars > 0 && (if (whole) score.stars > (bestBefore ?: 0) else CallGames.isNewBest(bestBefore, s.spec.kind, s.results, s.round, english))
    val key = "${s.sessionId}:${if (whole) "all" else s.round}"
    LaunchedEffect(key, fresh) { if (fresh) actions.gameBest(s.spec.kind, score.stars, side) }
    Box(contentAlignment = Alignment.Center) {
        Row(
            Modifier.clip(RoundedCornerShape(14.dp)).background(Color(0xFFFFFBEB)).border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(14.dp))
                .padding(horizontal = 14.dp, vertical = 8.dp).testTag("activity-stars"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(CallGames.starText(score.stars), color = Color(0xFFF59E0B), fontSize = 26.sp, modifier = Modifier.semantics { contentDescription = "${score.stars} of 3 stars" })
            if (s.spec.kind !in CallGames.OWN_STAR_KINDS) Text("${score.right} / ${score.total} right", color = Color(0xFF92400E), fontSize = 14.sp)
            if (score.penalty > 0) Text("−1 ⭐ for English", color = Color(0xFFB91C1C), fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("activity-english-penalty"))
            if (fresh) Text("🏆 New best!", color = Color(0xFFB45309), fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.testTag("activity-new-best"))
        }
        if (fresh) dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst(key = key, colors = Palette.Confetti, modifier = Modifier.matchParentSize())
    }
}

/**
 * 🇬🇧 Chinese only (web ActivityTile `EnglishFlags`): the English heard — of this round (round games), of the whole
 * game (one-question kinds, the results) — "🇬🇧 English used ×N", each stretch with who said it, and "That wasn't
 * English" (either player) to dismiss a false positive (the star comes back).
 */
@Composable
private fun EnglishFlags(v: ActivityView, round: Int?, inPerson: Boolean = false) {
    val s = v.s
    val flags = s.english.orEmpty().filter { round == null || it.round == round }
    if (flags.isEmpty()) return
    val kept = flags.filter { it.dismissedBy.isNullOrEmpty() }
    val roundGame = !CallGames.playIsSession(s.spec.kind)
    val cleared = kept.isEmpty()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (cleared) Color(0xFFF0FDF4) else Color(0xFFEFF6FF))
            .border(1.dp, if (cleared) Color(0xFFBBF7D0) else Color(0xFFBFDBFE), RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 8.dp).testTag("game-english"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                if (cleared) "🇬🇧 No English counted" else "🇬🇧 English used ×${kept.size}",
                color = if (cleared) Color(0xFF166534) else Color(0xFF1E3A8A), fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("game-english-flag"),
            )
            if (!cleared && s.phase == ActivityPhases.PLAY) Text(if (roundGame) "This round loses a ⭐" else "The game loses a ⭐", color = Color(0xFF92400E), fontSize = 13.sp)
        }
        if (inPerson) Text(dev.jeromeswannack.chineselearning.lab.core.calls.InPerson.ENGLISH_CAVEAT, color = Lab.colors.muted, fontSize = 12.sp, modifier = Modifier.testTag("game-english-caveat"))
        flags.forEach { f ->
            val gone = !f.dismissedBy.isNullOrEmpty()
            Row(Modifier.fillMaxWidth().testTag("game-english-line"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "“${f.text}”", fontSize = 15.sp, color = if (gone) Lab.colors.muted else Lab.colors.ink,
                        textDecoration = if (gone) androidx.compose.ui.text.style.TextDecoration.LineThrough else null,
                    )
                    val who = if (f.by == v.me) "you" else firstName(s.names[f.by] ?: "them")
                    Text(if (round == null && roundGame) "$who · round ${f.round + 1}" else who, fontSize = 12.sp, color = Lab.colors.muted)
                }
                val dismiss = ActivityAction.EnglishDismiss(f.id)
                if (gone) Text("✓ not counted", fontSize = 12.sp, color = Color(0xFF166534))
                else if (v.can(dismiss)) SecondaryPill("That wasn’t English", Modifier.testTag("game-english-dismiss")) {
                    v.act(dismiss)
                    v.actions.englishDismissed(s.spec.kind, f.by == v.me, s.phase)
                }
            }
        }
    }
}

/** 🎲 The round's quick ✓ "Good — move on" / ● "Feedback after the call" (web `gm-verdict`). */
@Composable
private fun RoundVerdict(verdict: String, inPerson: Boolean = false) {
    val good = verdict == "good"
    Column(
        Modifier.clip(RoundedCornerShape(999.dp)).background(if (good) Color(0xFFF0FDF4) else Color(0xFFFFF7ED))
            .border(1.dp, if (good) Color(0xFF86EFAC) else Color(0xFFFDBA74), RoundedCornerShape(999.dp))
            .padding(horizontal = 16.dp, vertical = 6.dp).testTag("game-round-verdict"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback.VERDICT_LABEL[verdict] ?: "", color = if (good) Color(0xFF166534) else Color(0xFF9A3412), fontSize = 15.sp, fontWeight = FontWeight.Bold)
        if (!good) Text(if (inPerson) "tips after the game, in its 🕘 History" else "tips on what you said, on the lesson page", color = Color(0xFF9A3412), fontSize = 12.sp)
    }
}

/** 🧭 Directions and other computer-browser games: say so, never try to play it here. */
@Composable
private fun WebOnlyBody(v: ActivityView) {
    InlineNotice("This game runs in a web browser — join the call from the web app (on this phone or a computer) to play “${v.spec.title}”. The call itself is fine here.", kind = NoticeKind.Info)
    PrimaryPill("Close", Modifier.height(52.dp)) { v.actions.close() }
}

@Composable
private fun UnknownBody(v: ActivityView) {
    InlineNotice("“${v.spec.title}” needs a newer version of the app.", kind = NoticeKind.Info)
    PrimaryPill("Close", Modifier.height(52.dp)) { v.actions.close() }
}

// ------------------------------------------------------------------ picker

/**
 * ⋯ → 🎲 Games (web ActivityPickerSheet.tsx; docs/VIDEO_CALLS.md "The games menu & stars"): the tutor's prepared
 * section first, then SUB-MENUS — a grid of categories (生活 · 旅游 · 练习, `CallGames`) each with its game count and
 * the ★ he has earned out of those possible; a category lists its games with his best ★ and how often he played
 * each. "Recently played" and a search (English or Chinese title) sit on top; Review together at the end.
 * Starting one while another runs replaces it (its result is kept).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ActivityPickerSheet(
    running: ActivitySession?,
    /** The tutor's "For <student> · from last lesson" (null for the student / a solo call). */
    prepared: PickerPreparedUi? = null,
    preparedActions: PickerPreparedActions = PickerPreparedActions(),
    /** The student's best per game (empty offline / before it loads). */
    bests: Map<String, CallGames.GameBest> = emptyMap(),
    /** A category (or "search") was opened, with how many games it showed — analytics. */
    onCategory: (String, Int) -> Unit = { _, _ -> },
    /** Screenshots: open on a category / with a search typed. */
    initialCategory: String? = null,
    initialQuery: String = "",
    /** Review together at the end (only in a call between a tutor and her student; not 🤝 in person). */
    review: Boolean = true,
    /** 🀄 Mahjong (a call: the room deals it; not 🤝 in person). */
    mahjong: Boolean = false,
    /** 🇨🇳 Chinese only: the next game started costs a round a star for English (this phone's switch); null hides it. */
    chineseOnly: Boolean = true,
    onChineseOnly: ((Boolean) -> Unit)? = null,
    /** 🕘 My game history (each game's plays + feedback, "to go over"); null: none (the tutor). */
    history: GameHistoryUi? = null,
    /** Screenshots: open on a game's history / the "to go over" list. */
    initialHistoryOf: String? = null,
    initialGoOver: Boolean = false,
    /** 🤝 In person: not 🗺️ China map (its guide's clues are kept off the namer's screen — one shared phone can't). */
    inPerson: Boolean = false,
    onPick: (String) -> Unit,
) {
    val games = remember(inPerson) { CallGames.menuGames().filter { !inPerson || it.kind != ActivityKinds.GEOGRAPHY } }
    var category by rememberSaveable { mutableStateOf(initialCategory) }
    var query by rememberSaveable { mutableStateOf(initialQuery) }
    // 🕘 Game history: one game's plays, or every item to go over (ids fixed when opened, so a "Got it" stays with Undo).
    val hist = history?.history
    val toGoOver = remember(hist) { hist?.let { GameHistory.goOverCounts(it.feedback) } ?: emptyMap() }
    val goOverTotal = toGoOver.values.sum()
    var historyOf by rememberSaveable { mutableStateOf(initialHistoryOf) }
    var goOverIds by remember(initialGoOver, hist != null) { mutableStateOf(if (initialGoOver && hist != null) GameHistory.goOverItems(hist.feedback).map { it.id } else null) }
    // Offline (no bests from the server): the bests kept with the history.
    val shown = if (bests.isNotEmpty() || hist == null) bests else hist.bests.associateBy { it.activityId }
    val inSub = historyOf != null || goOverIds != null
    fun hasHistory(id: String) = history != null && ((shown[id]?.plays ?: 0) > 0 || (toGoOver[id] ?: 0) > 0 || hist?.plays?.any { it.activityId == id } == true)
    fun openHistory(id: String) {
        historyOf = id
        query = "" // a search result's History: the search gives way to the history
        history?.onOpen?.invoke("game", hist?.let { GameHistory.historyOf(it, id).size } ?: 0, toGoOver[id] ?: 0)
    }
    val rowHistory: (CallGames.MenuGame) -> (() -> Unit)? = { g -> if (hasHistory(g.id)) ({ openHistory(g.id) }) else null }
    val searching = query.isNotBlank()
    LaunchedEffect(searching) {
        if (!searching) return@LaunchedEffect
        kotlinx.coroutines.delay(800)
        onCategory("search", CallGames.search(games, query).size)
    }
    Column(Modifier.fillMaxWidth().padding(bottom = 16.dp)) {
        if (running != null && running.phase != ActivityPhases.DONE) {
            InlineNotice("“${running.spec.title}” is running. Starting another ends the current one (its result is kept).", kind = NoticeKind.Info, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        }
        if ((category != null || inSub) && !searching) {
            Text(
                if (inSub) "‹ Back" else "‹ All games", color = Lab.colors.accent, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(horizontal = 12.dp).heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).bouncyClickable {
                    when {
                        historyOf != null -> historyOf = null
                        goOverIds != null -> goOverIds = null
                        else -> category = null
                    }
                }.padding(horizontal = 8.dp, vertical = 12.dp).testTag("games-back"),
            )
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it.take(60) },
            singleLine = true,
            placeholder = { Text("Search games — English or 中文", fontSize = 16.sp) },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("games-search"),
        )
        if (onChineseOnly != null) Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFFFFF5F5))
                .border(1.dp, Color(0xFFFECACA), RoundedCornerShape(12.dp)).bouncyClickable(pressedScale = 0.99f) { onChineseOnly(!chineseOnly) }
                .padding(horizontal = 12.dp, vertical = 8.dp).testTag("games-chinese-only"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text("🇨🇳 Chinese only (English costs a star)", color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    if (chineseOnly) "Your mic listens for English while you play — two or more English words in a round cost it one ⭐." else "Off — English is not checked in the next game.",
                    color = Lab.colors.muted, fontSize = 13.sp,
                )
            }
            Switch(checked = chineseOnly, onCheckedChange = { onChineseOnly(it) }, colors = SwitchDefaults.colors(checkedTrackColor = Color(0xFFDC2626)))
        }
        when {
            searching -> {
                val found = CallGames.search(games, query)
                if (found.isEmpty()) Hint("No game called “${query.trim()}”.", Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
                found.forEach { GameRow(it, shown[it.id], running?.spec?.id == it.id, showCategory = true, toGoOver = toGoOver[it.id] ?: 0, onHistory = rowHistory(it), onPick = onPick) }
            }
            historyOf != null && history != null -> GameHistoryPane(games.firstOrNull { it.id == historyOf }, historyOf!!, shown[historyOf!!], history, onPick)
            goOverIds != null && history != null -> GoOverPane(goOverIds!!, history) { id -> openHistory(id) }
            category != null -> {
                val c = CallGames.categoryInfo(category!!)
                val t = CallGames.categoryStars(games, c.id, shown)
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 4.dp).testTag("games-category"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(c.emoji, fontSize = 22.sp)
                    Column(Modifier.weight(1f)) {
                        Text(c.zh, color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Text(c.name, color = Lab.colors.muted, fontSize = 13.sp)
                    }
                    Text("★ ${t.stars}/${t.possible}", color = Color(0xFFB45309), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                }
                CallGames.gamesIn(games, c.id).forEach { GameRow(it, shown[it.id], running?.spec?.id == it.id, toGoOver = toGoOver[it.id] ?: 0, onHistory = rowHistory(it), onPick = onPick) }
            }
            else -> {
                // Prepared for this student from their previous lessons — the tutor's, first (docs/VIDEO_CALLS.md "Prepared activities").
                if (prepared != null) PreparedPickerSection(prepared, preparedActions)
                if (history != null && goOverTotal > 0) GoOverEntry(goOverTotal) {
                    val ids = hist?.let { GameHistory.goOverItems(it.feedback).map { i -> i.id } } ?: emptyList()
                    goOverIds = ids
                    history.onOpen("to_go_over", 0, ids.size)
                }
                val recent = CallGames.recentGames(games, shown)
                if (recent.isNotEmpty()) {
                    PickerKindHeader("🕘", "Recently played", "Your best so far")
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp).testTag("games-recent"), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        recent.forEach { g ->
                            Column(
                                Modifier.widthIn(max = 160.dp).heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
                                    .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).bouncyClickable(pressedScale = 0.97f) { onPick(g.id) }
                                    .padding(horizontal = 10.dp, vertical = 8.dp).testTag("recent-${g.id}"),
                            ) {
                                Text("${g.emoji} ${g.title}", color = Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(CallGames.starText(shown[g.id]?.bestStars ?: 0), color = Color(0xFFF59E0B), fontSize = 15.sp)
                            }
                        }
                    }
                }
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val cols = if (maxWidth >= 600.dp) 3 else 2
                    Column {
                        for (grp in CallGames.GROUPS) {
                            val cats = CallGames.CATEGORIES.filter { c -> c.group == grp.id && games.any { it.category == c.id } }
                            if (cats.isEmpty()) continue
                            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(grp.zh, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                                Text(grp.name, color = Lab.colors.muted, fontSize = 12.sp)
                            }
                            cats.chunked(cols).forEach { line ->
                                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    line.forEach { c ->
                                        val t = CallGames.categoryStars(games, c.id, shown)
                                        val dot = GameHistory.categoryGoOver(games, toGoOver, c.id)
                                        Box(Modifier.weight(1f)) {
                                        Column(
                                            Modifier.fillMaxWidth().heightIn(min = 92.dp).clip(RoundedCornerShape(16.dp)).background(Lab.colors.card)
                                                .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp))
                                                .bouncyClickable(pressedScale = 0.97f) { category = c.id; onCategory(c.id, t.count) }
                                                .padding(12.dp).testTag("games-cat-${c.id}"),
                                            verticalArrangement = Arrangement.spacedBy(1.dp),
                                        ) {
                                            Text(c.emoji, fontSize = 24.sp)
                                            Text(c.zh, color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                                            Text(c.name, color = Lab.colors.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("${t.count} game${if (t.count == 1) "" else "s"} · ★ ${t.stars}/${t.possible}", color = Color(0xFFB45309), fontSize = 12.sp)
                                        }
                                        if (dot > 0) GoOverDot(dot, Modifier.align(Alignment.TopEnd).padding(top = 8.dp, end = 8.dp).testTag("games-cat-go-over-${c.id}"))
                                        }
                                    }
                                    repeat(cols - line.size) { Spacer(Modifier.weight(1f)) }
                                }
                            }
                        }
                    }
                }
                // 🀄 Mahjong: the room deals it (not in the catalogue).
                if (mahjong) {
                    PickerKindHeader("🀄", "麻将 Mahjong", "Play together — say 吃 碰 杠 胡 out loud")
                    Column(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clip(RoundedCornerShape(16.dp)).background(Lab.colors.card)
                            .border(1.dp, if (running?.spec?.id == ActivityKinds.MAHJONG) Lab.colors.accent else Lab.colors.cardBorder, RoundedCornerShape(16.dp))
                            .bouncyClickable(pressedScale = 0.98f) { onPick(ActivityKinds.MAHJONG) }.padding(14.dp).testTag("pick-mahjong"),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Text("Mahjong · 麻将", color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        Text("A hand each, or a table of four where you each play two. Northeast rules by default — every regional rule is a setting.", color = Lab.colors.muted, fontSize = 13.sp)
                    }
                }
                // Review together: built per call from what needs the tutor's ear (not in the catalogue).
                if (review) CallActivities.KIND_INFO[ActivityKinds.REVIEW]?.let { info ->
                    PickerKindHeader(info.icon, info.name, info.blurb)
                    Column(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clip(RoundedCornerShape(16.dp)).background(Lab.colors.card)
                            .border(1.dp, if (running?.spec?.id == CallActivities.REVIEW_ACTIVITY_ID) Lab.colors.accent else Lab.colors.cardBorder, RoundedCornerShape(16.dp))
                            .bouncyClickable(pressedScale = 0.98f) { onPick(CallActivities.REVIEW_ACTIVITY_ID) }.padding(14.dp).testTag("pick-${CallActivities.REVIEW_ACTIVITY_ID}"),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Text("Recordings & flagged cards · 一起听", color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        Text("What needs the tutor’s ear — every clip plays on both devices; the tutor marks Listened / Needs work.", color = Lab.colors.muted, fontSize = 13.sp)
                    }
                }
            }
        }
    }
}

/** One game: emoji, titles, level (+ travel step), summary, his best ★ and how often he played it. */
@Composable
private fun GameRow(
    g: CallGames.MenuGame,
    best: CallGames.GameBest?,
    running: Boolean,
    showCategory: Boolean = false,
    toGoOver: Int = 0,
    onHistory: (() -> Unit)? = null,
    onPick: (String) -> Unit,
) {
    val plays = best?.plays ?: 0
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).height(IntrinsicSize.Min).clip(RoundedCornerShape(16.dp)).background(Lab.colors.card)
            .border(1.dp, if (running) Lab.colors.accent else Lab.colors.cardBorder, RoundedCornerShape(16.dp)),
    ) {
    Row(
        Modifier.weight(1f).bouncyClickable(pressedScale = 0.98f) { onPick(g.id) }.padding(14.dp).testTag("pick-${g.id}"),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(g.emoji, fontSize = 22.sp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(g.title, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            g.titleZh?.let { Text(it, color = Lab.colors.ink, fontSize = 15.sp) }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Pill(g.level, Lab.colors.faint, Lab.colors.muted)
                g.travelStep?.let { Pill("Step $it", Lab.colors.faint, Lab.colors.muted) }
                if (showCategory) CallGames.categoryInfo(g.category).let { Pill("${it.emoji} ${it.name}", Lab.colors.faint, Lab.colors.muted) }
            }
            Text(g.summary, color = Lab.colors.muted, fontSize = 13.sp)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(CallGames.starText(best?.bestStars ?: 0), color = if (plays > 0) Color(0xFFF59E0B) else Lab.colors.cardBorder, fontSize = 16.sp)
            Text(if (plays > 0) "played ×$plays" else "new", color = Lab.colors.muted, fontSize = 11.sp)
        }
    }
    // 🕘 Its history (with what's still to go over).
    if (onHistory != null) Box(
        Modifier.width(64.dp).fillMaxHeight().background(Lab.colors.faint).bouncyClickable { onHistory() }.testTag("history-${g.id}"),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("🕘", fontSize = 18.sp)
            Text("History", color = Lab.colors.ink, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
        }
        if (toGoOver > 0) GoOverDot(toGoOver, Modifier.align(Alignment.TopEnd).padding(top = 6.dp, end = 6.dp))
    }
    }
}

@Composable
private fun PickerKindHeader(icon: String, name: String, blurb: String) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(icon, fontSize = 20.sp)
        Column {
            Text(name, color = Lab.colors.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text(blurb, color = Lab.colors.muted, fontSize = 12.sp)
        }
    }
}
