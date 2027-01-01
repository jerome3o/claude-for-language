package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/**
 * 🗒️ Today's plan: what to do after the flashcards, a short list of steps with a tick each — port of
 * shared/study/dailyPlan.ts (parity-tested, parity/fixtures/daily-plan.ts; docs/DAILY_PLAN.md).
 *
 * A plan is an ordered list of step ids from [ACTIVITIES]; flashcards are always first and not stored. A step ticks
 * itself: the analytics events an activity already sends when something was finished ([Activity.signals]) count toward
 * its goal for the STUDY day.
 */
object DailyPlan {
    /** [todo] = what to do, under the label; [signals] empty = ticked by hand; [adjustable] = the goal can be chosen; [app] "lab" = only here. */
    data class Activity(
        val id: String,
        val icon: String,
        val label: String,
        val todo: String,
        val to: String,
        val signals: List<String>,
        val goal: Int,
        val adjustable: Boolean = false,
        val app: String? = null,
    )

    /** Everything a plan can hold, in the order "Add a step" shows it. */
    val ACTIVITIES: List<Activity> = listOf(
        Activity("homework", "📚", "Homework exercises", "Do some exercises", "/homework-stack", listOf("homework_stack.answer"), 20, adjustable = true),
        Activity("china_map", "🗺️", "China map", "One round of provinces or cities", "/practice/geography", listOf("geography.round_end"), 1),
        Activity("reader", "📖", "Graded reader", "Read one story", "/readers", listOf("reader.finish"), 1),
        Activity("revision", "🔁", "Lesson revision", "Today’s mini lesson revisions", "/revision", listOf("revision_pool.finish"), 1),
        Activity("tone_ear", "👂", "Tone ear", "One round", "/practice/tones", listOf("tone_ear.finish"), 1),
        Activity("misheard", "🎧", "Things you misheard", "One round of “which one is it?”", "/practice/tones/misheard", listOf("misheard.round"), 1),
        Activity("dates", "📅", "Dates by ear", "One round", "/practice/dates", listOf("dates.finish"), 1),
        Activity("phone", "📱", "Phone practice", "One task on a Chinese phone", "/phone", listOf("phone.scenario_finish"), 1),
        Activity("picture_hunt", "🔎", "Picture hunt", "Find the words in one picture", "/picture-hunt", listOf("picture_hunt.play_done"), 1),
        Activity("strokes", "✍️", "Write characters", "Write a few characters", "/practice/strokes", emptyList(), 1),
        Activity("mahjong", "🀄", "Mahjong", "One hand", "/mahjong", listOf("mahjong.hand_end"), 1),
        Activity("clips", "🎬", "Clips", "Watch one clip", "/clips", listOf("clips.complete"), 1),
        Activity("audio_lessons", "🎙️", "Audio lesson", "Listen to one lesson", "/audio-lessons", listOf("audio_lesson.complete"), 1),
        Activity("podcasts", "📻", "Podcast", "Listen for a while", "/podcasts", emptyList(), 1, app = "lab"),
        Activity("watch", "📺", "Watch", "Watch some Chinese TV", "/watch", emptyList(), 1),
        Activity("quests", "🏝️", "Quest", "Finish one quest", "/quests", listOf("quest.complete"), 1),
        Activity("coach", "✦", "Ask Claude", "Say or write something in Chinese", "/chats?compose=1", emptyList(), 1),
        Activity("idioms", "📜", "Idioms", "Learn one idiom", "/idioms", emptyList(), 1),
    )

    /** [goal] only for an adjustable step; null = its usual goal. */
    @Serializable
    data class Step(val id: String, val goal: Int? = null)

    val DEFAULT_STEPS = listOf(Step("homework"), Step("china_map"), Step("reader"))
    const val MAX_STEPS = 12
    val GOAL_CHOICES = listOf(5, 10, 20, 30, 50)
    const val GOAL_MAX = 200
    const val ROUTE = "/plan"
    const val FLASHCARDS = "flashcards"

    object Copy {
        const val TITLE = "Today’s plan"
        const val FLASHCARDS = "Flashcards"
        const val NEXT = "What’s next"
        const val KEEP_GOING = "Keep going"
        const val ALL_DONE = "That’s everything for today 🎉"
        const val NOTHING = "Nothing waiting today"
        const val TICKED = "Done for today"
        const val ADD = "Add a step"
        const val RESET = "Back to the usual plan"
        const val SETTINGS_HINT = "What to do after your flashcards, in order. Each step ticks itself when you’ve done it."
    }

    private val byId = ACTIVITIES.associateBy { it.id }

    fun activity(id: String): Activity? = byId[id]

    /** The step's goal: its own number for an adjustable one, else the activity's. */
    fun goal(step: Step): Int {
        val a = byId[step.id] ?: return 1
        val g = step.goal
        return if (a.adjustable && g != null && g in 1..GOAL_MAX) g else a.goal
    }

