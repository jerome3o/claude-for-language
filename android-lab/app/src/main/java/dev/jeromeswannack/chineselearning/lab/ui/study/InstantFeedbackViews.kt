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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.SentenceFix
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackBody
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackCache
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.data.api.sentenceAutoFix
import dev.jeromeswannack.chineselearning.lab.data.lessons.SentenceFixCache
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseLabels
import dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseSentenceRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/** Test tags of the instant-feedback line (the web's data-testids). */
object InstantFeedbackTags {
    const val LINE = "instant-feedback"
    const val CHIP = "instant-chip"
    /** The pill row (a button when there is a better version to expand, or the chip's reason as the fallback). */
    const val PILL = "instant-pill"
    /** The tiny spinner on the first chip while the better version is made. */
    const val SPINNER = "instant-better-spinner"
    /** The better version, collapsed: its hanzi alone, one muted line. */
    const val BETTER_LINE = "instant-better-line"
    /** The small "Open in Coach ›" link. */
    const val COACH = "instant-coach"
    const val FIX = "instant-fix"
    const val FIX_HANZI = "instant-fix-hanzi"
    const val FIX_WHY = "instant-fix-why"
}

/**
 * What the line shows (a stateless snapshot: screenshots render it directly). [fixState] = the automatic better
 * version (core InstantFeedback.chipLead's status): null (not asked) | "loading" | "ready" (with [fix]) | "same" |
 * "failed". [expanded] = the ready version opened under the pill.
 */
data class InstantLineUi(
    val state: String,
    val read: InstantRead? = null,
    val fixState: String? = null,
    val fix: SentenceFix? = null,
    val online: Boolean = true,
    val expanded: Boolean = false,
)

