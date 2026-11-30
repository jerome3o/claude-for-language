package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.SentenceFix
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackBody
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackCache
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.data.api.sentenceFix
import dev.jeromeswannack.chineselearning.lab.data.lessons.SentenceFixCache
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseLabels
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseSentenceRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/** Test tags of the instant-feedback line (the web's data-testids). */
object InstantFeedbackTags {
    const val LINE = "instant-feedback"
    const val CHIP = "instant-chip"
    const val SAY_BETTER = "instant-say-better"
    const val COACH = "instant-coach"
    const val FIX = "instant-fix"
    const val FIX_HANZI = "instant-fix-hanzi"
    const val FIX_WHY = "instant-fix-why"
}

/** What the line shows (a stateless snapshot: screenshots render it directly). fix = null | "loading" | "failed" | the fix. */
data class InstantLineUi(
    val state: String,
    val read: InstantRead? = null,
    val fixState: String? = null,
    val fix: SentenceFix? = null,
    val online: Boolean = true,
)

/**
 * The read card's sentence line (docs/INSTANT_FEEDBACK.md; the web's InstantFeedbackLine on the read card): asks
 * POST /api/instant-feedback for Jev's read of [sentence] (the word [word] used in a sentence), shows the chips, and
 * when flagged ✨ Say it better (the sentence-making fix path) + Open in Coach; the rewrite gets ▶ + 🎤 Say it.
 * Offline / no read → nothing. [preview] renders a fixed state (screenshots).
 */
