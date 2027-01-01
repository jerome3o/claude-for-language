package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import kotlin.math.roundToInt
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ExerciseAnswer
import dev.jeromeswannack.chineselearning.lab.core.Handwriting
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.core.LessonAttempts
import dev.jeromeswannack.chineselearning.lab.core.LessonExercise
import dev.jeromeswannack.chineselearning.lab.core.LessonRun
import dev.jeromeswannack.chineselearning.lab.core.NoteExercise
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkStackData
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonProgressStore
import dev.jeromeswannack.chineselearning.lab.data.lessons.RevisionPoolData
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.ui.study.CountBucket
import dev.jeromeswannack.chineselearning.lab.ui.study.StudyTopBarFit
import dev.jeromeswannack.chineselearning.lab.ui.study.TriCountsBar
import dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkStore
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.fx.ShakeState
import dev.jeromeswannack.chineselearning.lab.fx.rememberStudyFeel
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.RightMoment
import dev.jeromeswannack.chineselearning.lab.ui.kit.StudyCardFlip
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LocalCardVerdict
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion
import dev.jeromeswannack.chineselearning.lab.ui.kit.LocalTakeLock
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLockState
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseClaudeHost
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseClaudeSheet
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseClaudeState
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseClaudeTarget
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseEnv
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseView
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonAskClaudeButton
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonResult
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LocalLessonFocus
import dev.jeromeswannack.chineselearning.lab.ui.lessons.rememberExerciseEnv
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/*
 * `/homework-stack` — 📚 the homework stack (experimental; web pages/HomeworkStackPage.tsx; core HomeworkStack;
 * docs/HOMEWORK.md "Homework stack (experimental)"): every open homework lesson's exercises in ONE pool, one per card,
 * like flashcards. Every answer is saved at once (HomeworkStackData in the JsonCache) and the stack resumes where it was.
 * No intros: "💡 Explain" opens a lesson's explanation any time (the automatic offer after 2 misses is gone). A miss comes
 * back 3–10 cards later (core HomeworkStack.retryGap); "Later ›" puts a card at the bottom. Counts at the top like the
 * flashcards (TriCountsBar): blue new · red coming back · green revision. Up to "Revisions in the homework stack a day"
 * exercises of the mini lesson revisions due join each study day ("🔁 Revision"). A lesson (or a lesson's revision) whose
 * every card is right is recorded as one run of it through the ordinary completion (TodayData.completeLesson → its homework
 * `done` / its next revision). Offline: all from the phone.
 */

/** The card on top. */
data class StackCardUi(
    val key: String,
    val lessonId: String,
    val lessonTitle: String,
    val icon: String?,
    val exercise: LessonExercise,
    /** A missed card come back ("🔁 Back again"). */
    val again: Boolean,
    /** A revision card (green, "🔁 Revision"). */
    val revision: Boolean = false,
    val canExplain: Boolean,
    val canLater: Boolean,
)

/** The explanation sheet: a lesson's notes. */
data class StackExplainUi(val lessonTitle: String, val notes: List<NoteExercise>)

data class HomeworkStackUi(
    val loading: Boolean = true,
    val left: Int = 0,
    /** The counts at the top (core HomeworkStack.counts): blue new · red coming back · green revision. */
    val counts: HomeworkStack.Counts = HomeworkStack.Counts(0, 0, 0),
    val card: StackCardUi? = null,
    /** Opened with answers already in it: "Picking up where you left off". */
    val resumed: Boolean = false,
    /** About the card just answered: "↻ Back in 3 cards", "✓ “…” done — it counts as homework". */
    val flash: String? = null,
    val flashDone: Boolean = false,
    val explain: StackExplainUi? = null,
    val answeredHere: Int = 0,
    /** Answers in the stack (keys the exercise so a card come back starts fresh). */
    val answered: Int = 0,
)

class HomeworkStackActions(
    val onAnswer: (Boolean?, ExerciseAnswer?) -> Unit = { _, _ -> },
    val onLater: () -> Unit = {},
    val onExplain: () -> Unit = {},
    val onExplainClose: () -> Unit = {},
    val onClose: () -> Unit = {},
    val onByAssignment: () -> Unit = {},
)

