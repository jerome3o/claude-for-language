package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.jeromeswannack.chineselearning.lab.LabApp
import kotlinx.coroutines.launch

/**
 * 🕘 My game history for the games menu (data/calls/GameHistoryStore.kt): the cached history, "✓ Got it" through the
 * Outbox, ▶ with the lesson speaker, and the analytics (web hooks/useGameHistory.ts). Load it with [loadGameHistory] when
 * the menu opens.
 */
@Composable
fun rememberGameHistoryUi(app: LabApp): GameHistoryUi {
    val store = app.gameHistory
    val history by store.history.collectAsStateWithLifecycle()
    val loading by store.loading.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val speaker = remember { dev.jeromeswannack.chineselearning.lab.ui.editor.LessonSpeaker(app, scope) }
    return GameHistoryUi(
        history = history,
        loading = loading,
        onResolve = { item, resolved ->
            app.analytics.track("call.game_feedback_resolve", mapOf("kind" to item.kind, "resolved" to resolved, "offline" to !app.online.value))
            scope.launch { app.safely("game feedback mark") { store.mark(item.id, resolved) } }
        },
        onSpeak = { text -> speaker.speak(text) },
        onOpen = { view, plays, n -> app.analytics.track("call.game_history_open", mapOf("view" to view, "plays" to plays, "to_go_over" to n)) },
    )
}

/** Refresh it (the cached one shows at once). Never throws. */
suspend fun loadGameHistory(app: LabApp) {
    app.safely("game history") { app.gameHistory.load() }
}
