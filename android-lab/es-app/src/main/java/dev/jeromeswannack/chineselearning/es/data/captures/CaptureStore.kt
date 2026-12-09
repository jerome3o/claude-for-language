package dev.jeromeswannack.chineselearning.es.data.captures

import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.data.api.ApiResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.util.UUID

/** A capture not uploaded yet (offline-first). [audio] = a recording the server will transcribe (no text yet). */
@Serializable
data class PendingCapture(
    val id: String,
    val text: String,
    val source: String,
    val captured_at: String,
    val audio: String? = null,
    /** The server refused it (4xx): why — it waits for her to edit or delete it. */
    val problem: String? = null,
)

/** ✓ 用上了 / taken back, not uploaded yet. */
@Serializable
data class PendingUsed(val id: String, val used: Boolean, val used_at: String? = null)

@Serializable
data class CaptureState(
    /** The server's list (newest first), as of the last refresh. */
    val captures: List<CaptureDto> = emptyList(),
    /** Every ✓ on the server (uncapped), as of the last refresh. */
    val used: List<UsedDto> = emptyList(),
    val outbox: List<PendingCapture> = emptyList(),
    val usedOutbox: List<PendingUsed> = emptyList(),
    /** "还没" on the prompt: capture id → the study day she put it off (asked again the next day). */
    val putOff: Map<String, String> = emptyMap(),
    /** Deleted on the phone, not yet on the server. */
    val deleteOutbox: List<String> = emptyList(),
)

/** What an upload round did: [uploaded] new captures, [stoppedBy] = why it stopped early (offline / server busy), null = all done. */
data class CaptureSyncResult(val uploaded: Int, val refreshed: Boolean, val stoppedBy: Throwable? = null)

/**
 * 「我没说出口的话」on the phone: the server's list + the outboxes (new captures, ✓ marks, deletions) in one
 * small JSON file, written whole and atomically (temp + rename). Offline-first: saving, ✓ and 还没 work with no
 * network; [sync] uploads what waits and refreshes the list. Her words never leave her account (the routes are
 * hers only); a recording is deleted from the phone once the server has its text.
 */
class CaptureStore(private val dir: File) {
    private val file = File(dir, "es-captures.json")
    val audioDir: File = File(dir, "captures").apply { mkdirs() }
    private val lock = Mutex()
    private val syncLock = Mutex()

    private val _state = MutableStateFlow(load())
    val state: StateFlow<CaptureState> = _state.asStateFlow()

    private fun load(): CaptureState = runCatching {
        if (file.exists()) captureJson.decodeFromString(CaptureState.serializer(), file.readText()) else CaptureState()
    }.getOrElse { CaptureState() }

    private fun save(s: CaptureState) {
        val tmp = File(dir, "es-captures.json.tmp")
        tmp.writeText(captureJson.encodeToString(CaptureState.serializer(), s))
        if (!tmp.renameTo(file)) {
            file.delete()
            tmp.renameTo(file)
        }
    }

    private suspend fun edit(change: (CaptureState) -> CaptureState): CaptureState = withContext(Dispatchers.IO) {
        lock.withLock {
            val next = change(_state.value)
            save(next)
            _state.value = next
            next
        }
    }

    /** Everything to show: the server's rows (with ✓ / deletions not uploaded yet applied) + the outbox. */
    fun all(s: CaptureState = _state.value): List<Capture> = mergedCaptures(s)

    // ---------------- her actions (offline) ----------------

    /** 保存: kept on the phone at once (uploaded by [sync]). A spoken capture with no text yet carries its recording. */
    suspend fun add(text: String, source: String, nowMs: Long = System.currentTimeMillis(), audio: File? = null, id: String = UUID.randomUUID().toString()): PendingCapture {
        val p = PendingCapture(id, text.replace(Regex("\\s+"), " ").trim(), source, Js.toIsoString(nowMs), audio?.absolutePath)
        edit { it.copy(outbox = it.outbox + p) }
        return p
    }

    /** ✓ 用上了 (used = true) or taken back. */
    suspend fun markUsed(id: String, used: Boolean, nowMs: Long = System.currentTimeMillis()) {
        val mark = PendingUsed(id, used, if (used) Js.toIsoString(nowMs) else null)
        edit { s -> s.copy(usedOutbox = s.usedOutbox.filter { it.id != id } + mark) }
    }

