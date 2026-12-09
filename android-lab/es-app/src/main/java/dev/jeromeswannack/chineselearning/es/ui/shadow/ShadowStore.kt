package dev.jeromeswannack.chineselearning.es.ui.shadow

import dev.jeromeswannack.chineselearning.lab.core.es.EsShadow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

/**
 * 跟读's memory on the phone (a small JSON file, written atomically): her last rating of each sentence (core
 * EsShadow.Record — the order of the next sitting), the speed she picked and whether the text shows. Practice only:
 * nothing here is a review event, nothing is uploaded. Cleared with the account (EsRepository).
 */
class ShadowStore(dir: File) {
    @Serializable
    data class State(
        val records: Map<String, EsShadow.Record> = emptyMap(),
        val speed: Float = 1f,
        val showText: Boolean = true,
    )

    private val file = File(dir, "es-shadow.json")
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
            val tmp = File(file.parentFile, "es-shadow.json.tmp")
            tmp.writeText(json.encodeToString(State.serializer(), s))
            if (!tmp.renameTo(file)) {
                file.delete()
                tmp.renameTo(file)
            }
        }
    }

    /** 跟上了 (again = false) / 还要练 (again = true). */
    @Synchronized
    fun rate(key: String, again: Boolean, nowMs: Long = System.currentTimeMillis()) {
        val s = state()
        // At most this many sentences remembered (the oldest ratings go first).
        val records = (s.records + (key to EsShadow.rate(s.records[key], again, nowMs)))
            .entries.sortedByDescending { it.value.at }.take(MAX_RECORDS).associate { it.key to it.value }
        write(s.copy(records = records))
    }

    @Synchronized
    fun setSpeed(speed: Float) = write(state().copy(speed = speed))

    @Synchronized
    fun setShowText(show: Boolean) = write(state().copy(showText = show))

    @Synchronized
    fun clear() {
        cached = State()
        file.delete()
    }

    companion object {
        const val MAX_RECORDS = 2_000
    }
}
