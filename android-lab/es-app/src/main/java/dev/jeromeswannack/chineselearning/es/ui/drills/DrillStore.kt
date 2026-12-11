package dev.jeromeswannack.chineselearning.es.ui.drills

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

/**
 * 动词变位's memory on the phone (a small JSON file, written atomically): per set the best streak, the last score and
 * when; the timer she picked. Practice only (no review events, nothing uploaded). Cleared with the account.
 */
class DrillStore(dir: File) {
    @Serializable
    data class SetStats(val best: Int = 0, val lastRight: Int = 0, val lastTotal: Int = 0, val lastAt: Long = 0, val runs: Int = 0)

    @Serializable
    data class State(val sets: Map<String, SetStats> = emptyMap(), val timerSeconds: Int = DEFAULT_TIMER)

    private val file = File(dir, "es-drills.json")
    private val json = Json { ignoreUnknownKeys = true }
    @Volatile private var cached: State? = null

    @Synchronized
    fun state(): State = cached ?: runCatching {
        if (file.exists()) json.decodeFromString(State.serializer(), file.readText()) else State()
    }.getOrElse { State() }.also { cached = it }

    @Synchronized
    private fun write(s: State) {
        cached = s
        runCatching {
            val tmp = File(file.parentFile, "es-drills.json.tmp")
            tmp.writeText(json.encodeToString(State.serializer(), s))
            if (!tmp.renameTo(file)) {
                file.delete()
                tmp.renameTo(file)
            }
        }
    }

    /** A run ended with at least one answer. */
    @Synchronized
    fun finished(setId: String, right: Int, total: Int, best: Int, nowMs: Long = System.currentTimeMillis()) {
        if (total <= 0) return
        val s = state()
        val prev = s.sets[setId] ?: SetStats()
        write(s.copy(sets = s.sets + (setId to SetStats(maxOf(prev.best, best), right, total, nowMs, prev.runs + 1))))
    }

    @Synchronized
    fun setTimer(seconds: Int) = write(state().copy(timerSeconds = seconds))

    @Synchronized
    fun clear() {
        cached = State()
        file.delete()
    }

    companion object {
        const val DEFAULT_TIMER = 10
        /** The timer choices (seconds; 0 = none). */
        val TIMERS = listOf(6, 10, 15, 0)
    }
}
