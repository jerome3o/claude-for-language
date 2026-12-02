package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.InstantPills
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.SentenceInstant
import dev.jeromeswannack.chineselearning.lab.data.api.ClaudePills
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackBody
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackCache
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead
import dev.jeromeswannack.chineselearning.lab.data.api.PillReasonUnavailable
import dev.jeromeswannack.chineselearning.lab.data.api.PillReasons
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/** Port of instantSurfaceForExercise() (shared/instant-feedback/pills.ts; core InstantPills). */
fun instantSurfaceForExercise(exerciseType: String): String? = InstantPills.surfaceForExercise(exerciseType)

/** The instant request for a lesson answer Claude is checking (null = no instant surface; the web's `instantRequestOf`). */
fun instantBodyOf(input: AnswerCheckInput): InstantFeedbackBody? {
    val surface = instantSurfaceForExercise(input.exerciseType)?.takeIf { it != "sentence_making" } ?: return null
    return InstantFeedbackBody(
        surface = surface, answer = input.answer, input = input.input, prompt_en = input.promptEn,
        model_answer = input.modelAnswer.takeIf { it.isNotBlank() }, model_pinyin = input.modelPinyin, exercise_type = input.exerciseType,
        focus = input.focus, hints = input.hints?.takeIf { it.isNotEmpty() },
    )
}

/** A made sentence Claude is checking (sentence_making's first check or a Try again). */
fun instantSentenceBody(sentence: String, input: String?, words: List<String>, task: String?): InstantFeedbackBody? =
    if (sentence.isBlank()) null
    else InstantFeedbackBody(surface = "sentence_making", answer = sentence.trim(), input = input, words = words, task = task?.takeIf { it.isNotBlank() })

object InstantPillTags {
    const val ROW = "instant-pills"
    const val PILL = "instant-pill"
    const val NOTE = "instant-pill-note"
    const val REASON = "instant-pill-reason"
}

/**
 * Jev's instant pills on a checked answer (docs/INSTANT_FEEDBACK.md "Rollout" + "Pills Claude sees"; the web's
 * InstantWhileChecking):
 * - WHILE Claude checks ([checking]): the reliable flags at once, or "Mostly clear · checking…" — chips only, never a
 *   verdict; a read with nothing wrong shows nothing (docs/INSTANT_FEEDBACK.md "Quiet when clear");
 * - AFTER Claude's check lands ([done]): the same pills KEPT as a compact row, each with Claude's word ([claude]) —
 *   struck "Claude: actually fine" / "Checked again: fine", or a ✓-ish pill turned into a flag — and tappable: a tap
 *   opens a 1–2 line reason specific to HIS answer (`POST /api/instant-feedback/explain`), inline under the row.
 * [preview] = a fixed read (screenshots); [previewReason] = a reason already open (screenshots).
 */
