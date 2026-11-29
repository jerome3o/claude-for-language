package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackBody
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackCache
import dev.jeromeswannack.chineselearning.lab.data.api.InstantRead

/** Port of instantSurfaceForExercise() (the web's InstantWhileChecking.tsx). */
fun instantSurfaceForExercise(exerciseType: String): String? = when (exerciseType) {
    "translate", "listen_translate" -> "translate"
    "oral_expression", "speak" -> "oral"
    "sentence_making" -> "sentence_making"
    else -> null
}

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

/**
 * Jev's instant read WHILE Claude's own check of the same answer runs (docs/INSTANT_FEEDBACK.md "Rollout"; the web's
 * InstantWhileChecking): the reliable flags at once, or "Clear · checking…" — chips only, never a verdict, never a
 * button; Claude's card replaces it. [preview] = a fixed read (screenshots).
 */
@Composable
fun InstantWhileChecking(body: InstantFeedbackBody?, checking: Boolean, where: String = "lesson", preview: InstantRead? = null) {
    if (!checking || body == null) return
    if (preview != null) {
        Box(Modifier.testTag("instant-while-checking")) {
            InstantLineContent(InstantLineUi("done", preview), body.answer, onSayBetter = {}, onCoach = null, claudeChecking = true, canImprove = false)
        }
        return
    }
    val app = LocalContext.current.applicationContext as? LabApp ?: return
    val online by app.online.collectAsState()
    var read by remember(body) { mutableStateOf(InstantFeedbackCache.cached(body)) }
    LaunchedEffect(body, online) {
        if (read != null || !online) return@LaunchedEffect
        read = try {
            InstantFeedbackCache.get(app.repo.api, body)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
        read?.let { r ->
            app.analytics.track("feedback.instant_shown", mapOf("surface" to body.surface, "outcome" to r.result.route, "flags" to r.result.flags.size, "cached" to r.cached, "ms" to r.ms, "where" to where))
        }
    }
    val r = read ?: return
    Box(Modifier.testTag("instant-while-checking")) {
        InstantLineContent(InstantLineUi("done", r), body.answer, onSayBetter = {}, onCoach = null, claudeChecking = true, canImprove = false)
    }
}