    /** 还没: not today — asked again on the next study day. */
    suspend fun putOff(id: String, dayKey: String) {
        edit { s -> s.copy(putOff = (s.putOff + (id to dayKey)).filterKeys { k -> s.captures.any { it.id == k } || k == id }) }
    }

    /** Her words gone from the phone at once (and from the server on the next [sync]); the card stays. */
    suspend fun delete(id: String) {
        var audio: String? = null
        edit { s ->
            val local = s.outbox.firstOrNull { it.id == id }
            audio = local?.audio
            if (local != null) s.copy(outbox = s.outbox.filter { it.id != id })
            else s.copy(captures = s.captures.filter { it.id != id }, usedOutbox = s.usedOutbox.filter { it.id != id }, deleteOutbox = s.deleteOutbox + id)
        }
        audio?.let { File(it).delete() }
    }

    /** What the background upload still has to send (a refused capture waits for her, not for the network). */
    fun waitingUploads(s: CaptureState = _state.value): Int = s.outbox.count { it.problem == null } + s.usedOutbox.size + s.deleteOutbox.size

    /** Everything not on the server — refused captures included (the sign-out warning). */
    fun notUploaded(s: CaptureState = _state.value): Int = s.outbox.size + s.usedOutbox.size + s.deleteOutbox.size

    /** Every ✓ (epoch ms): the server's, with the marks not uploaded yet applied (count + streak). */
    fun usedTimes(s: CaptureState = _state.value): List<Long> = usedTimesOf(s)

    // ---------------- sync ----------------

    /**
     * Upload what waits (new captures, then ✓ marks, then deletions), then refresh the list. Stops at the first
     * "try again later" (offline, 5xx, 429) and returns it; a 401 throws (the session ended).
     */
    suspend fun sync(api: Api): CaptureSyncResult = syncLock.withLock {
        var uploaded = 0
        try {
            for (p in _state.value.outbox.filter { it.problem == null }) {
                if (p.text.isBlank() && (p.audio == null || !File(p.audio).exists())) {
                    // The recording is gone (storage cleared): it can never go up — say so, never block the rest.
                    edit { s -> s.copy(outbox = s.outbox.map { if (it.id == p.id) it.copy(problem = AUDIO_GONE) else it }) }
                    continue
                }
                val res = if (p.text.isBlank()) api.uploadSpokenCapture(p.id, p.captured_at, File(p.audio!!))
                else api.uploadCapture(p.id, p.text, p.source, p.captured_at)
                when (outcome(res)) {
                    Outcome.OK -> {
                        val dto = runCatching { captureJson.decodeFromString(CaptureOneDto.serializer(), res.body).capture }.getOrNull()
                        edit { s -> s.copy(outbox = s.outbox.filter { it.id != p.id }, captures = listOfNotNull(dto) + s.captures.filter { it.id != p.id }) }
                        p.audio?.let { File(it).delete() }
                        uploaded++
                    }
                    Outcome.REFUSED -> edit { s -> s.copy(outbox = s.outbox.map { if (it.id == p.id) it.copy(problem = errorOf(res) ?: REFUSED) else it }) }
                    Outcome.LATER -> return CaptureSyncResult(uploaded, false, ServerBusy(res.code))
                }
            }
            for (m in _state.value.usedOutbox) {
                val res = api.setCaptureUsed(m.id, m.used, m.used_at)
                if (outcome(res) == Outcome.LATER) return CaptureSyncResult(uploaded, false, ServerBusy(res.code))
                // Done, or gone on the server (404): either way nothing waits.
                val dto = if (res.ok) runCatching { captureJson.decodeFromString(CaptureOneDto.serializer(), res.body).capture }.getOrNull() else null
                edit { s -> s.copy(usedOutbox = s.usedOutbox.filter { it != m }, captures = s.captures.map { c -> if (dto != null && c.id == dto.id) dto else c }) }
            }
            for (id in _state.value.deleteOutbox) {
                val res = api.deleteCapture(id)
                if (outcome(res) == Outcome.LATER) return CaptureSyncResult(uploaded, false, ServerBusy(res.code))
                edit { s -> s.copy(deleteOutbox = s.deleteOutbox.filter { it != id }) }
            }
            val list = api.captureList()
            if (!list.ok) return CaptureSyncResult(uploaded, false, ServerBusy(list.code))
            val listed = captureJson.decodeFromString(CaptureListDto.serializer(), list.body)
            edit { s ->
                // A row deleted on the phone meanwhile stays gone; put-offs of rows that no longer exist are dropped.
                val kept = listed.captures.filter { c -> c.id !in s.deleteOutbox }
                s.copy(captures = kept, used = listed.used, putOff = s.putOff.filterKeys { k -> kept.any { it.id == k } })
            }
            CaptureSyncResult(uploaded, true)
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            CaptureSyncResult(uploaded, false, e)
        }
    }

