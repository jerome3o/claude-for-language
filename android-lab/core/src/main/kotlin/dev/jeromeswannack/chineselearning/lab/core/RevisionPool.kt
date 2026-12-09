package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.Serializable

/*
 * TODAY'S REVISION — port of shared/study/revisionPool.ts, parity-tested (parity/fixtures/revision-pool.ts,
 * RevisionPoolParityTest; docs/STUDY_SESSION.md "Today's revision (pooled, time-boxed)").
 *
 * Every mini lesson revision due goes into one POOL; Home shows ONE "🔁 Today's revision" row. Today's box takes
 * WHOLE revisions (each still recorded as that lesson's own run) — oldest due first, ties broken by an FNV-1a hash
 * of the study day, first-fit into about the "Revision a day" minutes, always at least one — picked from the lessons'
 * state at the START of the study day, so finishing one never pulls another in. The rest wait ("4 more waiting"),
 * never overdue. The box plays as one mixed run: the questions interleaved round-robin across its lessons (each with
 * the note before it), then split back into each lesson's attempt at the end.
 */
object RevisionPool {
    /** Port of REVISION_BOX_DEFAULT_MINUTES. */
    const val DEFAULT_MINUTES = 20
    /** Port of REVISION_BOX_CHOICES (Off = [OFF]). */
    val CHOICES = listOf(10, 20, 30)
    /** Port of REVISION_BOX_OFF: a row per lesson's revision, as before. */
    const val OFF = 0

    /** Port of isRevisionBoxChoice. */
    fun isChoice(v: Int?): Boolean = v != null && (v == OFF || v in CHOICES)

    /** Port of revisionBoxMinutes: the stored value (null = default) as minutes; 0 = Off. */
    fun minutes(stored: Int?): Int = if (isChoice(stored)) stored!! else DEFAULT_MINUTES

    /** Port of revisionBoxLabel. */
    fun label(minutes: Int): String = if (minutes == OFF) "Off" else "About $minutes min a day"

    /** Port of revisionBoxSummary. */
    fun summary(minutes: Int): String =
        if (minutes == OFF) "Off — each lesson's revision is its own row on Home, as before."
        else "Home shows one \"Today's revision\": about $minutes minutes of your lesson revisions, mixed together. The rest wait for another day — nothing is lost, nothing is overdue."

    /** Port of stepSeconds. */
    fun stepSeconds(types: List<String>): Int = types.sumOf { HomeworkSize.EXERCISE_SECONDS[it] ?: HomeworkSize.DEFAULT_EXERCISE_SECONDS }

    /** Port of poolMinutesLabel: "~20 min". */
    fun minutesLabel(seconds: Int): String = "~${Math.max(1, Math.floor(seconds / 60.0 + 0.5).toInt())} min"

    /** Port of PoolLesson. [dueMs] = its revision's due time by its state at the start of the study day (null = not due then). */
    data class Lesson(val id: String, val dueMs: Long?, val dueNow: Boolean, val ranToday: Boolean, val seconds: Int, val questions: Int)

    /** Port of RevisionPool. */
    data class Pool(val box: List<String>, val todo: List<String>, val waiting: List<String>, val seconds: Int, val questions: Int)

    /** Port of poolCompare. */
    fun comparator(dayKey: String): Comparator<Lesson> = Comparator { a, b ->
        val d = (a.dueMs ?: 0L).compareTo(b.dueMs ?: 0L)
        if (d != 0) return@Comparator d.coerceIn(-1, 1)
        val ha = LessonRevision.fnv1a32("$dayKey|${a.id}")
        val hb = LessonRevision.fnv1a32("$dayKey|${b.id}")
        if (ha != hb) return@Comparator if (ha < hb) -1 else 1
        a.id.compareTo(b.id).coerceIn(-1, 1)
    }

    /** Port of fillBox: first-fit, always at least the first. */
    fun fillBox(ordered: List<Lesson>, boxMinutes: Int): List<String> {
        val limit = Math.max(0, boxMinutes) * 60
        val out = ArrayList<String>()
        var used = 0
        for (l in ordered) {
            val s = Math.max(0, l.seconds)
            if (out.isEmpty() || used + s <= limit) {
                out += l.id
                used += s
            }
        }
        return out
    }