class HomeworkStackViewModel(private val app: LabApp, private val from: String) : ViewModel() {
    private val _ui = MutableStateFlow(HomeworkStackUi())
    val ui: StateFlow<HomeworkStackUi> = _ui.asStateFlow()
    private var pool: HomeworkStackData.Pool? = null
    private var saved = HomeworkStackData.Saved()
    private val skipHandwriting = app.prefs.skipHandwriting
    private val revisionsADay = app.prefs.stackRevisionsADay
    private var exerciseStart = System.currentTimeMillis()
    // Completions and saves run one after another, in answer order.
    private val writes = Mutex()

    init {
        viewModelScope.launch {
            app.safely("homework stack load") {
                val entries = LessonRuntime.of(app).store.entries()
                val (assignments, events) = HomeworkStore.observe(app.cache).first() ?: (emptyList<dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment>() to emptyList())
                val today = StudyDayClock.todayKey()
                // The revisions due (Today's revision's pool, minus lessons with open homework) for the green cards.
                val revisions = if (revisionsADay <= 0) null else app.safely("homework stack revisions") {
                    RevisionPoolData.load(
                        entries, HomeworkStackData.covered(assignments, events, today),
                        LessonProgressStore.get(app).inProgress()[RevisionPool.RUN_ID],
                        StudyDayClock.dayStart(), StudyDayClock.cutoff().ts, today, skipHandwriting,
                    )
                }
                val p = HomeworkStackData.pool(assignments, events, entries, today, skipHandwriting, revisions)
                val s = HomeworkStackData.reconcile(p, app.cache.get<HomeworkStackData.Saved>(HomeworkStackData.KEY), revisionsADay, today)
                pool = p
                saved = s
                exerciseStart = System.currentTimeMillis()
                val resumed = s.state.answered > 0 && s.state.queue.isNotEmpty()
                _ui.value = render(HomeworkStackUi(loading = false, resumed = resumed))
                val queued = s.state.queue.toHashSet()
                app.analytics.track(
                    "homework_stack.open",
                    mapOf(
                        "exercises" to s.state.queue.size, "lessons" to p.items.filter { it.key in queued }.map { it.lessonId }.toSet().size,
                        "revisions" to HomeworkStack.counts(s.state, p.items).revision, "resumed" to resumed, "from" to from,
                    ),
                )
            } ?: run { _ui.value = HomeworkStackUi(loading = false) }
        }
    }

    private fun exerciseOf(item: HomeworkStack.Item): LessonExercise? {
        val ex = pool?.lessons?.get(item.lessonId)?.lesson?.spec?.sections?.getOrNull(item.section)?.exercises?.getOrNull(item.index) ?: return null
        return if (skipHandwriting) Handwriting.typedInsteadOfHandwriting(ex) else ex
    }

    private fun currentItem(): HomeworkStack.Item? {
        val key = HomeworkStack.current(saved.state) ?: return null
        return pool?.items?.firstOrNull { it.key == key }
    }

    /** The UI for where the stack stands now (the transient lines from [base]). */
    private fun render(base: HomeworkStackUi): HomeworkStackUi {
        val item = currentItem()
        val entry = item?.let { pool?.lessons?.get(it.lessonId) }
        val exercise = item?.let { exerciseOf(it) }
        val card = if (item != null && entry != null && exercise != null) {
            StackCardUi(
                key = item.key,
                lessonId = entry.id,
                lessonTitle = entry.lesson.title.ifBlank { entry.lesson.spec.title },
                icon = entry.lesson.icon ?: entry.lesson.spec.icon,
                exercise = exercise,
                again = item.key in saved.state.missed,
                revision = item.revision,
                canExplain = HomeworkStack.explanation(entry.lesson.spec, item.section, item.index).isNotEmpty(),
                canLater = saved.state.queue.size > 1,
            )
        } else null
        val counts = pool?.let { HomeworkStack.counts(saved.state, it.items) } ?: HomeworkStack.Counts(0, 0, 0)
        return base.copy(loading = false, left = saved.state.queue.size, counts = counts, card = card, answered = saved.state.answered)
    }

