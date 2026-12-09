package dev.jeromeswannack.chineselearning.lab.ui.lessons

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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
import dev.jeromeswannack.chineselearning.lab.core.Handwriting
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkStore
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonProgressStore
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRecording
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.data.lessons.RevisionPoolData
import dev.jeromeswannack.chineselearning.lab.ui.homework.coveredLessons
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * `/revision` (and `/revision?round=more`) — 🔁 Today's revision (web pages/RevisionPoolPage.tsx; core RevisionPool;
 * docs/STUDY_SESSION.md "Today's revision (pooled, time-boxed)"): the mini lesson revisions due, pooled into one
 * time-boxed run. The box's questions interleaved across its lessons (each with its context note, each titled with its
 * lesson), played by the ordinary [LessonPlayer] as one run — saved after every exercise with its plan (✕ keeps it),
 * the retry round at the end. The end records every lesson's share as that lesson's own completion (done for good /
 * back in a week, unchanged), then says so — "Today's revision done 🎉" — with "▶ Another round" while more wait.
 */
sealed interface PoolScreenState {
    data object Loading : PoolScreenState
    data object Empty : PoolScreenState
    data class Playing(
        val plan: RevisionPool.Plan,
        val parts: List<RevisionPool.Part>,
        val build: RevisionPool.Build,
        /** Revisions still waiting after this round. */
        val waiting: Int,
        val skipHandwriting: Boolean,
    ) : PoolScreenState
}

/** One lesson's line on the finish screen. */
data class PoolLessonLine(val title: String, val line: String, val doneForGood: Boolean)

class RevisionPoolViewModel(private val app: LabApp, private val round: String) : ViewModel() {
    private val _state = MutableStateFlow<PoolScreenState>(PoolScreenState.Loading)
    val state: StateFlow<PoolScreenState> = _state.asStateFlow()
    /** Each lesson's outcome once the run is recorded; null before. */
    private val _results = MutableStateFlow<List<PoolLessonLine>?>(null)
    val results: StateFlow<List<PoolLessonLine>?> = _results.asStateFlow()

    init {
        viewModelScope.launch { _state.value = app.safely("revision pool load") { load() } ?: PoolScreenState.Empty }
    }

    private suspend fun load(): PoolScreenState {
        val runtime = LessonRuntime.of(app)
        val minutes = app.prefs.revisionBoxMinutes.takeIf { it > 0 } ?: RevisionPool.DEFAULT_MINUTES
        val skip = app.prefs.skipHandwriting
        val progress = LessonProgressStore.get(app)
        suspend fun state(): RevisionPoolData.State {
            val (assignments, events) = HomeworkStore.observe(app.cache).first() ?: (emptyList<dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment>() to emptyList())
            val todo = Homework.sortHomeworkItems(Homework.toHomeworkItems(assignments, events, StudyDayClock.todayKey())).todo
            return RevisionPoolData.load(
                runtime.store.entries(), coveredLessons(todo), progress.inProgress()[RevisionPool.RUN_ID],
                StudyDayClock.dayStart(), StudyDayClock.cutoff().ts, StudyDayClock.todayKey(), skip,
            )
        }
        var st = state()
        // A saved run whose lessons are all gone from the phone can't continue.
        st.saved?.pool?.let { if (RevisionPoolData.parts(st, it).isEmpty()) { progress.clear(RevisionPool.RUN_ID, deleteRecordings = true); st = st.copy(saved = null) } }
        var plan = RevisionPoolData.planFor(st, minutes, round)
        // Nothing on the phone yet (opened from a link before the first sync): fetch the lessons once.
        if (plan == null && app.online.value) {
            runCatching { runtime.store.sync(prefetch = false) }
            st = state()
            plan = RevisionPoolData.planFor(st, minutes, round)
        }
        plan ?: return PoolScreenState.Empty
        val parts = RevisionPoolData.parts(st, plan)
        if (parts.isEmpty()) return PoolScreenState.Empty
        app.analytics.track(
            "revision_pool.start",
            mapOf("lessons" to parts.size, "questions" to parts.sumOf { it.keys?.size ?: 0 }, "box_min" to app.prefs.revisionBoxMinutes, "round" to plan.round, "resumed" to (st.saved != null)),
        )
        return PoolScreenState.Playing(plan, parts, RevisionPool.build(parts, skip), RevisionPoolData.waitingAfter(st, minutes, plan), skip)
    }