    /** 重试 on a failed one (online only): the server queues it again. */
    suspend fun retry(api: Api, id: String): Boolean {
        val res = api.retryCapture(id)
        if (!res.ok) return false
        val dto = runCatching { captureJson.decodeFromString(CaptureOneDto.serializer(), res.body).capture }.getOrNull() ?: return true
        edit { s -> s.copy(captures = s.captures.map { if (it.id == id) dto else it }) }
        return true
    }

    /** Another account signs in: nothing of this one's words stays. */
    suspend fun clear() {
        edit { CaptureState() }
        audioDir.listFiles()?.forEach { it.delete() }
    }

    class ServerBusy(val code: Int) : Exception("server answered $code")

    private enum class Outcome { OK, REFUSED, LATER }

    private fun outcome(res: ApiResponse): Outcome = when {
        res.ok -> Outcome.OK
        res.code == 408 || res.code == 429 || res.code >= 500 -> Outcome.LATER
        // 400 / 403 / 404 / 409 / 413 / 422: the server will never take it as it is.
        else -> Outcome.REFUSED
    }

    companion object {
        const val REFUSED = "服务器没有接受这句话，请删除后重新记下。"
        const val AUDIO_GONE = "录音找不到了，请删除后重新记下。"
        const val STUCK = "好像卡住了，请点「重试」。"

        fun usedTimesOf(s: CaptureState): List<Long> {
            val times = HashMap<String, Long>()
            for (u in s.used) ms(u.used_at)?.let { times[u.id] = it }
            for (m in s.usedOutbox) {
                val t = m.used_at?.let(::ms)
                if (m.used && t != null) times[m.id] = t else times.remove(m.id)
            }
            for (id in s.deleteOutbox) times.remove(id)
            return times.values.toList()
        }

        private fun ms(iso: String): Long? = runCatching { Js.parseDate(iso) }.getOrNull()

        /** The merge [all] shows (pure: tested). */
        fun mergedCaptures(s: CaptureState, nowMs: Long = System.currentTimeMillis()): List<Capture> {
            val used = s.usedOutbox.associateBy { it.id }
            val server = s.captures.filter { it.id !in s.deleteOutbox }.map { d ->
                val mark = used[d.id]
                val usedAt = if (mark != null) mark.used_at else d.used_at
                Capture(
                    id = d.id, text = d.text, source = d.source, capturedAtMs = ms(d.captured_at) ?: 0L, status = d.status,
                    spanish = d.spanish, meaning = d.meaning, explanation = d.explanation, noteId = d.note_id, audioUrl = d.audio_url,
                    usedAtMs = usedAt?.let(::ms), error = d.error,
                    stuck = CaptureRules.isStuck(d.status, d.updated_at?.let(::ms), nowMs),
                )
            }
            val serverIds = server.mapTo(HashSet()) { it.id }
            val local = s.outbox.filter { it.id !in serverIds }.map { p ->
                Capture(
                    id = p.id, text = p.text, source = p.source, capturedAtMs = ms(p.captured_at) ?: 0L, status = Capture.STATUS_LOCAL,
                    local = true, awaitingTranscript = p.text.isBlank() && p.audio != null, problem = p.problem,
                )
            }
            return (local + server).sortedByDescending { it.capturedAtMs }
        }
    }
}
