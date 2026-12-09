package dev.jeromeswannack.chineselearning.es.ui.roleplay

import android.content.Context
import android.media.MediaPlayer
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.audio.EsRecorder
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.audio.rememberMicPermission
import kotlinx.coroutines.launch
import java.io.File

/** A press shorter than this is a tap, not a take: nothing is sent. */
const val MIN_TAKE_MS = 400L

/** A take longer than this stops by itself (and is transcribed as if she had let go). */
const val MAX_TAKE_MS = 60_000L

private enum class RolePlayStep { PICK, CHAT, SUMMARY }

/**
 * 情景对话 wired to the app: the scenario list (+ her past conversations, online), one conversation
 * ([RolePlaySession]) with push-to-talk on the shared [EsRecorder] (Soniox live transcription, es hints;
 * the upload path when live gives nothing), Claude's lines played as they come, and the feedback after 结束.
 * Back goes one step back (conversation → list); a conversation left half-way can be continued from the list.
 */
@Composable
fun RolePlayRoute(app: EsApp, onExit: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val player = remember { MediaLinePlayer(context) }
    val backend = remember { ApiRolePlayBackend(app.repo.api) }
    var session by remember { mutableStateOf<RolePlaySession?>(null) }
    // Spanish only: a 'zh' hint can flip a weak A2 accent into Chinese (docs/SPANISH_APP.md "Transcription").
    val recorder = remember { EsRecorder(context, app.repo.api, scope, languageHints = listOf("es")) }
    var step by remember { mutableStateOf(RolePlayStep.PICK) }
    var pick by remember { mutableStateOf(RolePlayPickUi(offline = !EsRecorder.isOnline(context))) }
    var pressAt by remember { mutableStateOf(0L) }
    val track: (String, Map<String, Any?>) -> Unit = { e, p -> app.analytics.track(e, p) }

    DisposableEffect(Unit) {
        recorder.beforeMic = { session?.stopAudio() }
        onDispose {
            recorder.release()
            session?.release()
            player.stop()
        }
    }

    var maxTake by remember { mutableStateOf<Job?>(null) }

    fun newSession(): RolePlaySession {
        session?.release()
        recorder.cancel()
        return RolePlaySession(backend, player, scope, track).also { session = it }
    }

    /** Leaving the conversation (back): the take, the review timer, the voice and every call it started stop. */
    fun leave() {
        maxTake?.cancel()
        recorder.cancel()
        session?.release()
        step = RolePlayStep.PICK
    }

    /** She let go (or the take hit [MAX_TAKE_MS]): transcribe, then the session shows what was heard. */
    fun finishTake(s: RolePlaySession, releasedAt: Long) {
        maxTake?.cancel()
        if (!recorder.recording) return
        s.recordingStopped()
        scope.launch {
            val take = recorder.stop()
            val heard = when (val t = take?.transcript) {
                is EsTranscript.Text -> Heard.Text(t.text, t.via, if (t.via == "live") recorder.unsure.value else emptyList())
                EsTranscript.Offline -> Heard.Offline
                EsTranscript.SignedOut -> Heard.SignedOut
                EsTranscript.Failed, null -> Heard.Failed
            }
            if (!s.released) s.heard(heard, releasedAt)
        }
    }

    // The app in the background (screen off, another app): the take is thrown away, the voice stops and nothing
    // is sent by itself; back in the app the conversation waits where it was.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_STOP -> {
                    maxTake?.cancel()
                    if (recorder.recording) {
                        recorder.cancel()
                        session?.takeCancelled()
                    }
                    session?.pause()
                }
                Lifecycle.Event.ON_START -> session?.resume()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    fun loadPast() {
        val online = EsRecorder.isOnline(context)
        pick = pick.copy(offline = !online, pastLoading = online)
        if (!online) return
        scope.launch {
            val list = app.safely("roleplay list") { backend.list() }
            pick = pick.copy(past = list ?: pick.past, pastLoading = false)
        }
    }

    LaunchedEffect(step) {
        if (step == RolePlayStep.PICK) loadPast()
        if (step == RolePlayStep.CHAT) recorder.prefetch()
    }

    val askMic = rememberMicPermission { granted -> if (!granted) session?.micDenied() }

    BackHandler(enabled = step != RolePlayStep.PICK) { leave() }

    when (step) {
        RolePlayStep.PICK -> RolePlayPickScreen(
            pick,
            RolePlayPickActions(
                onBack = onExit,
                onLevel = { pick = pick.copy(level = it) },
                onScenario = { id ->
                    newSession().start(id, pick.level, null)
                    step = RolePlayStep.CHAT
                },
                onCustomToggle = { pick = pick.copy(customOpen = !pick.customOpen) },
                onCustomText = { pick = pick.copy(customText = it) },
                onCustomStart = {
                    val text = pick.customText.trim()
                    if (text.isNotEmpty()) {
                        newSession().start(RolePlayZh.CUSTOM_ID, pick.level, text)
                        step = RolePlayStep.CHAT
                    }
                },
                onOpenPast = { c ->
                    newSession().open(c) { ended -> step = if (ended) RolePlayStep.SUMMARY else RolePlayStep.CHAT }
                    step = RolePlayStep.CHAT
                },
            ),
        )
        RolePlayStep.CHAT -> {
            val s = session ?: return
            val ui by s.chat.collectAsState()
            val level by recorder.level.collectAsState()
            val partial by recorder.partial.collectAsState()
            LaunchedEffect(partial) { s.partial(partial) }
            RolePlayChatScreen(
                ui, level,
                RolePlayChatActions(
                    onBack = ::leave,
                    onEnd = { s.end { step = RolePlayStep.SUMMARY } },
                    onReplay = s::replay,
                    onRetry = s::retry,
                    onRedo = s::redo,
                    onDiscardFailed = s::discardFailed,
                    onSendNow = s::confirm,
                    onShowFeedback = { step = RolePlayStep.SUMMARY },
                    onPressStart = {
                        if (!EsRecorder.hasPermission(context)) {
                            askMic()
                        } else {
                            pressAt = System.currentTimeMillis()
                            if (recorder.start()) {
                                s.recordingStarted()
                                maxTake?.cancel()
                                maxTake = scope.launch {
                                    delay(MAX_TAKE_MS)
                                    maxTake = null
                                    finishTake(s, System.currentTimeMillis())
                                }
                            } else {
                                s.micDenied()
                            }
                        }
                    },
                    onPressEnd = { released ->
                        if (recorder.recording) {
                            val releasedAt = System.currentTimeMillis()
                            if (!released || releasedAt - pressAt < MIN_TAKE_MS) {
                                maxTake?.cancel()
                                recorder.cancel()
                                s.tooShort()
                            } else {
                                finishTake(s, releasedAt)
                            }
                        }
                    },
                ),
            )
        }
        RolePlayStep.SUMMARY -> {
            val s = session ?: return
            val summary by s.summary.collectAsState()
            val ui = summary
            if (ui == null) {
                RolePlayLoading()
            } else {
                RolePlaySummaryScreen(ui, RolePlaySummaryActions(onBack = ::leave, onAdd = s::addCard, onToggleLines = s::toggleLines))
            }
        }
    }
}

/** Claude's clips: written to the cache and played by a MediaPlayer, one at a time. */
class MediaLinePlayer(context: Context) : LinePlayer {
    private val dir = File(context.cacheDir, "es-roleplay").apply { mkdirs() }
    private var player: MediaPlayer? = null

    override fun play(bytes: ByteArray, onDone: () -> Unit): Boolean {
        stop()
        val file = File(dir, "line.mp3")
        val p = MediaPlayer()
        return try {
            file.writeBytes(bytes)
            p.setDataSource(file.absolutePath)
            p.setOnCompletionListener {
                it.release()
                if (player === it) player = null
                onDone()
            }
            p.prepare()
            p.start()
            player = p
            true
        } catch (e: Exception) {
            p.release()
            false
        }
    }

    override fun stop() {
        player?.let { p -> runCatching { if (p.isPlaying) p.stop() }; p.release() }
        player = null
    }
}
