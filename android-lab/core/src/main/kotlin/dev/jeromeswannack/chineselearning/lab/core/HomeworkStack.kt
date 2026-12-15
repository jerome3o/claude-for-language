package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.Serializable

/*
 * 📚 THE HOMEWORK STACK (experimental) — port of shared/homework/stack.ts, parity-tested
 * (parity/fixtures/homework-stack.ts → HomeworkStackParityTest; docs/HOMEWORK.md "Homework stack (experimental)").
 *
 * Every open homework lesson's exercises in ONE pool, done like flashcards: no notes (the explanation is offered after
 * 2 misses from a lesson, or with Explain), no "talk for a minute" (oral_expression); the oldest 3 lessons interleaved
 * one exercise at a time, each in its own order; a miss comes back 3 cards later (at the end when fewer remain) and is
 * done once answered right; "Later ›" puts a card at the bottom. When every card of a lesson is right, the app records
 * that lesson's completion through the ordinary path, so its assignment completes as before.
 */
object HomeworkStack {
    /** Port of STACK_HIDDEN_TYPES: free speaking, "talk for a minute". */
    val HIDDEN_TYPES = listOf("oral_expression")
    /** Port of STACK_RETRY_GAP. */
    const val RETRY_GAP = 3
    /** Port of STACK_WINDOW. */
    const val WINDOW = 3
    /** Port of STACK_EXPLAIN_AFTER. */
    const val EXPLAIN_AFTER = 2
    /** Port of HOMEWORK_STACK_ROUTE. */
    const val ROUTE = "/homework-stack"
    const val ICON = "📚"
    const val TITLE = "Homework stack"

    /** Port of StackExercise. */
    data class Exercise(val section: Int, val index: Int, val type: String)

    /** Port of StackSource. */
    data class Source(
        val id: String,
        val assignmentId: String?,
        val dueDate: String?,
        val createdAt: String,
        val exercises: List<Exercise>,
    )

    /** Port of StackItem. */
    data class Item(val key: String, val sourceId: String, val assignmentId: String?, val section: Int, val index: Int, val type: String)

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
                out += Item(itemKey(a.s.id, ex.section, ex.index), a.s.id, a.s.assignmentId, ex.section, ex.index, ex.type)
                if (a.next < a.s.exercises.size) still += a
            }
            active = still
            while (active.size < w && waiting.isNotEmpty()) active += waiting.removeFirst()
        }
        return out
    }

    /** Port of StackState. */
    @Serializable
    data class State(
        val queue: List<String> = emptyList(),
        val done: List<String> = emptyList(),
        val missed: List<String> = emptyList(),
        val misses: Map<String, Int> = emptyMap(),
        val offered: List<String> = emptyList(),
        val answered: Int = 0,
    )

    private fun uniq(list: List<String>): List<String> = LinkedHashSet(list).toList()

    /** Port of reconcileStack. */
    fun reconcile(items: List<Item>, saved: State?): State {
        val keys = items.map { it.key }.toHashSet()
        val sources = items.map { it.sourceId }.toHashSet()
        val s = saved ?: State()
        val done = uniq(s.done.filter { it in keys })
        val doneSet = done.toHashSet()
        val queue = ArrayList(uniq(s.queue.filter { it in keys && it !in doneSet }))
        val inQueue = queue.toHashSet()
        for (it in items) if (it.key !in inQueue && it.key !in doneSet) queue += it.key
        val queued = queue.toHashSet()
        val misses = java.util.TreeMap<String, Int>()
        for ((id, n) in s.misses) if (id in sources && n > 0) misses[id] = n
        return State(
            queue = queue,
            done = done,
            missed = uniq(s.missed.filter { it in queued }),
            misses = misses,
            offered = uniq(s.offered.filter { it in sources }),
            answered = Math.max(0, s.answered),
        )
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
    data class Answer(val state: State, val explain: String?, val completed: String?, val backIn: Int?, val atEnd: Boolean)

    /** Port of answerStack. */
    fun answer(state: State, items: List<Item>, key: String, right: Boolean): Answer {
        if (key !in state.queue) return Answer(state, null, null, null, false)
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
            return Answer(next, null, completed, null, false)
        }
        val pos = Math.min(RETRY_GAP, rest.size)
        val queue = rest.subList(0, pos) + key + rest.subList(pos, rest.size)
        val misses = LinkedHashMap(state.misses)
        if (sourceId.isNotEmpty()) misses[sourceId] = (misses[sourceId] ?: 0) + 1
        var explain: String? = null
        val offered = ArrayList(state.offered)
        if (sourceId.isNotEmpty() && (misses[sourceId] ?: 0) >= EXPLAIN_AFTER && sourceId !in offered) {
            offered += sourceId
            explain = sourceId
        }
        val next = State(
            queue = queue,
            done = state.done,
            missed = if (key in state.missed) state.missed else state.missed + key,
            misses = misses,
            offered = offered,
            answered = state.answered + 1,
        )
        return Answer(next, explain, null, pos, rest.size < RETRY_GAP)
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
        RIGHT -> HardMode.FEEL_SUCCESS
        CLOSE -> HardMode.FEEL_NEARLY
        else -> HardMode.FEEL_MISS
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
    fun advanceFeel(face: CardFace, correct: Boolean?): String? = if (face.verdict == null && correct == true) HardMode.FEEL_SUCCESS else null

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

    /** Port of stackExplainOffer. */
    fun explainOffer(title: String): String = "Two misses from “$title” — want its explanation?"

    /** Port of stackLessonDoneLine. */
    fun lessonDoneLine(title: String): String = "✓ “$title” done — it counts as homework"

    /** Port of STACK_EMPTY_TITLE / STACK_EMPTY_LINE. */
    const val EMPTY_TITLE = "Stack cleared 🎉"
    const val EMPTY_LINE = "No homework exercises left. Word lists, readers and links are under By assignment."
}
