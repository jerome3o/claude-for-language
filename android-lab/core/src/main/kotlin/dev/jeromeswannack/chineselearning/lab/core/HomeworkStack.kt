package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.Serializable

/*
 * 📚 THE HOMEWORK STACK (experimental) — port of shared/homework/stack.ts, parity-tested
 * (parity/fixtures/homework-stack.ts → HomeworkStackParityTest; docs/HOMEWORK.md "Homework stack (experimental)").
 *
 * Every open homework lesson's exercises in ONE pool, done like flashcards: no notes (the explanation on demand, with
 * Explain), no "talk for a minute" (oral_expression); the oldest 3 lessons interleaved one exercise at a time, each in
 * its own order; a miss comes back 3–10 cards later ([retryGap], at the end when fewer remain) and is done once answered
 * right; "Later ›" puts a card at the bottom. Up to "Revisions in the homework stack a day" (default 5) exercises of the
 * mini lesson revisions due join each study day as green cards ([revisionSource], [revisionItems], [reconcile]). When
 * every card of a lesson (or of a lesson's revision) is right, the app records that lesson's completion through the
 * ordinary path, so its assignment completes / its revision is scheduled as before. Counts: [counts].
 */
object HomeworkStack {
    /** Port of STACK_HIDDEN_TYPES: free speaking, "talk for a minute". */
    val HIDDEN_TYPES = listOf("oral_expression")
    /** Port of STACK_RETRY_MIN / STACK_RETRY_MAX. */
    const val RETRY_MIN = 3
    const val RETRY_MAX = 10
    /** Port of STACK_WINDOW. */
    const val WINDOW = 3
    /** Port of HOMEWORK_STACK_ROUTE. */
    const val ROUTE = "/homework-stack"
    const val ICON = "📚"
    const val TITLE = "Homework stack"

    /** Port of StackExercise. */
    data class Exercise(val section: Int, val index: Int, val type: String)

    /** Port of StackSource. [lessonId] null = [id]; [revision] = a mini lesson revision due (green cards). */
    data class Source(
        val id: String,
        val assignmentId: String?,
        val dueDate: String?,
        val createdAt: String,
        val exercises: List<Exercise>,
        val lessonId: String? = null,
        val revision: Boolean = false,
        /** Its assignment's levels (HomeworkPriorities). */
        val priorities: Map<String, String>? = null,
    )

    /** Port of StackItem. */
    data class Item(
        val key: String,
        val sourceId: String,
        val assignmentId: String?,
        val section: Int,
        val index: Int,
        val type: String,
        val lessonId: String = sourceId,
        val revision: Boolean = false,
        /** How much it matters (null = no level set: as medium). */
        val level: String? = null,
    )

    private fun itemOf(s: Source, ex: Exercise, revision: Boolean = s.revision) =
        Item(itemKey(s.id, ex.section, ex.index), s.id, s.assignmentId, ex.section, ex.index, ex.type, s.lessonId ?: s.id, revision, if (revision) null else HomeworkPriorities.of(s.priorities, ex.section, ex.index))

    /** Port of stackHides. */
    fun hides(type: String): Boolean = type in HIDDEN_TYPES

    /** Port of stackExercises over exercise types per section. */
    fun exercisesOfTypes(sections: List<List<String>>, skipHandwriting: Boolean = false): List<Exercise> =
        LessonRun.stepsOfTypes(sections, null, skipHandwriting)
            .filter { it.scored && !hides(it.type) }
            .map { Exercise(it.section, it.index, it.type) }

    /** Port of stackExercises. */
    fun exercises(spec: CustomLessonSpec, skipHandwriting: Boolean = false): List<Exercise> =
        exercisesOfTypes(spec.sections.map { s -> s.exercises.map { it.type } }, skipHandwriting)

    /** Port of stackItemKey. */
    fun itemKey(sourceId: String, section: Int, index: Int): String = "$sourceId#${LessonRun.exerciseKey(section, index)}"

    /** Port of stackExerciseKey. */
    fun exerciseKey(itemKey: String): String {
        val i = itemKey.lastIndexOf('#')
        return if (i < 0) itemKey else itemKey.substring(i + 1)
    }

    /** Port of compareStackSources. */
    val sourceOrder: Comparator<Source> = Comparator { a, b ->
        val d = Homework.compareDue(a.dueDate, b.dueDate)
        if (d != 0) return@Comparator d
        val c = a.createdAt.compareTo(b.createdAt).coerceIn(-1, 1)
        if (c != 0) return@Comparator c
        a.id.compareTo(b.id).coerceIn(-1, 1)
    }

