package dev.jeromeswannack.chineselearning.lab.data.homework

import dev.jeromeswannack.chineselearning.lab.core.ExerciseAttempt
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment
import dev.jeromeswannack.chineselearning.lab.core.HomeworkEvent
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonEntry
import kotlinx.serialization.Serializable

/**
 * 📚 The homework stack on this phone (core HomeworkStack has the rules; web services/homeworkStack.ts; docs/HOMEWORK.md
 * "Homework stack (experimental)"): every open homework lesson's exercises in ONE pool, done like flashcards. A view over
 * the existing assignments, computed from the phone's stores — offline:
 *
 * - **Sources** ([pool]): the open lesson assignments (the tutor's and self-set — /homework's To do) and the new lessons a
 *   tutor sent for long-term review (Home's "🎓 … new" rows); locked lessons and lessons not on the phone wait. Word lists,
 *   readers, links and audio lessons are not exercises: they stay under By assignment.
 * - **Saved after every answer** ([Saved] in the JsonCache under [KEY]): the stack's state and each lesson's answers until that
 *   lesson is finished — then they become one run of it through the ordinary completion (`TodayData.completeLesson`), which
 *   records its homework `done`, so the tutor sees it as before.
 */
object HomeworkStackData {
    const val KEY = "homework/stack"
    const val KIND = "homework-stack"

    @Serializable
    data class Saved(
        val state: HomeworkStack.State = HomeworkStack.State(),
        /** Each lesson's answers in the stack (attempt rows, retries numbered), until it is finished. */
        val rows: Map<String, List<ExerciseAttempt>> = emptyMap(),
        /** When each lesson's first answer in the stack was given (its attempt's started_at). */
        val started: Map<String, String> = emptyMap(),
    )

    data class Pool(val sources: List<HomeworkStack.Source>, val items: List<HomeworkStack.Item>, val lessons: Map<String, LessonEntry>)

    /** Port of loadStackSources (web services/homeworkStack.ts). */
    fun pool(assignments: List<HomeworkAssignment>, events: List<HomeworkEvent>, entries: List<LessonEntry>, today: String, skipHandwriting: Boolean): Pool {
        val lessons = entries.associateBy { it.id }
        val bySource = LinkedHashMap<String, HomeworkStack.Source>()
        fun add(lessonId: String, assignmentId: String?, due: String?, created: String) {
            val e = lessons[lessonId] ?: return
            if (e.locked) return
            val prev = bySource[lessonId]
            // Two assignments on one lesson: one source, the earliest due date.
            if (prev != null && (prev.dueDate ?: "9999") <= (due ?: "9999")) return
            bySource[lessonId] = HomeworkStack.Source(lessonId, assignmentId, due, created, HomeworkStack.exercises(e.lesson.spec, skipHandwriting))
        }
        // Open homework lessons (the tutor's and self-set): the To do list.
        val todo = Homework.sortHomeworkItems(Homework.toHomeworkItems(assignments, events, today)).todo
        for (item in todo) {
            val a = item.assignment
            if (a.kind == "lesson") add(a.target_id, a.id, a.due_date, a.created_at)
        }
        // New lessons a tutor sent for long-term review (Home's "🎓 … new" rows), never done yet.
        for (a in assignments) {
            if (a.kind != "lesson" || a.mode != "fsrs" || a.status != "active" || bySource.containsKey(a.target_id)) continue
            if (Homework.isSkipped(events.filter { it.assignment_id == a.id }, a.skipped_at)) continue
            val e = lessons[a.target_id] ?: continue
            if (!e.isNew) continue
            add(a.target_id, a.id, null, a.created_at)
        }
        val sources = bySource.values.toList()
        return Pool(sources, HomeworkStack.order(sources), lessons)
    }

    /** Exercises in the stack now (the entry's count). */
    fun count(pool: Pool, saved: Saved?): Int = HomeworkStack.reconcile(pool.items, saved?.state).queue.size

    /** The saved stack against the pool: its state reconciled, rows kept for lessons still in it. */
    fun reconcile(pool: Pool, saved: Saved?): Saved {
        val live = pool.sources.map { it.id }.toHashSet()
        return Saved(
            HomeworkStack.reconcile(pool.items, saved?.state),
            saved?.rows.orEmpty().filterKeys { it in live },
            saved?.started.orEmpty().filterKeys { it in live },
        )
    }

    /** One answer (port of applyStackAnswer): the stack moves on and the answer joins its lesson's rows. */
    fun applyAnswer(saved: Saved, items: List<HomeworkStack.Item>, item: HomeworkStack.Item, row: ExerciseAttempt, right: Boolean, nowIso: String): Pair<Saved, HomeworkStack.Answer> {
        val answer = HomeworkStack.answer(saved.state, items, item.key, right)
        val list = saved.rows[item.sourceId].orEmpty()
        // A card answered before (a miss come back) is a retry, numbered like the lesson player's.
        val prior = list.count { it.section == item.section && it.index == item.index }
        val withRetry = if (prior > 0) row.copy(retry = prior) else row
        val started = if (saved.started.containsKey(item.sourceId)) saved.started else saved.started + (item.sourceId to nowIso)
        return saved.copy(state = answer.state, rows = saved.rows + (item.sourceId to (list + withRetry)), started = started) to answer
    }

    /** The stack without a finished lesson's rows (they went into its completion). */
    fun withoutLesson(saved: Saved, lessonId: String): Saved = saved.copy(rows = saved.rows - lessonId, started = saved.started - lessonId)
}
