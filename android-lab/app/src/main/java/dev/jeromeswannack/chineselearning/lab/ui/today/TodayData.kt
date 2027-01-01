package dev.jeromeswannack.chineselearning.lab.ui.today

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.LessonRevision
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.api.markDailyReader
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonResult
import kotlinx.coroutines.launch
import java.time.ZoneId

/**
 * The one place mini lesson / story completions are recorded — the completion event (with its attempt, outcome and
 * recordings, through the Outbox; the outcome decides done forever vs a revision in a week), the reader's finish (read
 * once — never again), the day's reader mark (`markDailyReader`) and the homework `done` — and where the day's story is
 * asked for. The story itself is a step of Today's plan (docs/DAILY_PLAN.md).
 */
class TodayData(private val app: LabApp) {
    private val runtime get() = LessonRuntime.of(app)

    /** `completeCustomLesson` (+ upload soon): its outcome decides done forever vs a revision. Null when it couldn't be written. */
    suspend fun completeLesson(lessonId: String, result: LessonResult, source: String = "lessons_page"): LessonRevision.State? {
        val state = runCatching {
            runtime.store.complete(lessonId, result.correct, result.total, result.attempt, result.recordings, result.outcome, source = source)
        }.getOrNull()
        runtime.uploadSoon()
        return state
    }

    /** `recordReaderFinish` + the day's reader mark (+ upload soon); [how] = finish | listened. False when it couldn't be written. */
    suspend fun finishReader(readerId: String, timeSpentMs: Long, how: String = "finish"): Boolean {
        val ok = runCatching { runtime.readers.finish(readerId, timeSpentMs, how) }.isSuccess
        runtime.uploadSoon()
        if (app.online.value) app.scope.launch { runCatching { app.repo.api.markDailyReader(readerId) } }
        return ok
    }

    /** `ensureDailyReader` (once per local day): true while today's story is being written. */
    suspend fun ensureDailyReader(dueNoteIds: List<String>, nowMs: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): Boolean =
        runCatching { runtime.readers.ensureDaily(dueNoteIds, nowMs, StudyQueue.cutoff(nowMs, zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour), zone, app.online.value) }.getOrDefault(false)
}
