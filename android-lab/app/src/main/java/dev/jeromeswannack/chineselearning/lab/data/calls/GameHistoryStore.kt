package dev.jeromeswannack.chineselearning.lab.data.calls

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory
import dev.jeromeswannack.chineselearning.lab.data.api.myGameHistory
import dev.jeromeswannack.chineselearning.lab.data.platform.Outbox
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * 🕘 My game history (docs/VIDEO_CALLS.md "🕘 Game history"; web services/gameHistory.ts): the last GET /api/me/game-history
 * kept in the JsonCache ("games/history"), so the games menu's history, its "to go over" counts and the bests show on the
 * train. "✓ Got it" / undo changes the cached history at once and goes through the Outbox
 * (`POST /api/me/game-feedback/:id/resolve`, idempotent); a fresh read keeps the marks still waiting in the Outbox on top.
 */
class GameHistoryStore(private val app: LabApp) {
    private val _history = MutableStateFlow<GameHistory.History?>(null)
    val history: StateFlow<GameHistory.History?> = _history.asStateFlow()
    private val _loading = MutableStateFlow(false)
    val loading: StateFlow<Boolean> = _loading.asStateFlow()

    /** The cached history at once, then (online) a fresh one. Never throws. */
    suspend fun load() {
        if (_history.value == null) {
            runCatching { app.cache.get<GameHistory.History>(KEY) }.getOrNull()?.let { _history.value = withPending(it) }
        }
        if (!app.online.value || app.prefs.sessionToken == null) return
        _loading.value = true
        try {
            runCatching { app.repo.api.myGameHistory() }.onSuccess { fresh ->
                runCatching { app.cache.put(KEY, KIND, fresh) }
                _history.value = withPending(fresh)
            }
        } finally {
            _loading.value = false
        }
    }

    /** "✓ Got it" (or undo) on one of my items: kept now, sent by the Outbox (at once when online). */
    suspend fun mark(itemId: String, resolved: Boolean) {
        val cur = _history.value
        if (cur != null) {
            val next = cur.copy(feedback = GameHistory.withResolved(cur.feedback, mapOf(itemId to resolved)))
            _history.value = next
            runCatching { app.cache.put(KEY, KIND, next) }
        }
        app.outbox.enqueueJson(OUTBOX_KIND, "POST", resolvePath(itemId), ResolveBody(resolved), id = "gfr-$itemId-${System.currentTimeMillis()}")
        if (app.online.value) app.safely("game feedback mark") { app.outbox.drain() }
    }

    /** The marks still waiting in the Outbox, on top of a history read. */
    private suspend fun withPending(h: GameHistory.History): GameHistory.History {
        val marks = LinkedHashMap<String, Boolean>()
        runCatching {
            for (e in app.outbox.all().filter { it.kind == OUTBOX_KIND && it.state == Outbox.PENDING }.sortedBy { it.createdAt }) {
                val id = e.path.removePrefix(PATH_PREFIX).removeSuffix(PATH_SUFFIX)
                val resolved = e.bodyJson?.let { Json.parseToJsonElement(it).jsonObject["resolved"]?.jsonPrimitive?.boolean } ?: true
                marks[id] = resolved
            }
        }
        return if (marks.isEmpty()) h else h.copy(feedback = GameHistory.withResolved(h.feedback, marks))
    }

    /** Signed out / another account. */
    suspend fun clear() {
        _history.value = null
        runCatching { app.cache.delete(KEY) }
    }

    @Serializable
    data class ResolveBody(val resolved: Boolean)

    companion object {
        const val KEY = "games/history"
        const val KIND = "games"
        const val OUTBOX_KIND = "game_feedback_resolve"
        private const val PATH_PREFIX = "/api/me/game-feedback/"
        private const val PATH_SUFFIX = "/resolve"
        fun resolvePath(itemId: String) = PATH_PREFIX + java.net.URLEncoder.encode(itemId, "UTF-8") + PATH_SUFFIX
    }
}
