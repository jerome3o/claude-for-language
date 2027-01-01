package dev.jeromeswannack.chineselearning.lab.ui.plan

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore
import dev.jeromeswannack.chineselearning.lab.data.study.SessionCountsBus
import dev.jeromeswannack.chineselearning.lab.ui.home.TodayCounts
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeHomeworkViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.withContext
import java.time.ZoneId

/** Today's plan as it stands (web components/plan/usePlanView.ts). [cardsLeft] = flashcards left today; null = not known yet. */
@Composable
fun rememberPlanView(app: LabApp, cardsLeft: Int?): DailyPlan.View {
    val state by DailyPlanStore.state.collectAsStateWithLifecycle()
    LifecycleResumeEffect(Unit) {
        DailyPlanStore.refreshDay()
        onPauseOrDispose { }
    }
    // The homework stack's count as Home's homework card has it (on Home it is the same view model).
    val homework: HomeHomeworkViewModel = viewModel(factory = HomeHomeworkViewModel.Factory(app))
    val hw by homework.ui.collectAsStateWithLifecycle()
    val exercises = if (hw.loaded) hw.stack.count else null
    val story = rememberStory(app, state.day.day)
    return remember(state.plan, state.day, cardsLeft, exercises, story) {
        DailyPlan.view(state.plan.steps, state.day, DailyPlan.Facts(cardsLeft, exercises, story))
    }
}

/** The day's story: the first unread reader of the queue, none once one was read today. */
@Composable
private fun rememberStory(app: LabApp, day: String): DailyPlan.Story? {
    val story by produceState<DailyPlan.Story?>(null, app, day) {
        val readers = LessonRuntime.of(app).readers
        app.safely("plan story") {
            readers.observe().collectLatest {
                value = withContext(Dispatchers.Default) {
                    val now = System.currentTimeMillis()
                    val zone = ZoneId.systemDefault()
                    readers.todaysReader(now, StudyQueue.cutoff(now, zone, StudyDayClock.rolloverHour), zone)?.reader
                }?.let { r -> DailyPlan.Story(r.titleEnglish.ifBlank { r.titleChinese }, "/readers/${r.id}") }
            }
        }
    }
    return story
}

/** Flashcards left today over all decks, as Home counts them; null until counted. */
@Composable
fun rememberCardsLeft(app: LabApp): Int? {
    val version by app.repo.dataVersion.collectAsState()
    val seed = remember { SessionCountsBus.latest.value?.takeIf { it.deckId == null && it.day == StudyDayClock.todayKey() }?.remaining?.total }
    val left by produceState(seed, app, version) {
        app.safely("plan cards") { withContext(Dispatchers.IO) { TodayCounts.compute(app).total } }?.let { value = it }
    }
    return left
}