    /** `readPlanSteps`: steps as stored or sent → usable ones; unknown ids and doubles dropped. Not a list = the usual plan. */
    fun readSteps(raw: JsonElement?): List<Step> {
        if (raw !is JsonArray) return DEFAULT_STEPS
        val out = ArrayList<Step>()
        for (r in raw) {
            val o = r as? JsonObject
            val id = ((if (o != null) o["id"] else r) as? JsonPrimitive)?.takeIf { it.isString }?.content
            val a = id?.let { byId[it] } ?: continue
            if (out.any { it.id == a.id } || out.size >= MAX_STEPS) continue
            val sent = (o?.get("goal") as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
            val goal = goal(Step(a.id, sent?.takeIf { it == Math.rint(it) && it in 1.0..GOAL_MAX.toDouble() }?.toInt()))
            out += if (goal == a.goal) Step(a.id) else Step(a.id, goal)
        }
        return out
    }

    fun same(a: List<Step>, b: List<Step>): Boolean = a.size == b.size && a.indices.all { a[it].id == b[it].id && goal(a[it]) == goal(b[it]) }

    // ---- editing (Settings)

    /** [by] = -1 up / 1 down. */
    fun move(steps: List<Step>, id: String, by: Int): List<Step> {
        val from = steps.indexOfFirst { it.id == id }
        val to = from + by
        if (from < 0 || to < 0 || to >= steps.size) return steps
        return steps.toMutableList().apply { set(from, steps[to]); set(to, steps[from]) }
    }

    /** What "Add a step" offers: everything not in the plan that this app has. */
    fun addable(steps: List<Step>, app: String = "lab"): List<Activity> =
        ACTIVITIES.filter { a -> (a.app == null || a.app == app) && steps.none { it.id == a.id } }

    // ---- the day

    /** What was done on one study day, on this phone: signals counted per step; [marks] = ticked / unticked by hand (wins over the count). */
    @Serializable
    data class Day(val day: String, val counts: Map<String, Int> = emptyMap(), val marks: Map<String, Boolean> = emptyMap())

    /** The saved day while it is still that day, else a fresh one. */
    fun dayOf(saved: Day?, today: String): Day = saved?.takeIf { it.day == today } ?: Day(today)

    /** A pop-up: this step was just done (its goal reached), or reached its goal again ("Nice, you did 40!"). */
    data class Moment(val id: String, val count: Int, val text: String)

    /** `planSignal`: an activity reported something finished — the day with it counted, and the pop-up it deserves (only for steps in the plan). */
    fun signal(day: Day, steps: List<Step>, event: String): Pair<Day, Moment?> {
        val a = ACTIVITIES.firstOrNull { event in it.signals } ?: return day to null
        val count = (day.counts[a.id] ?: 0) + 1
        val next = day.copy(counts = day.counts + (a.id to count))
        val step = steps.firstOrNull { it.id == a.id } ?: return next to null
        val goal = goal(step)
        if (if (a.adjustable) count % goal != 0 else count != goal || day.marks[a.id] == true) return next to null
        // He unticked it and has now done it after all.
        val marked = if (next.marks[a.id] == false) next.copy(marks = next.marks + (a.id to true)) else next
        return marked to Moment(a.id, count, if (a.adjustable) "Nice, you did $count!" else "${a.icon} ${a.label} done!")
    }

    fun mark(day: Day, id: String, done: Boolean): Day = day.copy(marks = day.marks + (id to done))

    /** [empty] = nothing to do there today (no homework waiting): neither done nor next. */
    data class Row(val id: String, val icon: String, val label: String, val detail: String, val to: String, val done: Boolean, val empty: Boolean)

    /** [next] = the first row still to do (null = everything is done); [total] = the rows that count (not the empty ones). */
    data class View(val rows: List<Row>, val next: Row?, val done: Int, val total: Int)

    data class Story(val title: String, val to: String)

    /** [cardsLeft] due today and [exercises] waiting in the homework stack (null = not counted yet); [reader] = today's story. */
    data class Facts(val cardsLeft: Int?, val exercises: Int?, val reader: Story?, val app: String = "lab")

    fun view(steps: List<Step>, day: Day, facts: Facts): View {
        val left = facts.cardsLeft
        val rows = ArrayList<Row>()
        rows += Row(
            FLASHCARDS, "🃏", Copy.FLASHCARDS, if (left == null) "" else if (left == 0) "Done for today" else "$left left today",
            "/study?autostart=true", done = left == 0, empty = false,
        )
        for (step in steps) {
            val a = byId[step.id] ?: continue
            if (a.app != null && a.app != facts.app) continue
            val goal = goal(step)
            val count = day.counts[a.id] ?: 0
            val homework = a.id == "homework"
            // Every exercise waiting was done before the goal: that is all of it.
            val done = day.marks[a.id] ?: (count >= goal || (homework && count > 0 && facts.exercises == 0))
            val empty = !done && homework && facts.exercises == 0
            var detail = a.todo
            var to = a.to
            if (homework) {
                detail = when {
                    empty -> Copy.NOTHING
                    done -> if (count > 0) "$count done today" else Copy.TICKED
                    count > 0 -> "$count of $goal done"
                    else -> "${a.todo} · $goal is plenty"
                }
                if (done && facts.exercises != null && facts.exercises != 0) detail += " · ${facts.exercises} waiting"
            } else if (a.id == "reader" && !done && facts.reader != null) {
                detail = facts.reader.title
                to = facts.reader.to
            }
            rows += Row(a.id, a.icon, a.label, detail, to, done, empty)
        }
        val counted = rows.filter { !it.empty }
        return View(rows, counted.firstOrNull { !it.done }, counted.count { it.done }, counted.size)
    }

    /** Home's line: "1 of 4 done · Next: Homework exercises". */
    fun summary(v: View): String = if (v.next != null) "${v.done} of ${v.total} done · Next: ${v.next.label}" else Copy.ALL_DONE
}