    fun answer(correct: Boolean?, answer: ExerciseAnswer?) {
        val p = pool ?: return
        val item = currentItem() ?: return
        val exercise = exerciseOf(item) ?: return
        val row = LessonAttempts.attemptFor(item.section, item.index, exercise, correct, answer, System.currentTimeMillis() - exerciseStart)
        val wrong = correct != null && LessonRun.verdictWrong(correct, row.points, row.maxPoints)
        val again = item.key in saved.state.missed
        val (next, res) = HomeworkStackData.applyAnswer(saved, p.items, item, row, !wrong, java.time.Instant.ofEpochMilli(System.currentTimeMillis() - row.durationMs.coerceAtLeast(0)).toString())
        // The source this answer finished: a homework lesson, or a lesson's revision (green cards).
        val doneSource = res.completed
        val doneItem = doneSource?.let { src -> p.items.firstOrNull { it.sourceId == src } }
        val doneLesson = doneItem?.let { p.lessons[it.lessonId] }
        val doneRows = doneSource?.let { next.rows[it] }.orEmpty()
        saved = if (doneLesson != null && doneSource != null) HomeworkStackData.withoutLesson(next, doneSource) else next
        exerciseStart = System.currentTimeMillis()
        val title = doneLesson?.let { it.lesson.title.ifBlank { it.lesson.spec.title } }
        val revisionDone = doneItem?.revision == true
        _ui.update { u ->
            render(
                u.copy(
                    resumed = false,
                    answeredHere = u.answeredHere + 1,
                    flash = when {
                        wrong -> "↻ ${HomeworkStack.backLine(res.backIn ?: 0, res.atEnd)}"
                        title != null && revisionDone -> HomeworkStack.revisionDoneLine(title, HomeworkStack.lessonResult(doneRows, "").outcome)
                        title != null -> HomeworkStack.lessonDoneLine(title)
                        else -> null
                    },
                    flashDone = !wrong && title != null,
                ),
            )
        }
        if (doneLesson != null) app.haptics.celebrate()
        app.analytics.track(
            "homework_stack.answer",
            mapOf("exercise_type" to item.type, "right" to !wrong, "again" to again, "revision" to item.revision, "left" to saved.state.queue.size, "lesson_done" to (doneLesson != null)),
        )
        viewModelScope.launch {
            writes.withLock {
                if (doneLesson != null && doneSource != null) {
                    val result = HomeworkStack.lessonResult(doneRows, next.started[doneSource] ?: java.time.Instant.now().toString())
                    // A revision's run asked only its revision's keys (web recordStackLessonDone).
                    val keys = p.revisionKeys[doneSource]
                    val attempt = if (skipHandwriting) result.attempt.copy(exercises = result.attempt.exercises + Handwriting.skippedRows(doneLesson.lesson.spec, keys)) else result.attempt
                    val ok = app.safely("homework stack complete") {
                        dev.jeromeswannack.chineselearning.lab.ui.today.TodayData(app)
                            .completeLesson(doneLesson.id, LessonResult(result.correct, result.total, attempt, emptyList(), result.outcome, if (revisionDone) "revision" else "full"), source = "homework_stack")
                    } != null
                    // Not recorded: its answers stay in the stack (the lesson is still there next time).
                    if (!ok) saved = saved.copy(rows = saved.rows + (doneSource to doneRows), started = saved.started + (doneSource to (next.started[doneSource] ?: "")))
                }
                runCatching { app.cache.put(HomeworkStackData.KEY, HomeworkStackData.KIND, saved) }
            }
        }
    }

    /** "Later ›": the card to the bottom, no miss. */
    fun later() {
        val item = currentItem() ?: return
        saved = saved.copy(state = HomeworkStack.later(saved.state, item.key))
        exerciseStart = System.currentTimeMillis()
        _ui.update { render(it.copy(resumed = false, flash = "↓ Put to the bottom of the stack", flashDone = false)) }
        viewModelScope.launch { writes.withLock { runCatching { app.cache.put(HomeworkStackData.KEY, HomeworkStackData.KIND, saved) } } }
    }

    /** 💡 Explain: the notes that explain the card on top (its own lesson's). */
    fun explainCurrent() {
        val p = pool ?: return
        val item = currentItem() ?: return
        val entry = p.lessons[item.lessonId] ?: return
        val keys = HomeworkStack.explanation(entry.lesson.spec, item.section, item.index)
        val notes = keys.mapNotNull { k ->
            val m = Regex("^s([0-9]+)e([0-9]+)$").find(k) ?: return@mapNotNull null
            entry.lesson.spec.sections.getOrNull(m.groupValues[1].toInt())?.exercises?.getOrNull(m.groupValues[2].toInt()) as? NoteExercise
        }
        if (notes.isEmpty()) return
        _ui.update { it.copy(explain = StackExplainUi(entry.lesson.title.ifBlank { entry.lesson.spec.title }, notes)) }
        app.analytics.track("homework_stack.explain", mapOf("trigger" to "button", "action" to "opened"))
    }

