package dev.jeromeswannack.chineselearning.lab.data.admin

import dev.jeromeswannack.chineselearning.lab.data.SyncRun
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File

/**
 * The phone's recent syncs, newest first (Admin → Sync & debug; the web's `sync_logs` IndexedDB table
 * shown on /admin "Sync Debug"). Kept in one small JSON file next to the app's data, [MAX] runs at most:
 * how long each took, full or incremental, its steps and, for a failed one, the error sentence. It holds
 * no card content. Every read / write is wrapped: a broken file is started again, never a crash.
 */
class SyncRunLog(private val file: File) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val serializer = ListSerializer(SyncRun.serializer())
    private val lock = Any()

    fun all(): List<SyncRun> = synchronized(lock) {
        runCatching { if (file.exists()) json.decodeFromString(serializer, file.readText()) else emptyList() }.getOrDefault(emptyList())
    }

    fun add(run: SyncRun) = synchronized(lock) {
        runCatching {
            val next = (listOf(run) + all()).take(MAX)
            file.parentFile?.mkdirs()
            val tmp = File(file.path + ".tmp")
            tmp.writeText(json.encodeToString(serializer, next))
            if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) }
        }
        Unit
    }

    fun clear() = synchronized(lock) { runCatching { file.delete() }; Unit }

    companion object {
        const val MAX = 50
    }
}