    /** Port of stackOrder. */
    fun order(sources: List<Source>, window: Int = WINDOW): List<Item> {
        val w = Math.max(1, window)
        class Cursor(val s: Source) { var next = 0 }
        val waiting = ArrayDeque(sources.filter { it.exercises.isNotEmpty() }.sortedWith(sourceOrder).map { Cursor(it) })
        val out = ArrayList<Item>()
        var active = ArrayList<Cursor>()
        while (active.size < w && waiting.isNotEmpty()) active += waiting.removeFirst()
        while (active.isNotEmpty()) {
            val still = ArrayList<Cursor>()
            for (a in active) {
                val ex = a.s.exercises[a.next++]
                out += itemOf(a.s, ex)
                if (a.next < a.s.exercises.size) still += a
            }
            active = still
            while (active.size < w && waiting.isNotEmpty()) active += waiting.removeFirst()
        }
        return out
    }

    // ============ Revisions (green cards) ============

    /** Port of STACK_REVISIONS_DEFAULT / _MAX / _OFF / _CHOICES. */
    const val REVISIONS_DEFAULT = 5
    const val REVISIONS_MAX = 50
    const val REVISIONS_OFF = 0
    val REVISIONS_CHOICES = listOf(3, 5, 10, 20)

    /** Port of isStackRevisionsChoice (a whole number 0…[REVISIONS_MAX]). */
    fun isRevisionsChoice(v: Int?): Boolean = v != null && v in 0..REVISIONS_MAX

    /** Port of stackRevisionsADay: the stored value (null = default) as a count; 0 = Off. */
    fun revisionsADay(stored: Int?): Int = if (isRevisionsChoice(stored)) stored!! else REVISIONS_DEFAULT

    /** Port of stackRevisionsLabel. */
    fun revisionsLabel(n: Int): String = if (n == REVISIONS_OFF) "Off" else "$n a day"

    /** Port of stackRevisionsSummary. */
    fun revisionsSummary(n: Int): String =
        if (n == REVISIONS_OFF) "Off — the stack holds homework only. Revisions stay in Today's revision."
        else "Up to $n ${if (n == 1) "exercise" else "exercises"} a day from your lesson revisions join the 📚 Homework stack as green cards, most overdue first. A lesson's revision counts once all of its cards are right."

    /** Port of StackRevisionLesson. */
    data class RevisionLesson(val lessonId: String, val runId: String, val dueMs: Long, val keys: List<String>)

    /** Port of stackRevisionSourceId. */
    fun revisionSourceId(lessonId: String, runId: String): String = "$lessonId@$runId"

    /** Port of stackRevisionSource over exercise types per section. */
    fun revisionSourceOfTypes(lesson: RevisionLesson, sections: List<List<String>>, skipHandwriting: Boolean = false): Source = Source(
        id = revisionSourceId(lesson.lessonId, lesson.runId),
        assignmentId = null,
        dueDate = null,
        createdAt = Js.toIsoString(Math.max(0L, lesson.dueMs)),
        exercises = LessonRun.stepsOfTypes(sections, lesson.keys, skipHandwriting)
            .filter { it.scored && !hides(it.type) }
            .map { Exercise(it.section, it.index, it.type) },
        lessonId = lesson.lessonId,
        revision = true,
    )

    /** Port of stackRevisionSource. */
    fun revisionSource(lesson: RevisionLesson, spec: CustomLessonSpec, skipHandwriting: Boolean = false): Source =
        revisionSourceOfTypes(lesson, spec.sections.map { s -> s.exercises.map { it.type } }, skipHandwriting)

    /** Port of stackRevisionItems: most overdue lesson first, each lesson's cards in its own order. */
    fun revisionItems(sources: List<Source>): List<Item> =
        sources.filter { it.exercises.isNotEmpty() }.sortedWith(sourceOrder).flatMap { s -> s.exercises.map { itemOf(s, it, revision = true) } }

    /** Port of spreadIn: [fresh] spread evenly through [queue]. */
    fun spreadIn(queue: List<String>, fresh: List<String>): List<String> {
        val out = ArrayList<String>(queue.size + fresh.size)
        val n = queue.size
        val m = fresh.size
        var qi = 0
        for (j in 0 until m) {
            val upto = ((j + 1).toLong() * n / (m + 1)).toInt()
            while (qi < upto) out += queue[qi++]
            out += fresh[j]
        }
        while (qi < n) out += queue[qi++]
        return out
    }

