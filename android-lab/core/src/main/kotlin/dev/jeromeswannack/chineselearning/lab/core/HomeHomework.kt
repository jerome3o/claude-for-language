package dev.jeromeswannack.chineselearning.lab.core

/*
 * The student Home's compact homework card — port of shared/homework/home.ts, parity-tested
 * (parity/fixtures/home-homework.ts, HomeHomeworkParityTest). One slim row per active item:
 * title, "5 / 12", its size ("18 exercises · ~12 min", "12 words", "6 pages"), due label; a tap
 * opens `route` (a web path, opened natively by LabNav). Rows: one-off passes still to do, then
 * mini lesson REVISIONS due (LessonRevision, any lesson), then NEW mini lessons a TUTOR sent for
 * long-term review (the lesson entries of `longTerm`) — never his own / agent-made / companion
 * lessons not started, never a lesson whose assignments were cancelled (they stay on Mini
 * Lessons). Never a long-term deck. `more` = rows past the limit; /homework lists the same rows
 * (assignments + [rows] filtered by [isLessonRow]).
 */

/** Port of HomeLesson: a mini lesson as Home's card sees it. [status] = "new" | "revision" | "done". */
data class HomeLesson(
    val id: String,
    val title: String,
    val createdAt: String,
    val status: String,
    val locked: Boolean,
    val revisionDue: Boolean,
    val revision: Int,
    val dueMs: Long?,
    val size: String,
    val tutorName: String?,
)

/** Port of LongTermHomework: an fsrs-mode assignment, or a deck / lesson a tutor sent before assignments existed. */
data class LongTermHomework(
    /** 'deck' | 'lesson'. */
    val kind: String,
    val targetId: String,
    val title: String,
    val tutorName: String?,
    val sentAt: String,
    val met: Int?,
    val total: Int?,
    /** The fsrs-mode assignment behind it ("Skip this homework" skips it); null for a legacy pick. */
    val assignmentId: String? = null,
)

/** Port of HomeHomeworkRow. */
data class HomeHomeworkRow(
    val key: String,
    val kind: String,
    val icon: String,
    val title: String,
    val progress: String,
    /** "18 exercises · ~12 min", "5 questions · ~4 min", "12 words", "6 pages"; "" when unknown. */
    val size: String,
    /**
     * The row's retry bar (blue answered, ORANGE still owed): a deck pass from its events, a lesson /
     * revision from its run in progress on this device. Null = not started ("no bar") or nothing to show.
     */
    val bar: RetryBar?,
    /** The assignment behind the row (an assignment row, or a tutor's long-term lesson). */
    val assignmentId: String?,
    /** The mini lesson the row plays. */
    val lessonId: String?,
    val due: String,
    val tone: String,
    val route: String,
    val tutorName: String?,
    /** Homework he set himself ("📌 Add to my homework"): shown with "Set by you", no tutor. */
    val self: Boolean = false,
)

data class HomeHomeworkCard(val rows: List<HomeHomeworkRow>, val more: Int, val heading: String)

/** Port of RevisionPoolSummary: Today's revision as ONE row (core RevisionPool); built by the caller. */
data class RevisionPoolSummary(
    /** Lessons in today's box still to do (or in the pool run in progress). */
    val lessons: Int,
    val seconds: Int,
    /** Revisions due outside today's box ("4 more waiting"). */
    val waiting: Int,
    /** A pool run half-done on this phone. */
    val inProgress: Boolean,
    val bar: RetryBar?,
)

/** "Revision a day" for [HomeHomework.rows]: [on] = pooled (one row, [summary] null = no row today); off = a row per revision. */
data class PoolOption(val on: Boolean, val summary: RevisionPoolSummary? = null) {
    companion object { val OFF = PoolOption(false) }
}

object HomeHomework {
    const val LIMIT = 4

    private val ICON = mapOf("deck" to "📚", "lesson" to "🎓", "reader" to "📖", "link" to "🔗", "revision" to "🔁")

    /** Port of lessonPlayRoute: the run (its revision when one is due). */
    fun lessonPlayRoute(lessonId: String, revision: Boolean, from: String = "home"): String =
        "/lessons/$lessonId/play?from=$from" + (if (revision) "&mode=revision" else "")
    private val KIND_WORD = mapOf("lesson" to "lesson", "reader" to "reader", "link" to "link")

