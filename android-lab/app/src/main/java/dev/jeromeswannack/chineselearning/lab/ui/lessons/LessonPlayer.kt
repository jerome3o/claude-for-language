package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.platform.testTag
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.ExerciseAttempt
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.LessonRevision
import dev.jeromeswannack.chineselearning.lab.core.LessonRun
import dev.jeromeswannack.chineselearning.lab.core.Handwriting
import dev.jeromeswannack.chineselearning.lab.core.LessonAttemptData
import dev.jeromeswannack.chineselearning.lab.core.LessonAttempts
import dev.jeromeswannack.chineselearning.lab.core.LessonExercise
import dev.jeromeswannack.chineselearning.lab.core.Lessons
import dev.jeromeswannack.chineselearning.lab.core.QueueCounts
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRecording
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.data.lessons.SavedLessonRun
import dev.jeromeswannack.chineselearning.lab.data.lessons.SavedRecording
import dev.jeromeswannack.chineselearning.lab.ui.kit.RetryProgressBar
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.async
import kotlinx.coroutines.launch

/** One exercise in play order (`flattenSpec`). */
data class FlatExercise(val exercise: LessonExercise, val section: Int, val index: Int, val sectionTitle: String?, val sectionStart: Boolean)

/** `flattenSpec`; exercise types this build doesn't know are left out. */
fun flattenSpec(spec: CustomLessonSpec): List<FlatExercise> = spec.sections.flatMapIndexed { si, section ->
    section.exercises.mapIndexedNotNull { i, ex ->
        if (!Lessons.isPlayable(ex)) null else FlatExercise(ex, si, i, section.title, i == 0 && !section.title.isNullOrBlank())
    }
}

/** What a finished real run hands back (web StudyCustomLesson's `LessonRunResult`). */
data class LessonResult(
    val correct: Int,
    val total: Int,
    val attempt: LessonAttemptData,
    val recordings: List<LessonRecording>,
    /** What it missed first time (core LessonRevision): decides done forever vs a revision in a week. */
    val outcome: LessonRevision.Outcome = LessonRevision.Outcome(),
    /** "full" | "revision". */
    val mode: String = "full",
)

/** Where the player sits: a mini lesson run, a homework pass, or a preview (nothing recorded). */
sealed interface PlayerContext {
    data object Homework : PlayerContext
    data object Preview : PlayerContext
    /**
     * A mini lesson outside a homework pass — Home's homework / to-do rows, the Mini Lessons page
     * (▶ Start / ▶ Revision / ▶ Continue / ▶ Do it again), the podcast player's companion card.
     * Mini lessons are no longer part of the study session (Oct 2026). [source] = analytics.
     */
    data class Lesson(val source: String = "lessons_page") : PlayerContext
}

/**
 * A half-done run to continue ([saved], null = start fresh) and where to save the run after every
 * exercise (data/lessons/LessonProgressStore — never bounded by date). Never for previews.
 */
class LessonResumeHandle(
    val saved: SavedLessonRun?,
    val onProgress: (SavedLessonRun) -> Unit = {},
    val onStartOver: () -> Unit = {},
)

/**
 * A preview that may be KEPT (the Sentence Coach's "🎯 Mini lesson on this mistake"; web
 * StudyCustomLesson `previewSave`): played with nothing recorded, then "Save to my mini lessons" —
 * this run becomes its first completion (a lesson with mistakes comes back as a revision in a
 * week), "＋ Save" in the top bar saves it without one, "Not now" leaves.
 */
class PreviewSave(
    /** Already in his mini lessons (saved before, or with ＋ Save just now). */
    val saved: Boolean,
    val busy: Boolean = false,
    val error: String? = null,
    val onSaveNow: () -> Unit = {},
    val onSaveDone: (LessonResult) -> Unit = {},
)

/** Test tags of the keepable preview. */
const val PREVIEW_SAVE_NOW_TAG = "lesson-preview-save-now"
const val PREVIEW_SAVE_TAG = "lesson-preview-save"
const val PREVIEW_NOT_NOW_TAG = "lesson-preview-not-now"
/** Test tags of the run: the progress bar, the retry line, the end line, Done. */
const val LESSON_BAR_TAG = "lesson-run-bar"
const val LESSON_RETRY_TAG = "lesson-retry-line"
const val LESSON_END_TAG = "lesson-end-line"
const val LESSON_DONE_TAG = "lesson-done"
const val LESSON_END_WAITING_TAG = "lesson-end-waiting"
/** ↺ Undo the last answer (top bar). */
const val LESSON_UNDO_TAG = "lesson-undo"

/** `lesson.start` / `lesson.complete` source: where the player sits. */
private fun lessonSource(context: PlayerContext): String = when (context) {
    PlayerContext.Homework -> "homework"
    PlayerContext.Preview -> "preview"
    is PlayerContext.Lesson -> context.source
}

