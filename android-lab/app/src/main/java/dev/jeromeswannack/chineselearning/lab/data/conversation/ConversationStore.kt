package dev.jeromeswannack.chineselearning.lab.data.conversation

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSessionDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSummaryDto
import dev.jeromeswannack.chineselearning.lab.data.api.callWords
import dev.jeromeswannack.chineselearning.lab.data.api.conversationSession
import dev.jeromeswannack.chineselearning.lab.data.api.conversationSessions
import dev.jeromeswannack.chineselearning.lab.data.api.deleteConversationSession
import dev.jeromeswannack.chineselearning.lab.data.api.deleteConversationWord
import kotlinx.serialization.Serializable

/**
 * 💬 Conversation helper — sessions on this phone (web services/conversation/sessions.ts): the whole
 * session in the JsonCache, and the POST to /api/conversation-sessions through the Outbox (idempotent
 * by the client ids, so a session is simply posted again whenever it changes).
 */
object ConversationStore {
    private const val KEY = "conversation/sessions"
    private const val KIND = "conversation"
    private const val KEEP = 100

    @Serializable
    data class Local(val sessions: List<ConversationSessionDto> = emptyList())

    suspend fun local(app: LabApp): List<ConversationSessionDto> = runCatching { app.cache.get<Local>(KEY) }.getOrNull()?.sessions ?: emptyList()

    /** Keep it here, and (unless [upload] is false) queue the POST. */
    suspend fun save(app: LabApp, session: ConversationSessionDto, upload: Boolean = true) {
        val rest = local(app).filter { it.id != session.id }
        app.cache.put(KEY, KIND, Local((listOf(session) + rest).sortedByDescending { it.started_at }.take(KEEP)))
        if (upload) {
            app.outbox.enqueueJson(KIND, "POST", "/api/conversation-sessions", session, id = "conv-${session.id}-${System.currentTimeMillis()}")
            app.scheduleBackgroundUpload()
        }
    }

    /**
     * "🎙 Keep the audio": the recording goes up after the session (the Outbox keeps order, so the PUT
     * follows the POST queued just before it); the staged file is the Outbox's to delete.
     */
    suspend fun saveAudio(app: LabApp, sessionId: String, file: java.io.File, mime: String) {
        if (!file.exists() || file.length() == 0L) return
        app.outbox.enqueueRaw(KIND, "PUT", "/api/conversation-sessions/${java.net.URLEncoder.encode(sessionId, "UTF-8")}/audio", file, mime, id = "conv-audio-$sessionId")
        app.scheduleBackgroundUpload()
    }

    /** Past conversations: the server's list merged with this phone's. */
    suspend fun list(app: LabApp): List<ConversationSummaryDto> {
        val mine = local(app).map { ConversationSummaryDto(it.id, it.kind, it.call_id, it.started_at, it.ended_at, it.minutes, it.words.size, it.transcript != null, it.has_audio) }
        val server = runCatching { app.repo.api.conversationSessions().sessions }.getOrDefault(emptyList())
        val byId = LinkedHashMap<String, ConversationSummaryDto>()
        for (s in server) byId[s.id] = s
        for (s in mine) byId[s.id] = s.copy(has_audio = s.has_audio || byId[s.id]?.has_audio == true)
        return byId.values.sortedByDescending { it.started_at }
    }

    /** A call's popped words: the server's plus this phone's not yet uploaded, once per word (web loadCallWords). */
    suspend fun callWords(app: LabApp, callId: String): List<dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto> {
        val server = runCatching { app.repo.api.callWords(callId).words }.getOrDefault(emptyList())
        val mine = local(app).filter { it.call_id == callId }.flatMap { it.words }
        val out = ArrayList<dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto>()
        for (w in server + mine) if (out.none { it.hanzi == w.hanzi }) out += w
        return out
    }

    suspend fun load(app: LabApp, id: String): ConversationSessionDto? {
        local(app).firstOrNull { it.id == id }?.let { return it }
        return runCatching { app.repo.api.conversationSession(id).session }.getOrNull()?.also { save(app, it, upload = false) }
    }

    suspend fun remove(app: LabApp, id: String) {
        app.cache.put(KEY, KIND, Local(local(app).filter { it.id != id }))
        runCatching { app.repo.api.deleteConversationSession(id) }
    }

    suspend fun removeWord(app: LabApp, sessionId: String, wordId: String): ConversationSessionDto? {
        val s = local(app).firstOrNull { it.id == sessionId }?.let { it.copy(words = it.words.filter { w -> w.id != wordId }) }
        if (s != null) save(app, s, upload = false)
        runCatching { app.repo.api.deleteConversationWord(sessionId, wordId) }
        return s
    }

    fun readSwitch(app: LabApp, key: String, fallback: Boolean): Boolean =
        dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSessions.storedSwitch(
            app.getSharedPreferences("conversation", android.content.Context.MODE_PRIVATE).getString(key, null), fallback,
        )

    fun writeSwitch(app: LabApp, key: String, on: Boolean) {
        app.getSharedPreferences("conversation", android.content.Context.MODE_PRIVATE).edit().putString(key, if (on) "on" else "off").apply()
    }
}
