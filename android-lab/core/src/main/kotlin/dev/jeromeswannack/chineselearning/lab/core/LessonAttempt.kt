package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/*
 * Port of shared/lesson/attempt.ts: what the learner answered in each exercise of a
 * lesson run and how long it took. It rides on the completion event (same id) to
 * POST /api/custom-lessons/offline-complete; recordings go up afterwards by media key.
 * Field names are the wire names (snake_case).
 */

/** Handwriting as vector strokes: one flat [x0, y0, x1, y1, …] list per stroke (pad pixels). */
@Serializable
data class HandwritingStrokes(val width: Int, val height: Int, val strokes: List<List<Int>>)

@Serializable
data class HandwritingAnswer(
    val strokes: HandwritingStrokes? = null,
    /** A stroke-order checked run (StrokeWritingSummary), kept as JSON. */
    val writing: JsonElement? = null,
    val text: String? = null,
    val checked: Boolean? = null,
    val mistakes: Int? = null,
    /** 'sketch' (free drawing) or a stroke engine's id. */
    val engine: String? = null,
)

@Serializable
data class SentenceFeedback(
    /** Legacy: correct | minor | incorrect (older apps). */
    val verdict: String = "incorrect",
    @SerialName("uses_all_words") val usesAllWords: Boolean = false,
    /** v1 only: the corrected sentence (now on tap: ✨ Show a fixed version). */
    val corrected: LessonSentence? = null,
    val comment: String = "",
    /** right | needs_work | wrong (null on a v1 check — [SentenceCheck.view] derives it). */
    val grade: String? = null,
    val headline: String? = null,
    val reason: String? = null,
    val more: String? = null,
    val fixable: Boolean? = null,
    /** v3: what the check says is wrong (empty = nothing to fix); the grade's coherence comes from it ([SentenceCheck.view]). */
    val issues: List<SentenceIssue>? = null,
)

/** One problem a v3 check names (shared/lesson/sentenceCheck.ts `SentenceIssue`). */
@Serializable
data class SentenceIssue(val kind: String = "grammar", val quote: String? = null, val text: String = "")

/** ✨ Show a fixed version: his sentence minimally fixed (shared/lesson/sentenceCheck.ts `SentenceFix`). */
@Serializable
data class SentenceFix(val hanzi: String, val pinyin: String? = null, val english: String? = null, val why: String? = null)

@Serializable
data class AttemptRecording(
    @SerialName("media_key") val mediaKey: String,
    @SerialName("duration_ms") val durationMs: Long,
    val mime: String? = null,
)

@Serializable
data class QuestionAnswer(val choice: Int? = null, val text: String? = null, val correct: Boolean? = null)

/** Judge / gap_choice: one sentence — judged (true = "Correct ✓") or the word picked, and whether that was right. */
@Serializable
data class ItemAnswer(val judged: Boolean? = null, val pick: String? = null, val correct: Boolean? = null)

@Serializable
data class ExerciseAnswer(
    val text: String? = null,
    /** An index into the SPEC's options (not display order). */
    val choice: Int? = null,
    val order: List<String>? = null,
    val mistakes: Int? = null,
    @SerialName("self_assessed") val selfAssessed: Boolean? = null,
    @SerialName("hint_used") val hintUsed: Boolean? = null,
    val plays: Int? = null,
    val handwriting: HandwritingAnswer? = null,
    val recording: AttemptRecording? = null,
    val feedback: SentenceFeedback? = null,
    val questions: List<QuestionAnswer>? = null,
    /** How `text` was given (the voice-first box): spoken | edited | typed. */
    val input: String? = null,
    /** Claude's check of `text` (LessonAnswerCheck), when it came back. */
    val check: AnswerCheck? = null,
    /** Earlier answers to this exercise (🔁 Try again), oldest first, each with its check. */
    val tries: List<AnswerTry>? = null,
    /** Judge / gap_choice: one entry per sentence. */
    val items: List<ItemAnswer>? = null,
    /**
     * sentence_making: continued on Jev's instant ✓ before Claude's check landed (core SentenceInstant) — what Claude said
     * after: pending | agreed | overturned | unchecked (shared/lesson/attempt.ts `instant`).
     */
    val instant: String? = null,
)

@Serializable
data class ExerciseAttempt(
    val section: Int,
    val index: Int,
    val type: String,
    /** null for unscored exercises (notes). */
    val correct: Boolean? = null,
    val points: Int = 0,
    @SerialName("max_points") val maxPoints: Int = 0,
    @SerialName("duration_ms") val durationMs: Long = 0,
    val answer: ExerciseAnswer? = null,
    /** Asked again in the retry round (LessonRun): 1 = the first retry…; null on the main pass. */
    val retry: Int? = null,
    /** "handwriting" = not asked: "Skip handwriting exercises" was on ([Handwriting]); never scored. */
    val skipped: String? = null,
)

@Serializable
data class LessonAttemptData(
    @SerialName("started_at") val startedAt: String = "",
    @SerialName("duration_ms") val durationMs: Long = 0,
    val exercises: List<ExerciseAttempt> = emptyList(),
)

data class SectionTime(val section: Int, val durationMs: Long, val exercises: Int, val correct: Int, val scored: Int)

object LessonAttempts {
    /** `partPoints`: the points of an answer with per-part results (conversation questions, judge / gap sentences); null = not per part. */
    fun partPoints(answer: ExerciseAnswer?): Int? = when {
        answer?.questions != null -> answer.questions.count { it.correct == true }
        answer?.items != null -> answer.items.count { it.correct == true }
        else -> null
    }

    /** `exerciseMediaKey`: stable per position in a run. */
    fun mediaKey(section: Int, index: Int) = "s${section}e$index"

    /** `sectionTimes`. */
    fun sectionTimes(data: LessonAttemptData): List<SectionTime> {
        val by = LinkedHashMap<Int, SectionTime>()
        for (ex in data.exercises) {
            val s = by[ex.section] ?: SectionTime(ex.section, 0, 0, 0, 0)
            by[ex.section] = s.copy(
                durationMs = s.durationMs + Math.max(0L, ex.durationMs),
                exercises = s.exercises + 1,
                scored = s.scored + if (ex.correct != null) 1 else 0,
                correct = s.correct + if (ex.correct == true) 1 else 0,
            )
        }
        return by.values.sortedBy { it.section }
    }

    /** `formatDuration`: "12 s", "1:05", "1 h 5 min". */
    fun formatDuration(ms: Long): String {
        val s = Js.round(ms / 1000.0).toLong()
        if (s < 60) return "$s s"
        val m = s / 60
        if (m < 60) return "$m:${(s % 60).toString().padStart(2, '0')}"
        return "${m / 60} h ${m % 60} min"
    }

    /**
     * The attempt entry for an exercise the learner just finished (StudyCustomLesson's
     * `advance`): a conversation scores one point per right question, everything else 0/max.
     */
    fun attemptFor(section: Int, index: Int, exercise: LessonExercise, correct: Boolean?, answer: ExerciseAnswer?, durationMs: Long): ExerciseAttempt {
        val maxPoints = Lessons.exercisePoints(exercise)
        val points = partPoints(answer) ?: if (correct == true) maxPoints else 0
        return ExerciseAttempt(
            section = section,
            index = index,
            type = exercise.type,
            correct = correct,
            points = if (correct == null) 0 else Math.min(points, maxPoints),
            maxPoints = if (correct == null) 0 else maxPoints,
            durationMs = durationMs,
            answer = answer,
        )
    }
}