    /** The end: each lesson's share recorded as its own completion, then the pool run cleared. */
    fun complete(result: LessonResult) {
        val playing = _state.value as? PoolScreenState.Playing ?: return
        app.haptics.celebrate()
        viewModelScope.launch {
            val split = RevisionPool.split(result.attempt, playing.build.sources, playing.parts.map { it.lessonId })
            val today = dev.jeromeswannack.chineselearning.lab.ui.today.TodayData(app)
            val lines = ArrayList<PoolLessonLine>()
            for (r in split) {
                val part = playing.parts.firstOrNull { it.lessonId == r.lessonId } ?: continue
                val recs = result.recordings.mapNotNull { rec ->
                    RevisionPool.mediaKey(playing.build.sources, rec.mediaKey)?.takeIf { it.first == r.lessonId }?.let { LessonRecording(it.second, rec.file, rec.mime) }
                }
                val skipped = if (playing.skipHandwriting) Handwriting.skippedRows(part.spec, part.keys) else emptyList()
                val attempt = r.attempt.copy(exercises = r.attempt.exercises + skipped)
                app.safely("revision pool complete") {
                    today.completeLesson(r.lessonId, LessonResult(r.correct, r.total, attempt, recs, r.outcome, "revision"), source = "revision_pool")
                }
                lines += PoolLessonLine(part.title, RevisionPool.lessonEndLine(r.outcome), r.outcome.missed.isEmpty())
            }
            runCatching { LessonProgressStore.get(app).clear(RevisionPool.RUN_ID, deleteRecordings = false) }
            _results.value = lines
            app.analytics.track(
                "revision_pool.finish",
                mapOf(
                    "lessons" to split.size, "questions" to split.sumOf { it.outcome.keys.size },
                    "right_first_time" to split.count { it.outcome.missed.isEmpty() },
                    "minutes" to Math.round(result.attempt.durationMs / 60_000.0), "round" to playing.plan.round,
                ),
            )
        }
    }

    class Factory(private val app: LabApp, private val round: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = RevisionPoolViewModel(app, round) as T
    }
}

