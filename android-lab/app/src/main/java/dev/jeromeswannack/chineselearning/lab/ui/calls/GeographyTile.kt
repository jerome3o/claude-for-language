package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.GeoCallData
import dev.jeromeswannack.chineselearning.lab.core.calls.GeographyCall
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.explorer.LocalExplorer
import dev.jeromeswannack.chineselearning.lab.ui.geography.ChinaMapCanvas
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyStages
import dev.jeromeswannack.chineselearning.lab.ui.geography.GeoMapLabel
import dev.jeromeswannack.chineselearning.lab.ui.geography.lookUpPlace
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextField
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/*
 * 🗺️ China map in a call (中国地图) — web components/calls/activities/GeographyView.tsx; docs/VIDEO_CALLS.md "In-call
 * activities → China map". Each round starts with a pick (either player): the provinces, a national-dots stage (the major
 * cities…), a province's cities, a place's
 * basics. Map rounds: one map for both, either types / says names. The GUIDE (the tutor) highlights a place (💡, ↻, or a
 * tap on the map) and sees its name + pinyin and a clue picker; a clue she picks shows on both screens as a chip. The
 * NAMER only ever gets the place's outline (`spot`) and the clues shown — the room filters his socket. The basics: he
 * says what he knows, his phone checks it (POST /api/geography/fact-check), both see the claims, the guide can mark a
 * claim right / wrong by hand. Never crashes the call: bounded lookups.
 */

private val GUIDE_FILL = Color(0xFFFFFBEB)
private val GUIDE_LINE = Color(0xFFFDE68A)
private val GUIDE_INK = Color(0xFF92400E)
private val CLUE_FILL = Color(0xFFEEF2FF)
private val CLUE_LINE = Color(0xFFC7D2FE)
private val CLUE_INK = Color(0xFF312E81)
private val RIGHT = Color(0xFF15803D)
private val WRONG = Color(0xFFDC2626)