/**
 * A custom mini lesson (the web's StudyCustomLesson): the whole lesson, or its REVISION
 * ([revisionKeys]: what was missed last time + a few that were got; core LessonRevision). Walks the
 * run's steps (core LessonRun), builds the attempt (answer + time per exercise, recordings by media
 * key), then the RETRY ROUND: every scored exercise answered wrong on the main pass comes back until
 * it is right — the bar grows an orange "owed" part at its right end that the blue catches up (the
 * homework pass's retry bar). The end records the completion at once (its outcome decides: all
 * right first time → done forever; otherwise a revision in a week) — no rating to give. A real run
 * is saved after every exercise ([resume]) and continues next time; ✕ never records a completion.
 * ↺ in the top bar takes back the last graded answer exactly (core LessonRun.undo; repeatable to the run's
 * start, saved with the run) — a self-checked exercise comes back on its answer side, any other fresh.
 * [PlayerContext.Preview] records nothing.
 *
 * A verdict that lands LATE (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"; [LateChecks]): a "Make a
 * sentence" continued on Jev's instant ✓ hands its running Claude check here. When it lands the attempt row records it;
 * an overturn takes the point back and puts the exercise in the retry round (core LessonRun.applyLateVerdict), or — the
 * run already through — counts it missed first time: the end waits up to LATE_VERDICT_WAIT_MS for it before recording
 * the completion ("Claude is still checking a sentence…"); Done / ✕ / leaving record it at once with the instant ✓
 * standing. A run closed mid-way keeps the row `instant = pending` and asks again (cached) when it continues.
 */
