package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactCheck
import dev.jeromeswannack.chineselearning.lab.ui.explorer.LocalExplorer
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactsResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyStages
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoDot
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoStageStatus
import androidx.compose.ui.graphics.ImageBitmap
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextField
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.resultSurface
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * 🗺️ China map (中国地图) — the web's pages/GeographyPage.tsx: the hub (Today's suggestion; the stages — the provinces,
 * the major cities, the second tier north / south, the other capitals — each new / n of 5 perfect days / ✓ Known · review
 * in N days / Review due, NOTHING locked; any province's cities from a grid; the basics), a round (the map, the count, feedback chips, 💡 Hint · ↻ Another place ·
 * I give up, the type-or-say box at the bottom, above the keyboard) and the end (GeographyExploreScreen.kt: an explorable
 * map under the round's summary — what he needed help with first, a place's card, "Practise these N"). 🔎 Explore opens
 * the same map from the hub without playing. [GeographyScreen] is stateless (screenshots); [GeographyGame] runs a
 * [GeographyState].
 */

data class GeographyUi(
    val screen: GeoScreen = GeoScreen.HUB,
    val results: List<GeoRoundResult> = emptyList(),
    val today: String = "",
    val round: GeoRound? = null,
    val draft: String = "",
    val lines: List<GeoLine> = emptyList(),
    val shakeKey: Int = 0,
    /** The stage before the round that just ended (the end screen's line). */
    val before: GeoStageStatus? = null,
    /** Where the hub opens scrolled to, in pixels (screenshots of the by-province grid). */
    val hubScroll: Int = 0,
    // Round 3
    val factResults: List<GeoFactsResult> = emptyList(),
    val factsRegion: String? = null,
    val factsMode: String = "learn",
    val sessionSaid: List<String> = emptyList(),
    val checks: List<GeoFactCheck> = emptyList(),
    val recallDraft: String = "",
    val recallLang: String = "zh",
    val recallBusy: Boolean = false,
    val recallError: String? = null,
    // The explorable map (the end screen, 🔎 Explore)
    /** 🔎 Explore: the stage looked at (kind, scope). */
    val explore: Pair<String, String>? = null,
    /** The place whose card is open. */
    val place: String? = null,
    /** Its card is pulled all the way up. */
    val placeFull: Boolean = false,
    /** Loads a picture by its file name (null = it can't be shown). */
    val photo: suspend (String) -> ImageBitmap? = { null },
)

data class GeographyActions(
    val onBack: () -> Unit = {},
    val onStart: (kind: String, scope: String, suggested: Boolean) -> Unit = { _, _, _ -> },
    val onDraft: (String) -> Unit = {},
    val onSubmit: (String) -> Unit = {},
    val onHint: () -> Unit = {},
    val onAnother: () -> Unit = {},
    val onGiveUp: () -> Unit = {},
    val onLeave: () -> Unit = {},
    val onDone: () -> Unit = {},
    val onFacts: (String) -> Unit = {},
    val onFactsMode: (String) -> Unit = {},
    val onFactOutcome: (id: String, outcome: String, topic: String) -> Unit = { _, _, _ -> },
    val onRecallDraft: (String) -> Unit = {},
    val onRecallSubmit: (String) -> Unit = {},
    val onRecallLang: (String) -> Unit = {},
    /** A place's 汉字 / "Characters" on its card → the word explorer. */
    val onPlace: (String) -> Unit = {},
    /** 🔎 A stage's map to look around, without playing. */
    val onExplore: (kind: String, scope: String) -> Unit = { _, _ -> },
    /** A place's card ([via] = map | chip | step). */
    val onOpenPlace: (id: String, via: String) -> Unit = { _, _ -> },
    val onPlaceFull: (Boolean) -> Unit = {},
    /** A fact on the card opened to this many lines ([all] = Show all). */
    val onFactReveal: (lines: Int, all: Boolean) -> Unit = { _, _ -> },
    val onClosePlace: () -> Unit = {},
    /** "Practise these N": a round of only these places, never kept. */
    val onPractise: (List<String>) -> Unit = {},
    val onSpeak: (String) -> Unit = {},
)