    // ============ Where the stack stands ============

    /** Port of StackState. A stack saved before Dec 2026 (misses / offered) loads: unknown keys are ignored. */
    @Serializable
    data class State(
        val queue: List<String> = emptyList(),
        val done: List<String> = emptyList(),
        val missed: List<String> = emptyList(),
        val answered: Int = 0,
        val rev_day: String = "",
        val rev_taken: Int = 0,
    )

    private fun uniq(list: List<String>): List<String> = LinkedHashSet(list).toList()

    /** Port of prioritiseQueue: new homework cards high → medium → low; missed and revision cards keep their places; set-aside ones leave. */
    fun prioritise(queue: List<String>, items: List<Item>, missed: List<String>): List<String> {
        val byKey = items.associateBy { it.key }
        val held = missed.toHashSet()
        val left = queue.filter { byKey[it]?.level != HomeworkPriorities.LATER }
        fun moves(k: String) = k !in held && byKey[k]?.revision != true
        val sorted = left.filter(::moves).sortedBy { HomeworkPriorities.rank(byKey[it]?.level) }.iterator()
        return left.map { if (moves(it)) sorted.next() else it }
    }

    /** Port of StackSummary: cards to do, how many of them matter most, how many are set aside. */
    data class Summary(val count: Int = 0, val high: Int = 0, val setAside: Int = 0)

    /** Port of stackSummary. */
    fun summary(state: State, items: List<Item>): Summary {
        val queued = state.queue.toHashSet()
        val done = state.done.toHashSet()
        return Summary(state.queue.size, items.count { it.level == HomeworkPriorities.HIGH && it.key in queued }, items.count { it.level == HomeworkPriorities.LATER && it.key !in done })
    }

    /** Port of stackPriorityLine; null when no levels are set. */
    fun priorityLine(s: Summary): String? = listOfNotNull(
        if (s.high > 0) "⭐ ${s.high} important ${if (s.high == 1) "one" else "ones"} first" else null,
        if (s.setAside > 0) "${s.setAside} set aside" else null,
    ).takeIf { it.isNotEmpty() }?.joinToString(" · ")

    /** Port of stackBringBackLabel. */
    fun bringBackLabel(n: Int): String = "Bring back $n set-aside ${if (n == 1) "exercise" else "exercises"}"

    /** Port of reconcileStack ([revisions] = "Revisions in the homework stack a day", [day] = the study day). */
    fun reconcile(items: List<Item>, saved: State?, revisions: Int = REVISIONS_DEFAULT, day: String = ""): State {
        val cap = Math.max(0, Math.min(REVISIONS_MAX, revisions))
        val pool = if (cap > 0) items else items.filter { !it.revision }
        val keys = pool.map { it.key }.toHashSet()
        val s = saved ?: State()
        val done = uniq(s.done.filter { it in keys })
        val doneSet = done.toHashSet()
        val queue = ArrayList(uniq(s.queue.filter { it in keys && it !in doneSet }))
        val inQueue = queue.toHashSet()
        for (it in pool) if (!it.revision && it.key !in inQueue && it.key !in doneSet) queue += it.key
        val revKeys = pool.filter { it.revision }.map { it.key }.toHashSet()
        val taken = if (s.rev_day == day) Math.max(0, s.rev_taken) else 0
        val ordered = prioritise(queue, pool, s.missed)
        val waiting = ordered.count { it in revKeys }
        val room = Math.max(0, Math.min(cap - taken, cap - waiting))
        val fresh = pool.filter { it.revision && it.key !in inQueue && it.key !in doneSet }.take(room).map { it.key }
        val merged = spreadIn(ordered, fresh)
        val queued = merged.toHashSet()
        return State(
            queue = merged,
            done = done,
            missed = uniq(s.missed.filter { it in queued }),
            answered = Math.max(0, s.answered),
            rev_day = day,
            rev_taken = taken + fresh.size,
        )
    }

    /** Port of StackCounts: blue new · red missed and coming back · green revision. */
    data class Counts(val new: Int, val missed: Int, val revision: Int)

    /** Port of stackCounts. */
    fun counts(state: State, items: List<Item>): Counts {
        val rev = items.filter { it.revision }.map { it.key }.toHashSet()
        val missed = state.missed.toHashSet()
        var n = 0
        var m = 0
        var r = 0
        for (k in state.queue) when {
            k in missed -> m++
            k in rev -> r++
            else -> n++
        }
        return Counts(n, m, r)
    }

