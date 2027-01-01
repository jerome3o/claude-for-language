package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.Serializable
import java.time.DateTimeException
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/*
 * Homework on the student's side (docs/HOMEWORK.md): due labels, the one-off pass, and
 * what the homework screens show. Port of shared/homework (due.ts, pass.ts, items.ts,
 * types.ts) — parity-tested against the TypeScript (parity/fixtures/homework.ts,
 * HomeworkParityTest). The DTOs are the wire shapes of GET /api/me/homework.
 */

@Serializable
data class HomeworkAssignment(
    val id: String,
    val relationship_id: String = "",
    val tutor_id: String = "",
    val student_id: String = "",
    val batch_id: String? = null,
    /** 'deck' | 'lesson' | 'reader' (free text: future kinds). */
    val kind: String,
    /** The STUDENT's copy: deck id / custom_lessons id / graded_readers id. */
    val target_id: String,
    val source_id: String? = null,
    val title: String = "",
    /** 'one_off' | 'fsrs' | 'both'. */
    val mode: String,
    /** 'YYYY-MM-DD' in the student's calendar; null for fsrs-only. */
    val due_date: String? = null,
    val item_ids: List<String>? = null,
    val item_count: Int = 0,
    val part_index: Int = 0,
    val part_count: Int = 1,
    /** 'active' | 'done' | 'cancelled'. */
    val status: String = "active",
    val done_count: Int = 0,
    val completed_at: String? = null,
    /** "Skip this homework" (docs/HOMEWORK.md §3d): when the student skipped it (the server's copy); null = not skipped. */
    val skipped_at: String? = null,
    /** How much each exercise matters in the 📚 stack (HomeworkPriorities); null = not set. */
    val exercise_priorities: Map<String, String>? = null,
    val created_at: String = "",
    val updated_at: String = "",
    val tutor_name: String? = null,
    /** Link homework (docs/HOMEWORK.md §8): the link, instructions and thumbnail; null for other kinds. */
    val details: HomeworkDetails? = null,
)

/** Port of HomeworkDetails (assignments.details): a snapshot of the tutor's link. */
@Serializable
data class HomeworkDetails(
    val url: String? = null,
    val instructions: String? = null,
    val thumbnail_url: String? = null,
    /** Audio lesson (voice-only homework, docs/HOMEWORK.md §13): how many say turns it has. */
    val say_points: Int? = null,
)

@Serializable
data class HomeworkEvent(
    /** Client-generated; uploads are idempotent by id. */
    val id: String,
    val assignment_id: String,
    /** Deck: a note id. Lesson / reader: the target id. */
    val item_id: String,
    /** 'right' | 'wrong' | 'done' | 'undo' | 'skip'. */
    val result: String,
    val created_at: String,
    /** Optional note back to the tutor (a `done` event on link homework, ≤ 1000 chars). */
    val note: String? = null,
    /** An `undo` event: the id of the event it takes back (docs/HOMEWORK.md §3b, [Homework.livePassEvents]). */
    val undoes: String? = null,
)

data class DueLabel(val text: String, val tone: String, val days: Int?)

data class PassProgress(
    val total: Int,
    val done: Int,
    val remaining: List<String>,
    val retrying: Int,
    val complete: Boolean,
)

data class HomeworkItemView(
    val assignment: HomeworkAssignment,
    val progress: PassProgress,
    val due: DueLabel,
    val done: Boolean,
    /** Skipped by the student ("Skip this homework") and not done. */
    val skipped: Boolean = false,
    /** When it was skipped (the live skip event, else the server's skipped_at). */
    val skippedAt: String? = null,
    /** The pass's retry bar ([RetryBars.passRetryBar]); answered 0 = not started. */
    val bar: RetryBar? = null,
)

data class TitleParts(val base: String, val part: String?)

object Homework {
    private val DATE_RE = Regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

    /** Port of SELF_RELATIONSHIP_ID: self-set homework (docs/HOMEWORK.md "Self-set homework") has this relationship id, tutor = him. */
    const val SELF_RELATIONSHIP_ID = "self"

    /** Port of SELF_HOMEWORK_LABEL. */
    const val SELF_HOMEWORK_LABEL = "Set by you"

