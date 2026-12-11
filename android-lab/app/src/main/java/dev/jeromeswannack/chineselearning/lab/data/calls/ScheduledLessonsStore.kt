package dev.jeromeswannack.chineselearning.lab.data.calls

import android.content.Context
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.myScheduledLessons
import dev.jeromeswannack.chineselearning.lab.data.api.startCall
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

/**
 * My scheduled lessons (either side) for the "📞 Lesson with <name> now · Join" banner and the
 * "Next lesson" lines (web: hooks/useScheduledLessons.ts). Offline-first: the last list is kept in
 * SharedPreferences, so the banner shows on the train; the shell refreshes it every 5 minutes while
 * the app is in front. Dismissed lessons (✕) are remembered on this phone.
 */
class ScheduledLessonsStore(private val app: LabApp) {
    private val sp = app.getSharedPreferences("scheduled_lessons", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
    private val serializer = ListSerializer(ScheduledLessonDto.serializer())

    private val _lessons = MutableStateFlow(readCached())
    val lessons: StateFlow<List<ScheduledLessonDto>> = _lessons.asStateFlow()
    private val _dismissed = MutableStateFlow(sp.getStringSet(KEY_DISMISSED, emptySet())?.toSet() ?: emptySet())
    val dismissed: StateFlow<Set<String>> = _dismissed.asStateFlow()

    private fun readCached(): List<ScheduledLessonDto> =
        runCatching { sp.getString(KEY_LIST, null)?.let { json.decodeFromString(serializer, it) } }.getOrNull() ?: emptyList()

    /** One fetch; keeps the last list on failure / offline. Never throws. */
    suspend fun refresh(): List<ScheduledLessonDto> {
        if (app.prefs.sessionToken == null) {
            _lessons.value = emptyList()
            return emptyList()
        }
        if (!app.online.value) return _lessons.value
        val fresh = runCatching { app.repo.api.myScheduledLessons() }.getOrNull() ?: return _lessons.value
        _lessons.value = fresh
        runCatching { sp.edit().putString(KEY_LIST, json.encodeToString(serializer, fresh)).apply() }
        return fresh
    }

    fun dismiss(lessonId: String) {
        val next = (_dismissed.value.toList().takeLast(99) + lessonId).toSet()
        _dismissed.value = next
        sp.edit().putStringSet(KEY_DISMISSED, next).apply()
    }

    /** Signed out / another account: forget the list. */
    fun clear() {
        _lessons.value = emptyList()
        sp.edit().remove(KEY_LIST).apply()
    }

    /**
     * Join the lesson's call: the relationship's live call when there is one, otherwise a new one
     * (the way 📹 Video call does). Returns the call id; throws when it can't (the caller says why).
     */
    suspend fun joinCall(relationshipId: String): Pair<String, Boolean> {
        val live = app.repo.api.liveCallsAll().firstOrNull { it.relationship_id == relationshipId && it.status == "live" }
        if (live != null) return live.id to true
        return app.repo.api.startCall(relationshipId).call.id to false
    }

    companion object {
        private const val KEY_LIST = "list"
        private const val KEY_DISMISSED = "dismissed"
        const val POLL_MS = 5 * 60_000L
    }
}