    /** Port of stackCurrent. */
    fun current(state: State): String? = state.queue.firstOrNull()

    /** Port of stackSourceDone. */
    fun sourceDone(state: State, items: List<Item>, sourceId: String): Boolean {
        val mine = items.filter { it.sourceId == sourceId }
        if (mine.isEmpty()) return false
        val done = state.done.toHashSet()
        return mine.all { it.key in done }
    }

    /** Port of StackAnswer. */
    data class Answer(val state: State, val completed: String?, val backIn: Int?, val atEnd: Boolean)

    /** Port of stackRetryGap: [RETRY_MIN]–[RETRY_MAX] from an FNV-1a hash of the card and the answer count. */
    fun retryGap(key: String, answered: Int): Int {
        val span = RETRY_MAX - RETRY_MIN + 1
        return RETRY_MIN + (LessonRevision.fnv1a32("$key|${Math.max(0, answered)}") % span).toInt()
    }

    /** Port of answerStack. */
    fun answer(state: State, items: List<Item>, key: String, right: Boolean): Answer {
        if (key !in state.queue) return Answer(state, null, null, false)
        val item = items.firstOrNull { it.key == key }
        val sourceId = item?.sourceId ?: ""
        val rest = state.queue.filter { it != key }
        if (right) {
            val next = state.copy(
                queue = rest,
                done = if (key in state.done) state.done else state.done + key,
                missed = state.missed.filter { it != key },
                answered = state.answered + 1,
            )
            val completed = if (item != null && sourceDone(next, items, sourceId)) sourceId else null
            return Answer(next, completed, null, false)
        }
        val gap = retryGap(key, state.answered)
        val pos = Math.min(gap, rest.size)
        val queue = rest.subList(0, pos) + key + rest.subList(pos, rest.size)
        val next = state.copy(
            queue = queue,
            missed = if (key in state.missed) state.missed else state.missed + key,
            answered = state.answered + 1,
        )
        return Answer(next, null, pos, rest.size < gap)
    }

    /** Port of laterStack: the card to the bottom, no miss. */
    fun later(state: State, key: String): State {
        if (key !in state.queue || state.queue.size < 2) return state
        return state.copy(queue = state.queue.filter { it != key } + key)
    }

    /** Port of stackExplanation over exercise types per section. */
    fun explanationOfTypes(sections: List<List<String>>, section: Int, index: Int): List<String> {
        fun notesOf(si: Int, before: Int = Int.MAX_VALUE): List<String> {
            val out = ArrayList<String>()
            sections.getOrNull(si)?.forEachIndexed { i, t -> if (i < before && t == "note") out += LessonRun.exerciseKey(si, i) }
            return out
        }
        val own = notesOf(section, index)
        if (own.isNotEmpty()) return own
        var si = Math.min(section - 1, sections.size - 1)
        while (si >= 0) {
            val n = notesOf(si)
            if (n.isNotEmpty()) return n
            si--
        }
        return sections.indices.flatMap { notesOf(it) }
    }

    /** Port of stackExplanation. */
    fun explanation(spec: CustomLessonSpec, section: Int, index: Int): List<String> =
        explanationOfTypes(spec.sections.map { s -> s.exercises.map { it.type } }, section, index)

    /** Port of StackLessonResult. */
    data class LessonResult(val correct: Int, val total: Int, val attempt: LessonAttemptData, val outcome: LessonRevision.Outcome)

    /** Port of stackLessonResult. */
    fun lessonResult(rows: List<ExerciseAttempt>, startedAt: String): LessonResult {
        var correct = 0
        var total = 0
        var duration = 0L
        for (r in rows) {
            duration += Math.max(0L, r.durationMs)
            if ((r.retry ?: 0) > 0 || r.correct == null) continue
            correct += r.points
            total += r.maxPoints
        }
        val attempt = LessonAttemptData(startedAt, duration, rows.toList())
        return LessonResult(correct, total, attempt, LessonRevision.runOutcome(attempt) ?: LessonRevision.Outcome())
    }

    // ============ The card turns round (the answer's feel) ============
    // Port of shared/homework/stack.ts "The card turns round": the card turns round when the exercise shows its answer
    // side and wears the FIRST verdict — right: a small burst + success; close: the nearly tick; wrong: a shake + miss.

