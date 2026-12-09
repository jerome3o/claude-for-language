package dev.jeromeswannack.chineselearning.lab.ui.audiolessons

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabBottomSheet
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonTimeline
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerTap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import dev.jeromeswannack.chineselearning.lab.data.api.AudioLessonDto
import dev.jeromeswannack.chineselearning.lab.data.api.NewAudioLessonBody
import dev.jeromeswannack.chineselearning.lab.data.api.audioLessons
import dev.jeromeswannack.chineselearning.lab.data.api.createAudioLesson
import dev.jeromeswannack.chineselearning.lab.data.api.retryAudioLesson
import dev.jeromeswannack.chineselearning.lab.data.api.requestCompanionLesson
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonEngine
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonPrefs
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonPlayback
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonPlaybackState
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonStore
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File

/** `/audio-lessons` and `/audio-lessons/:id` (docs/AUDIO_LESSONS.md). The player is immersive (NavRules). */
fun NavGraphBuilder.audioLessonsGraph(nav: LabNav) {
    composable(Routes.route("/audio-lessons")) {
        val vm: AudioLessonsViewModel = viewModel(factory = AudioLessonsViewModel.Factory(nav.app))
        val ui by vm.ui.collectAsStateWithLifecycle()
        var feedSheet by rememberSaveable { mutableStateOf(false) }
        if (feedSheet) {
            LabBottomSheet(onDismiss = { feedSheet = false }) {
                PodcastFeedCard(nav.app, Modifier.padding(horizontal = 16.dp))
            }
        }
        AudioLessonsScreen(
            ui,
            AudioLessonsActions(
                onBack = nav::back,
                onFormat = vm::setFormat,
                onDescription = vm::setDescription,
                onDialogue = vm::setDialogue,
                onShowDialogue = vm::showDialogue,
                onText = vm::setText,
                onStoryText = vm::setStoryText,
                onStoryTitle = vm::setStoryTitle,
                onMinutes = vm::setMinutes,
                onStart = vm::start,
                onOpen = { nav.open(Routes.audioLesson(it)) },
                onRetry = vm::retry,
                onDelete = vm::delete,
                onRefresh = vm::refresh,
                onPodcastFeed = { feedSheet = true },
            ),
        )
    }
    composable(Routes.route("/audio-lessons/{id}")) { entry ->
        val id = entry.arguments?.getString("id").orEmpty()
        val app = nav.app
        val vm: AudioLessonPlayerViewModel = viewModel(key = "audio-lesson-$id", factory = AudioLessonPlayerViewModel.Factory(app, id))
        val ui by vm.ui.collectAsStateWithLifecycle()
        BindPlaybackService()
        // The transcript's word chips: a word → the language explorer; words in a deck are quieter.
        val explore = rememberExplorerTap("audio_lesson")
        val known by produceState(emptySet<String>()) {
            value = withContext(Dispatchers.IO) { runCatching { app.repo.dao.allNotes().mapTo(HashSet()) { it.hanzi.trim() } }.getOrDefault(emptySet()) }
        }
        AudioLessonPlayerScreen(
            ui.copy(known = known),
            AudioLessonPlayerActions(
                onBack = nav::back,
                onToggle = { app.haptics.tick(); vm.toggle() },
                onSeek = vm::seekTo,
                onSkip = vm::skip,
                onPreviousChapter = { app.haptics.tick(); vm.previousChapter() },
                onNextChapter = { app.haptics.tick(); vm.nextChapter() },
                onSpeed = { app.haptics.tick(); vm.nextSpeed() },
                onTimerSheet = vm::toggleTimerSheet,
                onTimer = { app.haptics.tick(); vm.setTimer(it) },
                onChapters = vm::toggleChapters,
                onTranscript = vm::toggleTranscript,
                onPinyin = vm::togglePinyin,
                onEnglish = vm::toggleEnglish,
                onWords = vm::toggleWords,
                onMusic = { app.haptics.tick(); vm.toggleMusic() },
                onMusicVolume = vm::setMusicVolume,
                onWord = { w, sentence ->
                    ExplorerStack.itemForText(w.text, w.pinyin.ifEmpty { null }, w.gloss.ifEmpty { null }, sentence)?.let { item ->
                        // ONE haptic per tap: the explorer's open() ticks itself.
                        explore?.invoke(item)
                    }
                },
                onMakeCompanion = vm::makeCompanion,
                onUnlockCompanion = vm::unlockCompanion,
                onStartCompanion = { nav.open(Routes.lessonPlay(it, "player")) },
                // Feedback while listening: the engine gives the haptic (as it does for the lock screen).
                onBackSection = vm::backSection,
                onTooHard = vm::tooHard,
                onHandsFree = { on -> app.haptics.tick(); vm.setHandsFree(on) },
                onSaySkip = { app.haptics.tick(); vm.saySkip() },
                onSayAgain = { app.haptics.tick(); vm.sayAgain() },
            ),
        )
        HandsFreeMicService(id, ui)
    }
}

