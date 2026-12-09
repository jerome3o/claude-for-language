package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.LessonAttemptData
import dev.jeromeswannack.chineselearning.lab.core.SentenceFeedback
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File

/*
 * Package B — custom mini lessons: the endpoints the web app's
 * services/custom-lesson-study.ts, api/lessonPractice.ts and pages/MiniLessonsPage.tsx call.
 */

@Serializable
data class LessonCompletionDto(
    val id: String,
    @SerialName("lesson_id") val lessonId: String,
    val correct: Int = 0,
    val total: Int = 0,
    @SerialName("completed_at") val completedAt: String,
    /** Legacy (lessons had a rating until Oct 2026): decides only a finish with no outcome. */
    val rating: Int? = null,
    /** The run's outcome (core LessonRevision): scored exercises + those missed first time. */
    val outcome: dev.jeromeswannack.chineselearning.lab.core.LessonRevision.Outcome? = null,
)

@Serializable
data class CustomLessonDto(
    val id: String,
    val title: String = "",
    val description: String? = null,
    val icon: String? = null,
    val source: String = "",
    val status: String = "active",
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("assigned_by") val assignedBy: String? = null,
    val spec: CustomLessonSpec = CustomLessonSpec(),
    val completions: List<LessonCompletionDto> = emptyList(),
    /** Unlockable lessons (shared/lesson/unlock.ts): the condition (null = none) and when it was met. */
    val unlock: LessonUnlockDto? = null,
    @SerialName("unlocked_at") val unlockedAt: String? = null,
    /** The audio lesson this lesson was written for (its companion mini lesson). */
    @SerialName("companion_of") val companionOf: String? = null,
) {
    val unlockCondition: dev.jeromeswannack.chineselearning.lab.core.LessonUnlock? get() = unlock?.toCore()
}

/** `LessonUnlock`: { kind: audio_lesson, audio_lesson_id } | { kind: manual, prompt }. */
@Serializable
data class LessonUnlockDto(
    val kind: String,
    @SerialName("audio_lesson_id") val audioLessonId: String? = null,
    val prompt: String? = null,
) {
    fun toCore() = dev.jeromeswannack.chineselearning.lab.core.LessonUnlock(kind, audioLessonId, prompt)
}

/** One unlock for `POST /api/custom-lessons/unlock` (idempotent; the earliest time wins). */
@Serializable
data class LessonUnlockUpload(
    @SerialName("lesson_id") val lessonId: String,
    @SerialName("unlocked_at") val unlockedAt: String,
    val via: String,
)

@Serializable
data class LessonUnlockUploadBody(val events: List<LessonUnlockUpload>)

@Serializable
data class CustomLessonsDto(val lessons: List<CustomLessonDto> = emptyList())

/** One completion event for `POST /api/custom-lessons/offline-complete` (idempotent by id). */
@Serializable
data class CompletionUpload(
    val id: String,
    @SerialName("lesson_id") val lessonId: String,
    val correct: Int,
    val total: Int,
    @SerialName("completed_at") val completedAt: String,
    /** No rating since Oct 2026 (revise until right first time); kept for the wire shape. */
    val rating: Int? = null,
    val attempt: LessonAttemptData? = null,
    /** What the run missed first time (core LessonRevision) — decides done forever vs a revision. */
    val outcome: dev.jeromeswannack.chineselearning.lab.core.LessonRevision.Outcome? = null,
)

@Serializable
data class CompletionUploadBody(val events: List<CompletionUpload>)

@Serializable
data class SentenceFeedbackBody(val words: List<String>, val task: String?, val sentence: String, val input: String? = null)

@Serializable
data class SentenceFeedbackDto(
    val feedback: SentenceFeedback,
    val cached: Boolean = false,
    /** The instant read Claude was told about + its word on each pill (docs/INSTANT_FEEDBACK.md "Pills Claude sees"). */
    val instant: InstantFeedbackResultDto? = null,
    val pills: dev.jeromeswannack.chineselearning.lab.core.InstantPills.Reply? = null,
)

/** A sentence check: the grade + what it said about the pills. */
data class SentenceCheckReply(val feedback: SentenceFeedback, val claude: ClaudePills? = null)

@Serializable
data class SentenceFixDto(val fix: dev.jeromeswannack.chineselearning.lab.core.SentenceFix, val cached: Boolean = false)

@Serializable
data class PracticeTtsBody(val text: String, val speed: Double? = null, @SerialName("voice_id") val voiceId: String? = null)

@Serializable
data class PracticeTtsDto(@SerialName("audio_base64") val audioBase64: String, @SerialName("content_type") val contentType: String = "audio/mpeg")

@Serializable
data class AttemptSummaryDto(
    val id: String,
    @SerialName("lesson_id") val lessonId: String = "",
    @SerialName("lesson_title") val lessonTitle: String = "",
    @SerialName("lesson_icon") val lessonIcon: String? = null,
    @SerialName("completed_at") val completedAt: String = "",
    @SerialName("duration_ms") val durationMs: Long = 0,
    val correct: Int? = null,
    val total: Int? = null,
    val rating: Int? = null,
    val recordings: Int = 0,
)

@Serializable
data class AttemptListDto(val attempts: List<AttemptSummaryDto> = emptyList())

@Serializable
data class AttemptMediaDto(
    @SerialName("media_key") val mediaKey: String,
    @SerialName("audio_key") val audioKey: String = "",
    @SerialName("transcript_status") val transcriptStatus: String = "",
    val transcript: String? = null,
    @SerialName("transcript_translation") val transcriptTranslation: String? = null,
)

