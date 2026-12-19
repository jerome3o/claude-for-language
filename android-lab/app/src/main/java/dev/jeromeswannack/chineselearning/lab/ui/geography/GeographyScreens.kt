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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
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
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextField
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.resultSurface
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * 🗺️ China map (中国地图) — the web's pages/GeographyPage.tsx: the hub (Round 1 · Provinces with its perfect days,
 * Round 2 · Cities unlocking in fame order), a round (the map, the count, feedback chips, 💡 Hint · ↻ Another place ·
 * I give up, the type-or-say box at the bottom, above the keyboard) and the end (the missed on the map with pinyin,
 * the counts, mastery, the list to learn, ↻ Again / Next). [GeographyScreen] is stateless (screenshots);
 * [GeographyGame] runs a [GeographyState].
 */

data class GeographyUi(
    val screen: GeoScreen = GeoScreen.HUB,
    val results: List<GeoRoundResult> = emptyList(),
    val today: String = "",
    val round: GeoRound? = null,
    val draft: String = "",
    val lines: List<GeoLine> = emptyList(),
    val shakeKey: Int = 0,
    val masteredNow: Boolean = false,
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
)

data class GeographyActions(
    val onBack: () -> Unit = {},
    val onStart: (kind: String, scope: String) -> Unit = { _, _ -> },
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
    /** A place tapped on a summary (a "To learn" name or the map) → the explorer. */
    val onPlace: (String) -> Unit = {},
)

@Composable
fun GeographyGame(state: GeographyState, onBack: () -> Unit) {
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
            lines = state.lines, shakeKey = state.shakeKey, masteredNow = state.masteredNow,
            factResults = state.factResults, factsRegion = state.factsRegion, factsMode = state.factsMode, sessionSaid = state.sessionSaid,
            checks = state.checks, recallDraft = state.recallDraft, recallLang = state.recallLang, recallBusy = state.recallBusy,
            recallError = state.recallError,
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
        ),
    )
}

@Composable
fun GeographyScreen(ui: GeographyUi, actions: GeographyActions) {
    when {
        ui.screen == GeoScreen.PLAY && ui.round != null -> GeoPlay(ui, actions)
        ui.screen == GeoScreen.END && ui.round != null -> GeoEnd(ui, actions)
        ui.screen == GeoScreen.FACTS && ui.factsRegion != null -> GeoFactsScreen(ui, actions)
        else -> GeoHub(ui, actions)
    }
}

// ------------------------------------------------------------------------------------------- bits

@Composable
private fun Muted(text: String, modifier: Modifier = Modifier, size: Int = 15) =
    Text(text, modifier, color = Lab.colors.muted, fontSize = size.sp, lineHeight = (size * 1.4).sp)

