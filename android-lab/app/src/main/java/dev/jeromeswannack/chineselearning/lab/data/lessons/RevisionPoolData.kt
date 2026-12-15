package dev.jeromeswannack.chineselearning.lab.data.lessons

import dev.jeromeswannack.chineselearning.lab.core.Handwriting
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.LessonRevision
import dev.jeromeswannack.chineselearning.lab.core.LessonRun
import dev.jeromeswannack.chineselearning.lab.core.RetryBar
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.core.RevisionPoolSummary

/**
 * Today's revision on this phone (core RevisionPool has the rules; web services/revisionPool.ts): the mini lesson
 * revisions due, pooled into one box of about "Revision a day" minutes, computed from the lessons and their runs on the
 * phone — offline, the same as on the web. Home's card shows it as one row ([summary]); `/revision` plays it
 * ([planFor] + [RevisionPool.build]) as one mixed run saved under [RevisionPool.RUN_ID] with its plan.
 */
object RevisionPoolData {
    data class State(
        val lessons: List<RevisionPool.Lesson>,
        val entries: Map<String, LessonEntry>,
        /** Each lesson's revision keys (as of the start of the study day, or now). */
        val keys: Map<String, List<String>>,
        /** A pool run half-done on this phone, with its plan. */
        val saved: SavedLessonRun?,
        val day: String,
        /** The revision those keys belong to: its latest run's id and when it fell due (the 📚 stack's revision cards). */
        val revisions: Map<String, Revision> = emptyMap(),
    )

    data class Revision(val runId: String, val dueMs: Long)

    /** Every lesson as the pool sees it; [covered] = lessons with an open homework row of their own. */
    fun load(entries: List<LessonEntry>, covered: Set<String>, saved: SavedLessonRun?, dayStartMs: Long, cutoffMs: Long, day: String, skipHandwriting: Boolean): State {
        val lessons = ArrayList<RevisionPool.Lesson>()
        val keys = HashMap<String, List<String>>()
        val revisions = HashMap<String, Revision>()
        fun before(at: String) = runCatching { Js.parseDate(at) }.getOrNull()?.let { it < dayStartMs } ?: false
        for (e in entries) {
            if (e.id in covered || e.locked) continue
            val ignore = if (skipHandwriting) Handwriting.handwritingKeys(e.lesson.spec) else emptyList()
            val now = e.learn
            // The state at the start of the study day: its runs before then (the old Done-for-good marks are in `now`).
            val start = LessonRevision.state(e.runs.filter { before(it.at) }, emptyList(), ignore)
            val dueBefore = LessonRevision.isDue(start, cutoffMs)
            val dueNow = LessonRevision.isDue(now, cutoffMs)
            if (!dueBefore && !dueNow) continue
            val st = if (dueBefore) start else now
            val k = LessonRevision.revisionKeys(st, LessonRun.steps(e.lesson.spec, null, skipHandwriting), e.id)
            val steps = LessonRun.steps(e.lesson.spec, k, skipHandwriting)
            keys[e.id] = k
            revisions[e.id] = Revision(st.lastRunId ?: "", st.dueMs ?: 0L)
            lessons += RevisionPool.Lesson(
                id = e.id,
                dueMs = if (dueBefore) start.dueMs else null,
                dueNow = dueNow,
                ranToday = e.runs.any { !before(it.at) },
                seconds = RevisionPool.stepSeconds(steps.map { it.type }),
                questions = k.size,
            )
        }
        val savedRun = saved?.takeIf { it.pool != null && LessonRun.canResume(it.lessonId, it.shape, it.state, RevisionPool.RUN_ID, it.shape) }
        return State(lessons, entries.associateBy { it.id }, keys, savedRun, day, revisions)
    }

    fun poolFor(state: State, minutes: Int): RevisionPool.Pool = RevisionPool.today(state.lessons, minutes, state.day)

    /** A plan's lessons as the run's parts (lessons no longer on the phone are left out). */
    fun parts(state: State, plan: RevisionPool.Plan): List<RevisionPool.Part> = plan.lessons.mapNotNull { l ->
        val e = state.entries[l.id] ?: return@mapNotNull null
        RevisionPool.Part(e.id, e.lesson.title.ifBlank { e.lesson.spec.title }, e.lesson.icon ?: e.lesson.spec.icon, e.lesson.spec, l.keys)
    }

    /** What /revision plays: the run in progress, else today's box (or, "more", another round). Null = nothing. */
    fun planFor(state: State, minutes: Int, round: String): RevisionPool.Plan? {
        state.saved?.pool?.let { return it }
        val pool = poolFor(state, minutes)
        val ids = if (round == "more") RevisionPool.nextRound(state.lessons, pool, minutes) else pool.todo
        // Today's box already done: the next round instead of nothing.
        val pick = if (ids.isNotEmpty()) ids else if (round == "today") RevisionPool.nextRound(state.lessons, pool, minutes) else emptyList()
        if (pick.isEmpty()) return null
        return RevisionPool.Plan(state.day, if (ids.isNotEmpty()) round else "more", pick.map { RevisionPool.PlanLesson(it, state.keys[it].orEmpty()) })
    }

    /** Revisions still waiting after a plan (the finish screen's "N more waiting"). */
    fun waitingAfter(state: State, minutes: Int, plan: RevisionPool.Plan): Int {
        val pool = poolFor(state, minutes)
        val inPlan = plan.lessons.map { it.id }.toHashSet()
        return (pool.todo + pool.waiting).filter { it !in inPlan }.toSet().size
    }

    /** Home's row (core HomeHomework.poolRow); null = no row today. */
    fun summary(state: State, minutes: Int, skipHandwriting: Boolean): RevisionPoolSummary? {
        val pool = poolFor(state, minutes)
        val saved = state.saved
        val plan = saved?.pool
        if (saved != null && plan != null) {
            val inPlan = plan.lessons.map { it.id }.toHashSet()
            val parts = parts(state, plan)
            val build = RevisionPool.build(parts, skipHandwriting)
            val bar: RetryBar? = if (LessonRun.shape(build.spec) == saved.shape)
                LessonRun.savedRunBar(saved.lessonId, saved.shape, saved.state, saved.keys, RevisionPool.RUN_ID, build.spec.sections.map { s -> s.exercises.map { it.type } }, false)
            else null
            val seconds = parts.sumOf { p -> state.lessons.firstOrNull { it.id == p.lessonId }?.seconds ?: 0 }
            return RevisionPoolSummary(parts.size, seconds, (pool.todo + pool.waiting).filter { it !in inPlan }.toSet().size, true, bar)
        }
        if (pool.todo.isEmpty() && pool.waiting.isEmpty()) return null
        return RevisionPoolSummary(pool.todo.size, pool.seconds, pool.waiting.size, false, null)
    }
}