@Serializable
data class AttemptDetailDto(
    val id: String,
    @SerialName("lesson_id") val lessonId: String = "",
    @SerialName("completed_at") val completedAt: String = "",
    @SerialName("duration_ms") val durationMs: Long = 0,
    val correct: Int? = null,
    val total: Int? = null,
    val rating: Int? = null,
    val spec: CustomLessonSpec = CustomLessonSpec(),
    val data: LessonAttemptData = LessonAttemptData(),
    val media: List<AttemptMediaDto> = emptyList(),
)

@Serializable
data class AttemptDetailEnvelope(val attempt: AttemptDetailDto)

suspend fun Api.customLessons(): CustomLessonsDto = get("/api/custom-lessons")

suspend fun Api.deleteCustomLesson(id: String): Unit = delete("/api/custom-lessons/${enc(id)}")

/**
 * Claude's grade of a made sentence (shared/lesson/sentenceCheck.ts — the Coach's own checker); [input] ALWAYS goes
 * with it (spoken / edited / typed: the server reads a spoken sentence as one utterance, never grading the recogniser's
 * punctuation — Jerome's 除非…否则 "missing comma", Nov 2026).
 */
suspend fun Api.sentenceFeedback(words: List<String>, task: String?, sentence: String, input: String? = null): SentenceCheckReply {
    val dto = post<SentenceFeedbackBody, SentenceFeedbackDto>("/api/lessons/sentence-feedback", SentenceFeedbackBody(words, task, sentence, input ?: "typed"))
    return SentenceCheckReply(dto.feedback, ClaudePills.of(dto.instant, dto.pills))
}

/** The fix request: the check's request + [problem] (what the check found wrong — prompt text for the fixer). */
@Serializable
data class SentenceFixBody(val words: List<String>, val task: String?, val sentence: String, val input: String? = null, val problem: String? = null)

/**
 * ✨ Show a fixed version: his sentence minimally fixed for [problem] (core SentenceCheck.fixProblem; cached on the
 * server per exercise + sentence). A 502 = Claude couldn't fix it (HttpException — not "offline").
 */
suspend fun Api.sentenceFix(words: List<String>, task: String?, sentence: String, input: String? = null, problem: String? = null): dev.jeromeswannack.chineselearning.lab.core.SentenceFix =
    post<SentenceFixBody, SentenceFixDto>("/api/lessons/sentence-fix", SentenceFixBody(words, task, sentence, input, problem?.takeIf { it.isNotBlank() })).fix

/** The instant line's automatic better version: the fix request + `fast: true` (the small model only). */
@Serializable
data class SentenceAutoFixBody(val words: List<String>, val task: String?, val sentence: String, val input: String? = null, val problem: String? = null, val fast: Boolean)

/** [fix] null + [same] = the model found nothing to change. */
@Serializable
data class SentenceAutoFixDto(val fix: dev.jeromeswannack.chineselearning.lab.core.SentenceFix? = null, val same: Boolean = false, val cached: Boolean = false)

/**
 * The instant line's ✨ better version, made AUTOMATICALLY when Jev flags his sentence (docs/INSTANT_FEEDBACK.md "The
 * better version, automatically"; the web's `autoBetterSentence`): `POST /api/lessons/sentence-fix { fast: true }`.
 */
suspend fun Api.sentenceAutoFix(words: List<String>, task: String?, sentence: String, input: String? = null, problem: String? = null): SentenceAutoFixDto =
    post<SentenceAutoFixBody, SentenceAutoFixDto>("/api/lessons/sentence-fix", SentenceAutoFixBody(words, task, sentence, input, problem?.takeIf { it.isNotBlank() }, fast = true))

suspend fun Api.practiceTts(text: String, speed: Double?, voiceId: String?): PracticeTtsDto =
    post("/api/practice/tts", PracticeTtsBody(text, speed, voiceId))

/** Mine (`/api/lesson-attempts`), or — with [relId] — the student's, for their tutor (`/api/relationships/:relId/lesson-attempts`). */
private fun attemptsBase(relId: String?) = if (relId != null) "/api/relationships/${enc(relId)}/lesson-attempts" else "/api/lesson-attempts"

suspend fun Api.lessonAttempts(lessonId: String?, relId: String? = null): List<AttemptSummaryDto> =
    get<AttemptListDto>(attemptsBase(relId) + (lessonId?.let { "?lesson_id=${enc(it)}" } ?: "")).attempts

suspend fun Api.lessonAttempt(id: String, relId: String? = null): AttemptDetailDto = get<AttemptDetailEnvelope>(attemptsBase(relId) + "/${enc(id)}").attempt


/**
 * `PUT /api/lesson-attempts/:id/media/:key` with the recording as the raw body (the web's
 * uploadLessonAttemptMedia). Returns the status; 404 = the attempt hasn't landed yet.
 */
suspend fun Api.putAttemptMedia(attemptId: String, mediaKey: String, file: File, mime: String): Int = withContext(Dispatchers.IO) {
    val body = file.asRequestBody(mime.toMediaTypeOrNull())
    http.newCall(request("/api/lesson-attempts/${enc(attemptId)}/media/${enc(mediaKey)}").put(body).build()).execute().use { res ->
        if (res.code == 401) throw UnauthorizedException()
        res.code
    }
}