    fun closeExplain() { _ui.update { it.copy(explain = null) } }

    class Factory(private val app: LabApp, private val from: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = HomeworkStackViewModel(app, from) as T
    }
}

/** `/homework-stack?from=home|homework` (registered by [homeworkGraph]). */
fun NavGraphBuilder.homeworkStackGraph(nav: LabNav) {
    composable(
        Routes.route("${HomeworkStack.ROUTE}?from={from}"),
        arguments = listOf(navArgument("from") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { backStack ->
        val from = if (backStack.arguments?.getString("from") == "homework") "homework" else "home"
        val vm: HomeworkStackViewModel = viewModel(factory = HomeworkStackViewModel.Factory(nav.app, from))
        val ui by vm.ui.collectAsStateWithLifecycle()
        // The card plays a verdict's feel (StackCard): the exercises' own right / wrong feel steps aside.
        val env = rememberExerciseEnv(nav.app, cardOwnsFeel = true)
        HomeworkStackScreen(
            ui, env,
            HomeworkStackActions(
                onAnswer = vm::answer,
                onLater = vm::later,
                onExplain = vm::explainCurrent,
                onExplainClose = vm::closeExplain,
                onClose = nav::back,
                onByAssignment = { nav.back(); nav.open(Routes.homework()) },
            ),
        )
    }
}

private val Indigo = Color(0xFF4F46E5)

/** The stack: one exercise per card, a small counter, the explanation on demand. Stateless (screenshots render it). */
@Composable
fun HomeworkStackScreen(ui: HomeworkStackUi, env: ExerciseEnv, actions: HomeworkStackActions) {
    val takeLock = remember { TakeLockState("homework_stack") }
    val claudeState = remember { ExerciseClaudeState() }
    val card = ui.card
    val claudeTarget = card?.let { ExerciseClaudeTarget(it.lessonId, it.lessonTitle, HomeworkStack.exerciseKey(it.key), it.exercise.type) }
    androidx.activity.compose.BackHandler(enabled = takeLock.phase == dev.jeromeswannack.chineselearning.lab.core.TakeLock.RECORDING) { takeLock.stop("back") }
    CompositionLocalProvider(LocalTakeLock provides takeLock) {
        Box(Modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding().testTag(STACK_TAG)) {
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (card != null) {
                        // The counts, like the flashcards': blue new · red coming back · green revision.
                        Row(Modifier.weight(1f).padding(start = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(HomeworkStack.ICON, fontSize = 17.sp)
                            TriCountsBar(
                                ui.counts.new, ui.counts.missed, ui.counts.revision,
                                active = when {
                                    card.again -> CountBucket.LEARNING
                                    card.revision -> CountBucket.REVIEW
                                    else -> CountBucket.NEW
                                },
                                label = HomeworkStack.countsLabel(ui.counts),
                                modifier = Modifier.testTag(STACK_COUNTS_TAG),
                                style = StudyTopBarFit.FULL.counts,
                            )
                        }
                    } else {
                        Text(
                            "${HomeworkStack.ICON} ${HomeworkStack.TITLE}", fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Lab.colors.ink,
                            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 10.dp),
                        )
                    }
                    if (card != null) {
                        Text(
                            HomeworkStack.leftLabel(ui.left), color = Indigo, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                            modifier = Modifier.clip(CircleShape).background(Indigo.copy(alpha = 0.1f)).padding(horizontal = 12.dp, vertical = 6.dp).testTag(STACK_LEFT_TAG),
                        )
                        LessonAskClaudeButton { claudeTarget?.let { claudeState.open = Triple(it, "toolbar", null) } }
                    }
                    IconButton(onClick = { takeLock.guardLeave(actions.onClose) }, modifier = Modifier.testTag(STACK_CLOSE_TAG)) {
                        Icon(Icons.Filled.Close, "Close the stack", tint = Lab.colors.muted)
                    }
                }
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                    Column(
                        Modifier.fillMaxSize().widthIn(max = 720.dp).verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (ui.loading) return@Column
                        if (card != null && ui.resumed) {
                            Text(
                                "Picking up where you left off · ${HomeworkStack.leftLabel(ui.left)}", color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center,
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF8B5CF6).copy(alpha = 0.1f)).padding(8.dp).testTag(STACK_RESUMED_TAG),
                            )
                        }
                        if (card != null && ui.flash != null) Flash(ui.flash, ui.flashDone)
                        if (card != null) {
                            AnimatedContent(
                                targetState = card.key to ui.answered,
                                transitionSpec = {
                                    (slideInHorizontally(spring(dampingRatio = 0.85f, stiffness = 380f)) { it / 4 } + fadeIn(tween(180))) togetherWith
                                        (slideOutHorizontally(tween(200)) { -it / 4 } + fadeOut(tween(150)))
                                },
                                label = "stack-card",
                            ) { target ->
                                if (target.first != card.key) return@AnimatedContent
                                StackCard(card, env, claudeTarget, claudeState, actions)
                            }
                        } else {
                            Empty(ui.flash.takeIf { ui.flashDone }, actions)
                        }
                        Spacer(Modifier.height(24.dp))
                    }
                    if (card == null && !ui.loading && ui.answeredHere > 0) ConfettiRain(key = ui.answeredHere, colors = Palette.Confetti)
                }
            }
            ui.explain?.let { ExplainOverlay(it, env, actions.onExplainClose) }
            ExerciseClaudeSheet(claudeState)
        }
    }
}

