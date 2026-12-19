package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseLabels
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseSentenceRow
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextField
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.resultSurface
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/**
 * 🗺️ China map — Round 3, one place (the web's components/geography/FactsView.tsx): 📖 Learn — each fact (Chinese,
 * pinyin, English) with ▶ + 🎤 Say it back (the coach's practise row: the same transcription, checked like a spoken
 * answer); 🎤 Recall — "Say 3 things about 四川" in Chinese or English, checked by Claude (each claim ✓ / ✗ + a
 * correction / ?, a listed fact ticked off). Offline the check says it needs a connection and keeps what he wrote.
 */
@Composable
fun GeoFactsScreen(ui: GeographyUi, actions: GeographyActions) {
    val region = ui.factsRegion!!
    val r = Geography.region(region)
    val facts = GeographyFacts.of(region)
    val progress = GeographyFacts.progress(ui.factResults, region)
    val said = (progress.said + ui.sessionSaid).toSet()
    val summary = GeographyFacts.summary(ui.checks)
    val recalled = (progress.recalled + summary.facts).toSet()
    val reached = summary.accurate >= GeographyFacts.RECALL_TARGET
    Box(Modifier.fillMaxSize()) {
        LabScreenFrame {
            Column(Modifier.fillMaxSize()) {
                ScreenTitle("${r?.hanzi ?: region} · the basics", onBack = actions.onDone)
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val learn = ui.factsMode == "learn"
                        if (learn) PrimaryPill("📖 Learn", Modifier.weight(1f).height(46.dp).testTag("geo-facts-learn"), onClick = { actions.onFactsMode("learn") })
                        else SecondaryPill("📖 Learn", Modifier.weight(1f).height(46.dp).testTag("geo-facts-learn"), onClick = { actions.onFactsMode("learn") })
                        if (!learn) PrimaryPill("🎤 Recall", Modifier.weight(1f).height(46.dp).testTag("geo-facts-recall"), onClick = { actions.onFactsMode("recall") })
                        else SecondaryPill("🎤 Recall", Modifier.weight(1f).height(46.dp).testTag("geo-facts-recall"), onClick = { actions.onFactsMode("recall") })
                    }
                    Text(
                        "Said back ${said.size} / ${facts.size} · recalled ${recalled.size} · ${progress.goodDays.size} of ${GeographyFacts.MASTERY_DAYS} good recall days",
                        color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag("geo-facts-progress"),
                    )
                    if (ui.factsMode == "learn") {
                        for (f in facts) {
                            val done = f.id in said
                            Column(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
                                    .border(1.dp, if (done) ResultColors.tone(ResultState.RIGHT).copy(alpha = 0.5f) else Lab.colors.cardBorder, RoundedCornerShape(12.dp))
                                    .padding(12.dp).testTag("geo-fact-${f.id}"),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Row {
                                    Text(
                                        (GeographyFacts.TOPIC_LABEL[f.topic] ?: f.topic).uppercase(), color = Lab.colors.muted, fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp, modifier = Modifier.weight(1f),
                                    )
                                    if (done) Text("✓ Said", color = ResultColors.ink(ResultState.RIGHT), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("geo-fact-said-${f.id}"))
                                }
                                Text(f.zh, color = Lab.colors.ink, fontSize = 20.sp, lineHeight = 29.sp)
                                Text(f.pinyin, color = Lab.colors.muted, fontSize = 15.sp)
                                Text(f.en, color = Lab.colors.ink, fontSize = 15.sp)
                                PractiseSentenceRow(
                                    hanzi = f.zh,
                                    tag = "geo-fact-practise-${f.id}",
                                    labels = PractiseLabels(label = "Say it back"),
                                    surface = "geography_fact",
                                    onOutcome = { o -> actions.onFactOutcome(f.id, o, f.topic) },
                                )
                            }
                        }
                    } else {
                        Text("Say ${GeographyFacts.RECALL_TARGET} things about ${r?.hanzi ?: region}", color = Lab.colors.ink, fontSize = 21.sp, fontWeight = FontWeight.SemiBold)
                        Text("Anything true counts — its capital, dialect, food, history… In Chinese or English, not word for word.", color = Lab.colors.muted, fontSize = 15.sp)
                        Text(
                            "${minOf(summary.accurate, GeographyFacts.RECALL_TARGET)} / ${GeographyFacts.RECALL_TARGET} accurate" +
                                (if (summary.accurate > GeographyFacts.RECALL_TARGET) " (+${summary.accurate - GeographyFacts.RECALL_TARGET})" else "") + if (reached) " 🎉" else "",
                            color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("geo-recall-score"),
                        )
                        for ((i, c) in ui.checks.flatMap { it.claims }.withIndex()) {
                            val state = when (c.verdict) { "accurate" -> ResultState.RIGHT; "inaccurate" -> ResultState.WRONG; else -> ResultState.PENDING }
                            val fact = c.fact_id?.let { id -> facts.firstOrNull { it.id == id } }
                            Column(
                                Modifier.fillMaxWidth().resultSurface(state).padding(horizontal = 12.dp, vertical = 8.dp).testTag("geo-claim-$i")
                                    .semantics(mergeDescendants = true) {},
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    when (c.verdict) { "accurate" -> "✓ Accurate"; "inaccurate" -> "✗ Not quite"; else -> "? Unsure" },
                                    color = if (c.verdict == "unsure") Lab.colors.muted else ResultColors.ink(state), fontSize = 13.sp, fontWeight = FontWeight.Bold,
                                )
                                Text(c.claim, color = Lab.colors.ink, fontSize = 16.sp)
                                if (c.quote.isNotBlank() && c.quote != c.claim) Text("“${c.quote}”", color = Lab.colors.muted, fontSize = 14.sp)
                                c.correction?.let { Text(it, color = ResultColors.ink(ResultState.WRONG), fontSize = 15.sp) }
                                fact?.let { Text("Ticks off: ${it.zh}", color = Lab.colors.muted, fontSize = 14.sp) }
                            }
                        }
                        ui.recallError?.let { Text(it, color = ResultColors.ink(ResultState.WRONG), fontSize = 15.sp, modifier = Modifier.testTag("geo-recall-error")) }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            for ((code, label) in listOf("zh" to "中文", "en" to "English")) {
                                if (ui.recallLang == code) PrimaryPill(label, Modifier.height(42.dp).testTag("geo-recall-$code"), onClick = { actions.onRecallLang(code) })
                                else SecondaryPill(label, Modifier.height(42.dp).testTag("geo-recall-$code"), onClick = { actions.onRecallLang(code) })
                            }
                        }
                        androidx.compose.runtime.key(ui.recallLang) {
                            VoiceTextField(
                                value = ui.recallDraft,
                                onValueChange = actions.onRecallDraft,
                                onSubmit = { actions.onRecallSubmit(it.text) },
                                surface = "geography_recall",
                                submitLabel = if (ui.recallBusy) "Checking…" else "Check",
                                placeholder = if (ui.recallLang == "zh") "四川的省会是成都…" else "The capital is Chengdu…",
                                multiline = true,
                                lang = ui.recallLang,
                                enabled = !ui.recallBusy,
                            )
                        }
                        if (ui.checks.isNotEmpty()) {
                            PrimaryPill(if (reached) "Done 🎉" else "Done", Modifier.fillMaxWidth().height(50.dp).testTag("geo-recall-done"), onClick = actions.onDone)
                        }
                    }
                }
            }
        }
        if (ui.factsMode == "recall" && reached) ConfettiRain(key = "geo-recall-$region-${ui.checks.size}", colors = Palette.Confetti)
    }
}
