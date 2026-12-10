package dev.jeromeswannack.chineselearning.lab.core.calls

import java.time.Instant
import java.time.format.DateTimeParseException
import kotlin.math.ceil
import kotlin.math.roundToLong

/**
 * Port of shared/calls/scheduledLessons.ts — when the "📞 Lesson with Minghui now · Join" banner
 * shows (from 10 minutes before a scheduled lesson until its end) and which lesson is "next".
 * Epoch milliseconds throughout, so DST never moves a window. Parity-tested against the
 * TypeScript (parity/fixtures/scheduled-lessons.ts → ScheduledLessonsParityTest). The weekly-repeat
 * wall-clock maths stays on the server (the Lab sends its time zone).
 */
object ScheduledLessons {
    const val LESSON_BANNER_LEAD_MS = 10 * 60_000L
    const val DEFAULT_LESSON_MINUTES = 60
    const val MIN_LESSON_MINUTES = 5
    const val MAX_LESSON_MINUTES = 240
    const val MAX_WEEKLY_REPEAT = 26

    data class Lesson(
        val id: String,
        val relationshipId: String,
        /** UTC ISO. */
        val startsAt: String,
        val durationMinutes: Double,
        val otherUserName: String? = null,
    )

    enum class Phase(val wire: String) { SOON("soon"), NOW("now") }

    data class Banner(
        val lessonId: String,
        val relationshipId: String,
        val phase: Phase,
        val title: String,
        val name: String?,
        val startMs: Long,
        val endMs: Long,
    )

    private val ISO_START = Regex("^\\d{4}-\\d{2}-\\d{2}T")

    /** Port of clampLessonMinutes for a number (null / NaN / infinite → the default). */
    fun clampLessonMinutes(value: Double?): Int {
        if (value == null || value.isNaN() || value.isInfinite()) return DEFAULT_LESSON_MINUTES
        val r = jsRound(value)
        return r.coerceIn(MIN_LESSON_MINUTES.toLong(), MAX_LESSON_MINUTES.toLong()).toInt()
    }

    /** JavaScript Math.round (halves go up). */
    private fun jsRound(v: Double): Long = kotlin.math.floor(v + 0.5).roundToLong()

    /** Port of lessonStartMs: null when unreadable (such a slot never shows). */
    fun lessonStartMs(startsAt: String?): Long? {
        if (startsAt == null || !ISO_START.containsMatchIn(startsAt)) return null
        return parseIso(startsAt)
    }

    private fun parseIso(s: String): Long? = try {
        Instant.parse(s).toEpochMilli()
    } catch (_: DateTimeParseException) {
        try {
            java.time.OffsetDateTime.parse(s).toInstant().toEpochMilli()
        } catch (_: DateTimeParseException) {
            null
        }
    }

    fun lessonEndMs(lesson: Lesson): Long? = lessonStartMs(lesson.startsAt)?.let { it + clampLessonMinutes(lesson.durationMinutes) * 60_000L }

    fun lessonBannerOpen(lesson: Lesson, now: Long): Boolean {
        val start = lessonStartMs(lesson.startsAt) ?: return false
        val end = lessonEndMs(lesson) ?: return false
        return now >= start - LESSON_BANNER_LEAD_MS && now < end
    }

    fun lessonFirstName(name: String?): String? {
        val t = name?.trim().orEmpty()
        if (t.isEmpty()) return null
        return t.split(Regex("\\s+"))[0]
    }

    fun lessonBannerTitle(name: String?, phase: Phase, minutesToStart: Long): String {
        val who = if (name != null) "Lesson with $name" else "Lesson"
        return if (phase == Phase.NOW) "$who now" else "$who in ${maxOf(1L, minutesToStart)} min"
    }

    private val byStart = Comparator<Lesson> { a, b ->
        val c = (lessonStartMs(a.startsAt) ?: 0L).compareTo(lessonStartMs(b.startsAt) ?: 0L)
        if (c != 0) c else a.id.compareTo(b.id)
    }

    /** Port of pickLessonBanner. */
    fun pickLessonBanner(
        lessons: List<Lesson>,
        now: Long,
        dismissed: Collection<String> = emptyList(),
        hiddenRelationshipIds: Collection<String> = emptyList(),
        relationshipId: String? = null,
    ): Banner? {
        val d = dismissed.toSet()
        val hidden = hiddenRelationshipIds.toSet()
        val l = lessons
            .filter { it.id !in d && it.relationshipId !in hidden && (relationshipId.isNullOrEmpty() || it.relationshipId == relationshipId) && lessonBannerOpen(it, now) }
            .sortedWith(byStart)
            .firstOrNull() ?: return null
        val start = lessonStartMs(l.startsAt)!!
        val phase = if (now >= start) Phase.NOW else Phase.SOON
        val name = lessonFirstName(l.otherUserName)
        return Banner(
            lessonId = l.id,
            relationshipId = l.relationshipId,
            phase = phase,
            title = lessonBannerTitle(name, phase, ceil((start - now) / 60_000.0).toLong()),
            name = name,
            startMs = start,
            endMs = lessonEndMs(l)!!,
        )
    }

    /** Port of upcomingLessons: not ended yet, earliest first. */
    fun upcomingLessons(lessons: List<Lesson>, now: Long, relationshipId: String? = null): List<Lesson> =
        lessons
            .filter { (relationshipId.isNullOrEmpty() || it.relationshipId == relationshipId) && lessonStartMs(it.startsAt) != null && (lessonEndMs(it) ?: 0L) > now }
            .sortedWith(byStart)

    /** Port of nextLesson. */
    fun nextLesson(lessons: List<Lesson>, now: Long, relationshipId: String? = null): Lesson? = upcomingLessons(lessons, now, relationshipId).firstOrNull()
}