@Composable
private fun Flash(text: String, done: Boolean) {
    val c = if (done) Palette.Good else Palette.Hard
    Text(
        text, color = c, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(c.copy(alpha = 0.12f)).padding(horizontal = 14.dp, vertical = 8.dp).testTag(STACK_FLASH_TAG),
    )
}

/**
 * One showing of the card on top (AnimatedContent gives every showing its own, so nothing carries over or queues up).
 * The exercise inside tells it what it showed ([LocalCardVerdict]): the card turns round once — the study card's flip
 * ([StudyCardFlip], a half turn that lands face on) — and wears the FIRST verdict: its colour + icon (✓ ≈ ✗), a small burst
 * and the success feel when right, the nearly tick when close, a short shake + the miss feel when wrong (core
 * HomeworkStack.cardMoment; web StackCardFrame). Nothing waits on it: Continue / Got it move on at once. Reduce motion
 * (Remove animations): no turn, shake or burst — the colour, the icon and the feel stay.
 */
@Composable
private fun StackCard(card: StackCardUi, env: ExerciseEnv, claudeTarget: ExerciseClaudeTarget?, claudeState: ExerciseClaudeState, actions: HomeworkStackActions) {
    val reduce = rememberReduceMotion()
    val playFeel = rememberStudyFeel()
    val scope = rememberCoroutineScope()
    var face by remember { mutableStateOf(HomeworkStack.CARD_FRONT) }
    var burst by remember { mutableIntStateOf(0) }
    val turn = remember { Animatable(0f) }
    val shake = remember { ShakeState() }
    val wash = remember { Animatable(0f) }
    val report: (String) -> Unit = remember(reduce, playFeel, scope) {
        { signal ->
            val m = HomeworkStack.cardMoment(face, signal, reduce)
            if (m.face != face) {
                face = m.face
                if (m.flip) scope.launch { turn.snapTo(0f); turn.animateTo(180f, StudyCardFlip) }
                if (m.shake) scope.launch { shake.shake() }
                if (m.confetti > 0) burst = m.confetti
                if (m.face.verdict != null && !reduce) scope.launch { wash.snapTo(0f); wash.animateTo(1f, tween(200)); wash.animateTo(0f, tween(450)) }
                playFeel(m.feel)
            }
        }
    }
    val verdict = face.verdict
    val tone = verdict?.let { ResultColors.tone(it) }
    Box(
        Modifier.fillMaxWidth()
            .offset { IntOffset(shake.offset.value.roundToInt(), 0) }
            .graphicsLayer {
                // 0 → 90: turning away; 90 → 180: coming back round, face on (never mirrored).
                val r = turn.value
                rotationY = if (r <= 90f) r else r - 180f
                cameraDistance = 14f * density
            },
    ) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Lab.colors.card)
                .background(tone?.copy(alpha = 0.05f + 0.13f * wash.value) ?: Color.Transparent)
                .border(if (tone != null) 1.5.dp else 1.dp, tone?.copy(alpha = 0.6f) ?: Lab.colors.faint, RoundedCornerShape(20.dp))
                .padding(horizontal = 16.dp, vertical = 14.dp).testTag(STACK_CARD_TAG),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "${card.icon ?: "🎓"} ${card.lessonTitle}", color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).testTag(STACK_SOURCE_TAG),
                )
                if (card.again) {
                    Text(
                        "🔁 Back again", color = Palette.Hard, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                        modifier = Modifier.clip(CircleShape).background(Palette.Hard.copy(alpha = 0.12f)).padding(horizontal = 10.dp, vertical = 4.dp).testTag(STACK_AGAIN_TAG),
                    )
                } else if (card.revision) {
                    Text(
                        HomeworkStack.REVISION_TAG, color = Palette.Review, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                        modifier = Modifier.clip(CircleShape).background(Palette.Review.copy(alpha = 0.12f)).padding(horizontal = 10.dp, vertical = 4.dp).testTag(STACK_REVISION_TAG),
                    )
                }
                if (verdict != null && tone != null) {
                    // The verdict's icon (never colour alone).
                    Text(
                        ResultState.ICON[verdict] ?: "", color = ResultColors.ink(verdict), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, textAlign = TextAlign.Center,
                        modifier = Modifier.clip(CircleShape).background(tone.copy(alpha = 0.14f)).widthIn(min = 28.dp).padding(horizontal = 6.dp, vertical = 3.dp)
                            .testTag(STACK_VERDICT_TAG).semantics { contentDescription = "Verdict: $verdict" },
                    )
                }
            }
            CompositionLocalProvider(LocalLessonFocus provides card.lessonTitle, LocalCardVerdict provides report) {
                ExerciseClaudeHost(claudeTarget, claudeState) {
                    ExerciseView(card.exercise, env, null) { c, a, _ ->
                        playFeel(HomeworkStack.advanceFeel(face, c))
                        actions.onAnswer(c, a)
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (card.canExplain) Tool("💡 Explain", STACK_EXPLAIN_TAG, actions.onExplain)
                Spacer(Modifier.weight(1f))
                if (card.canLater) Tool("Later ›", STACK_LATER_TAG, actions.onLater)
            }
        }
        // The small burst from the card (the lesson feedback's), over its upper part, never catching a tap.
        if (burst > 0) {
            ConfettiBurst(
                key = "stack-burst", colors = Palette.Confetti, pieces = burst, durationMs = RightMoment.MS + 150,
                modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth().height(260.dp).testTag(STACK_BURST_TAG),
            )
        }
    }
}