fun NavGraphBuilder.revisionPoolGraph(nav: LabNav) {
    composable(
        Routes.route("/revision?round={round}"),
        arguments = listOf(navArgument("round") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { backStack ->
        val round = if (backStack.arguments?.getString("round") == "more") "more" else "today"
        val vm: RevisionPoolViewModel = viewModel(key = "revision-pool-$round", factory = RevisionPoolViewModel.Factory(nav.app, round))
        val state by vm.state.collectAsStateWithLifecycle()
        val results by vm.results.collectAsStateWithLifecycle()
        RevisionPoolRoute(nav, state, results, vm::complete)
    }
}

@Composable
private fun RevisionPoolRoute(nav: LabNav, state: PoolScreenState, results: List<PoolLessonLine>?, onComplete: (LessonResult) -> Unit) {
    when (state) {
        is PoolScreenState.Playing -> {
            val env = rememberExerciseEnv(nav.app)
            val context = LocalContext.current
            val store = remember(context) { LessonProgressStore.get(context) }
            val resume = remember(state.plan) {
                LessonResumeHandle(
                    saved = store.restore(RevisionPool.RUN_ID, LessonProgressStore.shape(state.build.spec)),
                    onProgress = { store.save(it.copy(lessonId = RevisionPool.RUN_ID, pool = state.plan)) },
                    onStartOver = { store.clear(RevisionPool.RUN_ID, deleteRecordings = true) },
                )
            }
            val titleOf = remember(state.parts) { state.parts.associate { it.lessonId to it.title } }
            LessonPlayer(
                title = RevisionPool.TITLE,
                icon = RevisionPool.ICON,
                spec = state.build.spec,
                env = env,
                context = PlayerContext.Lesson("revision_pool"),
                onComplete = onComplete,
                onEnd = nav::back,
                resume = resume,
                skipHandwriting = false,
                lessonId = RevisionPool.RUN_ID,
                kicker = "${RevisionPool.lessonsLabel(state.parts.size).uppercase()} · MIXED",
                topLabel = RevisionPool.TITLE,
                sectionEveryStep = true,
                claudeTargetOf = { key ->
                    RevisionPool.sourceOf(state.build.sources, key)?.let { (src, own) ->
                        val ex = state.parts.firstOrNull { it.lessonId == src.lessonId }?.spec?.sections?.getOrNull(src.section)?.exercises?.getOrNull(src.index)
                        ex?.let { ExerciseClaudeTarget(src.lessonId, titleOf[src.lessonId].orEmpty(), own, it.type) }
                    }
                },
                focusOf = { key -> RevisionPool.sourceOf(state.build.sources, key)?.let { titleOf[it.first.lessonId] } ?: RevisionPool.TITLE },
                doneContent = { RevisionPoolDone(state.plan.round, state.waiting, results) },
                doneActions = {
                    if (state.waiting > 0 && results != null) {
                        SecondaryPill("▶ Another round", Modifier.fillMaxWidth().height(48.dp).testTag(POOL_MORE_TAG)) {
                            nav.back()
                            nav.open("/revision?round=more")
                        }
                    }
                    PrimaryPill("Done", Modifier.fillMaxWidth().height(54.dp).testTag(LESSON_DONE_TAG), onClick = nav::back)
                },
            )
        }
        PoolScreenState.Empty -> LabScreen(RevisionPool.TITLE, onBack = nav::back) {
            item {
                Column(Modifier.fillMaxWidth().padding(top = 24.dp).testTag(POOL_EMPTY_TAG), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("✓", fontSize = 48.sp, color = Palette.Good)
                    Text("Nothing to revise right now", style = MaterialTheme.typography.titleLarge, color = Lab.colors.ink)
                    Text("Revisions come back a week after a lesson with a mistake.", color = Lab.colors.muted, textAlign = TextAlign.Center)
                }
            }
        }
        PoolScreenState.Loading -> Box(Modifier.fillMaxSize().background(Lab.colors.background))
    }
}

/** The finish screen: "Today's revision done 🎉", what waits, and each lesson's outcome. */
@Composable
fun RevisionPoolDone(round: String, waiting: Int, results: List<PoolLessonLine>?) {
    val (title, line) = RevisionPool.finishLines(round, waiting)
    Column(Modifier.fillMaxWidth().padding(top = 24.dp).testTag(POOL_DONE_TAG), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(RevisionPool.ICON, fontSize = 64.sp)
        if (results == null) {
            InlineNotice("Saving your revision…")
            return@Column
        }
        Text(title, style = MaterialTheme.typography.headlineSmall, color = Lab.colors.ink, textAlign = TextAlign.Center)
        Text(line, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.testTag(POOL_LINE_TAG))
        Column(Modifier.fillMaxWidth().padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (r in results) {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
                        .border(1.dp, if (r.doneForGood) Palette.Good.copy(alpha = 0.45f) else Lab.colors.faint, RoundedCornerShape(12.dp))
                        .padding(horizontal = 14.dp, vertical = 12.dp).testTag(POOL_RESULT_TAG),
                    verticalAlignment = Alignment.Top,
                ) {
                    Text(if (r.doneForGood) "✓" else "🔁", fontSize = 17.sp, color = Palette.Good, modifier = Modifier.width(28.dp))
                    Column(Modifier.weight(1f)) {
                        Text(r.title, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                        Text(r.line, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                    }
                }
            }
        }
    }
}

const val POOL_DONE_TAG = "revision-pool-done"
const val POOL_LINE_TAG = "revision-pool-line"
const val POOL_RESULT_TAG = "revision-pool-result"
const val POOL_MORE_TAG = "revision-pool-more"
const val POOL_EMPTY_TAG = "revision-pool-empty"