@Composable
fun GeographyGame(state: GeographyState, onBack: () -> Unit, onSpeak: (String) -> Unit = {}, photo: suspend (String) -> ImageBitmap? = { null }) {
    LaunchedEffect(Unit) { state.load() }
    LaunchedEffect(state.pending) { state.flush() }
    LaunchedEffect(state.pendingFacts) { state.flushFacts() }
    val explorer = LocalExplorer.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    LaunchedEffect(state.finishing) {
        if (state.finishing) {
            delay(GEO_FINISH_DELAY_MS)
            state.finishNow()
        }
    }
    GeographyScreen(
        GeographyUi(
            screen = state.screen, results = state.results, today = state.today, round = state.round, draft = state.draft,
            lines = state.lines, shakeKey = state.shakeKey, before = state.before,
            factResults = state.factResults, factsRegion = state.factsRegion, factsMode = state.factsMode, sessionSaid = state.sessionSaid,
            checks = state.checks, recallDraft = state.recallDraft, recallLang = state.recallLang, recallBusy = state.recallBusy,
            recallError = state.recallError,
            explore = state.explore, place = state.place, placeFull = state.placeFull, photo = photo,
        ),
        GeographyActions(
            onBack = onBack,
            onStart = state::start,
            onDraft = { state.draft = it },
            onSubmit = state::submit,
            onHint = { state.hint() },
            onAnother = { state.hint(another = true) },
            onGiveUp = state::giveUp,
            onLeave = state::leave,
            onDone = state::toHub,
            onFacts = state::openFacts,
            onFactsMode = { state.factsMode = it },
            onFactOutcome = state::factOutcome,
            onRecallDraft = { state.recallDraft = it },
            onRecallSubmit = { text -> scope.launch { state.submitRecall(text) } },
            onRecallLang = { state.recallLang = it },
            onPlace = { id -> lookUpPlace(explorer, id) },
            onExplore = state::openExplore,
            onOpenPlace = state::openPlace,
            onPlaceFull = state::showPlaceFull,
            onFactReveal = state::factRevealed,
            onClosePlace = state::closePlace,
            onPractise = state::practise,
            onSpeak = onSpeak,
        ),
    )
}

@Composable
fun GeographyScreen(ui: GeographyUi, actions: GeographyActions) {
    when {
        ui.screen == GeoScreen.PLAY && ui.round != null -> GeoPlay(ui, actions)
        ui.screen == GeoScreen.END && ui.round != null -> GeoEnd(ui, actions)
        ui.screen == GeoScreen.EXPLORE && ui.explore != null -> GeoExploreScreen(ui, actions)
        ui.screen == GeoScreen.FACTS && ui.factsRegion != null -> GeoFactsScreen(ui, actions)
        else -> GeoHub(ui, actions)
    }
}

// ------------------------------------------------------------------------------------------- bits

@Composable
private fun Muted(text: String, modifier: Modifier = Modifier, size: Int = 15) =
    Text(text, modifier, color = Lab.colors.muted, fontSize = size.sp, lineHeight = (size * 1.4).sp)

@Composable
private fun Pips(n: Int, of: Int = Geography.KNOWN_DAYS, tag: String? = null, dot: Int = 11) {
    val green = ResultColors.tone(ResultState.RIGHT)
    Row(
        Modifier.semantics { contentDescription = "${minOf(n, of)} of $of perfect days" }.let { if (tag != null) it.testTag(tag) else it },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(of) { i ->
            Box(
                Modifier.size(dot.dp).clip(CircleShape)
                    .background(if (i < n) green else Lab.colors.card)
                    .border(2.dp, if (i < n) green else lerp(Lab.colors.card, green, 0.6f), CircleShape),
            )
        }
    }
}

@Composable
private fun Card(tag: String, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
            .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp)).padding(14.dp).testTag(tag).semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