    /** Port of isSelfAssignment: homework the learner set himself (no tutor). */
    fun isSelfAssignment(a: HomeworkAssignment): Boolean = a.relationship_id == SELF_RELATIONSHIP_ID

    fun hasOneOff(mode: String) = mode == "one_off" || mode == "both"
    fun hasFsrs(mode: String) = mode == "fsrs" || mode == "both"

    private fun parse(value: String): LocalDate? = try {
        LocalDate.of(value.substring(0, 4).toInt(), value.substring(5, 7).toInt(), value.substring(8, 10).toInt())
    } catch (_: DateTimeException) {
        null
    }

    /** Port of isDateString. */
    fun isDateString(value: String?): Boolean = value != null && DATE_RE.matches(value) && parse(value) != null

    /** Port of addDays. */
    fun addDays(date: String, days: Int): String = parse(date)!!.plusDays(days.toLong()).toString()

    /** Port of daysBetween. */
    fun daysBetween(from: String, to: String): Int = ChronoUnit.DAYS.between(parse(from)!!, parse(to)!!).toInt()

    /** Port of localDate: the device's calendar day. */
    fun localDate(today: LocalDate = LocalDate.now()): String = today.toString()

    /** Port of dueLabel. */
    fun dueLabel(due: String?, today: String): DueLabel {
        if (due.isNullOrEmpty() || !isDateString(due)) return DueLabel("", "none", null)
        val days = daysBetween(today, due)
        if (days < 0) return DueLabel("overdue", "overdue", days)
        if (days == 0) return DueLabel("due today", "today", days)
        return DueLabel("due in $days ${if (days == 1) "day" else "days"}", if (days <= 2) "soon" else "later", days)
    }

    /** Port of compareDue: earliest first, undated last. */
    fun compareDue(a: String?, b: String?): Int = when {
        !a.isNullOrEmpty() && !b.isNullOrEmpty() -> a.compareTo(b).coerceIn(-1, 1)
        !a.isNullOrEmpty() -> -1
        !b.isNullOrEmpty() -> 1
        else -> 0
    }

    private val DAYS = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    /** Port of shortDay: "Tue 14 Oct". */
    fun shortDay(date: String): String {
        if (!isDateString(date)) return date
        val d = parse(date)!!
        return "${DAYS[d.dayOfWeek.value % 7]} ${d.dayOfMonth} ${MONTHS[d.monthValue - 1]}"
    }

    /** Port of passItemIds. */
    fun passItemIds(a: HomeworkAssignment): List<String> = if (a.kind == "deck") a.item_ids ?: emptyList() else listOf(a.target_id)

    /** Port of undonePassEventIds: the ids taken back by `undo` events. */
    fun undonePassEventIds(events: List<HomeworkEvent>): Set<String> =
        events.mapNotNullTo(HashSet()) { e -> e.undoes?.takeIf { e.result == "undo" && it.isNotEmpty() } }

    /** Port of livePassEvents: no `undo` events, and none an undo took back (order kept). */
    fun livePassEvents(events: List<HomeworkEvent>): List<HomeworkEvent> {
        val undone = undonePassEventIds(events)
        return events.filter { it.result != "undo" && !(it.id.isNotEmpty() && it.id in undone) }
    }

    /**
     * Port of lastPassAnswer: what the pass's ↺ takes back — the most recent live right / wrong
     * (by created_at, a tie going to the later one in the list); null = nothing to undo.
     */
    fun lastPassAnswer(events: List<HomeworkEvent>): HomeworkEvent? {
        var best: HomeworkEvent? = null
        for (e in livePassEvents(events)) {
            if (e.id.isEmpty() || (e.result != "right" && e.result != "wrong")) continue
            if (best == null || e.created_at >= best.created_at) best = e
        }
        return best
    }

    /** Port of liveSkip: the live `skip` event (latest by created_at), or null. */
    fun liveSkip(events: List<HomeworkEvent>): HomeworkEvent? {
        var best: HomeworkEvent? = null
        for (e in livePassEvents(events)) {
            if (e.result != "skip") continue
            if (best == null || e.created_at >= best.created_at) best = e
        }
        return best
    }