    /** Port of StackCardSignal. */
    const val SHOWN = "shown"
    const val RIGHT = ResultState.RIGHT
    const val CLOSE = ResultState.CLOSE
    const val WRONG = ResultState.WRONG
    val CARD_SIGNALS = listOf(SHOWN, RIGHT, CLOSE, WRONG)

    /** Port of StackCardFace: one showing of a card — turned to its answer side yet, and its first verdict. */
    data class CardFace(val flipped: Boolean = false, val verdict: String? = null)

    /** Port of STACK_CARD_FRONT. */
    val CARD_FRONT = CardFace()

    /** Port of StackCardMoment. */
    data class CardMoment(val face: CardFace, val flip: Boolean, val feel: String?, val confetti: Int, val shake: Boolean)

    private fun verdictFeel(verdict: String): String = when (verdict) {
        RIGHT -> StudyFeel.SUCCESS
        CLOSE -> StudyFeel.NEARLY
        else -> StudyFeel.MISS
    }

    /** Port of stackCardMoment. */
    fun cardMoment(face: CardFace, signal: String, reduceMotion: Boolean = false): CardMoment {
        val flip = !face.flipped && !reduceMotion
        if (signal == SHOWN || face.verdict != null || signal !in CARD_SIGNALS) {
            return CardMoment(if (face.flipped) face else face.copy(flipped = true), flip, null, 0, false)
        }
        return CardMoment(
            face = CardFace(flipped = true, verdict = signal),
            flip = flip,
            feel = verdictFeel(signal),
            confetti = if (signal == RIGHT && !reduceMotion) RightMoment.PIECES else 0,
            shake = signal == WRONG && !reduceMotion,
        )
    }

    /** Port of stackAdvanceFeel: a self-assessed ✓ is felt as the card goes; a verdict already felt, or a miss he called, is not. */
    fun advanceFeel(face: CardFace, correct: Boolean?): String? = if (face.verdict == null && correct == true) StudyFeel.SUCCESS else null

    /** Port of stackSignalOf: any surface's verdict word → right / close / wrong; waiting → null. */
    fun signalOf(verdict: String?): String? = ResultState.of(verdict).takeIf { it != ResultState.PENDING }

    /** Port of stackSignalOfMoment: the lesson feedback moments the CARD owns in the stack (never Say it again). */
    fun signalOfMoment(moment: String): String? = when (moment) {
        LessonFeedback.CHECKED_RIGHT, LessonFeedback.MATCHED_ANSWER, LessonFeedback.CLAUDE_RIGHT -> RIGHT
        LessonFeedback.CHECKED_WRONG -> WRONG
        else -> null
    }

    /** Port of stackBannerSignal: partly right is close. */
    fun bannerSignal(ok: Boolean, partial: Boolean = false): String = if (ok) RIGHT else if (partial) CLOSE else WRONG

    // ============ Words ============

    private fun plural(n: Int, one: String, other: String) = "$n ${if (n == 1) one else other}"

    /** Port of stackCountLabel. */
    fun countLabel(n: Int): String = plural(Math.max(0, n), "exercise", "exercises")

    /** Port of stackEntryLabel. */
    fun entryLabel(n: Int): String = "$TITLE · ${countLabel(n)}"

    /** Port of stackLeftLabel. */
    fun leftLabel(n: Int): String = "${countLabel(n)} left"

    /** Port of stackBackLine. */
    fun backLine(backIn: Int, atEnd: Boolean): String = when {
        backIn <= 0 -> "Try it again now"
        atEnd -> "Back at the end"
        else -> "Back in $backIn ${if (backIn == 1) "card" else "cards"}"
    }

    /** Port of stackLessonDoneLine. */
    fun lessonDoneLine(title: String): String = "✓ “$title” done — it counts as homework"

    /** Port of stackRevisionDoneLine. */
    fun revisionDoneLine(title: String, outcome: LessonRevision.Outcome): String = "✓ “$title” revised · ${RevisionPool.lessonEndLine(outcome)}"

    /** Port of STACK_REVISION_TAG. */
    const val REVISION_TAG = "🔁 Revision"

    /** Port of stackCountsLabel. */
    fun countsLabel(c: Counts): String = "${c.new} new, ${c.missed} coming back, ${c.revision} revision"

    /** Port of STACK_EMPTY_TITLE / STACK_EMPTY_LINE. */
    const val EMPTY_TITLE = "Stack cleared 🎉"
    const val EMPTY_LINE = "No homework exercises left. Word lists, readers and links are under By assignment."
}
