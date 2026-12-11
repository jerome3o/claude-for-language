package dev.jeromeswannack.chineselearning.es.ui.monologue

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.io.File

/** A monologue recorded on this phone: kept here until the server has it (offline: sent later), its file kept for ▶. */
@Serializable
data class LocalMonologue(
    val id: String,
    val topicId: String,
    val studyDay: String,
    /** ISO. */
    val recordedAt: String,
    val durationMs: Long,
    /** The live transcript (null = none: the server transcribes the recording). */
    val transcript: String? = null,
    val unsure: List<String> = emptyList(),
    /** The server has it (analysed, or kept with a failed analysis it can retry). */
    val uploaded: Boolean = false,
    /** The server refused it for good (4xx): its reason; she can only delete it. */
    val refused: String? = null,
)

/**
 * The phone's monologues (`files/es-monologues/`): one WAV per recording + `index.json` (written atomically). An
 * entry not uploaded yet is the outbox (offline on the train: recorded now, analysed once online). The newest
 * [KEEP_FILES] recordings stay on the phone so ▶ works offline; older ones come down from the server when played.
 */
class MonologueStore(filesDir: File) {
    private val dir = File(filesDir, DIR).apply { mkdirs() }
    private val index = File(dir, "index.json")
    private val lock = Any()

    fun all(): List<LocalMonologue> = synchronized(lock) { read() }

    fun pending(): List<LocalMonologue> = all().filter { !it.uploaded && it.refused == null }

    fun fileOf(id: String): File = File(dir, "$id.wav")

    /** Keeps a take: its file moves here (out of the recorder's cache, which keeps only the newest few). */
    fun add(entry: LocalMonologue, take: File): LocalMonologue = synchronized(lock) {
        val dest = fileOf(entry.id)
        if (!take.renameTo(dest)) {
            take.copyTo(dest, overwrite = true)
            take.delete()
        }
        write(read().filter { it.id != entry.id } + entry)
        prune()
        entry
    }

    fun update(id: String, change: (LocalMonologue) -> LocalMonologue) = synchronized(lock) {
        write(read().map { if (it.id == id) change(it) else it })
    }

    fun remove(id: String) = synchronized(lock) {
        write(read().filter { it.id != id })
        fileOf(id).delete()
    }

    /** Only the newest [KEEP_FILES] recordings stay (never one still waiting to upload). */
    private fun prune() {
        val waiting = read().filter { !it.uploaded }.map { "${it.id}.wav" }.toSet()
        val files = dir.listFiles { f -> f.name.endsWith(".wav") }?.sortedByDescending { it.lastModified() } ?: return
        files.drop(KEEP_FILES).filter { it.name !in waiting }.forEach { it.delete() }
        // Entries uploaded long ago need no row here (the server has them): keep the index small.
        val rows = read()
        val keep = rows.filter { !it.uploaded || fileOf(it.id).exists() }
        if (keep.size != rows.size) write(keep)
    }

    private fun read(): List<LocalMonologue> = runCatching {
        if (!index.exists()) emptyList() else monologueJson.decodeFromString(ListSerializer(LocalMonologue.serializer()), index.readText())
    }.getOrDefault(emptyList())

    private fun write(list: List<LocalMonologue>) {
        val tmp = File(dir, "index.json.tmp")
        tmp.writeText(monologueJson.encodeToString(ListSerializer(LocalMonologue.serializer()), list))
        if (!tmp.renameTo(index)) {
            index.writeText(tmp.readText())
            tmp.delete()
        }
    }

    companion object {
        const val DIR = "es-monologues"
        const val KEEP_FILES = 30
    }
}