/**
 * The read card's sentence line (docs/INSTANT_FEEDBACK.md; the web's InstantFeedbackLine): asks POST
 * /api/instant-feedback for Jev's read of [sentence] (the word [word] used in a sentence) and shows the small chips.
 * Flagged (or "Mostly clear") → the better version is made AUTOMATICALLY (`sentence-fix { fast: true }`, the small
 * model; Dec 2026 — no ✨ Say it better / Open in Coach buttons): a tiny spinner on the pill, then ✨ and the better hanzi
 * as one muted line; a tap expands it (pinyin, English, why, ▶ + 🎤 Say it, "Open in Coach ›"). Nothing to change /
 * failed / offline → the pill alone (a tap opens the chip's own reason). [preview] renders a fixed state (screenshots;
 * the pill still expands / collapses).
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
    /** The better version's task line (default: the read card's "Use 银行 (bank) in a sentence of your own."). */
    fixTask: String? = null,
    /** Unused since Nov 2026 (kept for callers): the chips are plain labels. */
    @Suppress("UNUSED_PARAMETER") tappableChips: Boolean = false,
    /** Screenshots: the fallback reason already open (pill id → text). */
    previewReason: Pair<String, String>? = null,
) {
    if (preview != null) {
        var shown by remember(preview) { mutableStateOf(preview) }
        return InstantLineContent(
            shown, sentence,
            onPillTap = { if (shown.fixState == "ready") shown = shown.copy(expanded = !shown.expanded) },
            onCoach = onCoach?.let { c -> { _: Boolean -> c(sentence) } },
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
    // The better version, AUTOMATICALLY: a flag (or "Mostly clear") → the small model, once per sentence (SentenceFixCache
    // shares a request on its way and remembers the answer; the server caches it for everyone).
    val read = ui.read
    val wants = read != null && InstantFeedback.view(read.result)?.better == true
    LaunchedEffect(body, wants, online) {
        if (!wants || read == null || !online || ui.fixState != null) return@LaunchedEffect
        ui = ui.copy(fixState = "loading")
        val words = listOf(word)
        val started = System.currentTimeMillis()
        val outcome = try {
            SentenceFixCache.auto(words, task, sentence, "spoken") {
                val dto = app.repo.api.sentenceAutoFix(words, task, sentence, "spoken", InstantFeedback.fixProblem(read.result))
                if (dto.fix == null && !dto.same) throw IllegalStateException("no fix")
                SentenceFixCache.AutoBetter(dto.fix, dto.cached)
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            ui = ui.copy(fixState = null)
            throw e
        } catch (_: Exception) {
            null
        }
        ui = when {
            outcome == null -> ui.copy(fixState = "failed")
            outcome.fix != null -> ui.copy(fixState = "ready", fix = outcome.fix)
            else -> ui.copy(fixState = "same")
        }
        val result = when { outcome == null -> if (!app.online.value) "offline" else "failed"; outcome.fix != null -> "ready"; else -> "same" }
        app.analytics.track("feedback.instant_better_auto", mapOf("surface" to surface, "outcome" to read.result.route, "result" to result, "cached" to (outcome?.cached ?: false), "ms" to System.currentTimeMillis() - started, "where" to where))
    }
    InstantLineContent(
        ui.copy(online = online),
        sentence,
        onPillTap = {
            if (read == null) return@InstantLineContent
            if (ui.fixState == "ready") {
                ui = ui.copy(expanded = !ui.expanded)
                if (ui.expanded) app.analytics.track("feedback.instant_better_open", mapOf("surface" to surface, "outcome" to read.result.route, "where" to where))
                return@InstantLineContent
            }
            // Nothing to show (nothing to change / failed): the top chip's own 1–2 line reason, a second tap closes it.
            val id = InstantFeedback.view(read.result)?.chips?.firstOrNull()?.id ?: return@InstantLineContent
            if (reason?.first == id) { reason = null; return@InstantLineContent }
            app.analytics.track("feedback.pill_tap", mapOf("surface" to surface, "pill" to id, "state" to "flagged", "where" to where))
            reason = Triple(id, "loading", "")
            scope.launch {
                val started = System.currentTimeMillis()
                reason = try {
                    val (text, cached) = dev.jeromeswannack.chineselearning.lab.data.api.PillReasons.get(app.repo.api, body, id, null, app.online.value)
                    app.analytics.track("feedback.pill_reason", mapOf("surface" to surface, "pill" to id, "result" to "shown", "cached" to cached, "ms" to System.currentTimeMillis() - started, "where" to where))
                    Triple(id, "done", text)
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    val offline = e is dev.jeromeswannack.chineselearning.lab.data.api.PillReasonUnavailable && e.offline
                    app.analytics.track("feedback.pill_reason", mapOf("surface" to surface, "pill" to id, "result" to if (offline) "offline" else "failed", "cached" to false, "ms" to System.currentTimeMillis() - started, "where" to where))
                    Triple(id, if (offline) "offline" else "failed", "")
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
    /** The pill (or the grey line) tapped: expand / collapse a ready better version, else open the chip's reason. */
    onPillTap: () -> Unit,
    onCoach: ((quiet: Boolean) -> Unit)?,
    onPractised: ((String) -> Unit)? = null,
    claudeChecking: Boolean = false,
    allowFinal: Boolean = true,
    /** The better version's ▶ + 🎤 Say it runs the real voice pipeline (false = its idle look, for screenshots). */
    practiseLive: Boolean = false,
    /** The better version can be made here (false: chips only — a lesson answer Claude is checking). */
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
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // A dashed-looking divider: the box's own content above, the instant read below.
        Box(Modifier.fillMaxWidth().padding(horizontal = 4.dp).heightIn(min = 1.dp).background(Lab.colors.cardBorder))
        if (ui.state == "loading" || ui.read == null) {
            Text("…", color = Lab.colors.muted, fontSize = 18.sp, modifier = Modifier.semantics { contentDescription = "Reading your sentence" })
            return@Column
        }
        val view = InstantFeedback.view(ui.read.result, claudeChecking = claudeChecking, allowFinal = allowFinal) ?: return@Column
        val status = if (canImprove && view.better) (ui.fixState ?: "none") else "none"
        val fix = ui.fix?.takeIf { status == "ready" }
        // No better version to show: a tap opens the top chip's own reason (online only).
        val reasonTap = fix == null && status != "loading" && !claudeChecking && ui.online && canImprove && onChipTap == null
        val tappable = fix != null || reasonTap
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.Center,
            modifier = Modifier
                .then(if (tappable) Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(50)).clickable(onClick = onPillTap).semantics { role = Role.Button } else Modifier)
                .semantics { contentDescription = view.label }
                .testTag(InstantFeedbackTags.PILL),
        ) {
            view.chips.forEachIndexed { i, c ->
                InstantChip(c, lead = InstantFeedback.chipLead(c.tone, status, i == 0), onClick = if (claudeChecking) null else onChipTap?.let { tap -> { tap(c.id) } })
            }
        }
        if (fix != null && !ui.expanded) {
            // The better version, collapsed: its hanzi alone, one muted line (… when long).
            Text(
                fix.hanzi, fontSize = 15.sp, color = Lab.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 36.dp)
                    .clickable(onClick = onPillTap)
                    .semantics { role = Role.Button; contentDescription = "A better way to say it: ${fix.hanzi}" }
                    .padding(horizontal = 8.dp, vertical = 6.dp)
                    .testTag(InstantFeedbackTags.BETTER_LINE),
            )
        }
        if (fix != null && ui.expanded) {
            BetterCard(fix, onPillTap, onPractised, preview = !practiseLive, onCoach = if (view.coach == "link") onCoach else null)
        }
        // The chip's own reason (no better version to show), with the small Coach link under it.
        reason?.takeIf { fix == null }?.let { (_, state, text) ->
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
            if (view.coach == "link" && onCoach != null) CoachLink(onCoach)
        }
    }
}

/** The small "Open in Coach ›" text link (never a big button). */
@Composable
private fun CoachLink(onCoach: (quiet: Boolean) -> Unit) {
    Text(
        InstantFeedback.COACH_LABEL, fontSize = 13.sp, color = Lab.colors.muted, textDecoration = TextDecoration.Underline,
        modifier = Modifier
            .heightIn(min = 44.dp)
            .clip(RoundedCornerShape(8.dp))
            .clickable { onCoach(false) }
            .semantics { role = Role.Button }
            .padding(horizontal = 8.dp, vertical = 12.dp)
            .testTag(InstantFeedbackTags.COACH),
    )
}

@Composable
private fun InstantChip(c: InstantFeedback.Chip, lead: String, open: Boolean = false, onClick: (() -> Unit)? = null) {
    val (bg, ink) = when (c.tone) {
        "good" -> ResultColors.chip(ResultState.RIGHT) to ResultColors.ink(ResultState.RIGHT)
        "flag" -> ResultColors.chip(ResultState.CLOSE) to ResultColors.ink(ResultState.CLOSE)
        else -> Lab.colors.faint to Lab.colors.ink
    }
    Row(
        Modifier
            .then(if (onClick != null) Modifier.heightIn(min = 36.dp) else Modifier)
            .clip(RoundedCornerShape(50))
            .background(bg)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick).semantics { role = Role.Button } else Modifier)
            .padding(horizontal = if (onClick != null) 12.dp else 10.dp, vertical = if (onClick != null) 8.dp else 4.dp)
            .testTag("${InstantFeedbackTags.CHIP}-${c.id}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (lead == "spinner") {
            CircularProgressIndicator(Modifier.size(10.dp).testTag(InstantFeedbackTags.SPINNER).semantics { contentDescription = "Finding a better way to say it" }, strokeWidth = 1.5.dp, color = ink, trackColor = ink.copy(alpha = 0.25f))
            Spacer(Modifier.width(5.dp))
        } else if (lead.isNotEmpty()) {
            Text("$lead ", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = ink)
        }
        Text(c.label + if (onClick == null) "" else if (open) "  ▾" else "  ▸", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = ink)
    }
}

/** The better version, expanded (tap its head to collapse): compact — no big buttons. */
@Composable
private fun BetterCard(fix: SentenceFix, onCollapse: () -> Unit, onPractised: ((String) -> Unit)?, preview: Boolean, onCoach: ((quiet: Boolean) -> Unit)?) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(Lab.colors.faint.copy(alpha = 0.6f))
            .padding(horizontal = 8.dp, vertical = 6.dp)
            .testTag(InstantFeedbackTags.FIX),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable(onClick = onCollapse).semantics { role = Role.Button },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(InstantFeedback.BETTER_LABEL, fontSize = 12.sp, color = Lab.colors.muted)
            Text(fix.hanzi, fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = Modifier.testTag(InstantFeedbackTags.FIX_HANZI))
            fix.pinyin?.let { Text(it, fontSize = 13.sp, color = Lab.colors.muted, textAlign = TextAlign.Center) }
            fix.english?.let { Text(it, fontSize = 13.sp, color = Lab.colors.ink, textAlign = TextAlign.Center) }
        }
        fix.why?.let { Text(it, fontSize = 13.sp, fontStyle = FontStyle.Italic, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 2.dp).testTag(InstantFeedbackTags.FIX_WHY)) }
        Spacer(Modifier.size(4.dp))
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
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(44.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape), contentAlignment = Alignment.Center) { Text("▶", color = Lab.colors.ink) }
                SecondaryPill("🎤  Say it", onClick = {})
            }
        }
        onCoach?.let { CoachLink(it) }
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