private fun namedLabels(round: GeoRound): Map<String, GeoMapLabel> =
    round.named.mapNotNull { id -> Geography.place(id)?.let { id to GeoMapLabel(it.hanzi) } }.toMap()

internal fun scopeTitle(round: GeoRound): String {
    if (round.practice == true) return "Practice · ${Geography.stageLabel(round.kind, round.scope).title}"
    if (round.kind == "provinces") return "Provinces of China"
    if (round.kind == "national") return Geography.stageLabel("national", round.scope).title
    val r = Geography.region(round.scope) ?: return "Cities"
    return "${r.hanzi} · ${if (r.kind == "municipality") "districts" else "cities"}"
}

// ------------------------------------------------------------------------------------------- hub

/** A stage's tag: provinces / major / tier2_north … / a province's id. */
private fun stageKey(kind: String, scope: String) = if (kind == "provinces") "provinces" else scope

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StageRow(st: GeoStageStatus, suggested: Boolean, onExplore: () -> Unit, onStart: () -> Unit) {
    val label = Geography.stageLabel(st.kind, st.scope)
    val key = stageKey(st.kind, st.scope)
    val line = Geography.statusLine(st)
    val tone = when (st.state) { "known" -> ResultState.RIGHT; "due" -> ResultState.CLOSE; else -> ResultState.PENDING }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    Row(
        Modifier.weight(1f).heightIn(min = 56.dp).clip(RoundedCornerShape(10.dp))
            .let { if (suggested) it.background(lerp(Lab.colors.card, ResultColors.tone(ResultState.PENDING), 0.1f)) else it }
            .bouncyClickable(onClick = onStart).padding(horizontal = 4.dp, vertical = 6.dp)
            .testTag("geo-stage-$key").semantics(mergeDescendants = true) { contentDescription = "${label.title} — $line — play" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            when (st.state) { "due" -> "↻"; "known" -> "✓"; else -> "▶" }, modifier = Modifier.width(22.dp), fontSize = 17.sp,
            fontWeight = FontWeight.Bold, color = ResultColors.ink(tone),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(label.title, color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, lineHeight = 21.sp)
            Text(label.sub, color = Lab.colors.muted, fontSize = 13.sp)
            FlowRow(verticalArrangement = Arrangement.Center, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.testTag("geo-status-$key").semantics(mergeDescendants = true) {}) {
                if (st.state == "learning") Box(Modifier.height(18.dp), contentAlignment = Alignment.Center) { Pips(st.perfectDays, dot = 9) }
                Text(
                    line, fontSize = 13.sp, fontWeight = if (st.state == "due") FontWeight.SemiBold else FontWeight.Normal,
                    color = if (st.state == "new" || st.state == "learning") Lab.colors.muted else ResultColors.ink(tone),
                )
            }
        }
        Text(label.countText, color = Lab.colors.muted, fontSize = 12.sp)
    }
        // 🔎 The same map to look around, without playing.
        Box(
            Modifier.size(44.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape).bouncyClickable(onClick = onExplore)
                .testTag("geo-explore-$key").semantics { contentDescription = "Explore ${label.title} — look around the map without playing" },
            contentAlignment = Alignment.Center,
        ) { Text("🔎", fontSize = 17.sp) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GeoHub(ui: GeographyUi, actions: GeographyActions) {
    val stages = Geography.STAGE_ORDER.map { (k, sc) -> Geography.stageStatus(ui.results, k, sc, ui.today) }
    val provinces = Geography.provinceRounds(ui.results, ui.today)
    val suggestion = Geography.suggested(ui.results, ui.today)
    fun isSuggested(st: GeoStageStatus) = suggestion != null && suggestion.kind == st.kind && suggestion.scope == st.scope
    /** What a province's tile does: play its round, or look around its map. */
    var exploreTiles by remember { mutableStateOf(false) }
    val marks = provinces.filter { it.state == "known" || it.state == "due" }.associate { it.scope to "unaided" }
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle("🗺️ China map", subtitle = "中国地图", onBack = actions.onBack)
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState(ui.hubScroll)).padding(horizontal = 16.dp).padding(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Muted("Name the places of China in 汉字 — type them or say them — until you can't think of any more. Every stage is open.", size = 16)
                Card("geo-today") {
                    if (suggestion != null) {
                        val label = Geography.stageLabel(suggestion.kind, suggestion.scope)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Today · 今天", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            Text(
                                Geography.statusLine(suggestion), fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                                color = ResultColors.ink(if (suggestion.state == "due") ResultState.CLOSE else ResultState.PENDING),
                            )
                        }
                        Muted(
                            when (suggestion.state) {
                                "due" -> "Time to review ${label.title} — a quick round keeps it fresh."
                                "new" -> "Next up: ${label.title} — ${label.countText}."
                                else -> "Keep going: ${label.title} — ${Geography.KNOWN_DAYS} perfect days make it known, then you can skip it."
                            },
                        )
                        PrimaryPill(
                            "▶ ${label.title}" + if (suggestion.kind == "cities") " · ${label.countText}" else "",
                            Modifier.fillMaxWidth().height(52.dp).testTag("geo-today-play"),
                            onClick = { actions.onStart(suggestion.kind, suggestion.scope, true) },
                        )
                    } else {
                        Text("Today · 今天", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        Muted("All done for today 🎉 — play anything below to keep it fresh.", Modifier.testTag("geo-today-done"))
                    }
                }
                Card("geo-stages") {
                    Text("Stages · 阶段", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Muted("${Geography.KNOWN_DAYS} perfect days (every place, no hint) make a stage known — skip it then; it comes back for a review now and then. 🔎 looks around the map without playing.")
                    for (st in stages) StageRow(st, isSuggested(st), onExplore = { actions.onExplore(st.kind, st.scope) }) { actions.onStart(st.kind, st.scope, isSuggested(st)) }
                }
                Card("geo-by-province") {
                    Text("By province · 各省城市", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for ((label, on) in listOf("▶ Play" to false, "🔎 Explore" to true)) {
                            val chosen = exploreTiles == on
                            Box(
                                Modifier.height(44.dp).clip(CircleShape).background(if (chosen) lerp(Lab.colors.card, ResultColors.tone(ResultState.PENDING), 0.18f) else Lab.colors.card)
                                    .border(1.dp, if (chosen) ResultColors.tone(ResultState.PENDING) else Lab.colors.cardBorder, CircleShape)
                                    .bouncyClickable { exploreTiles = on }.padding(horizontal = 16.dp).testTag(if (on) "geo-tile-explore" else "geo-tile-play"),
                                contentAlignment = Alignment.Center,
                            ) { Text(label, color = if (chosen) ResultColors.ink(ResultState.PENDING) else Lab.colors.muted, fontSize = 15.sp, fontWeight = if (chosen) FontWeight.SemiBold else FontWeight.Normal) }
                        }
                    }
                    Muted("Any province, zoomed in: its prefecture-level cities (a municipality: its districts). Best known first; green on the map = known.")
                    ChinaMapCanvas(null, marks, emptyMap(), zoomable = false, testTag = "geo-hub-map")
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp), maxItemsInEachRow = 4) {
                        for (c in provinces) {
                            val r = Geography.region(c.scope) ?: continue
                            val label = Geography.stageLabel("cities", c.scope)
                            val sugg = isSuggested(c)
                            Column(
                                Modifier.weight(1f).heightIn(min = 64.dp).clip(RoundedCornerShape(10.dp))
                                    .background(if (c.state == "known") lerp(Lab.colors.card, ResultColors.tone(ResultState.RIGHT), 0.1f) else Lab.colors.card)
                                    .border(if (sugg) 2.dp else 1.dp, if (sugg) ResultColors.tone(ResultState.PENDING) else Lab.colors.cardBorder, RoundedCornerShape(10.dp))
                                    .bouncyClickable { if (exploreTiles) actions.onExplore("cities", c.scope) else actions.onStart("cities", c.scope, sugg) }.padding(vertical = 6.dp)
                                    .testTag("geo-city-round-${c.scope}")
                                    .semantics(mergeDescendants = true) { contentDescription = "${r.hanzi} — ${label.countText} — ${Geography.statusLine(c)}" },
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Text(r.hanzi, color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                                Text("${label.count}", color = Lab.colors.muted, fontSize = 11.sp)
                                when (c.state) {
                                    "known" -> Text("✓ ${c.dueIn}d", color = ResultColors.ink(ResultState.RIGHT), fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                    "due" -> Text("Review", color = ResultColors.ink(ResultState.CLOSE), fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                    else -> Pips(c.perfectDays, dot = 7)
                                }
                            }
                        }
                        // Fill the last row so its tiles keep the grid's width.
                        repeat((4 - provinces.size % 4) % 4) { Spacer(Modifier.weight(1f)) }
                    }
                }
                Card("geo-round3") {
                    Text("The basics · 常识", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Muted("The common knowledge about each place — capital, dialect, peoples, economy, history, food. Learn the facts and say them back, then say 3 things from memory: any true fact counts.")
                    for (r in GeographyFacts.regions()) {
                        val p = GeographyFacts.progress(ui.factResults, r.id)
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 48.dp).bouncyClickable { actions.onFacts(r.id) }
                                .testTag("geo-facts-round-${r.id}").semantics { contentDescription = "${r.hanzi} — the basics" },
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(if (p.mastered) "✓" else "📖", modifier = Modifier.width(24.dp), fontSize = 16.sp, color = ResultColors.ink(ResultState.RIGHT))
                            Text(r.hanzi, color = Lab.colors.ink, fontSize = 17.sp)
                            Text(r.pinyin, color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.weight(1f))
                            Text("${p.said.size}/${p.total} said", color = Lab.colors.muted, fontSize = 13.sp)
                            if (!p.mastered) Pips(p.goodDays.size, of = GeographyFacts.MASTERY_DAYS)
                        }
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------------------------------------- play

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GeoPlay(ui: GeographyUi, actions: GeographyActions) {
    val round = ui.round!!
    val s = Geography.summary(round)
    val hint = Geography.hintText(round)
    val revealNote = Geography.revealNote(round)
    val named = s.unaided.size + s.hinted.size
    val missedSoFar = round.named.count { it in round.required } - named
    val canMore = Geography.canHintMore(round)
    val canAnother = round.hint != null && Geography.canHintMore(round, another = true)
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle(scopeTitle(round), onBack = actions.onLeave, actions = {
                if (missedSoFar > 0) Text("$missedSoFar missed ·", Modifier.padding(end = 6.dp).testTag("geo-count-missed"), color = ResultColors.ink(ResultState.WRONG), fontSize = 14.sp)
                Text(
                    "$named / ${s.total}", color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(end = 8.dp).testTag("geo-count"),
                )
            })
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ChinaMapCanvas(
                    focus = if (round.kind == "cities") round.scope else null,
                    marks = Geography.marks(round), only = if (round.practice == true) round.required else null, labels = namedLabels(round), hintId = round.hint?.id, shakeKey = ui.shakeKey,
                    dots = stageDots(round), frame = stageFrame(round),
                )
                FlowRow(Modifier.fillMaxWidth().testTag("geo-feedback").semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (hint != null) {
                        val tone = if (revealNote != null) ResultState.WRONG else ResultState.PENDING
                        Text(
                            "💡 " + hint.chars.ifEmpty { "This one" } + (hint.pinyin?.let { "  $it" } ?: ""),
                            Modifier.resultSurface(tone).padding(horizontal = 12.dp, vertical = 6.dp).testTag("geo-hint-chip"),
                            color = ResultColors.ink(tone), fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                        )
                    }
                    if (revealNote != null) Muted(revealNote, Modifier.testTag("geo-reveal-note"))
                    for (l in ui.lines) {
                        val state = when (l.kind) { "new" -> ResultState.RIGHT; "elsewhere" -> ResultState.CLOSE; "unknown" -> ResultState.WRONG; else -> ResultState.PENDING }
                        Text(
                            l.text,
                            Modifier.resultSurface(state).padding(horizontal = 12.dp, vertical = 6.dp),
                            color = if (l.kind == "repeat") Lab.colors.muted else ResultColors.ink(state), fontSize = 15.sp,
                            fontWeight = if (l.kind == "new") FontWeight.SemiBold else FontWeight.Normal,
                        )
                    }
                    if (hint == null && ui.lines.isEmpty()) {
                        Muted(
                            if (round.practice == true) "Just the ${round.required.size} you needed help with — it doesn’t count for a perfect day." else when (round.kind) {
                                "provinces" -> "Start anywhere — 广东, 四川, 北京…"
                                "national" -> "Name the cities with a dot — start anywhere."
                                else -> "Its capital is a good start."
                            },
                        )
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryPill(if (Geography.nextHintReveals(round)) "💡 Show it" else "💡 Hint", Modifier.weight(1f).height(48.dp).testTag("geo-hint"), enabled = canMore, onClick = actions.onHint)
                    if (canAnother) SecondaryPill("↻ Another", Modifier.weight(1f).height(48.dp).testTag("geo-another"), onClick = actions.onAnother)
                    SecondaryPill("I give up", Modifier.height(48.dp).testTag("geo-give-up"), onClick = actions.onGiveUp)
                }
            }
            // The type-or-say box: at the bottom, above the keyboard (LabScreenFrame pads for the IME).
            Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("geo-input")) {
                VoiceTextField(
                    value = ui.draft,
                    onValueChange = actions.onDraft,
                    onSubmit = { actions.onSubmit(it.text) },
                    surface = "geography",
                    submitLabel = "Check",
                    placeholder = if (round.kind == "provinces") "广东 广西 湖南…" else "城市的名字…",
                    defaultMode = "type",
                    autoSubmit = true,
                    compact = true,
                )
            }
        }
    }
}

// ------------------------------------------------------------------------------------------- end (GeographyExploreScreen.kt)

/** What the round counted for: the stage's perfect days, known, its review. */
@Composable
internal fun Mastery(after: GeoStageStatus, line: String) {
    Row(
        Modifier.fillMaxWidth().resultSurface(if (after.state == "learning" || after.state == "new") ResultState.PENDING else ResultState.RIGHT)
            .padding(horizontal = 12.dp, vertical = 10.dp).testTag("geo-mastery").semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (after.state == "learning") Pips(after.perfectDays)
        Text(line, color = Lab.colors.ink, fontSize = 15.sp)
    }
}

@Composable
internal fun Swatch(state: String, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(Modifier.size(12.dp).clip(RoundedCornerShape(3.dp)).background(lerp(Lab.colors.card, ResultColors.tone(state), 0.6f)))
        Text(text, color = Lab.colors.ink, fontSize = 14.sp)
    }
}


/** A national stage's dots (null for the provinces / a province's cities). */
private fun stageDots(round: GeoRound): List<GeoDot>? = if (round.kind == "national") GeographyStages.dots(round.scope) else null

private fun stageFrame(round: GeoRound): List<Double>? = if (round.kind == "national") GeographyStages.frame(round.scope) else null

/** A place → the explorer's Word view of its short name (福建, not 福建省), as Decks and ＋ Add open it. */
fun lookUpPlace(explorer: dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorerController?, id: String) {
    val p = Geography.place(id) ?: return
    val english = Geography.region(id)?.english
        ?: ChinaMapData.map.regions.firstNotNullOfOrNull { r -> r.cities.firstOrNull { it.id == id }?.english }
    explorer?.open(ExplorerItem.Word(p.hanzi, p.pinyin, english), "geography")
}