    /** Port of compactDue: "due in 1 day" reads as "due tomorrow". */
    fun compactDue(due: DueLabel): String = if (due.days == 1) "due tomorrow" else due.text

    /** Port of assignmentRoute: the pass (it hosts the lesson / reader player). */
    fun assignmentRoute(id: String): String = "/homework/$id"

    /** Port of longTermRoute. */
    fun longTermRoute(kind: String, targetId: String): String = if (kind == "deck") "/decks/$targetId" else "/lessons"

    /** Port of longTermActive. */
    fun longTermActive(item: LongTermHomework): Boolean {
        if (item.kind != "deck") return true
        if (item.met == null || item.total == null) return true
        return item.total > 0 && item.met < item.total
    }

    /** Port of wordsMet: notes with a card out of NEW, over all notes. */
    fun wordsMet(cards: List<Pair<String, Int>>, noteIds: List<String>): Pair<Int, Int> {
        val wanted = noteIds.toHashSet()
        val met = HashSet<String>()
        for ((noteId, queue) in cards) if (queue != 0 && noteId in wanted) met += noteId
        return met.size to wanted.size
    }

    /** Port of startedBar: a bar only once something was answered. */
    fun startedBar(bar: RetryBar?): RetryBar? = if (bar != null && bar.answered > 0) bar else null

    /** Port of REVISION_POOL_ROW_KEY. */
    const val POOL_ROW_KEY = "pool:today"

    /** Port of revisionPoolRow: "🔁 Today's revision · 3 lessons · ~20 min · 4 more waiting"; null = no row. */
    fun poolRow(pool: RevisionPoolSummary?): HomeHomeworkRow? {
        if (pool == null) return null
        val waiting = if (pool.waiting > 0) "${pool.waiting} more waiting" else ""
        if (pool.lessons > 0 || pool.inProgress) {
            return HomeHomeworkRow(
                key = POOL_ROW_KEY, kind = "revision_pool", icon = ICON["revision"]!!, title = "Today's revision",
                progress = if (pool.lessons > 0) "${pool.lessons} ${if (pool.lessons == 1) "lesson" else "lessons"}" else "",
                size = if (pool.seconds > 0) "~${Math.max(1, Math.floor(pool.seconds / 60.0 + 0.5).toInt())} min" else "",
                bar = startedBar(pool.bar), assignmentId = null, lessonId = null, due = waiting, tone = "none", route = "/revision", tutorName = null,
            )
        }
        if (pool.waiting > 0) {
            return HomeHomeworkRow(
                key = POOL_ROW_KEY, kind = "revision_pool", icon = ICON["revision"]!!, title = "Today's revision",
                progress = "✓ done today", size = "", bar = null, assignmentId = null, lessonId = null, due = waiting, tone = "none",
                route = "/revision?round=more", tutorName = null,
            )
        }
        return null
    }

    /** Port of isLessonRow: a revision / new tutor-sent lesson row (/homework's "Mini lessons"), not an assignment. */
    fun isLessonRow(row: HomeHomeworkRow): Boolean = row.key.startsWith("revision:") || row.key.startsWith("lesson:")