@Composable
private fun Tool(label: String, tag: String, onClick: () -> Unit) {
    Text(
        label, color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, fontSize = 15.sp,
        modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).bouncyClickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 12.dp).testTag(tag),
    )
}

@Composable
private fun Empty(doneLine: String?, actions: HomeworkStackActions) {
    Column(Modifier.fillMaxWidth().padding(top = 32.dp).testTag(STACK_EMPTY_TAG), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(HomeworkStack.ICON, fontSize = 64.sp)
        Text(HomeworkStack.EMPTY_TITLE, style = MaterialTheme.typography.headlineSmall, color = Lab.colors.ink)
        doneLine?.let { Text(it, color = Palette.Good, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center) }
        Text(HomeworkStack.EMPTY_LINE, color = Lab.colors.muted, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        SecondaryPill("By assignment ›", Modifier.fillMaxWidth().height(48.dp).testTag(STACK_BY_ASSIGNMENT_TAG), onClick = actions.onByAssignment)
        PrimaryPill("Done", Modifier.fillMaxWidth().height(54.dp).testTag(STACK_DONE_TAG), onClick = actions.onClose)
    }
}

/** The lesson's notes, one at a time, in a sheet over the card (its own footer: the action never scrolls away). */
@Composable
private fun ExplainOverlay(explain: StackExplainUi, env: ExerciseEnv, onClose: () -> Unit) {
    var at by remember(explain) { androidx.compose.runtime.mutableIntStateOf(0) }
    Box(
        Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClose),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Column(
            Modifier.fillMaxWidth().fillMaxHeight(0.8f).clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)).background(Lab.colors.card)
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}.testTag(STACK_EXPLAIN_SHEET_TAG),
        ) {
            Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "💡 ${explain.lessonTitle}${if (explain.notes.size > 1) " · ${at + 1} / ${explain.notes.size}" else ""}",
                    color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f),
                )
                IconButton(onClick = onClose) { Icon(Icons.Filled.Close, "Close the explanation", tint = Lab.colors.muted) }
            }
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
                val note = explain.notes[at.coerceIn(0, explain.notes.size - 1)]
                androidx.compose.runtime.key(at) {
                    ExerciseView(note, env, null) { _, _, _ -> if (at + 1 < explain.notes.size) at++ else onClose() }
                }
            }
            Row(Modifier.fillMaxWidth().background(Lab.colors.card).navigationBarsPadding().padding(16.dp)) {
                SecondaryPill("Back to the card", Modifier.fillMaxWidth().height(52.dp).testTag(STACK_EXPLAIN_CLOSE_TAG), onClick = onClose)
            }
        }
    }
}