@Composable
fun InstantWhileChecking(
    body: InstantFeedbackBody?,
    checking: Boolean,
    where: String = "lesson",
    preview: InstantRead? = null,
    done: Boolean = false,
    claude: ClaudePills? = null,
    previewReason: Pair<String, String>? = null,
) {
    if (body == null || (!checking && !done)) return
    if (preview != null) {
        if (checking) {
            if (!InstantFeedback.isQuiet(preview.result)) Box(Modifier.testTag("instant-while-checking")) {
                InstantLineContent(InstantLineUi("done", preview), body.answer, onSayBetter = {}, onCoach = null, claudeChecking = true, canImprove = false)
            } else softLineOf(body, preview.result)?.let { SoftLine(it) }
        } else {
            InstantPillRow(body, claude?.instant ?: preview.result, claude, where, previewReason)
        }
        return
    }
    val app = LocalContext.current.applicationContext as? LabApp ?: return
    val online by app.online.collectAsState()
    // After Claude's check: the read it was told about (none to fetch); else the one this device asks for.
    val wanted = checking || (done && claude?.instant == null)
    var read by remember(body) { mutableStateOf(InstantFeedbackCache.cached(body)) }
    LaunchedEffect(body, online, wanted) {
        if (!wanted || read != null || !online) return@LaunchedEffect
        read = try {
            InstantFeedbackCache.get(app.repo.api, body)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
        read?.let { r ->
            val soft = softLineOf(body, r.result) != null
            if (checking) app.analytics.track(
                "feedback.instant_shown",
                mapOf(
                    "surface" to body.surface, "outcome" to r.result.route, "flags" to r.result.flags.size, "quiet" to (InstantFeedback.isQuiet(r.result) && !soft),
                    "cached" to r.cached, "ms" to r.ms, "where" to where, "better" to SentenceInstant.betterBand(r.result.signals.p_better), "soft" to soft,
                ) + (r.result.signals.target?.let { mapOf("target" to it) } ?: emptyMap()),
            )
        }
    }
    if (checking) {
        val r = read ?: return
        // Nothing wrong found: nothing while Claude checks — its card is the word. sentence_making: the soft "might".
        if (InstantFeedback.isQuiet(r.result)) {
            softLineOf(body, r.result)?.let { SoftLine(it) }
            return
        }
        Box(Modifier.testTag("instant-while-checking")) {
            InstantLineContent(InstantLineUi("done", r), body.answer, onSayBetter = {}, onCoach = null, claudeChecking = true, canImprove = false)
        }
        return
    }
    val result = claude?.instant ?: read?.result ?: return
    InstantPillRow(body, result, claude, where, null)
}

/**
 * sentence_making only: an otherwise quiet read's honest "might" while Claude checks (core SentenceInstant.softLine —
 * docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first" → "The soft line"); never a verdict, never kept.
 */
private fun softLineOf(body: InstantFeedbackBody, result: InstantFeedback.Result): String? =
    if (body.surface == "sentence_making") SentenceInstant.softLine(result, body.words.orEmpty().size) else null

@Composable
private fun SoftLine(text: String) {
    Box(Modifier.testTag("instant-while-checking")) {
        Text(
            text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink,
            modifier = Modifier.padding(top = 4.dp).clip(RoundedCornerShape(50)).background(Lab.colors.faint).padding(horizontal = 12.dp, vertical = 8.dp).testTag("instant-chip-soft"),
        )
    }
}

/** The kept pill row (after Claude's check): tappable, each with Claude's word (core InstantPills.row). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InstantPillRow(body: InstantFeedbackBody, result: InstantFeedback.Result, claude: ClaudePills?, where: String, previewReason: Pair<String, String>?) {
    val pills = remember(result, claude) { InstantPills.row(result, checking = false, review = claude?.pills?.review, checkedAgain = claude?.pills?.checked_again.orEmpty()) }
    if (pills.isEmpty()) return
    val app = LocalContext.current.applicationContext as? LabApp
    val scope = rememberCoroutineScope()
    // (pill id, state: loading | done | offline | failed, text)
    var reason by remember(body) { mutableStateOf(previewReason?.let { Triple(it.first, "done", it.second) }) }
    fun tap(p: InstantPills.Pill) {
        if (!p.tappable) return
        if (reason?.first == p.id) { reason = null; return }
        app?.analytics?.track("feedback.pill_tap", mapOf("surface" to body.surface, "pill" to p.id, "state" to p.state, "where" to where))
        val review = claude?.pills?.review?.firstOrNull { it.id == p.id }
        reason = Triple(p.id, "loading", "")
        val started = System.currentTimeMillis()
        val a = app ?: return
        scope.launch {
            reason = try {
                val (text, cached) = PillReasons.get(a.repo.api, body, p.id, review, a.online.value)
                a.analytics.track("feedback.pill_reason", mapOf("surface" to body.surface, "pill" to p.id, "result" to "shown", "cached" to cached, "ms" to System.currentTimeMillis() - started, "where" to where))
                if (reason?.first == p.id) Triple(p.id, "done", text) else reason
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                val offline = e is PillReasonUnavailable && e.offline
                a.analytics.track("feedback.pill_reason", mapOf("surface" to body.surface, "pill" to p.id, "result" to if (offline) "offline" else "failed", "cached" to false, "ms" to System.currentTimeMillis() - started, "where" to where))
                if (reason?.first == p.id) Triple(p.id, if (offline) "offline" else "failed", "") else reason
            }
        }
    }
    Column(Modifier.fillMaxWidth().padding(top = 4.dp).testTag(InstantPillTags.ROW), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (p in pills) PillChip(p, open = reason?.first == p.id) { tap(p) }
        }
        for (p in pills) if (p.note.isNotEmpty()) {
            Text(
                p.note, fontSize = 13.sp, modifier = Modifier.testTag("${InstantPillTags.NOTE}-${p.id}"),
                color = if (p.state == "flagged") ResultColors.ink(ResultState.CLOSE) else Lab.colors.muted,
            )
        }
        reason?.let { (_, state, text) ->
            val line = when (state) {
                "loading" -> InstantPills.REASON_LOADING
                "offline" -> InstantPills.REASON_OFFLINE
                "failed" -> InstantPills.REASON_FAILED
                else -> text
            }
            Text(
                line, fontSize = 14.sp, color = if (state == "done") Lab.colors.ink else Lab.colors.muted,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Lab.colors.faint).padding(horizontal = 10.dp, vertical = 8.dp).testTag(InstantPillTags.REASON),
            )
        }
    }
}

@Composable
private fun PillChip(p: InstantPills.Pill, open: Boolean, onClick: () -> Unit) {
    val (bg, ink) = when (p.tone) {
        "good" -> ResultColors.chip(ResultState.RIGHT) to ResultColors.ink(ResultState.RIGHT)
        "flag" -> ResultColors.chip(ResultState.CLOSE) to ResultColors.ink(ResultState.CLOSE)
        else -> Lab.colors.faint to Lab.colors.ink
    }
    val glyph = when (p.tone) { "good" -> "✓ "; "flag" -> "≈ "; else -> "" }
    val struck = p.state == "cleared" || p.state == "checked_again"
    Box(
        Modifier
            .heightIn(min = 36.dp)
            .clip(RoundedCornerShape(50))
            .background(bg)
            .bouncyClickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .semantics { contentDescription = "${p.label}${if (p.note.isNotEmpty()) ", ${p.note}" else ""}" }
            .testTag("${InstantPillTags.PILL}-${p.id}"),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            glyph + p.label + if (open) "  ▾" else "  ▸", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = ink,
            textDecoration = if (struck) TextDecoration.LineThrough else null,
        )
    }
}