@Composable
fun LessonPlayer(
    title: String,
    icon: String?,
    spec: CustomLessonSpec,
    env: ExerciseEnv,
    context: PlayerContext,
    onComplete: (LessonResult) -> Unit,
    onEnd: () -> Unit,
    onCelebrate: () -> Unit = {},
    /** The editor preview's jump: the main-pass step to start on. */
    startAt: Int = 0,
    /** False inside a host with its own top bar. */
    showTopBar: Boolean = true,
    /** The main-pass step now on screen (the editor preview's jump bar follows it); steps.size = done. */
    onIndex: (Int) -> Unit = {},
    /** Continue a half-done run and save this one after every exercise (null: previews, nothing kept). */
    resume: LessonResumeHandle? = null,
    /** A revision: its scored exercises (LessonRevision.revisionKeys); null = the whole lesson. */
    revisionKeys: List<String>? = null,
    /** With [PlayerContext.Preview]: offer to keep the lesson ([PreviewSave]). */
    previewSave: PreviewSave? = null,
    /**
     * "Skip handwriting exercises" (core Handwriting): write_handwriting is left out of the run, a
     * handwritten dictation is typed, and the attempt says "skipped (handwriting off)" for the tutor.
     */
    skipHandwriting: Boolean = false,
    /** A real run of one of his STORED lessons: 💬 Ask Claude about the exercise on screen (ExerciseClaude.kt). */
    lessonId: String? = null,
    /** The kicker over the title and the top bar's label (default "MINI LESSON" / "REVISION"; Today's revision: its own). */
    kicker: String? = null,
    topLabel: String? = null,
    /** The end screen's body / actions in place of the lesson's (Today's revision: each lesson's outcome). */
    doneContent: (@Composable () -> Unit)? = null,
    doneActions: (@Composable () -> Unit)? = null,
    /** 💬 Ask Claude about an exercise whose lesson isn't [lessonId] (Today's revision: the exercise's own lesson). */
    claudeTargetOf: ((String) -> ExerciseClaudeTarget?)? = null,
    /** The lesson an exercise belongs to, for Claude's answer checks (default: [title]). */
    focusOf: ((String) -> String)? = null,
    /** Show the section's title over every exercise, retries too (Today's revision: which lesson it's from). */
    sectionEveryStep: Boolean = false,
) {
    val preview = context is PlayerContext.Preview
    val claudeState = remember { ExerciseClaudeState() }
    // Back from something a line under Claude's reply opened (docs/CHAT.md "Tool lines you can tap"): saved with the
    // screen as "<exercise key>|<thread>", so the exercise's sheet is open again on that thread.
    var claudeReturn by androidx.compose.runtime.saveable.rememberSaveable(lessonId) { mutableStateOf<String?>(null) }
    // The take lock (core TakeLock, ui/kit/TakeLock.kt): while any 🎤 take records, the exercise's primary action is
    // "■ Stop recording" and can never advance; ✕ / back stop the take first.
    val takeLock = remember { dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLockState(if (preview) "lesson_preview" else "lesson") }
    val shape = remember(spec) { LessonRun.shape(spec) }
    var run by remember { mutableIntStateOf(0) }
    // A run saved earlier continues where it stopped (the exercise on screen starts again) — any day.
    val restored = remember(spec) { resume?.saved?.takeIf { !preview } }
    var continuing by remember { mutableStateOf(restored != null) }
    fun from(run: Int) = if (run == 0) restored else null
    val mode = remember(run) { from(run)?.mode ?: if (revisionKeys != null) "revision" else "full" }
    val keys = remember(run) { if (from(run) != null) from(run)!!.keys else revisionKeys }
    val exercises = remember(spec) {
        val map = HashMap<String, Pair<LessonExercise, String?>>()
        spec.sections.forEachIndexed { si, s ->
            s.exercises.forEachIndexed { i, ex -> map[LessonRun.exerciseKey(si, i)] = (if (skipHandwriting) Handwriting.typedInsteadOfHandwriting(ex) else ex) to s.title }
        }
        map
    }
    val steps = remember(spec, keys) { LessonRun.steps(spec, keys, skipHandwriting).filter { exercises[it.key]?.first?.let(Lessons::isPlayable) == true } }
    var state by remember(run) { mutableStateOf(from(run)?.state ?: LessonRun.State(pos = startAt.coerceIn(0, steps.size))) }
    var correct by remember(run) { mutableIntStateOf(from(run)?.correct ?: 0) }
    var total by remember(run) { mutableIntStateOf(from(run)?.total ?: 0) }
    val startedAt = remember(run) { from(run)?.startedAt ?: System.currentTimeMillis() }
    var exerciseStart by remember(run) { mutableLongStateOf(System.currentTimeMillis()) }
    val attempts = remember(run) { mutableStateListOf<ExerciseAttempt>().apply { from(run)?.let { addAll(it.attempts) } } }
    val recordings = remember(run) {
        mutableStateListOf<LessonRecording>().apply { from(run)?.let { p -> addAll(p.recordings.map { LessonRecording(it.mediaKey, java.io.File(it.path), it.mime) }) } }
    }
    var endLine by remember(run) { mutableStateOf<String?>(null) }
    var completed by remember(run) { mutableStateOf(false) }
    // ↺ Undo (core LessonRun.undo): the run before each answer, newest last — saved with the run.
    var undoStack by remember(run) { mutableStateOf(from(run)?.undo ?: emptyList()) }
    // An undone self-checked exercise comes back on its answer side with this answer; [undoSeq] restarts it.
    var undoSeq by remember(run) { mutableIntStateOf(0) }
    var restoredAnswer by remember(run) { mutableStateOf<Pair<String, dev.jeromeswannack.chineselearning.lab.core.ExerciseAnswer>?>(null) }
    val recordCompletionRef = remember { arrayOf<() -> Unit>({}) }
    // Late verdicts: checks handed off on an instant ✓ (run in this scope), the rows still waiting, the end's wait.
    val lateScope = androidx.compose.runtime.rememberCoroutineScope()
    val lateChecks = remember { LateChecks(lateScope) }
    val lateRows = remember(run) { java.util.Collections.newSetFromMap(java.util.IdentityHashMap<ExerciseAttempt, Boolean>()) }
    var awaitingLate by remember(run) { mutableStateOf(false) }
    val lateTimer = remember(run) { arrayOfNulls<kotlinx.coroutines.Job>(1) }
    val current = LessonRun.current(state, steps)
    val done = current == null
    // 💬 Ask Claude about the exercise on screen: a real run of one of his stored lessons only.
    val claudeTarget = if (!preview && !done && !lessonId.isNullOrBlank()) current?.step?.let { st -> if (claudeTargetOf != null) claudeTargetOf(st.key) else ExerciseClaudeTarget(lessonId, title, st.key, st.type) } else null
    val bar = LessonRun.retryBar(state, steps)
    androidx.compose.runtime.LaunchedEffect(claudeTarget?.exerciseKey, claudeReturn) {
        val r = claudeReturn ?: return@LaunchedEffect
        val t = claudeTarget ?: return@LaunchedEffect
        if (claudeState.open == null && r.substringBefore('|') == t.exerciseKey) claudeState.open = Triple(t, "toolbar", null)
    }

    LaunchedEffect(done) { if (done) onCelebrate() }
    // Usage analytics: a real run (previews record nothing — not even this).
    LaunchedEffect(run) {
        if (!preview) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.start", mapOf("source" to lessonSource(context), "exercises" to steps.size, "mode" to mode))
        if (!preview && run == 0 && restored != null) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.resume", mapOf("source" to lessonSource(context), "mode" to mode, "exercises" to steps.size, "at" to restored.state.pos))
    }
    LaunchedEffect(state.pos) { onIndex(state.pos) }
    // Every clip of the lesson fetched as it opens, the exercise on screen first (docs/AUDIO.md
    // "Lesson audio prefetch"); `lesson.audio` when it closes.
    val latestEnv by androidx.compose.runtime.rememberUpdatedState(env)
    val flatIndex = current?.let { c -> flattenSpec(spec).indexOfFirst { it.section == c.step.section && it.index == c.step.index } } ?: 0
    val audioIndex = remember(spec) { kotlinx.coroutines.flow.MutableStateFlow(flatIndex.coerceAtLeast(0)) }
    androidx.compose.runtime.SideEffect { audioIndex.value = flatIndex.coerceAtLeast(0) }
    DisposableEffect(spec) {
        latestEnv.lessonAudioOpened()
        onDispose { latestEnv.lessonAudioDone(lessonSource(context)) }
    }
    LaunchedEffect(spec) { latestEnv.prefetchLesson(spec, audioIndex) }
    // Leaving the lesson stops every clip it started (docs/AUDIO.md "Playback rules").
    DisposableEffect(Unit) { onDispose { dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.LEFT) } }

    /**
     * Moving on (next / the retry round's next / undo / start over): a clip still on its way is dropped
     * (env.exerciseChanged) AND every clip still playing stops — the answer a scramble plays, a conversation
     * mid-line, a sentence's ▶ (Jerome heard the last exercise's answer go on over the next one).
     */
    fun movedOn() {
        env.exerciseChanged()
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.MOVED_ON)
    }

    fun attemptData(): LessonAttemptData {
        // A run continued on another day: the time spent on its exercises, not the days between.
        val duration = if (restored != null && run == 0) attempts.sumOf { Math.max(0L, it.durationMs) } else System.currentTimeMillis() - startedAt
        // The handwriting left out shows to the tutor as "skipped (handwriting off)" — never scored.
        val skipped = if (skipHandwriting) Handwriting.skippedRows(spec, keys) else emptyList()
        return LessonAttemptData(Js.toIsoString(startedAt), duration, attempts.toList() + skipped)
    }

    /** The completion: recorded once, from the attempt rows as they stand (late verdicts applied). */
    fun recordCompletion() {
        lateTimer[0]?.let { lateTimer[0] = null; it.cancel() }
        awaitingLate = false
        if (preview || completed) return
        val attempt = attemptData()
        val outcome = LessonRevision.runOutcome(attempt) ?: LessonRevision.Outcome()
        endLine = LessonRevision.runEndLine(outcome, mode == "revision")
        completed = true
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "lesson.complete",
            mapOf(
                "source" to lessonSource(context), "mode" to mode, "duration_ms" to attempt.durationMs,
                "missed" to outcome.missed.size, "scored" to outcome.keys.size, "retries" to attempts.count { (it.retry ?: 0) > 0 },
            ),
        )
        onComplete(LessonResult(correct, total, attempt, recordings.toList(), outcome, mode))
    }

    /** Saved after every answer (and every ↺) — a real run only. */
    fun save(next: LessonRun.State) {
        if (preview) return
        resume?.onProgress(
            SavedLessonRun(
                lessonId = restored?.lessonId ?: "", shape = shape, mode = mode, keys = keys, state = next, correct = correct, total = total,
                startedAt = startedAt, savedAt = System.currentTimeMillis(), attempts = attempts.toList(),
                recordings = recordings.map { SavedRecording(it.mediaKey, it.file.absolutePath, it.mime) },
                undo = undoStack,
            ),
        )
    }

    /** Claude's verdict on an answer continued on the instant ✓ landed: record it; an overturn → the retry round. */
    fun finish() {
        val attempt = attemptData()
        val outcome = LessonRevision.runOutcome(attempt) ?: LessonRevision.Outcome()
        endLine = LessonRevision.runEndLine(outcome, mode == "revision")
        if (preview || completed) return
        // A sentence continued on the instant ✓ is still being checked: its verdict may make it missed first time.
        if (lateRows.isNotEmpty()) {
            awaitingLate = true
            if (lateTimer[0] == null) lateTimer[0] = lateScope.launch {
                kotlinx.coroutines.delay(LessonRun.LATE_VERDICT_WAIT_MS)
                lateTimer[0] = null
                recordCompletionRef[0]()
            }
            // Kept (finished) until the completion is recorded: a closed app records it when the lesson opens again.
            save(state)
            return
        }
        recordCompletion()
    }

    fun settleLate(row: ExerciseAttempt, key: String, phase: String, verdict: LateSentenceVerdict?, check: LateCheck) {
        if (!lateRows.remove(row)) return
        val i = attempts.indexOfFirst { it === row }
        // Undone, started over, or the completion already recorded: the verdict has nothing left to change.
        if (i < 0 || completed) return
        val right = verdict?.right
        val a = row.answer ?: dev.jeromeswannack.chineselearning.lab.core.ExerciseAnswer()
        attempts[i] = row.copy(
            correct = if (right == false) false else row.correct,
            points = if (right == false) 0 else row.points,
            answer = a.copy(feedback = verdict?.feedback ?: a.feedback, selfAssessed = if (verdict != null) false else a.selfAssessed, instant = dev.jeromeswannack.chineselearning.lab.core.SentenceInstant.verdict(right)),
        )
        var tally = LessonRun.Tally(state, correct, total)
        if (right == false) {
            val late = LessonRun.Late(key, phase, row.points, false)
            tally = LessonRun.applyLateVerdict(tally, steps, late)
            undoStack = LessonRun.lateVerdictFrames(undoStack, i, steps, late)
            state = tally.state
            correct = tally.correct
            total = tally.total
        }
        val through = LessonRun.finished(tally.state, steps)
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "lesson.sentence_instant_verdict",
            mapOf("claude" to dev.jeromeswannack.chineselearning.lab.core.SentenceInstant.verdict(right), "when" to dev.jeromeswannack.chineselearning.lab.core.SentenceInstant.whenLanded(true, through), "ms" to System.currentTimeMillis() - check.started, "input" to check.input),
        )
        if (through) {
            endLine = LessonRevision.runEndLine(LessonRevision.runOutcome(attemptData()) ?: LessonRevision.Outcome(), mode == "revision")
            if (lateRows.isEmpty() && lateTimer[0] != null) recordCompletion()
        } else {
            save(tally.state)
        }
    }

    fun watchLate(row: ExerciseAttempt, key: String, phase: String, check: LateCheck) {
        lateRows.add(row)
        lateScope.launch {
            val v = try { check.verdict.await() } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; null }
            settleLate(row, key, phase, v, check)
        }
    }

    /** A run continued with answers still `instant = pending`: ask again (the server's check is cached). */
    fun reaskPending() {
        for (row in attempts.toList()) {
            val text = row.answer?.text
            if (row.answer?.instant != "pending" || row.type != "sentence_making" || text.isNullOrBlank()) continue
            val key = LessonRun.exerciseKey(row.section, row.index)
            val ex = exercises[key]?.first as? dev.jeromeswannack.chineselearning.lab.core.SentenceMakingExercise ?: continue
            val words = ex.words.map { it.hanzi }
            val input = row.answer?.input ?: "typed"
            val verdict = lateScope.async {
                try {
                    val r = env.sentenceFeedback(words, ex.task, text, input)
                    LateSentenceVerdict(dev.jeromeswannack.chineselearning.lab.core.SentenceCheck.view(r.feedback, words).right, r.feedback)
                } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; null }
            }
            watchLate(row, key, if ((row.retry ?: 0) > 0) "retry" else "main", LateCheck(verdict, System.currentTimeMillis(), input))
        }
    }

    fun advance(isCorrect: Boolean?, answer: dev.jeromeswannack.chineselearning.lab.core.ExerciseAnswer?, recording: java.io.File?) {
        val late = lateChecks.take()
        // Never moved on while a take records (the footer is "■ Stop recording" then; this is the backstop).
        if (!takeLock.mayProceed()) { takeLock.stop("advance"); return }
        val cur = LessonRun.current(state, steps) ?: return
        val ex = exercises[cur.step.key]?.first ?: return
        val retry = if (cur.phase == "retry") LessonRun.retryNumber(attempts, cur.step.key) else 0
        // ↺ Undo restores the run exactly as it is now.
        LessonRun.undoFrame(state, steps, correct, total, attempts.size, recordings.size)?.let { undoStack = undoStack + it }
        restoredAnswer = null
        val base = LessonAttempts.attemptFor(cur.step.section, cur.step.index, ex, isCorrect, answer, System.currentTimeMillis() - exerciseStart)
        val attempt = if (retry > 0) base.copy(retry = retry) else base
        if (cur.phase == "main" && isCorrect != null && attempt.maxPoints > 0) {
            correct += attempt.points
            total += attempt.maxPoints
        }
        attempts += attempt
        // Continued on the instant ✓: Claude's verdict follows (an overturn → the retry round / missed first time).
        if (late != null && isCorrect == true && answer?.instant == "pending") watchLate(attempt, cur.step.key, cur.phase, late)
        val rec = answer?.recording
        if (recording != null && rec != null) recordings += LessonRecording(rec.mediaKey, recording, rec.mime ?: "audio/mp4")
        exerciseStart = System.currentTimeMillis()
        // A clip still on its way never plays on the next exercise.
        movedOn()
        // Wrong = owed (main pass) / back of the queue (retry round): a conversation with a missed question too.
        val wrong = LessonRun.verdictWrong(isCorrect, attempt.points, attempt.maxPoints)
        val next = LessonRun.advance(state, steps, if (isCorrect == null) null else !wrong)
        state = next
        continuing = false
        if (cur.phase == "retry") {
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.retry", mapOf("type" to cur.step.type, "right" to !wrong, "left" to LessonRun.retryBar(next, steps).retries))
        }
        if (LessonRun.finished(next, steps)) finish()
        else save(next)
    }

    /**
     * ↺ Undo (docs/STUDY_SESSION.md "Mini lessons" → "Undo"): the last graded answer taken back — run, score,
     * attempt rows (the uploaded attempt carries the final grade only) and that answer's recordings (dropped,
     * their files deleted) exactly as before it. A self-checked exercise comes back on its answer side
     * ([LessonRun.undoKeepsAnswer]); any other fresh. Only before the end: the end records the completion.
     */
    fun undo() {
        if (done || completed) return
        val u = LessonRun.undo(undoStack) ?: return
        val f = u.frame
        val row = attempts.getOrNull(f.attempts)
        while (attempts.size > f.attempts) attempts.removeAt(attempts.size - 1)
        while (recordings.size > f.recordings) {
            val dropped = recordings.removeAt(recordings.size - 1)
            runCatching { dropped.file.delete() }
        }
        state = f.state
        correct = f.correct
        total = f.total
        undoStack = u.stack
        restoredAnswer = row?.answer?.takeIf { LessonRun.undoKeepsAnswer(f.type, it.selfAssessed) }?.let { f.key to it }
        undoSeq++
        continuing = false
        exerciseStart = System.currentTimeMillis()
        movedOn()
        if (!preview) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.undo", mapOf("exercise_type" to f.type, "from" to f.phase))
        save(f.state)
    }

    fun startOver() {
        lateRows.clear()
        lateTimer[0]?.let { lateTimer[0] = null; it.cancel() }
        awaitingLate = false
        resume?.onStartOver()
        continuing = false
        movedOn()
        if (!preview) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("lesson.start_over", mapOf("source" to lessonSource(context)))
        run++
    }

    // Leaving while the end waits for a late verdict records the completion now (the instant ✓ stands).
    recordCompletionRef[0] = { recordCompletion() }
    val leave = { if (lateTimer[0] != null) recordCompletion(); onEnd() }
    DisposableEffect(Unit) { onDispose { if (lateTimer[0] != null) recordCompletionRef[0]() } }
    // Continued: re-ask the pending verdicts; a run kept finished (the app closed while the end waited) is completed.
    LaunchedEffect(Unit) {
        if (restored == null || preview) return@LaunchedEffect
        reaskPending()
        if (LessonRun.finished(state, steps)) finish()
    }

    androidx.activity.compose.BackHandler(enabled = takeLock.phase == dev.jeromeswannack.chineselearning.lab.core.TakeLock.RECORDING) { takeLock.stop("back") }
    androidx.compose.runtime.CompositionLocalProvider(dev.jeromeswannack.chineselearning.lab.ui.kit.LocalTakeLock provides takeLock) {
    Box(Modifier.fillMaxSize().background(Lab.colors.background).then(if (showTopBar) Modifier.safeDrawingPadding() else Modifier)) {
        Column(Modifier.fillMaxSize()) {
            if (showTopBar) Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f).padding(start = 12.dp)) {
                    when (context) {
                        PlayerContext.Homework -> Text(if (mode == "revision") "Homework · revision" else "Homework", fontWeight = FontWeight.SemiBold, color = Lab.colors.muted)
                        is PlayerContext.Lesson -> Text(topLabel ?: if (mode == "revision") "Mini lesson · revision" else "Mini lesson", fontWeight = FontWeight.SemiBold, color = Lab.colors.muted)
                        PlayerContext.Preview -> Text(
                            when { previewSave == null -> "Preview · nothing is recorded"; previewSave.saved -> "✓ In your mini lessons"; else -> "Trying it · not saved yet" },
                            color = Violet, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                            modifier = Modifier.clip(CircleShape).background(Violet.copy(alpha = 0.12f)).padding(horizontal = 12.dp, vertical = 6.dp))
                    }
                }
                if (preview && previewSave != null && !previewSave.saved && !done) {
                    SecondaryPill(if (previewSave.busy) "Saving…" else "＋ Save", Modifier.heightIn(min = 44.dp).testTag(PREVIEW_SAVE_NOW_TAG), enabled = !previewSave.busy, onClick = previewSave.onSaveNow)
                }
                // ↺ Undo the last answer — the study screen's / homework pass's undo (docs/STUDY_SESSION.md "Undo").
                if (!done) {
                    val canUndo = LessonRun.canUndo(undoStack)
                    IconButton(onClick = { takeLock.guardLeave { undo() } }, enabled = canUndo, modifier = Modifier.testTag(LESSON_UNDO_TAG)) {
                        Icon(Icons.AutoMirrored.Filled.Undo, "Undo last answer", tint = if (canUndo) Lab.colors.ink else Lab.colors.muted.copy(alpha = 0.3f))
                    }
                }
                claudeTarget?.let { t -> LessonAskClaudeButton { claudeState.open = Triple(t, "toolbar", null) } }
                IconButton(onClick = { takeLock.guardLeave(leave) }) { Icon(Icons.Filled.Close, if (preview) "Close preview" else "Close lesson", tint = Lab.colors.muted) }
            }

            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                Column(
                    Modifier.fillMaxSize().widthIn(max = 720.dp).verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("${icon ?: "🎓"}  ${kicker ?: if (mode == "revision") "REVISION" else "MINI LESSON"}", color = Violet, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, letterSpacing = 1.sp)
                        Text(title, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, color = Lab.colors.ink, textAlign = TextAlign.Center)
                    }
                    if (continuing && run == 0 && restored != null && !done) {
                        ContinueLine(LessonRun.resumeLine(state, steps)) { startOver() }
                    }
                    if (!done) {
                        RetryProgressBar(bar, Modifier.fillMaxWidth().testTag(LESSON_BAR_TAG), unit = LessonRun.EXERCISE_UNIT)
                    }
                    if (current?.phase == "retry") {
                        Text(
                            "🔁 ${LessonRun.retryLine(bar.retries)}",
                            color = Palette.Hard, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth().clip(androidx.compose.foundation.shape.RoundedCornerShape(10.dp))
                                .background(Palette.Hard.copy(alpha = 0.12f)).padding(horizontal = 14.dp, vertical = 8.dp).testTag(LESSON_RETRY_TAG),
                        )
                    }
                    AnimatedContent(
                        targetState = Triple(run to undoSeq, current?.phase, current?.step?.key to bar.answered),
                        transitionSpec = {
                            (slideInHorizontally(spring(dampingRatio = 0.85f, stiffness = 380f)) { it / 4 } + fadeIn(tween(180))) togetherWith
                                (slideOutHorizontally(tween(200)) { -it / 4 } + fadeOut(tween(150)))
                        },
                        label = "exercise",
                    ) { target ->
                        val key = target.third.first
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (key == null && doneContent != null && !awaitingLate && !preview) {
                                doneContent()
                            } else if (key == null) {
                                DoneBody(icon, title, correct, total, preview && previewSave == null, mode == "revision", if (preview || awaitingLate) null else endLine, waiting = awaitingLate)
                            } else {
                                val (exercise, sectionTitle) = exercises[key] ?: return@Column
                                val step = steps.first { it.key == key }
                                // Today's revision titles every exercise with its lesson ([sectionEveryStep]); a lesson, each section's first.
                                val sectionStart = (sectionEveryStep || (target.second == "main" && step.index == 0)) && !sectionTitle.isNullOrBlank()
                                if (sectionStart) {
                                    Text(sectionTitle.orEmpty(), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
                                }
                                val stillHere = { current?.step?.key == key && bar.answered == target.third.second }
                                val mediaKey = if (preview) null else LessonRun.retryMediaKey(step.section, step.index, if (target.second == "retry") LessonRun.retryNumber(attempts, key) else 0)
                                if (Lessons.renderable(exercise)) {
                                    androidx.compose.runtime.CompositionLocalProvider(LocalLessonFocus provides (focusOf?.invoke(key) ?: title)) {
                                        ExerciseClaudeHost(claudeTarget, claudeState) {
                                            androidx.compose.runtime.CompositionLocalProvider(LocalLateChecks provides lateChecks) {
                                                ExerciseView(exercise, env, mediaKey, initial = restoredAnswer?.takeIf { it.first == key }?.second) { c, a, r -> if (stillHere()) advance(c, a, r) else lateChecks.take() }
                                            }
                                        }
                                    }
                                } else {
                                    // A half-typed exercise in the editor (the validator is the authority; this keeps it from crashing).
                                    Text("This exercise isn't complete yet — fill in its fields to preview it.", color = Lab.colors.muted)
                                    SecondaryPill("Skip", Modifier.height(48.dp)) { if (stillHere()) advance(null, null, null) }
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(24.dp))
                }
                if (done) ConfettiRain(key = run, colors = Palette.Confetti)
            }

            if (done && !preview) {
                if (doneActions != null && !awaitingLate) {
                    Column(Modifier.fillMaxWidth().background(Lab.colors.card).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) { doneActions() }
                } else {
                    Row(Modifier.fillMaxWidth().background(Lab.colors.card).padding(16.dp)) {
                        PrimaryPill("Done", Modifier.fillMaxWidth().height(54.dp).testTag(LESSON_DONE_TAG), onClick = leave)
                    }
                }
            }
            if (done && preview && previewSave != null) {
                Column(Modifier.fillMaxWidth().background(Lab.colors.card).padding(horizontal = 16.dp, vertical = 12.dp).testTag(PREVIEW_SAVE_TAG), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        if (previewSave.saved) "Keep this run as done? Anything you missed comes back in a week as a revision."
                        else "Save it to your mini lessons? Anything you missed comes back in a week as a revision.",
                        color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
                    )
                    PrimaryPill(
                        if (previewSave.busy) "Saving…" else if (previewSave.saved) "Save this run" else "Save to my mini lessons",
                        Modifier.fillMaxWidth().height(54.dp), enabled = !previewSave.busy,
                    ) {
                        val attempt = attemptData()
                        previewSave.onSaveDone(LessonResult(correct, total, attempt, emptyList(), LessonRevision.runOutcome(attempt) ?: LessonRevision.Outcome(), mode))
                    }
                    previewSave.error?.let { Text(it, color = Palette.Again, fontSize = 14.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SecondaryPill("↻ Try again", Modifier.weight(1f).height(48.dp), enabled = !previewSave.busy) { run++ }
                        SecondaryPill(if (previewSave.saved) "Done" else "Not now", Modifier.weight(1f).height(48.dp).testTag(PREVIEW_NOT_NOW_TAG), enabled = !previewSave.busy, onClick = onEnd)
                    }
                }
            }
            if (done && preview && previewSave == null) {
                Row(Modifier.fillMaxWidth().background(Lab.colors.card).padding(16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryPill("↻ Try again", Modifier.weight(1f).height(54.dp)) { run++ }
                    PrimaryPill("Done", Modifier.weight(1f).height(54.dp), onClick = onEnd)
                }
            }
        }
        ExerciseClaudeSheet(
            claudeState,
            initialThread = claudeReturn?.substringAfter('|', "")?.ifEmpty { null },
            onLeaveForResult = { key, thread -> claudeReturn = key + "|" + thread.orEmpty() },
            onClosed = { claudeReturn = null },
        )
    }
    }
}