/** "📚 Homework stack · 9 exercises" — the entry on Home's homework card and /homework (web HomeworkStackEntry). */
@Composable
fun HomeworkStackEntry(stack: HomeworkStack.Summary, onOpen: () -> Unit, onByAssignment: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    if (stack.count <= 0) return
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
                .background(Brush.linearGradient(listOf(Indigo, Color(0xFF7C3AED))))
                .bouncyClickable(onClick = onOpen).heightIn(min = 56.dp).padding(horizontal = 14.dp, vertical = 12.dp).testTag(STACK_ENTRY_TAG),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(HomeworkStack.ICON, fontSize = 24.sp)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(HomeworkStack.entryLabel(stack.count), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Text(HomeworkStack.priorityLine(stack) ?: "All your homework lessons, one card at a time · experimental", color = Color.White.copy(alpha = 0.9f), fontSize = 13.sp)
            }
            Text("›", color = Color.White, fontSize = 24.sp)
        }
        onByAssignment?.let {
            Text(
                "By assignment ›", color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                modifier = Modifier.align(Alignment.End).heightIn(min = 40.dp).clip(RoundedCornerShape(10.dp)).bouncyClickable(onClick = it).padding(horizontal = 8.dp, vertical = 10.dp).testTag(STACK_BY_ASSIGNMENT_ENTRY_TAG),
            )
        }
    }
}

/** "Bring back N set-aside exercises" under the entry on /homework: they go to the end of the stack. */
@Composable
fun BringBackSetAside(count: Int, onBringBack: suspend () -> Boolean) {
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        Text(
            if (busy) "Bringing them back…" else HomeworkStack.bringBackLabel(count),
            color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, fontSize = 15.sp,
            modifier = Modifier.clip(RoundedCornerShape(10.dp))
                .bouncyClickable { if (!busy) scope.launch { busy = true; failed = !onBringBack(); busy = false } }
                .heightIn(min = 44.dp).padding(horizontal = 8.dp, vertical = 12.dp).testTag(STACK_BRING_BACK_TAG),
        )
        if (failed) Text("Couldn’t bring them back. Check your connection and try again.", color = Lab.colors.muted, fontSize = 14.sp)
    }
}

const val STACK_BRING_BACK_TAG = "hw-stack-bring-back"
const val STACK_TAG = "homework-stack"
const val STACK_LEFT_TAG = "hw-stack-left"
const val STACK_CLOSE_TAG = "hw-stack-close"
const val STACK_RESUMED_TAG = "hw-stack-resumed"
const val STACK_FLASH_TAG = "hw-stack-flash"
const val STACK_COUNTS_TAG = "hw-stack-counts"
const val STACK_REVISION_TAG = "hw-stack-revision"
const val STACK_CARD_TAG = "hw-stack-card"
const val STACK_VERDICT_TAG = "hw-stack-verdict"
const val STACK_BURST_TAG = "hw-stack-burst"
const val STACK_SOURCE_TAG = "hw-stack-source"
const val STACK_AGAIN_TAG = "hw-stack-again"
const val STACK_EXPLAIN_TAG = "hw-stack-explain"
const val STACK_LATER_TAG = "hw-stack-later"
const val STACK_EMPTY_TAG = "hw-stack-empty"
const val STACK_DONE_TAG = "hw-stack-done"
const val STACK_BY_ASSIGNMENT_TAG = "hw-stack-by-assignment"
const val STACK_EXPLAIN_SHEET_TAG = "hw-stack-explain-sheet"
const val STACK_EXPLAIN_CLOSE_TAG = "hw-stack-explain-close"
const val STACK_ENTRY_TAG = "hw-stack-entry"
const val STACK_BY_ASSIGNMENT_ENTRY_TAG = "hw-stack-entry-by-assignment"
