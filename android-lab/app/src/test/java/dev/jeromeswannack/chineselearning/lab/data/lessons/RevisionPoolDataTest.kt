package dev.jeromeswannack.chineselearning.lab.data.lessons

import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.LessonRevision
import dev.jeromeswannack.chineselearning.lab.core.LessonRun
import dev.jeromeswannack.chineselearning.lab.core.LessonSection
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.data.api.CustomLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.LessonCompletionDto
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonSamples
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Today's revision from the phone's lessons (web services/revisionPool.ts): the box, the row, the plan, a run in progress. */
class RevisionPoolDataTest {
    private val day = "2026-12-09"
    private val dayStart = Js.parseDate("2026-12-09T12:00:00.000Z")
    private val cutoff = Js.parseDate("2026-12-10T11:59:59.999Z")
    private val spec = CustomLessonSpec("把字句", sections = listOf(LessonSection(exercises = listOf(LessonSamples.note, LessonSamples.choice, LessonSamples.translate))))

    private fun entry(id: String, runs: List<Pair<String, List<String>>>, locked: Boolean = false): LessonEntry {
        val dtos = runs.mapIndexed { i, (at, missed) -> LessonCompletionDto("$id-c$i", id, 1, 2, at, outcome = LessonRevision.Outcome(listOf("s0e1", "s0e2"), missed)) }
        val records = dtos.map { LessonRevision.RunRecord(it.id, it.completedAt, it.outcome, it.rating) }
        return LessonEntry(CustomLessonDto(id, id, null, "🧩", "chat", "active", "2026-11-01T00:00:00Z", null, spec, dtos), records, LessonRevision.state(records))
    }

    @Test
    fun boxSummaryAndPlan() {
        val entries = listOf(
            entry("old", listOf("2026-11-30T10:00:00Z" to listOf("s0e1"))),
            entry("newer", listOf("2026-12-01T10:00:00Z" to listOf("s0e2"))),
            entry("homework", listOf("2026-11-29T10:00:00Z" to listOf("s0e1"))),
            entry("fine", listOf("2026-11-29T10:00:00Z" to emptyList())),
        )
        val state = RevisionPoolData.load(entries, setOf("homework"), null, dayStart, cutoff, day, skipHandwriting = false)
        assertEquals(listOf("old", "newer"), state.lessons.map { it.id })
        val summary = assertNotNull(RevisionPoolData.summary(state, 20, false))
        assertEquals(2, summary.lessons)
        assertEquals(0, summary.waiting)
        val plan = assertNotNull(RevisionPoolData.planFor(state, 20, "today"))
        assertEquals(listOf("old", "newer"), plan.lessons.map { it.id })
        assertEquals("today", plan.round)
        val build = RevisionPool.build(RevisionPoolData.parts(state, plan))
        assertEquals(listOf("🧩 old", "🧩 newer", "🧩 old", "🧩 newer"), build.spec.sections.map { it.title })
    }

    @Test
    fun doneTodayStaysInTheBoxAndOthersWait() {
        val entries = listOf(
            // Revised today (after the day started): done for today, back in a week.
            entry("a", listOf("2026-11-30T10:00:00Z" to listOf("s0e1"), "2026-12-09T15:00:00Z" to listOf("s0e2"))),
            entry("b", listOf("2026-12-01T10:00:00Z" to listOf("s0e2"))),
        )
        val state = RevisionPoolData.load(entries, emptySet(), null, dayStart, cutoff, day, skipHandwriting = false)
        val pool = RevisionPoolData.poolFor(state, 1)
        assertEquals(listOf("a"), pool.box)
        assertEquals(emptyList(), pool.todo)
        assertEquals(listOf("b"), pool.waiting)
        val summary = assertNotNull(RevisionPoolData.summary(state, 1, false))
        assertEquals(0, summary.lessons)
        assertEquals(1, summary.waiting)
        // Opening /revision with today's box done plays another round.
        assertEquals("more", RevisionPoolData.planFor(state, 1, "today")?.round)
    }

    @Test
    fun aRunInProgressContinuesItsPlan() {
        val entries = listOf(entry("a", listOf("2026-11-30T10:00:00Z" to listOf("s0e1"))), entry("b", listOf("2026-12-01T10:00:00Z" to listOf("s0e2"))))
        val plan = RevisionPool.Plan("2026-12-08", "today", listOf(RevisionPool.PlanLesson("b", listOf("s0e2"))))
        val build = RevisionPool.build(RevisionPoolData.parts(RevisionPoolData.load(entries, emptySet(), null, dayStart, cutoff, day, false), plan))
        val saved = SavedLessonRun(RevisionPool.RUN_ID, LessonRun.shape(build.spec), state = LessonRun.State(pos = 1), startedAt = 0, savedAt = 0, pool = plan)
        val state = RevisionPoolData.load(entries, emptySet(), saved, dayStart, cutoff, day, false)
        assertEquals(plan, RevisionPoolData.planFor(state, 20, "today"))
        val summary = assertNotNull(RevisionPoolData.summary(state, 20, false))
        assertTrue(summary.inProgress)
        assertEquals(1, summary.lessons)
        assertNotNull(summary.bar)
        // Nothing due at all → no row.
        assertNull(RevisionPoolData.summary(RevisionPoolData.load(listOf(entry("x", listOf("2026-12-05T10:00:00Z" to listOf("s0e1")))), emptySet(), null, dayStart, cutoff, day, false), 20, false))
    }
}
