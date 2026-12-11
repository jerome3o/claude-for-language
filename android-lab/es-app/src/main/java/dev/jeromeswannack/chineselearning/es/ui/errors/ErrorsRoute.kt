package dev.jeromeswannack.chineselearning.es.ui.errors

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.audio.EsRecorder
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * 我的常见错误 wired to the app: her mistakes by kind (GET /api/es/errors), one kind's sentences, and "专项练习" —
 * the server makes / reuses the speaking cards of that kind's newest mistakes and bumps them to today; the phone
 * syncs (the new notes and the bumps come down) and [onPractice] opens a speaking-only sitting of just those cards.
 * Online only; a calm Chinese notice otherwise.
 */
@Composable
fun ErrorsRoute(app: EsApp, onExit: () -> Unit, onPractice: (Set<String>) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val backend = remember { ApiErrorsBackend(app.repo.api) }
    var ui by remember { mutableStateOf(ErrorsUi(loading = true)) }
    var open by remember { mutableStateOf<ErrorTypeUi?>(null) }

    fun load() {
        if (!EsRecorder.isOnline(context)) {
            ui = ErrorsUi(notice = ErrorsZh.OFFLINE, canRetry = true)
            return
        }
        ui = ui.copy(loading = true, notice = null)
        scope.launch {
            val stats = try {
                backend.stats()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
            ui = if (stats != null) ErrorsUi(stats = stats) else ErrorsUi(notice = ErrorsZh.FAILED, canRetry = true)
            if (stats != null) app.analytics.track("es.errors_view", mapOf("total" to stats.total, "types" to stats.types.count { it.total > 0 }))
        }
    }

    LaunchedEffect(Unit) { load() }

    fun openType(tag: String) {
        open = ErrorTypeUi(tag, stats = ui.stats?.types?.firstOrNull { it.tag == tag }, loading = true)
        scope.launch {
            val items = runCatching { backend.items(tag) }.getOrNull()
            val now = open ?: return@launch
            if (now.tag != tag) return@launch
            open = if (items != null) now.copy(items = items.items, loading = false) else now.copy(loading = false, notice = ErrorsZh.FAILED)
        }
    }

    fun practice(tag: String) {
        val now = open ?: return
        if (now.practicing) return
        if (!EsRecorder.isOnline(context)) {
            open = now.copy(notice = ErrorsZh.OFFLINE)
            app.analytics.track("es.errors_review", mapOf("tag" to tag, "cards" to 0, "result" to "offline"))
            return
        }
        open = now.copy(practicing = true, notice = null)
        scope.launch {
            val res = try {
                backend.review(tag)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
            if (res == null) {
                open = open?.copy(practicing = false, notice = ErrorsZh.PRACTICE_FAILED)
                app.analytics.track("es.errors_review", mapOf("tag" to tag, "cards" to 0, "result" to "failed"))
                return@launch
            }
            if (res.note_ids.isEmpty()) {
                open = open?.copy(practicing = false, notice = ErrorsZh.PRACTICE_EMPTY, noticeKind = NoticeKind.Info)
                app.analytics.track("es.errors_review", mapOf("tag" to tag, "cards" to 0, "result" to "empty"))
                return@launch
            }
            // The new notes and their bumps come down with a sync (after any sync already running); then the sitting has them.
            val synced = app.safely("sync for practice") {
                var waited = 0
                while (app.repo.status.value.running && waited < 30_000) {
                    kotlinx.coroutines.delay(250)
                    waited += 250
                }
                app.repo.sync()
                app.repo.status.value.error == null
            } == true
            app.analytics.track("es.errors_review", mapOf("tag" to tag, "cards" to res.note_ids.size, "result" to if (synced) "ok" else "failed"))
            if (!synced) {
                open = open?.copy(practicing = false, notice = ErrorsZh.PRACTICE_SYNC_FAILED)
                return@launch
            }
            open = open?.copy(practicing = false)
            onPractice(res.note_ids.toSet())
        }
    }

    BackHandler(enabled = open != null) { open = null }

    val o = open
    if (o != null) {
        ErrorTypeScreen(o, ErrorTypeActions(onBack = { open = null }, onPractice = { practice(o.tag) }))
    } else {
        ErrorsScreen(ui, ErrorsActions(onBack = onExit, onRetry = ::load, onOpen = ::openType))
    }
}