@Composable
fun InstantSentenceLine(
    sentence: String,
    word: String,
    english: String?,
    where: String,
    onCoach: ((String) -> Unit)?,
    preview: InstantLineUi? = null,
    /**
     * The request to make instead of the read card's (`read_sentence`, the word + its meaning) — the English → 汉字
     * card's "Or say a sentence" (core ProductionSentence.request): a picked example is the `translate` surface.
     */
    request: InstantFeedbackBody? = null,
    /** ✨ Say it better's task line (default: the read card's "Use 银行 (bank) in a sentence of your own."). */
    fixTask: String? = null,
    /**
     * Unused since Nov 2026 (kept for callers): the chips are plain labels — ONE ✨ Say it better card carries the better
     * version and its one why line; the chip's own reason (`POST /api/instant-feedback/explain`) is only the fallback why
     * when the rewrite failed.
     */
    @Suppress("UNUSED_PARAMETER") tappableChips: Boolean = false,
    /** Screenshots: the fallback why already in (pill id → text). */
    previewReason: Pair<String, String>? = null,
) {
    if (preview != null) {
        return InstantLineContent(
            preview, sentence, onSayBetter = {}, onCoach = onCoach?.let { c -> { _: Boolean -> c(sentence) } },
            reason = previewReason?.let { Triple(it.first, "done", it.second) },
        )
    }
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp ?: return
    val online by app.online.collectAsState()
    val scope = rememberCoroutineScope()
    val task = remember(word, english, fixTask) { fixTask ?: InstantFeedback.readSentenceTask(word, english) }
    val body = remember(sentence, word, task, request) { request ?: InstantFeedbackBody(surface = "read_sentence", answer = sentence, input = "spoken", words = listOf(word), task = task) }
    val surface = body.surface
    // (pill id, state: loading | done | offline | failed, text)
    var reason by remember(body) { mutableStateOf<Triple<String, String, String>?>(null) }
    var ui by remember(body) { mutableStateOf(InstantFeedbackCache.cached(body)?.let { InstantLineUi("done", it) } ?: InstantLineUi("loading")) }
    LaunchedEffect(body, online) {
        if (ui.state == "done") return@LaunchedEffect
        if (!online) { ui = InstantLineUi("none"); return@LaunchedEffect }
        val read = try {
            InstantFeedbackCache.get(app.repo.api, body)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Throwable) {
            null // not signed in / no repository yet: nothing extra, as offline
        }
        ui = if (read != null) InstantLineUi("done", read) else InstantLineUi("none")
        if (read != null) {
            app.analytics.track("feedback.instant_shown", mapOf("surface" to surface, "outcome" to read.result.route, "flags" to read.result.flags.size, "quiet" to InstantFeedback.isQuiet(read.result), "cached" to read.cached, "ms" to read.ms, "where" to where))
        }
    }
    val read = ui.read
    InstantLineContent(
        ui.copy(online = online),
        sentence,
        onSayBetter = {
            if (read == null || ui.fixState == "loading") return@InstantLineContent
            ui = ui.copy(fixState = "loading")
            scope.launch {
                val words = listOf(word)
                val fix = try {
                    SentenceFixCache.get(words, task, sentence, "spoken") { app.repo.api.sentenceFix(words, task, sentence, "spoken", InstantFeedback.fixProblem(read.result)) }
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (_: Exception) {
                    null
                }
                ui = if (fix != null) ui.copy(fixState = "done", fix = fix) else ui.copy(fixState = "failed")
                app.analytics.track("feedback.instant_improve", mapOf("surface" to surface, "outcome" to read.result.route, "result" to if (fix != null) "ok" else if (!online) "offline" else "failed", "where" to where))
                // The rewrite failed: the top chip's own 1–2 line reason is the card's why (the only call to explain).
                val id = InstantFeedback.view(read.result)?.chips?.firstOrNull()?.id
                if (fix == null && id != null && online) {
                    reason = Triple(id, "loading", "")
                    val started = System.currentTimeMillis()
                    reason = try {
                        val (text, cached) = dev.jeromeswannack.chineselearning.lab.data.api.PillReasons.get(app.repo.api, body, id, null, app.online.value)
                        app.analytics.track("feedback.pill_reason", mapOf("surface" to surface, "pill" to id, "result" to "shown", "cached" to cached, "ms" to System.currentTimeMillis() - started, "where" to where))
                        Triple(id, "done", text)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        app.analytics.track("feedback.pill_reason", mapOf("surface" to surface, "pill" to id, "result" to "failed", "cached" to false, "ms" to System.currentTimeMillis() - started, "where" to where))
                        null
                    }
                }
            }
        },
        onCoach = onCoach?.let { open ->
            { quiet: Boolean ->
                read?.let { app.analytics.track("feedback.instant_coach", mapOf("surface" to surface, "outcome" to it.result.route, "quiet" to quiet, "where" to where)) }
                open(sentence)
            }
        },
        onPractised = { outcome ->
            val result = when (outcome) { "match", "sound" -> "right"; "contains", "close" -> "close"; else -> "wrong" }
            app.analytics.track("feedback.instant_practise", mapOf("surface" to surface, "result" to result, "where" to where))
        },
        practiseLive = true,
        reason = reason,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InstantLineContent(
    ui: InstantLineUi,
    sentence: String,
    onSayBetter: () -> Unit,
    onCoach: ((quiet: Boolean) -> Unit)?,
    onPractised: ((String) -> Unit)? = null,
    claudeChecking: Boolean = false,
    allowFinal: Boolean = true,
    /** The rewrite's ▶ + 🎤 Say it runs the real voice pipeline (false = its idle look, for screenshots). */
    practiseLive: Boolean = false,
    /** ✨ Say it better can run here (false: chips only — a lesson answer Claude is checking). */
    canImprove: Boolean = true,
    /** Chips are buttons: a tap opens / closes that chip's reason ([reason]). null = plain chips. */
    onChipTap: ((String) -> Unit)? = null,
    /** The open reason: (chip id, loading | done | offline | failed, text). */
    reason: Triple<String, String, String>? = null,
) {
    if (ui.state == "none") return
    // Nothing wrong found: nothing shown — the green "You said" box stands alone (docs/INSTANT_FEEDBACK.md "Quiet when clear").
    if (ui.read != null && InstantFeedback.isQuiet(ui.read.result)) return
    Column(
        Modifier
            .fillMaxWidth()
            .padding(top = 8.dp)
            .testTag("${InstantFeedbackTags.LINE}-${ui.read?.result?.route ?: ui.state}"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // A dashed-looking divider: the box's own content above, the instant read below.
        Box(Modifier.fillMaxWidth().padding(horizontal = 4.dp).heightIn(min = 1.dp).background(Lab.colors.cardBorder))
        if (ui.state == "loading" || ui.read == null) {
            Text("…", color = Lab.colors.muted, fontSize = 18.sp, modifier = Modifier.semantics { contentDescription = "Reading your sentence" })
            return@Column
        }
        val view = InstantFeedback.view(ui.read.result, claudeChecking = claudeChecking, allowFinal = allowFinal) ?: return@Column
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.semantics { contentDescription = view.label }) {
            // Plain labels (Nov 2026): the ONE ✨ Say it better card is where the better version and its why live.
            for (c in view.chips) InstantChip(c, onClick = if (claudeChecking) null else onChipTap?.let { tap -> { tap(c.id) } })
        }
        val showImprove = canImprove && view.improve && ui.online && ui.fixState == null
        val showCoach = view.coach == "button" && onCoach != null
        if (showImprove || showCoach) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                if (showImprove) PrimaryPill(InstantFeedback.SAY_BETTER_LABEL, Modifier.testTag(InstantFeedbackTags.SAY_BETTER), onClick = onSayBetter)
                if (showCoach) SecondaryPill(InstantFeedback.COACH_LABEL, Modifier.testTag(InstantFeedbackTags.COACH), onClick = { onCoach?.invoke(false) })
            }
        }
        when (ui.fixState) {
            "loading" -> Text("Claude is rewriting it…", fontSize = 14.sp, color = Lab.colors.muted, modifier = Modifier.testTag("${InstantFeedbackTags.FIX}-loading"))
            "failed" -> Text("Couldn’t rewrite it right now.", fontSize = 14.sp, color = Lab.colors.muted, modifier = Modifier.testTag("${InstantFeedbackTags.FIX}-failed"))
        }
        // The why when the rewrite failed (or a screenshot's): the top chip's own reason — never beside a rewrite's why.
        if (ui.fixState != "done") {
            reason?.let { (_, state, text) ->
                val line = when (state) {
                    "loading" -> dev.jeromeswannack.chineselearning.lab.core.InstantPills.REASON_LOADING
                    "offline" -> dev.jeromeswannack.chineselearning.lab.core.InstantPills.REASON_OFFLINE
                    "failed" -> dev.jeromeswannack.chineselearning.lab.core.InstantPills.REASON_FAILED
                    else -> text
                }
                Text(
                    line, fontSize = 14.sp, color = if (state == "done") Lab.colors.ink else Lab.colors.muted,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Lab.colors.faint).padding(horizontal = 10.dp, vertical = 8.dp).testTag(InstantPillTags.REASON),
                )
            }
        }
        when (ui.fixState) {
            "done" -> ui.fix?.let { FixCard(it, onPractised, preview = !practiseLive) }
        }
    }
}

