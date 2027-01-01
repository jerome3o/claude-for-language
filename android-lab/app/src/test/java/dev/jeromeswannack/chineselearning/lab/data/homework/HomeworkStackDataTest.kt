package dev.jeromeswannack.chineselearning.lab.data.homework

import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.ExerciseAttempt
import dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment
import dev.jeromeswannack.chineselearning.lab.core.HomeworkEvent
import dev.jeromeswannack.chineselearning.lab.core.LessonRevision
import dev.jeromeswannack.chineselearning.lab.core.LessonSection
import dev.jeromeswannack.chineselearning.lab.core.OralExpressionExercise
import dev.jeromeswannack.chineselearning.lab.data.api.CustomLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.LessonCompletionDto
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonEntry
import dev.jeromeswannack.chineselearning.lab.data.lessons.RevisionPoolData
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonSamples
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** 📚 The homework stack from the phone's stores (web services/homeworkStack.ts): which lessons, their order, answers kept. */
class HomeworkStackDataTest {
    private val today = "2026-12-10"
    private val spec = CustomLessonSpec("把字句", sections = listOf(LessonSection(exercises = listOf(
        LessonSamples.note, LessonSamples.choice, OralExpressionExercise("Talk for a minute about your weekend."), LessonSamples.translate,
    ))))

    private fun entry(id: String, done: Boolean = false): LessonEntry {
        val dtos = if (done) listOf(LessonCompletionDto("$id-c", id, 2, 2, "2026-12-01T10:00:00Z", outcome = LessonRevision.Outcome(listOf("s0e1", "s0e3"), emptyList()))) else emptyList()
        val records = dtos.map { LessonRevision.RunRecord(it.id, it.completedAt, it.outcome, it.rating) }
        return LessonEntry(CustomLessonDto(id, id, null, "🧩", "chat", "active", "2026-11-01T00:00:00Z", null, spec, dtos), records, LessonRevision.state(records))
    }

    private fun lesson(id: String, target: String, mode: String = "one_off", due: String? = null, created: String = "2026-12-01T00:00:00Z", status: String = "active") =
        HomeworkAssignment(id = id, kind = "lesson", target_id = target, mode = mode, due_date = due, created_at = created, status = status, title = target)

    @Test
    fun poolsOpenLessonHomeworkOldestFirstWithoutNotesOrTalkForAMinute() {
        val assignments = listOf(
            lesson("a1", "later", due = "2026-12-12"),
            lesson("a2", "first", due = "2026-12-08"),
            lesson("a3", "sent", mode = "fsrs"),
            lesson("a4", "sent-done", mode = "fsrs"),
            lesson("a5", "finished", due = "2026-12-01", status = "done"),
            HomeworkAssignment(id = "d1", kind = "deck", target_id = "deck", mode = "one_off", due_date = "2026-12-01"),
        )
        val entries = listOf(entry("later"), entry("first"), entry("sent"), entry("sent-done", done = true), entry("finished"))
        val pool = HomeworkStackData.pool(assignments, emptyList(), entries, today, skipHandwriting = false)
        assertEquals(listOf("first", "later", "sent"), pool.sources.map { it.id })
        // Notes and oral_expression are not cards: 2 a lesson.
        assertEquals(listOf("first#s0e1", "later#s0e1", "sent#s0e1", "first#s0e3", "later#s0e3", "sent#s0e3"), pool.items.map { it.key })
        assertEquals(6, HomeworkStackData.summary(pool, null).count)
    }

    @Test
    fun skippedHomeworkIsLeftOut() {
        val assignments = listOf(lesson("a1", "x", due = "2026-12-10"))
        val skip = HomeworkEvent(id = "e1", assignment_id = "a1", item_id = "x", result = "skip", created_at = "2026-12-09T10:00:00Z")
        val pool = HomeworkStackData.pool(assignments, listOf(skip), listOf(entry("x")), today, false)
        assertEquals(emptyList(), pool.items)
    }

    @Test
    fun answersAreKeptPerLessonAndAMissComingBackIsARetry() {
        val pool = HomeworkStackData.pool(listOf(lesson("a1", "x", due = "2026-12-10")), emptyList(), listOf(entry("x")), today, false)
        var saved = HomeworkStackData.reconcile(pool, null)
        val first = pool.items[0]
        val row = ExerciseAttempt(first.section, first.index, first.type, correct = false, points = 0, maxPoints = 1, durationMs = 1000)
        val (s1, a1) = HomeworkStackData.applyAnswer(saved, pool.items, first, row, right = false, nowIso = "2026-12-10T10:00:00Z")
        assertEquals(1, a1.backIn)
        saved = s1
        val second = pool.items[1]
        saved = HomeworkStackData.applyAnswer(saved, pool.items, second, row.copy(section = second.section, index = second.index, type = second.type, correct = true, points = 1), true, "2026-12-10T10:01:00Z").first
        val (s3, a3) = HomeworkStackData.applyAnswer(saved, pool.items, first, row.copy(correct = true, points = 1), true, "2026-12-10T10:02:00Z")
        assertEquals("x", a3.completed)
        assertEquals(listOf(null, null, 1), s3.rows["x"]!!.map { it.retry })
        assertEquals("2026-12-10T10:00:00Z", s3.started["x"])
        assertEquals(emptyMap(), HomeworkStackData.withoutLesson(s3, "x").rows)
    }

