package dev.jeromeswannack.chineselearning.es.ui.shadow

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import dev.jeromeswannack.chineselearning.es.EsApp
import dev.jeromeswannack.chineselearning.es.audio.EsRecorder
import dev.jeromeswannack.chineselearning.es.audio.EsTake
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.audio.rememberMicPermission
import dev.jeromeswannack.chineselearning.es.ui.SPEAKING_HINTS
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.es.ui.heardUi
import dev.jeromeswannack.chineselearning.es.ui.takeVia
import dev.jeromeswannack.chineselearning.lab.core.CardQueue
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.core.es.EsShadow
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.ZoneId

/** Her notes as 跟读 sees them (newest first: what she is learning now comes before older words). Pure. */
fun shadowNotes(notes: List<NoteEntity>, cards: List<CardEntity>): List<EsShadow.Note> {
    val studied = cards.filter { it.queue != CardQueue.NEW }.mapTo(HashSet()) { it.noteId }
    return notes.sortedWith(compareByDescending<NoteEntity> { it.createdAt.orEmpty() }.thenBy { it.id }).map { n ->
        EsShadow.Note(n.id, n.hanzi, n.english, n.audioUrl, n.sentenceClue, n.sentenceClueTranslation, n.sentenceClueAudioUrl, n.id in studied)
    }
}

/** Every sentence she can shadow (Home's count). */
suspend fun shadowItems(app: EsApp): List<EsShadow.Item> = withContext(Dispatchers.IO) {
    EsShadow.items(shadowNotes(app.repo.dao.allNotes(), app.repo.dao.cards()))
}

/**
 * 跟读: a sitting of [EsShadow.SET_SIZE] sentences (core EsShadow.order over her ratings). Everything works offline
 * when the clips are on the phone (they are downloaded after each sync); her words are transcribed live when online
 * (the shared EsRecorder, Spanish hints) — offline she compares by ear. Her takes stay on the phone.
 */