/**
 * Say it back: while hands-free is on for a lesson with turns, the microphone foreground service runs beside the
 * media one, so the turns hear him with the screen off (Android only lets a microphone service start while the
 * app is on screen — hence here). The microphone permission is asked once, the first time it is needed.
 */
@Composable
private fun HandsFreeMicService(id: String, ui: AudioLessonPlayerUi) {
    val context = LocalContext.current
    val want = ui.canPlay && ui.handsFree.available && ui.handsFree.on
    var asked by rememberSaveable { mutableStateOf(false) }
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFreeService.start(context, id)
            AudioLessonPlayback.engine.value?.handsFree?.available()
        }
    }
    LaunchedEffect(want, ui.playing) {
        if (!want) return@LaunchedEffect
        val granted = androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (granted) dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFreeService.start(context, id)
        else if (ui.playing && !asked) {
            asked = true
            runCatching { ask.launch(android.Manifest.permission.RECORD_AUDIO) }
        }
    }
}

/**
 * Binds the playback service while the player is on screen (a MediaController): that creates the
 * service and its engine, and lets Media3 make it a foreground service when playback starts, so the
 * lesson carries on after the screen goes off or the player is closed.
 */
@Composable
private fun BindPlaybackService() {
    val context = LocalContext.current
    DisposableEffect(Unit) {
        val future = AudioLessonPlayback.connect(context.applicationContext)
        onDispose { androidx.media3.session.MediaController.releaseFuture(future) }
    }
}

class AudioLessonsViewModel(private val app: LabApp) : ViewModel() {
    private val store = AudioLessonStore(app.cache, app.repo.api, app.filesDir)
    private val list = app.cachedResource<List<AudioLessonDto>>(viewModelScope, AudioLessonStore.LIST_KEY, AudioLessonStore.KIND) {
        val lessons = audioLessons()
        store.storeList(lessons)
        lessons.map { with(AudioLessonStore) { it.summary() } }
    }
    private val form = MutableStateFlow(AudioLessonsUi())

    val ui: StateFlow<AudioLessonsUi> = combine(list.state, form, app.online, store.downloads) { l, f, online, dls ->
        f.copy(lessons = l, saved = store.savedIds(l.data.orEmpty()), downloading = dls, online = online)
    }.stateIn(viewModelScope, SharingStarted.Eagerly, AudioLessonsUi())

    init {
        // Lessons are made in the background; keep the list moving while any are (every 4 s, like the web).
        viewModelScope.launch {
            while (isActive) {
                delay(4000)
                val lessons = list.state.value.data.orEmpty()
                if (lessons.any { it.building } && app.online.value) {
                    list.refresh().join()
                    // A lesson that just finished: its details + file for the train.
                    val now = list.state.value.data.orEmpty()
                    val finished = now.filter { n -> n.ready && lessons.any { it.id == n.id && it.building } }
                    if (finished.isNotEmpty()) app.scope.launch { runCatching { store.refresh(); store.downloadMissing(finished) } }
                }
            }
        }
    }

    fun refresh() { list.refresh() }

    fun setFormat(f: String) = form.update { it.copy(format = f, minutes = AudioLessonTimeline.Limits.defaultMinutes(f), error = null, notice = null) }
    fun setDescription(v: String) = form.update { it.copy(description = v) }
    fun setDialogue(v: String) = form.update { it.copy(dialogue = v) }
    fun showDialogue() = form.update { it.copy(showDialogue = true) }
    fun setText(v: String) = form.update { it.copy(text = v) }
    fun setStoryText(v: String) = form.update { it.copy(storyText = v) }
    fun setStoryTitle(v: String) = form.update { it.copy(storyTitle = v) }
    fun setMinutes(m: Int) = form.update { it.copy(minutes = m.coerceIn(AudioLessonTimeline.Limits.MIN_MINUTES, AudioLessonTimeline.Limits.MAX_MINUTES)) }