    /** Port of todaysRevision. */
    fun today(lessons: List<Lesson>, boxMinutes: Int, dayKey: String): Pool {
        val cmp = comparator(dayKey)
        val box = fillBox(lessons.filter { it.dueMs != null && (it.dueNow || it.ranToday) }.sortedWith(cmp), boxMinutes)
        val inBox = box.toHashSet()
        val byId = lessons.associateBy { it.id }
        val todo = box.filter { id -> byId[id]?.let { it.dueNow && !it.ranToday } == true }
        val waiting = lessons.filter { it.dueNow && !it.ranToday && it.id !in inBox }.sortedWith(cmp).map { it.id }
        var seconds = 0
        var questions = 0
        for (id in todo) {
            val l = byId.getValue(id)
            seconds += Math.max(0, l.seconds)
            questions += Math.max(0, l.questions)
        }
        return Pool(box, todo, waiting, seconds, questions)
    }

    /** Port of nextRevisionRound: "▶ Another round" from the revisions waiting. */
    fun nextRound(lessons: List<Lesson>, pool: Pool, boxMinutes: Int): List<String> {
        val byId = lessons.associateBy { it.id }
        return fillBox(pool.waiting.mapNotNull { byId[it] }, boxMinutes)
    }

    // ============ One mixed run ============

    /** Port of REVISION_POOL_RUN_ID: the saved pool run's id (LessonProgressStore). */
    const val RUN_ID = "revision-pool"
    const val TITLE = "Today's revision"
    const val ICON = "🔁"

    /** Port of RevisionPoolPlan. [round] = "today" | "more". */
    @Serializable
    data class Plan(val day: String, val round: String, val lessons: List<PlanLesson>)

    @Serializable
    data class PlanLesson(val id: String, val keys: List<String>)

    /** Port of PoolPart. */
    data class Part(val lessonId: String, val title: String, val icon: String?, val spec: CustomLessonSpec, val keys: List<String>?)

    /** Port of PoolSource. */
    data class Source(val lessonId: String, val section: Int, val index: Int)

    /** Port of PoolLessonBuild. */
    data class Build(val spec: CustomLessonSpec, val sources: List<List<Source>>)

    /** The pooled lesson by exercise types (what the parity vectors check): section titles, types, sources. */
    data class Layout(val titles: List<String>, val types: List<List<String>>, val sources: List<List<Source>>)

    /** A part by its exercise types per section. */
    data class PartTypes(val lessonId: String, val title: String, val icon: String?, val sections: List<List<String>>, val keys: List<String>?)

    /** Port of poolUnits: each scored question with the note(s) right before it. */
    fun units(steps: List<LessonRun.Step>): List<List<LessonRun.Step>> {
        val units = ArrayList<List<LessonRun.Step>>()
        var pending = ArrayList<LessonRun.Step>()
        for (st in steps) {
            pending += st
            if (st.scored) {
                units += pending
                pending = ArrayList()
            }
        }
        return units
    }

    /** Port of buildPoolLesson over exercise types. */
    fun layout(parts: List<PartTypes>, skipHandwriting: Boolean = false): Layout {
        val perPart = parts.map { units(LessonRun.stepsOfTypes(it.sections, it.keys, skipHandwriting)) }
        val titles = ArrayList<String>()
        val types = ArrayList<List<String>>()
        val sources = ArrayList<List<Source>>()
        val most = perPart.maxOfOrNull { it.size } ?: 0
        for (round in 0 until most) {
            parts.forEachIndexed { pi, p ->
                val unit = perPart[pi].getOrNull(round) ?: return@forEachIndexed
                val t = ArrayList<String>()
                val from = ArrayList<Source>()
                for (st in unit) {
                    val type = p.sections.getOrNull(st.section)?.getOrNull(st.index) ?: continue
                    t += type
                    from += Source(p.lessonId, st.section, st.index)
                }
                if (t.isEmpty()) return@forEachIndexed
                titles += "${p.icon?.takeIf { it.isNotEmpty() } ?: "🎓"} ${p.title}"
                types += t
                sources += from
            }
        }
        return Layout(titles, types, sources)
    }