@Composable
fun ShadowRoute(app: EsApp, onExit: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val store = app.repo.shadow
    val player = remember { ShadowPlayer() }
    val recorder = remember { EsRecorder(context.applicationContext, app.repo.api, app.scope, languageHints = SPEAKING_HINTS).also { r -> r.beforeMic = { player.stop() } } }
    // The app is on screen: nothing plays and the microphone never opens while it is in the background.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    val foreground = { lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) }

    var round by remember { mutableIntStateOf(0) }
    var items by remember { mutableStateOf<List<EsShadow.Item>?>(null) }
    var index by remember { mutableIntStateOf(0) }
    var phase by remember { mutableStateOf(ShadowPhase.LOADING) }
    var speed by remember { mutableStateOf(1f) }
    var showText by remember { mutableStateOf(true) }
    var thenRecord by remember { mutableStateOf(false) }
    var take by remember { mutableStateOf<EsTake?>(null) }
    var heard by remember { mutableStateOf<dev.jeromeswannack.chineselearning.es.ui.HeardUi?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var noticeSettings by remember { mutableStateOf(false) }
    var practised by remember { mutableIntStateOf(0) }
    var again by remember { mutableIntStateOf(0) }
    var stopping by remember { mutableStateOf(false) }
    val startedAt = remember { System.currentTimeMillis() }

    val recPhase by recorder.phase.collectAsState()
    val levelState = recorder.level.collectAsState()
    val liveState = recorder.partial.collectAsState()
    val levelOf = remember { { levelState.value } }
    val liveOf = remember { { liveState.value } }
    val playing by player.playing.collectAsState()

    val ended = rememberUpdatedState(practised)
    DisposableEffect(Unit) {
        onDispose {
            player.stop()
            recorder.release()
            app.analytics.track("es.shadow_end", mapOf("practised" to ended.value, "duration_ms" to System.currentTimeMillis() - startedAt))
        }
    }
    // Leaving the app: the take is thrown away and the voice stops (nothing records or plays in the background).
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_STOP) {
        recorder.cancel()
        player.stop()
        if (phase == ShadowPhase.PLAYING) phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
        thenRecord = false
    }

    LaunchedEffect(round) {
        phase = ShadowPhase.LOADING
        val all = app.safely("shadow sentences") { shadowItems(app) } ?: emptyList()
        val today = StudyQueue.startOfDay(System.currentTimeMillis(), ZoneId.systemDefault(), app.repo.rolloverHour)
        val saved = withContext(Dispatchers.IO) { store.state() }
        if (round == 0) {
            speed = saved.speed
            showText = saved.showText
        }
        val set = EsShadow.order(all, saved.records, today)
        items = set
        index = 0
        take = null
        heard = null
        notice = null
        phase = if (set.isEmpty()) ShadowPhase.EMPTY else ShadowPhase.READY
        if (set.isNotEmpty()) {
            app.analytics.track("es.shadow_start", mapOf("sentences" to set.size))
            recorder.prefetch()
        }
    }

    val current: EsShadow.Item? = items?.getOrNull(index)

    suspend fun modelFile(item: EsShadow.Item): File? = try {
        app.repo.cachedAudio(item.audio) ?: app.repo.cacheClip(item.audio)
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    fun startTake() {
        // In the background (she left while the clip loaded or played): no microphone.
        if (!foreground()) {
            if (phase == ShadowPhase.PLAYING) phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
            thenRecord = false
            return
        }
        val ok = recorder.start()
        if (!ok) {
            notice = Zh.MIC_FAILED
            if (phase == ShadowPhase.PLAYING) phase = ShadowPhase.READY
        } else {
            notice = null
            noticeSettings = false
        }
    }

    val askMic = rememberMicPermission { granted ->
        app.analytics.track("es.mic_permission", mapOf("granted" to granted))
        if (granted) {
            startTake()
        } else {
            val forGood = (context as? android.app.Activity)?.shouldShowRequestPermissionRationale(EsRecorder.PERMISSION) == false
            notice = ShadowZh.MIC_DENIED
            noticeSettings = forGood
            if (phase == ShadowPhase.PLAYING) phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
        }
    }

    fun say() {
        player.stop()
        thenRecord = false
        if (EsRecorder.hasPermission(context)) startTake() else askMic()
    }

    /** ▶ the original at her speed; [record] = then open the microphone (▶ 听一遍再跟读). */
    fun listen(record: Boolean) {
        val item = current ?: return
        recorder.stopPlayback()
        scope.launch {
            val f = modelFile(item)
            if (current?.key != item.key) return@launch
            if (f == null) {
                notice = ShadowZh.CLIP_MISSING
                return@launch
            }
            // She left while the clip downloaded: it never starts in the background.
            if (!foreground()) return@launch
            notice = null
            val comparing = phase == ShadowPhase.COMPARE && !record
            if (!comparing) phase = ShadowPhase.PLAYING
            thenRecord = record
            val ok = player.play("model", listOf(f to speed)) {
                if (current?.key != item.key) return@play
                if (record && phase == ShadowPhase.PLAYING && foreground()) {
                    thenRecord = false
                    if (EsRecorder.hasPermission(context)) startTake() else askMic()
                } else if (phase == ShadowPhase.PLAYING) {
                    phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
                }
            }
            app.analytics.track("es.shadow_play", mapOf("which" to "model", "speed" to speed.toDouble()))
            if (!ok) {
                notice = ShadowZh.CLIP_MISSING
                if (!comparing) phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
            }
        }
    }

    /** ⏹ 说完了 (or the take reached its minute): stop, transcribe, compare. Once per take. */
    fun stopTake() {
        if (stopping || !recorder.recording) return
        val item = current ?: return
        stopping = true
        scope.launch {
            val t = try {
                app.safely("shadow take") { recorder.stop() }
            } finally {
                stopping = false
            }
            if (current?.key != item.key) return@launch
            if (t == null) {
                notice = Zh.MIC_NOTHING
                phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
                return@launch
            }
            take = t
            val h = heardUi(t.transcript, item.text)
            heard = h
            app.analytics.track("es.shadow_take", mapOf(
                "via" to takeVia(t.transcript), "verdict" to (h.check?.verdict?.wire ?: "none"),
                "duration_ms" to t.durationMs, "speed" to speed.toDouble(),
            ))
            notice = null
            phase = ShadowPhase.COMPARE
        }
    }
    androidx.compose.runtime.SideEffect { recorder.onLimit = { scope.launch { stopTake() } } }

    fun next(rateAgain: Boolean) {
        val item = current ?: return
        recorder.cancel()
        player.stop()
        app.scope.launch(Dispatchers.IO) { store.rate(item.key, rateAgain) }
        app.analytics.track("es.shadow_rated", mapOf("rating" to if (rateAgain) "again" else "ok"))
        practised += 1
        if (rateAgain) again += 1
        take = null
        heard = null
        notice = null
        thenRecord = false
        val n = items?.size ?: 0
        if (index + 1 >= n) {
            phase = ShadowPhase.DONE
        } else {
            index += 1
            phase = ShadowPhase.READY
        }
    }

    val shownPhase = when (recPhase) {
        EsRecorder.Phase.RECORDING -> ShadowPhase.RECORDING
        EsRecorder.Phase.TRANSCRIBING -> ShadowPhase.TRANSCRIBING
        EsRecorder.Phase.IDLE -> phase
    }

    ShadowScreen(
        ShadowUi(
            phase = shownPhase,
            index = index,
            total = items?.size ?: 0,
            sentence = current?.let { ShadowSentenceUi(it.text, it.zh) },
            speed = speed,
            showText = showText,
            thenRecord = thenRecord,
            levelOf = levelOf,
            liveOf = liveOf,
            heard = heard,
            hasTake = take != null,
            playing = playing,
            notice = notice,
            noticeSettings = noticeSettings,
            practised = practised,
            again = again,
        ),
        ShadowActions(
            onBack = onExit,
            onSpeed = { s -> speed = s; app.scope.launch(Dispatchers.IO) { store.setSpeed(s) } },
            onToggleText = { showText = !showText; val v = showText; app.scope.launch(Dispatchers.IO) { store.setShowText(v) } },
            onListenThenSay = { listen(record = true) },
            onListen = { listen(record = false) },
            onSay = { say() },
            onStop = { stopTake() },
            onStopPlaying = {
                player.stop()
                thenRecord = false
                if (phase == ShadowPhase.PLAYING) phase = if (take != null) ShadowPhase.COMPARE else ShadowPhase.READY
            },
            onPlayMine = {
                val t = take ?: return@ShadowActions
                if (player.play("mine", listOf(t.file to 1f))) app.analytics.track("es.shadow_play", mapOf("which" to "mine", "speed" to 1.0))
            },
            onPlayBoth = {
                val t = take ?: return@ShadowActions
                val item = current ?: return@ShadowActions
                scope.launch {
                    val f = modelFile(item)
                    if (current?.key != item.key || !foreground()) return@launch
                    // Without the clip on the phone: her take alone (better than nothing), and the notice says why.
                    if (f == null) notice = ShadowZh.CLIP_MISSING
                    val clips = listOfNotNull(f?.let { it to speed }, t.file to 1f)
                    if (player.play("both", clips)) app.analytics.track("es.shadow_play", mapOf("which" to "both", "speed" to speed.toDouble()))
                }
            },
            onRetryTranscribe = {
                val t = take ?: return@ShadowActions
                val item = current ?: return@ShadowActions
                heard = heard?.copy(retrying = true)
                scope.launch {
                    val again2 = app.safely("shadow retry") { recorder.transcribe(t) } ?: t.copy(transcript = EsTranscript.Failed)
                    if (current?.key != item.key) return@launch
                    take = again2
                    heard = heardUi(again2.transcript, item.text)
                }
            },
            onRate = { a -> next(a) },
            onMore = { practised = 0; again = 0; round += 1 },
            onOpenSettings = {
                runCatching {
                    context.startActivity(
                        android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", context.packageName, null))
                            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            },
        ),
    )
}