/** "Continuing where you left off · exercise 4 of 9 · Start over" — subtle, above the progress bar. */
@Composable
private fun ContinueLine(text: String, onStartOver: (() -> Unit)?) {
    Row(
        Modifier.fillMaxWidth().clip(CircleShape).background(Violet.copy(alpha = 0.08f)).padding(start = 14.dp, end = 4.dp)
            .testTag(CONTINUE_TAG),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.weight(1f).then(if (onStartOver == null) Modifier.padding(vertical = 12.dp) else Modifier))
        if (onStartOver != null) androidx.compose.material3.TextButton(onClick = onStartOver, modifier = Modifier.heightIn(min = 44.dp)) {
            Text("Start over", color = Violet, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
        }
    }
}

/** Test tag of the "Continuing where you left off" line. */
const val CONTINUE_TAG = "lesson-continue"

/** Test tag of a replay's "Practice only". */
const val PRACTICE_ONLY_TAG = "lesson-practice-only"

@Composable
private fun DoneBody(icon: String?, title: String, correct: Int, total: Int, preview: Boolean, revision: Boolean = false, endLine: String? = null, waiting: Boolean = false) {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { shown = true }
    val scale by animateFloatAsState(if (shown) 1f else 0.3f, spring(dampingRatio = 0.45f, stiffness = 200f), label = "lessonTrophy")
    Column(Modifier.fillMaxWidth().padding(top = 24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(icon ?: "🎓", fontSize = 76.sp, modifier = Modifier.scale(scale))
        Text(if (revision) "Revision complete" else "Lesson complete", style = MaterialTheme.typography.headlineMedium, color = Lab.colors.ink)
        Text(title, style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted, textAlign = TextAlign.Center)
        if (total > 0) {
            val pct = Math.round(correct * 100.0 / total)
            Text("$correct/$total right first time ($pct%)", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = if (pct >= 80) Palette.Good else if (pct >= 50) Palette.Hard else Palette.Again)
        }
        // All right first time → done for good; otherwise back in a week as a revision (core LessonRevision).
        endLine?.let { Text(it, color = Lab.colors.ink, fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp).testTag(LESSON_END_TAG)) }
        if (preview) Text("Preview — nothing was recorded.", color = Lab.colors.muted)
        // A sentence continued on the instant ✓ is still being checked: the completion waits for it.
        if (waiting) Text(dev.jeromeswannack.chineselearning.lab.core.SentenceInstant.END_WAITING, color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.testTag(LESSON_END_WAITING_TAG))
    }
}

/** The four queue counts (new · secondary · learning · review), like the card session's header. */
@Composable
fun SessionCounts(counts: QueueCounts) {
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        for ((value, color) in listOf(counts.new to Palette.New, counts.secondaryNew to Palette.Secondary, counts.learning to Palette.Learning, counts.review to Palette.Review)) {
            Text("$value", color = if (value == 0) color.copy(alpha = 0.35f) else color, fontWeight = FontWeight.Bold, fontSize = 17.sp)
        }
    }
}