@Composable
internal fun GeographyBody(s: ActivitySession, me: String, role: String, actions: ActivityActions, @Suppress("UNUSED_PARAMETER") wide: Boolean) {
    val geo = s.data.geo
    val guide = s.roles.b == me
    val solo = s.roles.a == s.roles.b
    fun can(a: ActivityAction) = CallActivities.reduce(s, a, me, 0) != null
    var ending by remember { mutableStateOf<String?>(null) }
    fun act(a: ActivityAction) {
        if (a is ActivityAction.GeoEnd || a is ActivityAction.GeoAnswer) ending = "${s.sessionId}:${s.round}"
        if (a is ActivityAction.GeoClueAct) {
            GeographyCall.clueOptions(geo).firstOrNull { it.key == a.key }?.let { Analytics.track("call.geography_clue", mapOf("kind" to it.kind, "mode" to (geo?.mode ?: "provinces"))) }
        }
        actions.feel(ActivityFeel.TICK)
        actions.act(a)
    }
    LaunchedEffect(s.sessionId, s.round, s.phase) {
        val key = "${s.sessionId}:${s.round}"
        if (s.phase == ActivityPhases.REVEAL && geo != null && ending == key) {
            ending = null
            val r = s.results.firstOrNull { it.round == s.round } ?: return@LaunchedEffect
            actions.feel(if (r.correct == true) ActivityFeel.CORRECT else ActivityFeel.DONE)
            Analytics.track(
                "call.geography_end",
                mapOf(
                    "mode" to geo.mode, "right" to (r.itemsRight ?: 0), "total" to (r.itemsTotal ?: 0), "hints" to (geo.round?.hints ?: 0),
                    "gave_up" to (geo.round?.gaveUp == true), "role" to if (solo) "solo" else if (guide) "guide" else "namer",
                ),
            )
        }
    }
    Column(Modifier.fillMaxWidth().testTag("geo-call-view"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        when {
            s.phase == ActivityPhases.READY || geo == null -> GeoPick(s, ::can, ::act)
            geo.mode == GeographyCall.FACTS -> GeoFactsRound(s, geo, guide, actions, ::can, ::act)
            else -> GeoMapRound(s, geo, guide, ::can, ::act)
        }
    }
}

@Composable
private fun GeoPick(s: ActivitySession, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    val cityScopes = remember { GeographyCall.cityScopes() }
    val factScopes = remember { GeographyCall.factScopes() }
    val nationalScopes = remember { GeographyCall.nationalScopes() }
    var stage by remember { mutableStateOf(nationalScopes.firstOrNull() ?: "major") }
    var city by remember { mutableStateOf(cityScopes.firstOrNull()?.id ?: "") }
    var place by remember { mutableStateOf(factScopes.firstOrNull()?.id ?: "") }
    val may = can(ActivityAction.GeoPick(GeographyCall.PROVINCES, Geography.SCOPE_CHINA))
    val played = s.results.count { it.skipped != true }
    Column(Modifier.fillMaxWidth().testTag("geo-call-pick"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(if (played == 0) "What shall we play?" else "What next?", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        if (!may) Text("Waiting for a pick…", color = Lab.colors.muted)
        PickCard("🗺️", "The provinces", "Name all 34 together") {
            PrimaryPill("Go", Modifier.heightIn(min = 48.dp).testTag("geo-call-pick-provinces"), enabled = may) { act(ActivityAction.GeoPick(GeographyCall.PROVINCES, Geography.SCOPE_CHINA)) }
        }
        PickCard("📍", "Cities of China · one map, a dot each", null) {
            ScopeChips(nationalScopes.map { id -> id to (GeographyStages.stage(id)?.let { "${it.title} · ${it.places.size}" } ?: id) }, stage, "geo-call-national") { stage = it }
            PrimaryPill("Go", Modifier.heightIn(min = 48.dp).testTag("geo-call-pick-national"), enabled = may && stage.isNotEmpty()) { act(ActivityAction.GeoPick(GeographyCall.NATIONAL, stage)) }
        }
        PickCard("🏙️", "A province’s cities", null) {
            ScopeChips(cityScopes.map { it.id to it.hanzi }, city, "geo-call-city") { city = it }
            PrimaryPill("Go", Modifier.heightIn(min = 48.dp).testTag("geo-call-pick-cities"), enabled = may && city.isNotEmpty()) { act(ActivityAction.GeoPick(GeographyCall.CITIES, city)) }
        }
        PickCard("💡", "A place’s basics", null) {
            ScopeChips(factScopes.map { it.id to it.hanzi }, place, "geo-call-fact") { place = it }
            PrimaryPill("Go", Modifier.heightIn(min = 48.dp).testTag("geo-call-pick-facts"), enabled = may && place.isNotEmpty()) { act(ActivityAction.GeoPick(GeographyCall.FACTS, place)) }
        }
        Text("${s.spec.roleNames.b}: you highlight places and pick the clues — only you see their names.", color = Lab.colors.muted, fontSize = 14.sp)
    }
}

@Composable
private fun PickCard(emoji: String, title: String, sub: String?, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(14.dp)).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(emoji, fontSize = 24.sp)
            Column {
                Text(title, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                sub?.let { Text(it, color = Lab.colors.muted, fontSize = 14.sp) }
            }
        }
        content()
    }
}

@Composable
private fun ScopeChips(items: List<Pair<String, String>>, selected: String, tag: String, onPick: (String) -> Unit) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        items(items, key = { it.first }) { (id, hanzi) ->
            val on = id == selected
            Text(
                hanzi,
                color = if (on) Color.White else Lab.colors.ink,
                fontSize = 16.sp,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (on) Color(0xFF4F46E5) else Lab.colors.card)
                    .border(1.dp, if (on) Color(0xFF4F46E5) else Lab.colors.cardBorder, RoundedCornerShape(999.dp))
                    .bouncyClickable { onPick(id) }.heightIn(min = 44.dp).padding(horizontal = 14.dp, vertical = 10.dp).testTag("$tag-$id"),
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GeoMapRound(s: ActivitySession, geo: GeoCallData, guide: Boolean, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    val round = geo.round ?: return
    val reveal = s.phase == ActivityPhases.REVEAL
    val sum = Geography.summary(round)
    val explorer = LocalExplorer.current
    var draft by remember(s.sessionId, s.round) { mutableStateOf("") }
    val marks = HashMap<String, String>()
    val labels = HashMap<String, GeoMapLabel>()
    for (id in round.named) {
        marks[id] = if (id in round.hinted) "hinted" else "unaided"
        Geography.place(id)?.let { labels[id] = GeoMapLabel(it.hanzi) }
    }
    if (reveal) for (id in sum.missed) {
        marks[id] = "missed"
        Geography.place(id)?.let { labels[id] = GeoMapLabel(it.hanzi, it.pinyin) }
    }
    val near = geo.clues.firstOrNull { it.kind == "neighbours" }
    val hinted = if (guide && !reveal) GeographyCall.hintedPlace(geo) else null
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(GeographyCall.title(geo.mode, geo.scope), color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        Text("${sum.unaided.size + sum.hinted.size} / ${sum.total}", color = Color(0xFF4F46E5), fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("geo-call-count"))
    }
    ChinaMapCanvas(
        focus = if (round.kind == "cities") round.scope else null,
        dots = if (round.kind == "national") GeographyStages.dots(round.scope) else null,
        frame = if (round.kind == "national") GeographyStages.frame(round.scope) else null,
        marks = marks,
        labels = labels,
        hintId = if (guide && !reveal) round.hint?.id else null,
        spot = if (!guide && !reveal) geo.spot else null,
        shakeKey = round.hints,
        testTag = "geo-call-map",
        near = near?.ids.orEmpty(),
        nearSpots = if (guide) emptyList() else near?.spots.orEmpty(),
        onPlaceTap = when {
            reveal -> { id -> lookUpPlace(explorer, id) }
            guide && can(ActivityAction.GeoHintAct()) -> { id -> if (id !in round.named) act(ActivityAction.GeoHintAct(id = id)) }
            else -> null
        },
    )
    if (geo.clues.isNotEmpty() && !reveal) {
        FlowRow(Modifier.fillMaxWidth().testTag("geo-call-clues"), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("💡 Clues", color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.align(Alignment.CenterVertically))
            for (c in geo.clues) {
                Text(
                    c.text, color = CLUE_INK, fontSize = 16.sp,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(CLUE_FILL).border(1.dp, CLUE_LINE, RoundedCornerShape(999.dp))
                        .padding(horizontal = 12.dp, vertical = 6.dp).testTag("geo-call-clue"),
                )
            }
        }
    }
    if (!guide && !reveal && geo.spot != null && geo.clues.isEmpty()) Text("💡 Look at the highlighted place — what is it?", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("geo-call-look"))
    geo.last?.takeIf { !reveal }?.let { last ->
        val by = s.names[last.by] ?: "Someone"
        val muted = Lab.colors.muted
        val line = androidx.compose.ui.text.buildAnnotatedString {
            withStyle(androidx.compose.ui.text.SpanStyle(fontWeight = FontWeight.SemiBold)) { append("$by: ") }
            last.matches.forEachIndexed { i, m ->
                if (i > 0) append(" · ")
                withStyle(androidx.compose.ui.text.SpanStyle(color = if (m.kind == "new") RIGHT else if (m.kind == "repeat") muted else Color(0xFFB45309))) { append(Geography.matchLine(round, m)) }
            }
        }
        Text(line, color = Lab.colors.ink, fontSize = 15.sp, modifier = Modifier.testTag("geo-call-last"))
    }
    if (guide && !reveal) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(GUIDE_FILL).border(1.dp, GUIDE_LINE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("geo-call-guide"),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (hinted != null) {
                Column(Modifier.semantics(mergeDescendants = true) {}.testTag("geo-call-secret")) {
                    Text("ONLY YOU SEE THIS", color = GUIDE_INK, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Text(hinted.hanzi, color = Color(0xFF111827), fontSize = 28.sp, fontWeight = FontWeight.Bold)
                    Text("${hinted.pinyin} · ${hinted.english}", color = Color(0xFF374151), fontSize = 15.sp)
                }
                Text("Give a clue", color = GUIDE_INK, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (o in GeographyCall.clueOptions(geo)) {
                        val enabled = !o.shown && can(ActivityAction.GeoClueAct(o.key))
                        Column(
                            Modifier.widthIn(min = 120.dp, max = 220.dp).heightIn(min = 52.dp).clip(RoundedCornerShape(12.dp))
                                .background(if (o.shown) Color(0xFFF0FDF4) else Color.White).border(1.dp, if (o.shown) Color(0xFFBBF7D0) else Color(0xFFE5E7EB), RoundedCornerShape(12.dp))
                                .then(if (enabled) Modifier.bouncyClickable { act(ActivityAction.GeoClueAct(o.key)) } else Modifier)
                                .padding(horizontal = 10.dp, vertical = 6.dp).semantics(mergeDescendants = true) {}.testTag("geo-call-clue-${o.key}"),
                        ) {
                            Text((if (o.shown) "✓ " else "") + o.label, color = Color(0xFF6B7280), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Text(o.text, color = if (o.shown) Color(0xFF6B7280) else Color(0xFF111827), fontSize = 15.sp)
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryPill("〰️ Shake again", Modifier.heightIn(min = 48.dp).testTag("geo-call-shake")) { act(ActivityAction.GeoHintAct()) }
                    if (can(ActivityAction.GeoHintAct(another = true))) SecondaryPill("↻ Another place", Modifier.heightIn(min = 48.dp).testTag("geo-call-another")) { act(ActivityAction.GeoHintAct(another = true)) }
                }
            } else {
                PrimaryPill("💡 Highlight a place", Modifier.heightIn(min = 48.dp).testTag("geo-call-hint"), enabled = can(ActivityAction.GeoHintAct())) { act(ActivityAction.GeoHintAct()) }
                Text("…or tap one on the map. Only you see its name.", color = Lab.colors.muted, fontSize = 14.sp)
            }
        }
    }
    if (!reveal) {
        VoiceTextField(
            value = draft,
            onValueChange = { draft = it },
            onSubmit = { a -> val t = a.text.trim(); if (t.isNotEmpty()) { act(ActivityAction.GeoAnswer(t)); draft = "" } },
            surface = "geography",
            submitLabel = "Check",
            placeholder = if (round.kind == "provinces") "广东 广西 湖南…" else "城市的名字…",
            defaultMode = "type",
            autoSubmit = true,
            compact = true,
            modifier = Modifier.testTag("geo-call-input"),
        )
        if (can(ActivityAction.GeoEnd)) SecondaryPill("I give up — show the rest", Modifier.heightIn(min = 48.dp).testTag("geo-call-give-up")) { act(ActivityAction.GeoEnd) }
    } else {
        Column(Modifier.fillMaxWidth().testTag("geo-call-end"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                if (sum.complete) (if (sum.hinted.isEmpty()) "Every one, no hints! 🎉" else "All named — some after a hint") else "${sum.missed.size} to learn",
                color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold,
            )
            if (sum.missed.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (id in sum.missed) {
                    val p = Geography.place(id) ?: continue
                    Column(
                        Modifier.clip(RoundedCornerShape(12.dp)).background(Color(0xFFFEF2F2)).border(1.dp, Color(0xFFFECACA), RoundedCornerShape(12.dp))
                            .bouncyClickable { lookUpPlace(explorer, id) }.heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 4.dp)
                            .semantics(mergeDescendants = true) {}.testTag("geo-call-missed-$id"),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(p.hanzi, color = Color(0xFF111827), fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Text(p.pinyin, color = Color(0xFF6B7280), fontSize = 12.sp)
                    }
                }
            }
            Text("Tap a place to look at its characters.", color = Lab.colors.muted, fontSize = 14.sp)
            if (can(ActivityAction.Next)) PrimaryPill("Next ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

@Composable
private fun GeoFactsRound(s: ActivitySession, geo: GeoCallData, guide: Boolean, actions: ActivityActions, can: (ActivityAction) -> Boolean, act: (ActivityAction) -> Unit) {
    val reveal = s.phase == ActivityPhases.REVEAL
    val region = Geography.region(geo.scope)
    val facts = remember(geo.scope) { GeographyFacts.of(geo.scope) }
    val tally = GeographyCall.factsTally(geo)
    var draft by remember(s.sessionId, s.round) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showFacts by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(GeographyCall.title(geo.mode, geo.scope), color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        Text("${minOf(tally.accurate, GeographyFacts.RECALL_TARGET)} / ${GeographyFacts.RECALL_TARGET}", color = Color(0xFF4F46E5), fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("geo-call-count"))
    }
    ChinaMapCanvas(focus = null, marks = mapOf(geo.scope to "unaided"), labels = region?.let { mapOf(geo.scope to GeoMapLabel(it.hanzi)) }.orEmpty(), zoomable = false, testTag = "geo-call-facts-map")
    Text("Say ${GeographyFacts.RECALL_TARGET} things about ${region?.hanzi ?: "it"} — the language, the people, the food, the economy, its history…", color = Lab.colors.muted, fontSize = 14.sp)
    if (guide) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(GUIDE_FILL).border(1.dp, GUIDE_LINE, RoundedCornerShape(14.dp)).padding(12.dp).testTag("geo-call-fact-list"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text((if (showFacts) "▾ " else "▸ ") + "The basics — only you see these", color = GUIDE_INK, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.bouncyClickable { showFacts = !showFacts }.heightIn(min = 44.dp))
            if (showFacts) for (f in facts) {
                val said = f.id in tally.facts
                Column {
                    Text((if (said) "✓ " else "") + f.zh, color = if (said) RIGHT else Color(0xFF111827), fontSize = 16.sp)
                    Text("${f.pinyin} · ${f.en}", color = Color(0xFF6B7280), fontSize = 12.sp)
                }
            }
        }
    }
    if (geo.checks.isNotEmpty()) Column(Modifier.fillMaxWidth().testTag("geo-call-checks"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        geo.checks.forEachIndexed { ci, c ->
            Text("${s.names[c.by] ?: "Someone"}: “${c.text}”", color = Lab.colors.ink, fontSize = 15.sp)
            c.claims.forEachIndexed { k, cl ->
                val v = GeographyCall.verdictOf(cl)
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(if (v == "accurate") Color(0xFFF0FDF4) else if (v == "inaccurate") Color(0xFFFEF2F2) else Color(0xFFF9FAFB))
                        .padding(8.dp).testTag("geo-call-claim"),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(if (v == "accurate") "✓" else if (v == "inaccurate") "✗" else "?", color = if (v == "accurate") RIGHT else if (v == "inaccurate") WRONG else Color(0xFF6B7280), fontWeight = FontWeight.Bold)
                    Text(
                        cl.claim + (if (v == "inaccurate" && !cl.correction.isNullOrEmpty()) " — ${cl.correction}" else "") + (if (cl.mark != null) " (tutor’s mark)" else ""),
                        color = Color(0xFF111827), fontSize = 15.sp, modifier = Modifier.weight(1f),
                    )
                    if (guide && !reveal) {
                        MarkButton("✓", cl.mark == "accurate", "geo-call-mark-right-$ci-$k") { act(ActivityAction.GeoMarkAct(ci.toDouble(), k.toDouble(), if (cl.mark == "accurate") null else "accurate", true)) }
                        MarkButton("✗", cl.mark == "inaccurate", "geo-call-mark-wrong-$ci-$k") { act(ActivityAction.GeoMarkAct(ci.toDouble(), k.toDouble(), if (cl.mark == "inaccurate") null else "inaccurate", true)) }
                    }
                }
            }
        }
    }
    if (!reveal) {
        error?.let { Text(it, color = WRONG, fontSize = 14.sp, modifier = Modifier.testTag("geo-call-check-error")) }
        if (can(ActivityAction.GeoCheck("x", kotlinx.serialization.json.JsonArray(emptyList())))) {
            VoiceTextField(
                value = draft,
                onValueChange = { draft = it },
                onSubmit = { a ->
                    val text = a.text.trim()
                    if (text.isNotEmpty() && !busy) {
                        busy = true
                        error = null
                        scope.launch {
                            actions.geoFactCheck(geo.scope, text)
                                .onSuccess { claims -> act(ActivityAction.GeoCheck(text, claims)); draft = "" }
                                .onFailure { error = it.message ?: "Couldn’t check that right now — try again in a moment." }
                            busy = false
                        }
                    }
                },
                surface = "geography_recall",
                submitLabel = if (busy) "Checking…" else "Check",
                placeholder = "${region?.hanzi ?: ""}的省会是…",
                multiline = true,
                enabled = !busy,
                modifier = Modifier.testTag("geo-call-fact-input"),
            )
        }
        if (can(ActivityAction.GeoEnd)) SecondaryPill("✓ Done", Modifier.heightIn(min = 48.dp).testTag("geo-call-facts-done")) { act(ActivityAction.GeoEnd) }
    } else {
        Column(Modifier.fillMaxWidth().testTag("geo-call-end"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                if (tally.accurate >= GeographyFacts.RECALL_TARGET) "${tally.accurate} accurate — well done! 🎉" else "${tally.accurate} accurate of ${GeographyFacts.RECALL_TARGET}",
                color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold,
            )
            if (can(ActivityAction.Next)) PrimaryPill("Next ▸", Modifier.heightIn(min = 52.dp).testTag("activity-next")) { act(ActivityAction.Next) }
        }
    }
}

@Composable
private fun MarkButton(label: String, on: Boolean, tag: String, onClick: () -> Unit) {
    Text(
        label,
        color = if (on) Color.White else Color(0xFF111827),
        fontSize = 16.sp,
        modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (on) Color(0xFF4F46E5) else Color.White)
            .border(1.dp, if (on) Color(0xFF4F46E5) else Color(0xFFE5E7EB), RoundedCornerShape(10.dp))
            .bouncyClickable(onClick = onClick).heightIn(min = 44.dp).widthIn(min = 44.dp).padding(horizontal = 14.dp, vertical = 10.dp).testTag(tag),
    )
}