    /** Port of homeHomeworkRows: every row of the card in order, before the limit. */
    fun rows(
        todo: List<HomeworkItemView>,
        longTerm: List<LongTermHomework>,
        sizes: Map<String, String> = emptyMap(),
        lessons: List<HomeLesson> = emptyList(),
        runBars: Map<String, RetryBar?> = emptyMap(),
        pool: PoolOption = PoolOption.OFF,
    ): List<HomeHomeworkRow> {
        val rows = ArrayList<HomeHomeworkRow>()
        val covered = HashSet<String>()
        for (item in todo) {
            if (item.done || item.skipped) continue
            val a = item.assignment
            covered += a.target_id
            val progress = if (a.kind != "deck") (KIND_WORD[a.kind] ?: a.kind) else "${item.progress.done} / ${item.progress.total}"
            val bar = when (a.kind) {
                "deck" -> startedBar(item.bar)
                "lesson" -> startedBar(runBars[a.target_id])
                else -> null
            }
            val size = if (a.kind == "deck") HomeworkSize.deckSizeLabel(item.progress.total) else sizes[a.target_id] ?: ""
            rows += HomeHomeworkRow(
                a.id, a.kind, ICON[a.kind] ?: "📝", a.title, progress, size, bar, a.id, if (a.kind == "lesson") a.target_id else null,
                compactDue(item.due), item.due.tone, assignmentRoute(a.id), a.tutor_name, Homework.isSelfAssignment(a),
            )
        }
        // Lessons a tutor sent for long-term review (the only NEW lessons that are rows).
        val tutorOf = HashMap<String, String?>()
        val assignmentOf = HashMap<String, String>()
        for (l in longTerm) {
            if (l.kind != "lesson") continue
            tutorOf[l.targetId] = l.tutorName
            if (!l.assignmentId.isNullOrEmpty() && l.targetId !in assignmentOf) assignmentOf[l.targetId] = l.assignmentId
        }
        val open = lessons.filter { !it.locked && it.id !in covered }
        val byCreated = Comparator<HomeLesson> { a, b ->
            val c = a.createdAt.compareTo(b.createdAt)
            if (c != 0) c.coerceIn(-1, 1) else a.id.compareTo(b.id).coerceIn(-1, 1)
        }
        // Today's revision: one row after the tutor's due-dated homework.
        if (pool.on) poolRow(pool.summary)?.let { rows += it }
        val revisions = if (pool.on) emptyList() else open.filter { it.status == "revision" && it.revisionDue }
            .sortedWith { a, b -> val d = (a.dueMs ?: 0L).compareTo(b.dueMs ?: 0L); if (d != 0) d else byCreated.compare(a, b) }
        for (l in revisions) {
            covered += l.id
            rows += HomeHomeworkRow(
                key = "revision:${l.id}", kind = "revision", icon = ICON["revision"]!!, title = l.title,
                progress = if (l.revision > 0) "Revision ${l.revision}" else "Revision", size = l.size,
                bar = startedBar(runBars[l.id]), assignmentId = null, lessonId = l.id,
                due = "due today", tone = "today", route = lessonPlayRoute(l.id, true), tutorName = l.tutorName ?: tutorOf[l.id],
            )
        }
        for (l in open.filter { it.status == "new" && it.id !in covered && tutorOf.containsKey(it.id) }.sortedWith(byCreated)) {
            covered += l.id
            rows += HomeHomeworkRow(
                key = "lesson:${l.id}", kind = "lesson", icon = ICON["lesson"]!!, title = l.title,
                progress = "new", size = l.size,
                bar = startedBar(runBars[l.id]), assignmentId = assignmentOf[l.id], lessonId = l.id,
                due = "", tone = "none", route = lessonPlayRoute(l.id, false), tutorName = l.tutorName ?: tutorOf[l.id],
            )
        }
        return rows
    }

    /** Port of homeHomework. */
    fun build(
        todo: List<HomeworkItemView>,
        longTerm: List<LongTermHomework>,
        limit: Int = LIMIT,
        unreadFrom: String? = null,
        sizes: Map<String, String> = emptyMap(),
        lessons: List<HomeLesson> = emptyList(),
        runBars: Map<String, RetryBar?> = emptyMap(),
        pool: PoolOption = PoolOption.OFF,
    ): HomeHomeworkCard {
        val rows = rows(todo, longTerm, sizes, lessons, runBars, pool)
        var shown = rows.take(limit)
        // Today's revision is always on the card: past the limit, it takes the last place shown.
        val poolAt = rows.indexOfFirst { it.key == POOL_ROW_KEY }
        if (poolAt >= limit && limit > 0) shown = rows.take(limit - 1) + rows[poolAt]
        val names = LinkedHashSet<String>()
        var anyOwn = false
        for (r in rows) {
            val n = r.tutorName
            if (!n.isNullOrEmpty()) names += n else anyOwn = true
        }
        unreadFrom?.takeIf { it.isNotEmpty() }?.let { names += it }
        val heading = when {
            names.size == 1 && !anyOwn -> "From ${names.first()}"
            names.isEmpty() && rows.isNotEmpty() -> "To do"
            else -> "Homework"
        }
        return HomeHomeworkCard(shown, rows.size - shown.size, heading)
    }
}