    /** Port of isSkipped: the device's events decide once any `skip` is among them, else the server's skipped_at. */
    fun isSkipped(events: List<HomeworkEvent>, skippedAt: String?): Boolean {
        if (events.any { it.result == "skip" }) return liveSkip(events) != null
        return !skippedAt.isNullOrEmpty()
    }

    /** Port of passProgress: unseen first (in order), then "Not yet" items oldest-wrong first (live events only). */
    fun passProgress(itemIds: List<String>, events: List<HomeworkEvent>): PassProgress {
        val wanted = itemIds.toHashSet()
        val right = HashSet<String>()
        val lastWrong = HashMap<String, String>()
        for (e in livePassEvents(events)) {
            if (e.item_id !in wanted) continue
            if (e.result == "right" || e.result == "done") right += e.item_id
            else if (e.result == "wrong") {
                val prev = lastWrong[e.item_id]
                if (prev == null || e.created_at > prev) lastWrong[e.item_id] = e.created_at
            }
        }
        val unique = LinkedHashSet(itemIds).toList()
        val unseen = unique.filter { it !in right && it !in lastWrong }
        val retry = unique.filter { it !in right && it in lastWrong }.sortedWith { a, b -> lastWrong.getValue(a).compareTo(lastWrong.getValue(b)) }
        val done = unique.count { it in right }
        return PassProgress(unique.size, done, unseen + retry, retry.size, unique.isNotEmpty() && done == unique.size)
    }

    fun nextPassItem(progress: PassProgress): String? = progress.remaining.firstOrNull()

    // ---- the pass in the study card (shared/homework/pass-card.ts) ----

    /** Port of PASS_CARD_TYPE: the pass shows each word's read card (hanzi → meaning). */
    const val PASS_CARD_TYPE = CardTypes.HANZI_TO_MEANING

    /** Port of passCardId: the note's hanzi → meaning card, else the first by type order, then id. */
    fun passCardId(cards: List<Pair<String, String>>): String? {
        val order = listOf(PASS_CARD_TYPE, CardTypes.MEANING_TO_HANZI, CardTypes.AUDIO_TO_HANZI)
        return cards.minWithOrNull(compareBy<Pair<String, String>>({ order.indexOf(it.second).let { i -> if (i < 0) order.size else i } }).thenComparator { a, b -> a.first.compareTo(b.first) })?.first
    }

    /**
     * Port of passSuggestion: what the answer side suggests (the button is highlighted; the learner
     * still chooses). A typing card's verdict before the reveal decides; a read card's take suggests
     * Got it when it matched (or was said inside a sentence), nothing on a miss; nothing tried → null.
     */
    fun passSuggestion(answerVerdict: AnswerKey.Verdict?, takeMatch: Boolean? = null, takeContains: Boolean? = null): String? {
        if (answerVerdict != null) return if (AnswerKey.isAccepted(answerVerdict)) "right" else "wrong"
        if (takeMatch == true || takeContains == true) return "right"
        return null
    }

    /** Port of passSummary: "12 words" / "5 of 12 words left" / "done". */
    fun passSummary(progress: PassProgress, kind: String): String {
        if (progress.complete) return "done"
        if (kind != "deck") return "not started"
        val left = progress.total - progress.done
        return if (progress.done == 0) "${progress.total} ${if (progress.total == 1) "word" else "words"}" else "$left of ${progress.total} words left"
    }

    /** Port of toHomeworkItems: one-off assignments with progress and due label. */
    fun toHomeworkItems(assignments: List<HomeworkAssignment>, events: List<HomeworkEvent>, today: String): List<HomeworkItemView> {
        val byAssignment = events.groupBy { it.assignment_id }
        return assignments.filter { it.mode != "fsrs" && it.status != "cancelled" }.map { a ->
            val list = byAssignment[a.id].orEmpty()
            val progress = passProgress(passItemIds(a), list)
            val done = a.status == "done" || progress.complete
            val skipped = !done && isSkipped(list, a.skipped_at)
            val skippedAt = if (skipped) liveSkip(list)?.created_at ?: a.skipped_at else null
            HomeworkItemView(a, progress, dueLabel(a.due_date, today), done, skipped, skippedAt, RetryBars.passRetryBar(passItemIds(a), list))
        }
    }

