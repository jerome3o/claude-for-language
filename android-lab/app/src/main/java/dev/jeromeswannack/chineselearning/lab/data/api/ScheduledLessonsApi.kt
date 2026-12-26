package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.calls.ScheduledLessons
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/*
 * Scheduled lessons (web: api/scheduledLessons.ts; worker routes/scheduled-lessons.ts;
 * docs/VIDEO_CALLS.md "Scheduled lessons") — when the "📞 Lesson with <name> now · Join" banner shows.
 */

@Serializable
data class ScheduledLessonDto(
    val id: String,
    val relationship_id: String,
    val tutor_id: String = "",
    val student_id: String = "",
    val starts_at: String,
    val duration_minutes: Double = ScheduledLessons.DEFAULT_LESSON_MINUTES.toDouble(),
    val ends_at: String = "",
    val note: String? = null,
    val series_id: String? = null,
    val my_role: String = "student",
    val other_user_id: String = "",
    val other_user_name: String? = null,
) {
    fun toLesson() = ScheduledLessons.Lesson(id, relationship_id, starts_at, duration_minutes, other_user_name)
}

@Serializable
data class ScheduledLessonsDto(val lessons: List<ScheduledLessonDto> = emptyList())

@Serializable
data class NewScheduledLessonBody(
    val starts_at: String,
    val duration_minutes: Int,
    val repeat_weekly_count: Int,
    val time_zone: String? = null,
    val note: String? = null,
    /** The tutor has seen that it is outside the free times the two shared (docs/CALENDAR.md "Booking"). */
    val outside_ok: Boolean = false,
    /** Where this phone is: saved as the tutor's home zone when there is none yet. */
    val device_zone: String? = time_zone,
)

suspend fun Api.myScheduledLessons(): List<ScheduledLessonDto> = get<ScheduledLessonsDto>("/api/scheduled-lessons").lessons

suspend fun Api.relationshipScheduledLessons(relId: String): List<ScheduledLessonDto> =
    get<ScheduledLessonsDto>("/api/relationships/${enc(relId)}/scheduled-lessons").lessons

suspend fun Api.scheduleLessons(relId: String, body: NewScheduledLessonBody): List<ScheduledLessonDto> =
    post<NewScheduledLessonBody, ScheduledLessonsDto>("/api/relationships/${enc(relId)}/scheduled-lessons", body).lessons

suspend fun Api.deleteScheduledLesson(id: String) = delete<Unit>("/api/scheduled-lessons/${enc(id)}")