    fun start() {
        val f = ui.value
        if (!f.canStart) return
        form.update { it.copy(busy = true, error = null, notice = null) }
        viewModelScope.launch {
            try {
                val body = when (f.format) {
                    "dialogue" -> NewAudioLessonBody(format = "dialogue", description = f.description.trim(), dialogue = f.dialogue.trim().ifEmpty { null }, target_minutes = f.minutes)
                    // A story is as long as its text: no target length.
                    "story" -> NewAudioLessonBody(format = "story", text = f.storyText.trim(), title = f.storyTitle.trim().ifEmpty { null })
                    else -> NewAudioLessonBody(format = "sleep", text = f.text.trim(), target_minutes = f.minutes)
                }
                val created = app.repo.api.createAudioLesson(body)
                app.analytics.track(
                    "audio_lesson.create",
                    if (f.format == "story") mapOf("format" to f.format, "chunks" to (created.chunks ?: 0)) else mapOf("format" to f.format, "target_minutes" to f.minutes),
                )
                store.remember(created.lesson)
                app.haptics.correct()
                form.update { it.copy(busy = false, description = "", dialogue = "", text = "", storyText = "", storyTitle = "", notice = created.notice) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                form.update { it.copy(busy = false, error = e.userMessage()) }
            }
        }
    }

    fun retry(id: String) = busy(id) {
        store.remember(app.repo.api.retryAudioLesson(id))
        list.refresh()
    }

    fun delete(id: String) = busy(id) {
        // Stop it first when it is the lesson playing in the background.
        AudioLessonPlayback.engine.value?.let { e -> if (e.currentLessonId() == id) e.pause() }
        store.delete(id)
    }

    private fun busy(id: String, block: suspend () -> Unit) {
        form.update { it.copy(busyId = id, error = null) }
        viewModelScope.launch {
            try {
                block()
                form.update { it.copy(busyId = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                form.update { it.copy(busyId = null, error = e.userMessage()) }
            }
        }
    }

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = AudioLessonsViewModel(app) as T
    }
}

/** The player: the lesson (cached first), its file (saved, else downloaded and kept), then the service's engine. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class AudioLessonPlayerViewModel(private val app: LabApp, private val id: String) : ViewModel() {
    private val store = AudioLessonStore(app.cache, app.repo.api, app.filesDir)
    private val prefs = AudioLessonPrefs(app)
    private val screen = MutableStateFlow(AudioLessonPlayerUi(showPinyin = prefs.showPinyin, showEnglish = prefs.showEnglish))
    private val file = MutableStateFlow<File?>(null)

    /** The engine's state for THIS lesson (another lesson playing in the background is not shown here). */
    private val playback = AudioLessonPlayback.engine.flatMapLatest { e -> e?.state ?: flowOf(AudioLessonPlaybackState()) }

    private val clock = flow {
        while (true) {
            emit(android.os.SystemClock.elapsedRealtime())
            delay(500)
        }
    }

    /** The engine's hands-free turns (for this lesson once it is loaded). */
    private val handsFreeUi = AudioLessonPlayback.engine.flatMapLatest { e -> e?.handsFree?.ui ?: flowOf(dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFreeUi()) }

    private val base: kotlinx.coroutines.flow.Flow<AudioLessonPlayerUi> = combine(screen, playback, AudioLessonPlayback.engine, clock, file) { s, p, engine, now, f ->
        if (p.lessonId != id || engine == null || f == null) {
            // Not in the player yet: the music as it will start (the remembered choice for this format).
            s.copy(canPlay = false, playing = false, speed = p.speed, musicOn = prefs.musicOn(s.lesson?.format), musicVolume = prefs.musicVolume, online = app.online.value)
        } else {
            s.copy(
                listened = s.listened || p.listened,
                online = app.online.value,
                canPlay = true,
                playing = p.playing,
                positionMs = p.positionMs,
                speed = p.speed,
                timerMinutes = p.timerMinutes,
                timerLeftMs = p.timerLeftMs(now),
                musicOn = p.musicOn,
                musicVolume = p.musicVolume,
                ended = p.ended,
            )
        }
    }

    val ui: StateFlow<AudioLessonPlayerUi> = combine(base, handsFreeUi, playback) { u, hf, p ->
        val points = u.lesson?.say_points.orEmpty()
        val mine = p.lessonId == id && hf.points.isNotEmpty()
        // Before the engine has this lesson: the chip as it will start (on, unless turned off on this phone).
        u.copy(handsFree = if (mine) hf else dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFreeUi(available = points.isNotEmpty(), on = points.isNotEmpty() && !prefs.handsFreeOff, points = points, done = points.map { false }))
    }.stateIn(viewModelScope, SharingStarted.Eagerly, AudioLessonPlayerUi())

    // ---- Feedback while listening (docs/AUDIO_LESSONS.md): the same as the lock screen's ⏮ and flag. ----

    fun backSection() { engine()?.backSection(dev.jeromeswannack.chineselearning.lab.core.AudioLessonFeedback.PLAYER) }

    fun tooHard() {
        val e = engine()?.tooHard(dev.jeromeswannack.chineselearning.lab.core.AudioLessonFeedback.PLAYER) ?: return
        val rows = AudioLessonTimeline.transcriptRows(screen.value.lesson?.transcript.orEmpty())
        val row = dev.jeromeswannack.chineselearning.lab.core.AudioLessonFeedback.flaggedRowIndex(e)?.let { rows.getOrNull(it) }
        val text = row?.text?.let { if (it.length > 24) it.take(23) + "…" else it }
        screen.update { it.copy(notedAt = android.os.SystemClock.elapsedRealtime(), notedText = if (text != null) "Noted — too hard: $text" else "Noted — too hard") }
    }

    init {
        viewModelScope.launch { load() }
        // The rows marked "Too hard" on this phone (lock screen or player): the transcript's 😵.
        viewModelScope.launch {
            app.cache.observe<dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonFeedbackStore.Flagged>(
                dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonFeedbackStore.cacheKey(id),
            ).collect { f -> screen.update { it.copy(flaggedRows = f?.rows.orEmpty().toSet()) } }
        }
        // Its companion mini lesson: this phone's copy first (an unlock here shows at once, offline too).
        viewModelScope.launch {
            val lessons = dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime.of(app).store
            combine(lessons.observe(), lessons.observeListens(), screen.map { it.lesson }.distinctUntilChanged()) { entries, listens, lesson -> Triple(entries, listens, lesson) }.collect { (entries, listens, lesson) ->
                val local = entries.filter { it.lesson.companionOf == id }.maxByOrNull { it.lesson.createdAt }
                val server = lesson?.companion
                val view = when {
                    server != null && (server.status == "generating" || server.status == "failed") -> CompanionView(server.status, server.lesson_id, server.title, local?.unlock, server.error)
                    local != null -> CompanionView(if (local.locked) "locked" else "unlocked", local.id, local.lesson.title, local.unlock)
                    server != null -> CompanionView(server.status, server.lesson_id, server.title)
                    else -> null
                }
                val heard = lesson?.listened_at != null || listens.any { it.audioLessonId == id }
                screen.update { it.copy(companion = view, listened = it.listened || heard) }
                // Made on the server but not on this phone yet: pull the lessons once.
                if (server?.lesson_id != null && local == null && app.online.value && !pulledCompanion) {
                    pulledCompanion = true
                    app.safely("companion pull") { lessons.sync(prefetch = false) }
                }
            }
        }
        // The engine (created when the service binds) gets this lesson once the file is here.
        viewModelScope.launch {
            combine(AudioLessonPlayback.engine, file) { e, f -> e to f }.collectLatest { (e, f) ->
                val lesson = screen.value.lesson
                if (e != null && f != null && lesson != null) e.load(lesson, f)
            }
        }
    }

    private fun engine(): AudioLessonEngine? = AudioLessonPlayback.engine.value?.takeIf { it.currentLessonId() == id && file.value != null }

    private suspend fun load() {
        var lesson = store.cachedDetail(id) ?: store.cachedList().firstOrNull { it.id == id }
        screen.update { it.copy(lesson = lesson) }
        if (app.online.value) {
            try {
                lesson = store.fetchDetail(id)
                screen.update { it.copy(lesson = lesson, loadError = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (lesson == null || !lesson.hasDetail) screen.update { it.copy(loadError = e.userMessage()) }
            }
        } else if (lesson == null) {
            screen.update { it.copy(loadError = "This lesson isn't on this phone yet — open it once with a connection to keep it.") }
        }
        // Not ready yet (opened from a link): keep checking.
        while (lesson?.building == true && viewModelScope.isActive) {
            delay(5000)
            if (!app.online.value) continue
            val fresh = runCatching { store.fetchDetail(id) }.getOrNull() ?: continue
            lesson = fresh
            screen.update { it.copy(lesson = fresh) }
        }
        val ready = lesson?.takeIf { it.ready && it.audio_version != null } ?: return
        val saved = store.savedFile(id, ready.audio_version)
        if (saved != null) {
            screen.update { it.copy(savedOnPhone = true) }
            file.value = saved
            return
        }
        if (!app.online.value) {
            screen.update { it.copy(loadError = "This lesson isn't on this phone yet — open it once with a connection to keep it.") }
            return
        }
        screen.update { it.copy(download = 0.0) }
        try {
            val f = store.download(ready) { fraction, bytes -> screen.update { it.copy(download = fraction, downloadBytes = bytes) } }
            screen.update { it.copy(download = null, savedOnPhone = true) }
            file.value = f
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            screen.update { it.copy(download = null, loadError = e.userMessage()) }
        }
    }

    private var pulledCompanion = false

    /** "✨ Make its mini lesson": asked once, then checked every 5 s while it is being written. */
    fun makeCompanion() {
        val lesson = screen.value.lesson ?: return
        screen.update { it.copy(companionBusy = true) }
        app.analytics.track("lesson.companion_request", mapOf("format" to lesson.format))
        viewModelScope.launch {
            try {
                val res = app.repo.api.requestCompanionLesson(id)
                screen.update { s -> s.copy(companionBusy = false, lesson = s.lesson?.copy(companion = res.companion)) }
                while (screen.value.lesson?.companion?.status == "generating" && viewModelScope.isActive) {
                    delay(5000)
                    if (!app.online.value) continue
                    val fresh = runCatching { store.fetchDetail(id) }.getOrNull() ?: continue
                    pulledCompanion = false
                    screen.update { it.copy(lesson = fresh) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                screen.update { s -> s.copy(companionBusy = false, lesson = s.lesson?.copy(companion = dev.jeromeswannack.chineselearning.lab.data.api.AudioLessonCompanionDto("failed", error = e.userMessage()))) }
            }
        }
    }

    /** "✓ I've listened — unlock" on the card: unlocked here at once (via the player), uploaded soon. */
    fun unlockCompanion() {
        val lessonId = screen.value.companion?.lessonId ?: return
        viewModelScope.launch {
            val runtime = dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime.of(app)
            app.safely("unlock companion") { runtime.store.unlock(lessonId, "player") }
            app.haptics.tick()
            runtime.uploadSoon()
        }
    }

    fun toggle() { engine()?.toggle() }

    /** 🎧 Hands-free: before the lesson is in the player the choice is only remembered (the engine reads it on load). */
    fun setHandsFree(on: Boolean) {
        val e = engine()
        if (e != null) e.handsFree.setOn(on) else {
            prefs.handsFreeOff = !on
            screen.update { it.copy() }
        }
    }

    fun saySkip() { engine()?.handsFree?.skip() }
    fun sayAgain() { engine()?.handsFree?.practiseAgain() }
    fun seekTo(ms: Long) { engine()?.seekTo(ms) }
    fun skip(delta: Long) { engine()?.skip(delta) }
    fun previousChapter() { engine()?.previousChapter() }
    fun nextChapter() { engine()?.nextChapter() }

    fun nextSpeed() {
        val e = AudioLessonPlayback.engine.value ?: return
        e.setSpeed(AudioLessonTimeline.nextSpeed(e.state.value.speed))
    }

    fun setTimer(minutes: Int) {
        screen.update { it.copy(showTimer = false) }
        engine()?.setSleepTimer(minutes)
    }

    /** 🎵: before the lesson is in the player, the choice is only remembered (the engine reads it on load). */
    fun toggleMusic() {
        val e = engine()
        if (e != null) {
            e.setMusicOn(!e.state.value.musicOn)
            return
        }
        val format = screen.value.lesson?.format
        val on = !prefs.musicOn(format)
        prefs.setMusicOn(format, on)
        screen.update { it.copy(musicOn = on) } // re-emits ui, which reads the remembered choice
    }

    fun setMusicVolume(volume: Double, commit: Boolean) {
        val e = engine()
        if (e != null) e.setMusicVolume(volume, commit) else if (commit) prefs.musicVolume = volume
    }

    fun toggleTimerSheet() = screen.update { it.copy(showTimer = !it.showTimer) }
    fun toggleChapters() = screen.update { it.copy(showChapters = !it.showChapters) }
    fun toggleTranscript() = screen.update { it.copy(showTranscript = !it.transcriptOn) }
    fun togglePinyin() = screen.update { it.copy(showPinyin = !it.showPinyin).also { u -> prefs.showPinyin = u.showPinyin } }
    fun toggleEnglish() = screen.update { it.copy(showEnglish = !it.showEnglish).also { u -> prefs.showEnglish = u.showEnglish } }
    fun toggleWords() = screen.update { it.copy(showWords = !it.showWords) }

    override fun onCleared() {
        AudioLessonPlayback.engine.value?.savePosition()
    }

    class Factory(private val app: LabApp, private val id: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = AudioLessonPlayerViewModel(app, id) as T
    }
}