    data class Sorted(val todo: List<HomeworkItemView>, val done: List<HomeworkItemView>, val skipped: List<HomeworkItemView> = emptyList())

    /** Port of sortHomeworkItems: to do (never skipped ones), done, and skipped ones most recent first. */
    fun sortHomeworkItems(items: List<HomeworkItemView>): Sorted {
        val todo = items.filter { !it.done && !it.skipped }.sortedWith { x, y ->
            val a = x.assignment
            val b = y.assignment
            compareDue(a.due_date, b.due_date).takeIf { it != 0 }
                ?: (a.part_index - b.part_index).takeIf { it != 0 }
                ?: a.created_at.compareTo(b.created_at)
        }
        val done = items.filter { it.done }.sortedWith { x, y ->
            (y.assignment.completed_at ?: y.assignment.updated_at).compareTo(x.assignment.completed_at ?: x.assignment.updated_at)
        }
        // Self-set homework he removed (a skip) is in no list: there is no tutor to show it to.
        val skipped = items.filter { !it.done && it.skipped && !isSelfAssignment(it.assignment) }.sortedWith { x, y ->
            (y.skippedAt ?: "").compareTo(x.skippedAt ?: "").takeIf { it != 0 } ?: x.assignment.id.compareTo(y.assignment.id)
        }
        return Sorted(todo, done, skipped)
    }

    /** Port of titleParts. */
    fun titleParts(a: HomeworkAssignment): TitleParts {
        if (a.part_count <= 1) return TitleParts(a.title, null)
        val part = "day ${a.part_index + 1} of ${a.part_count}"
        val suffix = " · $part"
        return TitleParts(if (a.title.endsWith(suffix)) a.title.dropLast(suffix.length) else a.title, part)
    }

    private val KIND_WORD = mapOf("lesson" to "mini lesson", "reader" to "reader", "link" to "link")
    val KIND_ICON = mapOf("deck" to "📚", "lesson" to "🎓", "reader" to "📖", "link" to "🔗", "audio_lesson" to "🎧")

    fun kindIcon(kind: String): String = KIND_ICON[kind] ?: "📝"

    /** Port of sentLabel: "sent today" · "sent yesterday" · "sent Mon 14 Dec" (his own: "added …"). */
    fun sentLabel(day: String, today: String, self: Boolean = false): String {
        if (!isDateString(day)) return ""
        val ago = if (isDateString(today)) daysBetween(day, today) else 99
        return "${if (self) "added" else "sent"} ${if (ago == 0) "today" else if (ago == 1) "yesterday" else shortDay(day)}"
    }

    /** Port of homeworkRowDetail. */
    fun rowDetail(item: HomeworkItemView, showTutor: Boolean): String {
        val a = item.assignment
        val part = titleParts(a).part
        val progress = if (item.skipped) "skipped" else if (a.kind == "deck") passSummary(item.progress, "deck") else if (item.done) "done" else KIND_WORD[a.kind] ?: a.kind
        val detail = if (part != null) "${part.replaceFirst(Regex("^d"), "D")} · $progress" else progress
        return detail +
            (if (a.mode == "both" && !item.done && !item.skipped) " · then long-term review" else "") +
            (if (showTutor && !a.tutor_name.isNullOrEmpty()) " · from ${a.tutor_name}" else "") +
            (if (showTutor && isSelfAssignment(a)) " · set by you" else "")
    }

    /** Port of homeworkPassTargets: lessons / readers with a pass (one_off / both, not cancelled) — on top of the daily new-lesson place. */
    fun homeworkPassTargets(list: List<HomeworkAssignment>): Set<String> =
        list.filter { it.mode != "fsrs" && it.status != "cancelled" }.map { it.target_id }.toSortedSet()

    /** Port of oneOffOnlyTargets: lessons / readers the study mix and daily reader leave out. */
    fun oneOffOnlyTargets(list: List<HomeworkAssignment>): Set<String> {
        val fsrs = list.filter { it.mode != "one_off" }.map { it.target_id }.toHashSet()
        return list.filter { it.mode == "one_off" && it.target_id !in fsrs }.map { it.target_id }.toSortedSet()
    }
}