@Composable
private fun Pips(n: Int, of: Int = Geography.MASTERY_DAYS, tag: String? = null) {
    val green = ResultColors.tone(ResultState.RIGHT)
    Row(
        Modifier.semantics { contentDescription = "${minOf(n, of)} of $of perfect days" }.let { if (tag != null) it.testTag(tag) else it },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(of) { i ->
            Box(
                Modifier.size(11.dp).clip(CircleShape)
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

private fun marksOf(round: GeoRound): Map<String, String> =
    round.named.associateWith { if (round.hinted.contains(it)) "hinted" else "unaided" }

private fun namedLabels(round: GeoRound): Map<String, GeoMapLabel> =
    round.named.mapNotNull { id -> Geography.place(id)?.let { id to GeoMapLabel(it.hanzi) } }.toMap()

private fun scopeTitle(round: GeoRound): String {
    if (round.kind == "provinces") return "Provinces of China"
    val r = Geography.region(round.scope) ?: return "Cities"
    return "${r.hanzi} · ${if (r.kind == "municipality") "districts" else "cities"}"
}

// ------------------------------------------------------------------------------------------- hub

@Composable
private fun GeoHub(ui: GeographyUi, actions: GeographyActions) {
    val provinces = Geography.scopeProgress(ui.results, "provinces", Geography.SCOPE_CHINA, ui.today)
    val cityRounds = Geography.cityRounds(ui.results)
    val marks = cityRounds.filter { it.status == "mastered" }.associate { it.region to "unaided" }
    val labels = cityRounds.filter { it.status != "locked" }.associate { it.region to GeoMapLabel(Geography.region(it.region)!!.hanzi) }
    val firstOpen = cityRounds.firstOrNull { it.status == "open" }?.region
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle("🗺️ China map", subtitle = "中国地图", onBack = actions.onBack)
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Muted("Name the places of China in 汉字 — type them or say them — until you can't think of any more.", size = 16)
                ChinaMapCanvas(null, marks, labels, hintId = firstOpen, zoomable = false, testTag = "geo-hub-map")
                Card("geo-round1") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Round 1 · Provinces", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        if (provinces.mastered) {
                            Text("✓ Mastered", color = ResultColors.ink(ResultState.RIGHT), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        } else {
                            Pips(provinces.perfectDays, tag = "geo-round1-pips")
                        }
                    }
                    Muted(
                        "All 34 — 23 provinces, 5 autonomous regions, 4 municipalities, 2 SARs." +
                            if (!provinces.mastered) " Name every one without a hint on ${Geography.MASTERY_DAYS} different days to open the cities." else "",
                    )
                    provinces.today?.let { t ->
                        Text(
                            "Today: ${t.unaided.size + t.hinted.size} / ${t.total}" + if (t.hinted.isNotEmpty()) " (${t.hinted.size} with a hint)" else "",
                            color = Lab.colors.ink, fontSize = 15.sp, modifier = Modifier.testTag("geo-round1-today"),
                        )
                    }
                    PrimaryPill(
                        if (provinces.played > 0) "Play again" else "Start",
                        Modifier.fillMaxWidth().height(52.dp).testTag("geo-start-provinces"),
                        onClick = { actions.onStart("provinces", Geography.SCOPE_CHINA) },
                    )
                }
                Card("geo-round2") {
                    Text("Round 2 · Cities", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Muted(if (provinces.mastered) "One province at a time, best known first. Master its cities to open the next." else "Opens once you can name all the provinces.")
                    for (c in cityRounds) {
                        val r = Geography.region(c.region) ?: continue
                        val count = r.cities.count { !it.bonus }
                        val locked = c.status == "locked"
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 48.dp).alpha(if (locked) 0.55f else 1f)
                                .let { if (locked) it else it.bouncyClickable { actions.onStart("cities", c.region) } }
                                .testTag("geo-city-round-${c.region}")
                                .semantics { contentDescription = "${r.hanzi} — ${c.status}" },
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            val icon = when (c.status) { "locked" -> "🔒"; "mastered" -> "✓"; else -> "▶" }
                            Text(
                                icon, modifier = Modifier.width(24.dp), fontSize = 16.sp,
                                color = when (c.status) { "mastered" -> ResultColors.ink(ResultState.RIGHT); "open" -> ResultColors.ink(ResultState.PENDING); else -> Lab.colors.muted },
                            )
                            Text(r.hanzi, color = Lab.colors.ink, fontSize = 17.sp)
                            Text(r.pinyin, color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.weight(1f))
                            Text(if (r.kind == "municipality") "$count districts" else "$count cities", color = Lab.colors.muted, fontSize = 13.sp)
                            if (c.status == "open") Pips(c.perfectDays)
                        }
                    }
                }
                Card("geo-round3") {
                    Text("Round 3 · The basics", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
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
    val canMore = Geography.canHintMore(round)
    val canAnother = round.hint != null && Geography.canHintMore(round, another = true)
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle(scopeTitle(round), onBack = actions.onLeave, actions = {
                Text(
                    "${s.unaided.size + s.hinted.size} / ${s.total}", color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(end = 8.dp).testTag("geo-count"),
                )
            })
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ChinaMapCanvas(
                    focus = if (round.kind == "cities") round.scope else null,
                    marks = marksOf(round), labels = namedLabels(round), hintId = round.hint?.id, shakeKey = ui.shakeKey,
                )
                FlowRow(Modifier.fillMaxWidth().testTag("geo-feedback").semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (hint != null) {
                        Text(
                            "💡 " + hint.chars.ifEmpty { "This one" } + (hint.pinyin?.let { "  $it" } ?: ""),
                            Modifier.resultSurface(ResultState.PENDING).padding(horizontal = 12.dp, vertical = 6.dp).testTag("geo-hint-chip"),
                            color = ResultColors.ink(ResultState.PENDING), fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                        )
                    }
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
                        Muted(if (round.kind == "provinces") "Start anywhere — 广东, 四川, 北京…" else "Its capital is a good start.")
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryPill("💡 Hint", Modifier.weight(1f).height(48.dp).testTag("geo-hint"), enabled = canMore, onClick = actions.onHint)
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

// ------------------------------------------------------------------------------------------- end

@Composable
private fun GeoEnd(ui: GeographyUi, actions: GeographyActions) {
    val round = ui.round!!
    val s = Geography.summary(round)
    val progress = Geography.scopeProgress(ui.results, round.kind, round.scope, ui.today)
    val marks = marksOf(round) + s.missed.associateWith { "missed" }
    val labels = (if (round.kind == "cities") namedLabels(round) else emptyMap()) +
        s.missed.mapNotNull { id -> Geography.place(id)?.let { id to GeoMapLabel(it.hanzi, it.pinyin) } }
    val next = if (ui.masteredNow) Geography.cityRounds(ui.results).firstOrNull { it.status == "open" && it.region != round.scope } else null
    Box(Modifier.fillMaxSize()) {
        LabScreenFrame {
            Column(Modifier.fillMaxSize()) {
                ScreenTitle(scopeTitle(round), onBack = actions.onDone)
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.testTag("geo-score").semantics(mergeDescendants = true) {}) {
                        Text("${s.unaided.size + s.hinted.size}", color = Lab.colors.ink, fontSize = 36.sp, fontWeight = FontWeight.Bold)
                        Text("/ ${s.total}", color = Lab.colors.muted, fontSize = 20.sp, modifier = Modifier.padding(bottom = 5.dp))
                        Text(
                            when {
                                s.perfect -> "Every one, no hints! 🎉"
                                s.complete -> "All named — some with a hint"
                                round.gaveUp -> "${s.missed.size} to learn"
                                else -> ""
                            },
                            color = Lab.colors.ink, fontSize = 16.sp, modifier = Modifier.padding(bottom = 7.dp),
                        )
                    }
                    ChinaMapCanvas(if (round.kind == "cities") round.scope else null, marks, labels, testTag = "geo-end-map", onPlaceTap = actions.onPlace)
                    Text("Tap a place to look at its characters.", color = Lab.colors.muted, fontSize = 13.sp)
                    Row(Modifier.testTag("geo-stats").semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Swatch(ResultState.RIGHT, "${s.unaided.size} unaided")
                        Swatch(ResultState.CLOSE, "${s.hinted.size} with a hint")
                        Swatch(ResultState.WRONG, "${s.missed.size} missed")
                    }
                    Row(
                        Modifier.fillMaxWidth().resultSurface(ResultState.RIGHT).padding(horizontal = 12.dp, vertical = 10.dp).testTag("geo-mastery"),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (progress.mastered) {
                            Text(
                                (if (ui.masteredNow) "🏆 Mastered! " else "✓ Mastered. ") + if (round.kind == "provinces") "The cities are open." else "",
                                color = Lab.colors.ink, fontSize = 15.sp,
                            )
                        } else {
                            Pips(progress.perfectDays)
                            Text(
                                "${progress.perfectDays} of ${Geography.MASTERY_DAYS} perfect days" +
                                    if (s.perfect && progress.perfectDays < Geography.MASTERY_DAYS) " — come back tomorrow" else "",
                                color = Lab.colors.ink, fontSize = 15.sp,
                            )
                        }
                    }
                    if (s.missed.isNotEmpty()) {
                        Text("To learn", color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        val region = if (round.kind == "cities") Geography.region(round.scope) else null
                        Column(Modifier.testTag("geo-missed").semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            for (pair in s.missed.chunked(2)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    for (id in pair) {
                                        val p = Geography.place(id) ?: continue
                                        val english = if (region == null) Geography.region(id)?.english else region.cities.firstOrNull { it.id == id }?.english
                                        Column(
                                            Modifier.weight(1f).heightIn(min = 48.dp).bouncyClickable { actions.onPlace(id) }.padding(vertical = 4.dp)
                                                .testTag("geo-missed-$id").semantics(mergeDescendants = true) { contentDescription = "${p.hanzi} ${p.pinyin} — look it up" },
                                        ) {
                                            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Text(p.hanzi, color = ResultColors.ink(ResultState.WRONG), fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
                                                Text(p.pinyin, color = Lab.colors.muted, fontSize = 14.sp)
                                            }
                                            if (english != null) Text(english, color = Lab.colors.muted, fontSize = 13.sp)
                                        }
                                    }
                                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryPill("Done", Modifier.weight(1f).height(52.dp).testTag("geo-done"), onClick = actions.onDone)
                    if (next != null) {
                        PrimaryPill("Next: ${Geography.region(next.region)?.hanzi} →", Modifier.weight(1f).height(52.dp).testTag("geo-next"), onClick = { actions.onStart("cities", next.region) })
                    } else {
                        PrimaryPill("↻ Again", Modifier.weight(1f).height(52.dp).testTag("geo-again"), onClick = { actions.onStart(round.kind, round.scope) })
                    }
                }
            }
        }
        if (s.perfect) ConfettiRain(key = "geo-${round.startedAt}", colors = Palette.Confetti)
    }
}

@Composable
private fun Swatch(state: String, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(Modifier.size(12.dp).clip(RoundedCornerShape(3.dp)).background(lerp(Lab.colors.card, ResultColors.tone(state), 0.6f)))
        Text(text, color = Lab.colors.ink, fontSize = 14.sp)
    }
}


/** A place → the explorer's Word view of its short name (福建, not 福建省), as Decks and ＋ Add open it. */
fun lookUpPlace(explorer: dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorerController?, id: String) {
    val p = Geography.place(id) ?: return
    val english = Geography.region(id)?.english
        ?: ChinaMapData.map.regions.firstNotNullOfOrNull { r -> r.cities.firstOrNull { it.id == id }?.english }
    explorer?.open(ExplorerItem.Word(p.hanzi, p.pinyin, english), "geography")
}