@Composable
private fun InstantChip(c: InstantFeedback.Chip, open: Boolean = false, onClick: (() -> Unit)? = null) {
    val (bg, ink) = when (c.tone) {
        "good" -> ResultColors.chip(ResultState.RIGHT) to ResultColors.ink(ResultState.RIGHT)
        "flag" -> ResultColors.chip(ResultState.CLOSE) to ResultColors.ink(ResultState.CLOSE)
        else -> Lab.colors.faint to Lab.colors.ink
    }
    val glyph = when (c.tone) { "good" -> "✓ "; "flag" -> "≈ "; else -> "" }
    Box(
        Modifier
            .then(if (onClick != null) Modifier.heightIn(min = 36.dp) else Modifier)
            .clip(RoundedCornerShape(50))
            .background(bg)
            .then(if (onClick != null) Modifier.bouncyClickable(onClick = onClick).semantics { role = Role.Button } else Modifier)
            .padding(horizontal = if (onClick != null) 12.dp else 10.dp, vertical = if (onClick != null) 8.dp else 4.dp)
            .testTag("${InstantFeedbackTags.CHIP}-${c.id}"),
        contentAlignment = Alignment.Center,
    ) {
        Text(glyph + c.label + if (onClick == null) "" else if (open) "  ▾" else "  ▸", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = ink)
    }
}

@Composable
private fun FixCard(fix: SentenceFix, onPractised: ((String) -> Unit)?, preview: Boolean) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(ResultColors.chip(ResultState.RIGHT).copy(alpha = 0.14f))
            .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp))
            .padding(10.dp)
            .testTag(InstantFeedbackTags.FIX),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text("A better way to say it", fontSize = 12.sp, color = Lab.colors.muted)
        Text(fix.hanzi, fontSize = 22.sp, lineHeight = 29.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = Modifier.testTag(InstantFeedbackTags.FIX_HANZI))
        fix.pinyin?.let { Text(it, fontSize = 14.sp, color = Lab.colors.muted, textAlign = TextAlign.Center) }
        fix.english?.let { Text(it, fontSize = 14.sp, color = Lab.colors.ink, textAlign = TextAlign.Center) }
        fix.why?.let { Text(it, fontSize = 13.sp, fontStyle = FontStyle.Italic, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp).testTag(InstantFeedbackTags.FIX_WHY)) }
        Spacer(Modifier.size(6.dp))
        if (!preview) {
            PractiseSentenceRow(
                fix.hanzi,
                tag = "instant-fix-practise",
                labels = PractiseLabels(label = "Say it"),
                surface = "instant_fix_practise",
                onOutcome = { onPractised?.invoke(it) },
            )
        } else {
            // Screenshots: the row's idle look without the voice pipeline.
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(44.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape), contentAlignment = Alignment.Center) { Text("▶", color = Lab.colors.ink) }
                SecondaryPill("🎤  Say it", onClick = {})
            }
        }
    }
}

/** An instant read's state for a caller that needs the result itself (the box's sentence tone): idle | loading | done | none. */
data class InstantReadState(val state: String, val read: InstantRead? = null)

/**
 * The instant read of [body] (null = don't ask) — the same cache as [InstantSentenceLine], which asks for the same body
 * under the box (one request: [InstantFeedbackCache] shares a read on its way). Offline / no read → "none".
 */
@Composable
fun rememberInstantRead(body: InstantFeedbackBody?): InstantReadState {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp ?: return InstantReadState("none")
    val online by app.online.collectAsState()
    var st by remember(body) { mutableStateOf(body?.let { b -> InstantFeedbackCache.cached(b)?.let { InstantReadState("done", it) } } ?: InstantReadState(if (body == null) "idle" else "loading")) }
    LaunchedEffect(body, online) {
        if (body == null || st.state == "done") return@LaunchedEffect
        if (!online) { st = InstantReadState("none"); return@LaunchedEffect }
        st = InstantReadState("loading")
        val read = try {
            InstantFeedbackCache.get(app.repo.api, body)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
        st = if (read != null) InstantReadState("done", read) else InstantReadState("none")
    }
    return st
}