    /** A lesson run on 1 Dec with s0e1 missed: its revision is due on the 8th. */
    private fun revisionEntry(id: String, runAt: String = "2026-12-01T10:00:00Z"): LessonEntry {
        val dtos = listOf(LessonCompletionDto("$id-run", id, 1, 2, runAt, outcome = LessonRevision.Outcome(listOf("s0e1", "s0e3"), listOf("s0e1"))))
        val records = dtos.map { LessonRevision.RunRecord(it.id, it.completedAt, it.outcome, it.rating) }
        return LessonEntry(CustomLessonDto(id, id, null, "🧩", "chat", "active", "2026-11-01T00:00:00Z", null, spec, dtos), records, LessonRevision.state(records))
    }

    private val dayStart = Js.parseDate("2026-12-10T04:00:00Z")
    private val cutoff = Js.parseDate("2026-12-11T03:59:59Z")

    private fun revisionState(entries: List<LessonEntry>, covered: Set<String> = emptySet()) =
        RevisionPoolData.load(entries, covered, null, dayStart, cutoff, today, skipHandwriting = false)

    @Test
    fun revisionsDueBecomeGreenCardsAfterTheHomework() {
        val entries = listOf(entry("hw"), revisionEntry("rev"), entry("fresh"))
        val assignments = listOf(lesson("a1", "hw", due = "2026-12-10"))
        val pool = HomeworkStackData.pool(assignments, emptyList(), entries, today, false, revisionState(entries, setOf("hw")))
        val rev = pool.sources.single { it.revision }
        assertEquals("rev", rev.lessonId)
        assertEquals("rev@rev-run", rev.id)
        assertTrue(rev.exercises.any { it.section == 0 && it.index == 1 }, "the missed one is in its revision")
        assertTrue(rev.exercises.none { it.type == "oral_expression" }, "never talk-for-a-minute")
        val revItems = pool.items.filter { it.revision }
        assertTrue(revItems.isNotEmpty() && revItems.all { it.lessonId == "rev" && it.key.startsWith("rev@rev-run#") })
        assertEquals(pool.revisionKeys["rev@rev-run"], revisionState(entries).keys["rev"])
        // Up to N a day join, spread through the homework; Off = none.
        val on = HomeworkStackData.reconcile(pool, null, revisions = 1, day = today)
        assertEquals(1, on.state.queue.count { k -> revItems.any { it.key == k } })
        assertEquals(HomeworkStack.Counts(2, 0, 1), HomeworkStack.counts(on.state, pool.items))
        assertEquals(2, HomeworkStackData.summary(pool, null, revisions = 0, day = today).count)
    }

    @Test
    fun aLessonWithOpenHomeworkOrInATodaysRevisionRunIsNotARevisionCard() {
        val entries = listOf(revisionEntry("rev"))
        val assignments = listOf(lesson("a1", "rev", due = "2026-12-10"))
        val covered = HomeworkStackData.covered(assignments, emptyList(), today)
        assertEquals(setOf("rev"), covered)
        val pool = HomeworkStackData.pool(assignments, emptyList(), entries, today, false, revisionState(entries, covered))
        assertTrue(pool.items.none { it.revision })
        assertTrue(pool.items.isNotEmpty(), "it is in the stack as homework")
        val st = revisionState(entries)
        val running = st.copy(saved = dev.jeromeswannack.chineselearning.lab.data.lessons.SavedLessonRun(
            lessonId = dev.jeromeswannack.chineselearning.lab.core.RevisionPool.RUN_ID,
            shape = "",
            state = dev.jeromeswannack.chineselearning.lab.core.LessonRun.NEW_RUN,
            startedAt = 0L,
            savedAt = 0L,
            pool = dev.jeromeswannack.chineselearning.lab.core.RevisionPool.Plan(today, "today", listOf(dev.jeromeswannack.chineselearning.lab.core.RevisionPool.PlanLesson("rev", listOf("s0e1")))),
        ))
        assertTrue(HomeworkStackData.revisionSources(running, false).first.isEmpty())
    }

    @Test
    fun aRevisionRunTodayIsNotOffered() {
        val entries = listOf(revisionEntry("rev", runAt = "2026-12-10T09:00:00Z"))
        assertNull(HomeworkStackData.revisionSources(revisionState(entries), false).first.firstOrNull())
    }
}