    /** Port of buildPoolLesson: the pooled lesson to play and where each exercise came from. */
    fun build(parts: List<Part>, skipHandwriting: Boolean = false): Build {
        val lay = layout(parts.map { p -> PartTypes(p.lessonId, p.title, p.icon, p.spec.sections.map { s -> s.exercises.map { it.type } }, p.keys) }, skipHandwriting)
        val specOf = parts.associate { it.lessonId to it.spec }
        val sections = lay.sources.mapIndexed { i, from ->
            LessonSection(lay.titles[i], from.map { s -> specOf.getValue(s.lessonId).sections[s.section].exercises[s.index] })
        }
        return Build(CustomLessonSpec(title = TITLE, icon = ICON, sections = sections), lay.sources)
    }

    /** Port of poolSourceOf: the original of a pooled key ("s3e1" → that lesson's source + its own key). */
    fun sourceOf(sources: List<List<Source>>, key: String): Pair<Source, String>? {
        val m = Regex("^s([0-9]+)e([0-9]+)$").find(key) ?: return null
        val src = sources.getOrNull(m.groupValues[1].toInt())?.getOrNull(m.groupValues[2].toInt()) ?: return null
        return src to LessonRun.exerciseKey(src.section, src.index)
    }

    /** Port of poolMediaKey: (lesson id, its own media key) of a pooled recording key ("s3e1r2"). */
    fun mediaKey(sources: List<List<Source>>, mediaKey: String): Pair<String, String>? {
        val m = Regex("^s([0-9]+)e([0-9]+)(.*)$").find(mediaKey) ?: return null
        val src = sources.getOrNull(m.groupValues[1].toInt())?.getOrNull(m.groupValues[2].toInt()) ?: return null
        return src.lessonId to "s${src.section}e${src.index}${m.groupValues[3]}"
    }

    /** Port of PoolLessonResult. */
    data class LessonResult(val lessonId: String, val correct: Int, val total: Int, val attempt: LessonAttemptData, val outcome: LessonRevision.Outcome)

    /** Port of splitPoolAttempt: each lesson's rows (own section / index / recording keys), score, time and outcome. */
    fun split(attempt: LessonAttemptData, sources: List<List<Source>>, order: List<String>): List<LessonResult> {
        val rows = LinkedHashMap<String, ArrayList<ExerciseAttempt>>()
        for (row in attempt.exercises) {
            val src = sources.getOrNull(row.section)?.getOrNull(row.index) ?: continue
            var answer = row.answer
            val rec = answer?.recording
            if (answer != null && rec != null) {
                mediaKey(sources, rec.mediaKey)?.let { (_, key) -> answer = answer!!.copy(recording = rec.copy(mediaKey = key)) }
            }
            rows.getOrPut(src.lessonId) { ArrayList() } += row.copy(section = src.section, index = src.index, answer = answer)
        }
        val out = ArrayList<LessonResult>()
        for (id in order) {
            val list = rows[id] ?: continue
            if (list.isEmpty()) continue
            var correct = 0
            var total = 0
            var duration = 0L
            for (r in list) {
                duration += Math.max(0L, r.durationMs)
                if ((r.retry ?: 0) > 0 || r.correct == null) continue
                correct += r.points
                total += r.maxPoints
            }
            val a = LessonAttemptData(attempt.startedAt, duration, list.toList())
            out += LessonResult(id, correct, total, a, LessonRevision.runOutcome(a) ?: LessonRevision.Outcome())
        }
        return out
    }

    // ============ Words ============

    /** Port of poolLessonsLabel. */
    fun lessonsLabel(n: Int): String = "$n ${if (n == 1) "lesson" else "lessons"}"

    /** Port of poolWaitingLabel. */
    fun waitingLabel(n: Int): String = if (n > 0) "$n more waiting" else ""

    /** Port of poolLessonEndLine. */
    fun lessonEndLine(outcome: LessonRevision.Outcome): String =
        if (outcome.missed.isEmpty()) "All right first time — done for good" else "Back in a week · ${outcome.missed.size} to get right"

    /** Port of poolFinishLines: (title, line). */
    fun finishLines(round: String, waiting: Int): Pair<String, String> {
        val title = if (round == "today") "Today's revision done 🎉" else "Another round done 🎉"
        return if (waiting > 0) title to "${waitingLabel(waiting)} — they'll keep. Back tomorrow, or another round now."
        else title to "Nothing else waiting · back tomorrow"
    }
}
