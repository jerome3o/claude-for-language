package dev.jeromeswannack.chineselearning.lab.data.calls

import android.content.Context
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarTravel
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.MyCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.PairCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.myCalendar
import dev.jeromeswannack.chineselearning.lab.data.api.pairCalendar
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.ZoneId

/**
 * The shared calendar's data on this phone (web: hooks/useCalendar.ts; docs/CALENDAR.md): my own
 * entries and pairs, and the last copy of each pair's calendar, both in the JSON cache, so it can be
 * read offline. A pair that has ended answers 404: its copy goes with it.
 */
class CalendarStore(private val app: LabApp) {
    private val sp = app.getSharedPreferences("lesson_calendar", Context.MODE_PRIVATE)
    private val _answered = MutableStateFlow(sp.getString(ASKED, null)?.split('\n')?.filter { it.isNotEmpty() } ?: emptyList())

    /** The travel questions this phone has asked (core CalendarTravel `key`). */
    val answered: StateFlow<List<String>> = _answered.asStateFlow()

    /** Goes up whenever something changed the calendar from outside the open screen (a push). */
    private val _changed = MutableStateFlow(0)
    val changed: StateFlow<Int> = _changed.asStateFlow()

    val mine: Flow<MyCalendarDto?> = app.cache.observe(MINE)
    fun pair(relId: String): Flow<PairCalendarDto?> = app.cache.observe(pairKey(relId))

    suspend fun refreshMine() {
        if (app.prefs.sessionToken == null) return
        app.cache.put(MINE, KIND, app.repo.api.myCalendar())
    }

    /** A range of one pair's calendar; [keep] = it is the copy to read offline. Throws; a 404 drops the copy first. */
    suspend fun fetchPair(relId: String, from: Long, to: Long, keep: Boolean): PairCalendarDto = try {
        app.repo.api.pairCalendar(relId, from, to).also { if (keep) app.cache.put(pairKey(relId), KIND, it) }
    } catch (e: HttpException) {
        if (e.code == 404) app.cache.delete(pairKey(relId))
        throw e
    }

    /** After a change of mine, or a push: the calendar and the banner / "Next lesson" lines follow. */
    suspend fun refreshAll() {
        runCatching { refreshMine() }
        app.scheduledLessons.refresh()
        _changed.value++
    }

    fun close(key: String) = remember((_answered.value - key + key).takeLast(10))

    /** Forgets the closed questions once the phone is where the calendar says ([CalendarTravel.answeredStill]). */
    fun settle(own: MyCalendarDto, zone: String, now: Long) {
        val still = CalendarTravel.answeredStill(own.me.toPerson(), zone, now, _answered.value)
        if (still != _answered.value) remember(still)
    }

    private fun remember(keys: List<String>) {
        _answered.value = keys
        sp.edit().putString(ASKED, keys.joinToString("\n")).apply()
    }

    fun clear() = remember(emptyList())

    companion object {
        private const val ASKED = "asked"
        private const val KIND = "calendar"
        private const val MINE = "calendar/mine"
        private fun pairKey(relId: String) = "calendar/pair/$relId"

        /** Where this phone is ("UTC" when it is set to a bare offset). */
        fun deviceZone(): String = CalendarZones.canonicalZone(runCatching { ZoneId.systemDefault().id }.getOrNull()) ?: "UTC"
    }
}
