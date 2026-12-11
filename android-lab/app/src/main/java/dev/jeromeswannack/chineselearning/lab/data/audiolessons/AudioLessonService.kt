package dev.jeromeswannack.chineselearning.lab.data.audiolessons

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.mp3.Mp3Extractor
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import android.app.KeyguardManager
import android.os.Bundle
import androidx.media3.session.CommandButton
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonFeedback
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonFeedbackEvent
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonMusic
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonTimeline
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonTranscriptRow
import dev.jeromeswannack.chineselearning.lab.core.LessonUnlocks
import kotlinx.coroutines.launch
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.AudioLessonDto
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.File

/*
 * Audio lessons in the background (docs/AUDIO_LESSONS.md "The player"): the Lab app's player keeps
 * going with the screen off and the app closed. ExoPlayer inside a Media3 MediaSessionService — a
 * foreground media service with the notification / lock-screen controls (play / pause, previous / next
 * = a SECTION — the line with its repeats — and "Too hard"; docs/AUDIO_LESSONS.md "Feedback while
 * listening"), headphone buttons, audio focus, "becoming noisy" (unplugged → pause)
 * and a partial wake lock. The sleep timer (fade the last 30 s, then pause; or the end of this
 * chapter) and the remembered position live HERE, in [AudioLessonEngine], not in the Compose screen,
 * so they keep working with the screen off.
 *
 * The screen talks to the engine in-process: it binds the service with a MediaController
 * ([AudioLessonPlayback.connect]) — that is what starts the service and lets Media3 promote it to the
 * foreground when playback starts — then drives [AudioLessonPlayback.engine] directly.
 */

/** What the player screen shows of the lesson loaded in the service. */
data class AudioLessonPlaybackState(
    val lessonId: String? = null,
    val playing: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val speed: Double = 1.0,
    /** 0 = off, -1 = end of this chapter, else minutes. */
    val timerMinutes: Int = 0,
    /** SystemClock.elapsedRealtime() when a minutes timer ends. */
    val timerEndsAt: Long? = null,
    val ended: Boolean = false,
    /** True once the player knows the file (seekable). */
    val loaded: Boolean = false,
    /** The music bed under the lesson (docs/AUDIO_LESSONS.md "Music"): on / off for this lesson's format, and its volume. */
    val musicOn: Boolean = false,
    val musicVolume: Double = AudioLessonMusic.DEFAULT_VOLUME,
    /** A listen reached the end in this load (≥ 85 % or the last chapter): its companion lesson unlocks. */
    val listened: Boolean = false,
    /** "Too hard" presses in this load (the screen's "Noted" shows on each) and the row the last one was about. */
    val tooHardCount: Int = 0,
    val tooHardRow: Int? = null,
) {
    fun timerLeftMs(now: Long = SystemClock.elapsedRealtime()): Long = timerEndsAt?.let { (it - now).coerceAtLeast(0) } ?: 0
}

/** The process-wide handle on the running service's engine. */
object AudioLessonPlayback {
    private val _engine = MutableStateFlow<AudioLessonEngine?>(null)
    val engine: StateFlow<AudioLessonEngine?> = _engine.asStateFlow()

    internal fun attach(e: AudioLessonEngine) { _engine.value = e }
    internal fun detach(e: AudioLessonEngine) { if (_engine.value === e) _engine.value = null }

    /**
     * Binds the service (creating it, and with it the engine). Keep the returned controller while
     * the player screen is open and release it when it closes; playback carries on without it.
     */
    fun connect(context: Context): ListenableFuture<MediaController> =
        MediaController.Builder(context, SessionToken(context, ComponentName(context, AudioLessonService::class.java))).buildAsync()
}

/**
 * The player's previous / next on the lock screen, notification and headphones are SECTIONS
 * (docs/AUDIO_LESSONS.md "Feedback while listening"): a lesson is one media item, so the forwarding player
 * advertises next / previous and hands them to the engine — back a section (the line playing from its
 * start, or the one before within 2 s of a new line) and next section, each recorded as feedback.
 */
@OptIn(UnstableApi::class)
class SectionPlayer(
    private val exo: Player,
    private val onPrevious: () -> Unit,
    private val onNext: () -> Unit,
    /** Play / pause / seek from outside the app (lock screen, notification, headset): a hands-free turn ends first. */
    private val onUserCommand: () -> Unit = {},
) : ForwardingSimpleBasePlayer(exo) {
    override fun getState(): State {
        val state = super.getState()
        if (state.playlist.isEmpty()) return state
        val commands = state.availableCommands.buildUpon()
            .addAll(Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .build()
        return state.buildUpon().setAvailableCommands(commands).build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        onUserCommand()
        return super.handleSetPlayWhenReady(playWhenReady)
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        onUserCommand()
        when (seekCommand) {
            Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> onNext()
            Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> onPrevious()
            else -> return super.handleSeek(mediaItemIndex, positionMs, seekCommand)
        }
        return Futures.immediateVoidFuture()
    }
}

/** The lesson player: ExoPlayer + the music bed + the sleep timer + the remembered position + analytics. Main thread only. */
@OptIn(UnstableApi::class)
class AudioLessonEngine(
    private val context: Context,
    musicTrack: MusicTrack = ExoMusicTrack(context),
    handsFreeSounds: HandsFreeSounds? = null,
    handsFreeMic: HandsFreeMic? = null,
    handsFreeJudge: HandsFreeJudge? = null,
) {
    private val prefs = AudioLessonPrefs(context)
    private val handler = Handler(Looper.getMainLooper())

    val exo: ExoPlayer = ExoPlayer.Builder(context)
        .setMediaSourceFactory(
            // Lesson MP3s mix 64 kbps speech with 8 kbps silence: index seeking lands exactly where the
            // chapter list / transcript says (a Xing TOC would be off by seconds), cheap for a local file.
            DefaultMediaSourceFactory(context, DefaultExtractorsFactory().setMp3ExtractorFlags(Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING)),
        )
        .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(), /* handleAudioFocus = */ true)
        .setHandleAudioBecomingNoisy(true)
        .setWakeMode(C.WAKE_MODE_LOCAL)
        .setSeekBackIncrementMs(10_000)
        .setSeekForwardIncrementMs(10_000)
        .build()

    private var lesson: AudioLessonDto? = null
    private var file: File? = null
    private var chapterShown = -1
    private var startedTracked = false
    private var lastSave = 0L
    private var listenedMarked = false

    /**
     * A listen reached the end (`audioLessonListened`): its locked companion lessons unlock
     * (LessonStore.markAudioListened, also uploaded). Set by default to the app's lesson store;
     * tests replace it.
     */
    var onListened: (AudioLessonDto) -> Unit = { l ->
        (context.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp)?.let { app ->
            app.scope.launch { runCatching { dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime.of(app).store.markAudioListened(l.id) } }
        }
    }

    /** The transcript rows of the loaded lesson: a SECTION each (back / next a section, "Too hard"). */
    private var rows: List<AudioLessonTranscriptRow> = emptyList()

    /** Where a press through the media session came from (set by the service: lock screen, notification, headset). */
    var sessionWhere: () -> String = { AudioLessonFeedback.LOCK_SCREEN }

    /**
     * A feedback press, recorded: queued in the Outbox for the server (AudioLessonFeedbackStore) with a
     * haptic, since on the lock screen nothing else confirms it. Tests replace it.
     */
    var onFeedback: (AudioLessonFeedbackEvent) -> Unit = { e ->
        (context.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp)?.let { app ->
            if (e.kind == AudioLessonFeedback.TOO_HARD) app.haptics.flip() else app.haptics.tick()
            app.scope.launch { app.safely("audio lesson feedback") { AudioLessonFeedbackStore.record(app, e) } }
        }
    }

    /** Set by the service: "Too hard" was noted (the lock-screen button shows it for a moment). */
    var onTooHardNoted: () -> Unit = {}

    private val mainScope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Main.immediate)

    /**
     * Say it back (docs/AUDIO_LESSONS.md): hands-free turns in a composed lesson — the lesson stops at a turn,
     * listens, checks, dings and carries on, here in the service so it works with the screen off.
     */
    val handsFree: HandsFree = HandsFree(
        scope = mainScope,
        audio = object : HandsFreeAudio {
            override val positionMs: Long get() = exo.currentPosition
            override val isPlaying: Boolean get() = exo.isPlaying
            override val speed: Double get() = _state.value.speed
            override fun pause() = exo.pause()
            override fun play() {
                if (exo.playbackState == Player.STATE_IDLE) exo.prepare()
                exo.play()
            }
            override fun seekTo(ms: Long) {
                exo.seekTo(ms)
                _state.update { it.copy(positionMs = ms, ended = false) }
            }
        },
        sounds = handsFreeSounds ?: AppHandsFreeSounds(context),
        mic = handsFreeMic ?: ((context.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp)?.let { AppHandsFreeMic(it, mainScope) } ?: NoHandsFreeMic),
        store = object : HandsFree.Store {
            override var off: Boolean
                get() = prefs.handsFreeOff
                set(v) { prefs.handsFreeOff = v }
            override fun progress(id: String, version: String?, points: Int) = prefs.sayProgress(id, version, points)
            override fun save(id: String, version: String?, progress: List<dev.jeromeswannack.chineselearning.lab.core.SayPointProgress>) = prefs.saveSayProgress(id, version, progress)
        },
        judge = handsFreeJudge ?: ((context.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp)?.let { AppHandsFreeJudge(it) } ?: NoHandsFreeJudge),
    ).also { hf ->
        // Hands-free off / the lesson gone: the microphone service stops (only the player screen starts it).
        hf.onChanged = {
            if (!hf.on) HandsFreeService.stop(context)
            homeworkDone(ended = false)
        }
    }

    val sessionPlayer = SectionPlayer(exo, onPrevious = { backSection(sessionWhere()) }, onNext = { nextSection(sessionWhere()) }, onUserCommand = { handsFree.interrupt() })

    /** The soft music under the lesson: plays while the lesson plays, fades with the sleep timer. */
    val music = LessonMusic(musicTrack).also { it.setVolume(prefs.musicVolume) }

    private val _state = MutableStateFlow(AudioLessonPlaybackState(speed = prefs.speed))
    val state: StateFlow<AudioLessonPlaybackState> = _state.asStateFlow()

    /** Set by the service: where a tap on the notification goes. */
    var onLessonChanged: (AudioLessonDto) -> Unit = {}

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            _state.update { it.copy(playing = isPlaying, positionMs = exo.currentPosition) }
            music.update(isPlaying, musicFade())
            val l = lesson ?: return
            if (isPlaying) {
                if (!startedTracked) {
                    startedTracked = true
                    Analytics.track(
                        "audio_lesson.play",
                        mapOf("format" to l.format, "offline" to !online(), "resumed" to (exo.currentPosition > 1000)),
                    )
                }
            } else if (exo.playbackState != Player.STATE_ENDED) {
                savePosition()
            }
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            when (playbackState) {
                Player.STATE_READY -> _state.update { it.copy(loaded = true, durationMs = durationMs(), ended = false) }
                Player.STATE_ENDED -> {
                    val l = lesson ?: return
                    markListened(l)
                    prefs.savePosition(l.id, 0)
                    _state.update { it.copy(playing = false, ended = true, timerMinutes = 0, timerEndsAt = null, positionMs = durationMs()) }
                    exo.volume = 1f
                    music.update(lessonPlaying = false)
                    HandsFreeService.stop(context)
                    homeworkDone(ended = true)
                    Analytics.track("audio_lesson.complete", mapOf("format" to l.format, "duration_ms" to durationMs()))
                }
                else -> {}
            }
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            onTick()
            handler.postDelayed(this, TICK_MS)
        }
    }

    init {
        exo.addListener(listener)
        exo.playbackParameters = PlaybackParameters(prefs.speed.toFloat(), 1f)
        handler.post(tick)
    }

    private fun online(): Boolean = (context.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp)?.online?.value ?: true

    private fun durationMs(): Long = lesson?.duration_ms?.takeIf { it > 0 } ?: exo.duration.takeIf { it != C.TIME_UNSET } ?: 0L

    /** Loads [l] from [f] (no-op when it is already loaded), at the remembered position. */
    fun load(l: AudioLessonDto, f: File) {
        if (lesson?.id == l.id && file == f) {
            lesson = l
            rows = AudioLessonTimeline.transcriptRows(l.transcript)
            handsFree.load(l.id, l.audio_version, l.say_points, l.format)
            return
        }
        if (lesson != null) savePosition()
        lesson = l
        rows = AudioLessonTimeline.transcriptRows(l.transcript)
        handsFree.load(l.id, l.audio_version, l.say_points, l.format)
        file = f
        chapterShown = -1
        startedTracked = false
        listenedMarked = false
        homeworkMarked = false
        exo.setMediaItem(mediaItem(l, f, 0))
        exo.prepare()
        val duration = l.duration_ms ?: 0L
        val pos = prefs.position(l.id)
        if (pos > 0 && (duration == 0L || pos < duration - 5000)) exo.seekTo(pos)
        music.setOn(prefs.musicOn(l.format))
        _state.value = AudioLessonPlaybackState(
            lessonId = l.id,
            positionMs = exo.currentPosition,
            durationMs = duration,
            speed = prefs.speed,
            musicOn = music.on,
            musicVolume = music.volume,
        )
        onLessonChanged(l)
    }

    private fun mediaItem(l: AudioLessonDto, f: File, chapter: Int): MediaItem = MediaItem.Builder()
        .setMediaId(l.id)
        .setUri(Uri.fromFile(f))
        .setMimeType("audio/mpeg")
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(l.title)
                .setArtist(if (l.format == "dialogue") "Audio lesson" else dev.jeromeswannack.chineselearning.lab.core.AudioLessonFormats.info(l.format).kind)
                .setAlbumTitle(l.chapters.getOrNull(chapter)?.title.orEmpty())
                .setDisplayTitle(l.title)
                .build(),
        )
        .build()

    fun toggle() = if (exo.isPlaying || exo.playWhenReady && exo.playbackState != Player.STATE_ENDED) pause() else play()

    fun play() {
        if (lesson == null) return
        handsFree.interrupt()
        if (exo.playbackState == Player.STATE_ENDED) exo.seekTo(0)
        if (exo.playbackState == Player.STATE_IDLE) exo.prepare()
        _state.update { it.copy(ended = false) }
        exo.play()
    }

    fun pause() {
        handsFree.interrupt()
        exo.pause()
        savePosition()
    }

    fun seekTo(ms: Long) {
        handsFree.interrupt()
        val d = durationMs()
        val to = if (d > 0) ms.coerceIn(0, d) else ms.coerceAtLeast(0)
        exo.seekTo(to)
        _state.update { it.copy(positionMs = to, ended = false) }
    }

    fun skip(deltaMs: Long) = seekTo(exo.currentPosition + deltaMs)

    fun nextChapter() {
        AudioLessonTimeline.nextChapterTarget(lesson?.chapters.orEmpty(), exo.currentPosition.toDouble())?.let { seekTo(it) }
    }

    fun previousChapter() = seekTo(AudioLessonTimeline.previousChapterTarget(lesson?.chapters.orEmpty(), exo.currentPosition.toDouble()))

    // ---- Feedback while listening (docs/AUDIO_LESSONS.md): each press is an event Claude reads later. ----

    private fun feedbackEvent(l: AudioLessonDto, kind: String, where: String, atMs: Long): AudioLessonFeedbackEvent =
        AudioLessonFeedback.buildEvent(
            id = java.util.UUID.randomUUID().toString(),
            lessonId = l.id,
            kind = kind,
            where = where,
            positionMs = atMs.toDouble(),
            speed = _state.value.speed,
            audioVersion = l.audio_version,
            createdAt = java.time.Instant.now().toString(),
            rows = rows,
            chapters = l.chapters,
        )

    /** "Too hard": noted where the audio is (the row it is about, with reaction lag); playing carries on. */
    fun tooHard(where: String): AudioLessonFeedbackEvent? {
        val l = lesson ?: return null
        val e = feedbackEvent(l, AudioLessonFeedback.TOO_HARD, where, exo.currentPosition)
        onFeedback(e)
        _state.update { it.copy(tooHardCount = it.tooHardCount + 1, tooHardRow = AudioLessonFeedback.flaggedRowIndex(e)) }
        onTooHardNoted()
        Analytics.track("audio_lesson.too_hard", mapOf("format" to l.format, "where" to where))
        return e
    }

    /** Back a section: the line playing from its start, or the one before within 2 s of listening; no transcript → previous chapter. */
    fun backSection(where: String): AudioLessonFeedbackEvent? {
        val l = lesson ?: return null
        val at = exo.currentPosition
        val jump = AudioLessonFeedback.backSectionTarget(rows, at.toDouble(), _state.value.speed)
        if (jump == null) {
            previousChapter()
            return null
        }
        val e = feedbackEvent(l, jump.kind, where, at)
        onFeedback(e)
        seekTo(jump.targetMs)
        Analytics.track("audio_lesson.back_section", mapOf("format" to l.format, "where" to where, "kind" to jump.kind))
        return e
    }

    /** Next section: the start of the next line; no transcript → next chapter. */
    fun nextSection(where: String): AudioLessonFeedbackEvent? {
        val l = lesson ?: return null
        val at = exo.currentPosition
        if (rows.isEmpty()) {
            nextChapter()
            return null
        }
        val jump = AudioLessonFeedback.nextSectionTarget(rows, at.toDouble()) ?: return null
        val e = feedbackEvent(l, AudioLessonFeedback.SKIP, where, at)
        onFeedback(e)
        seekTo(jump.targetMs)
        Analytics.track("audio_lesson.next_section", mapOf("format" to l.format, "where" to where))
        return e
    }

    /** The speed chip: pitch kept (PlaybackParameters' pitch 1), remembered on the phone. */
    fun setSpeed(speed: Double) {
        prefs.speed = speed
        exo.playbackParameters = PlaybackParameters(speed.toFloat(), 1f)
        _state.update { it.copy(speed = speed) }
    }

    /** 🎵 on / off — remembered per format (on for sleep, off for dialogue until changed). */
    fun setMusicOn(on: Boolean) {
        val l = lesson ?: return
        prefs.setMusicOn(l.format, on)
        music.setOn(on)
        _state.update { it.copy(musicOn = on) }
        Analytics.track("audio_lesson.music", mapOf("on" to on, "format" to l.format, "volume_pct" to Math.round(music.volume * 100)))
    }

    /** The music's volume while the slider moves; [commit] (the finger lifted) remembers it. */
    fun setMusicVolume(volume: Double, commit: Boolean) {
        music.setVolume(volume)
        _state.update { it.copy(musicVolume = music.volume) }
        if (commit) {
            prefs.musicVolume = music.volume
            Analytics.track("audio_lesson.music", mapOf("on" to music.on, "format" to lesson?.format, "volume_pct" to Math.round(music.volume * 100)))
        }
    }

    /** The sleep timer's fade (1 when no minutes timer runs). */
    private fun musicFade(): Double {
        val ends = _state.value.timerEndsAt ?: return 1.0
        return AudioLessonTimeline.sleepFadeVolume((ends - SystemClock.elapsedRealtime()).toDouble())
    }

    /** 🌙: 0 = off, -1 = the end of this chapter, else minutes (the last 30 s fade out). */
    fun setSleepTimer(minutes: Int) {
        exo.volume = 1f
        _state.update { it.copy(timerMinutes = minutes, timerEndsAt = if (minutes > 0) SystemClock.elapsedRealtime() + minutes * 60_000L else null) }
        music.update(exo.isPlaying, musicFade())
        Analytics.track("audio_lesson.sleep_timer", mapOf("minutes" to minutes, "format" to lesson?.format))
    }

    private fun onTick() {
        val l = lesson ?: return
        val ms = exo.currentPosition
        handsFree.onPosition(ms, exo.isPlaying)
        val s = _state.value
        if (s.positionMs != ms || (s.durationMs == 0L && durationMs() > 0)) _state.update { it.copy(positionMs = ms, durationMs = durationMs()) }
        if (exo.isPlaying && !listenedMarked && LessonUnlocks.listened(ms.toDouble(), durationMs().toDouble(), l.chapters.map { it.startMs.toDouble() })) markListened(l)
        if (exo.isPlaying) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastSave > SAVE_EVERY_MS) {
                lastSave = now
                prefs.savePosition(l.id, ms)
            }
        }
        // The chapter on the lock screen / notification.
        val chapter = AudioLessonTimeline.chapterIndexAt(l.chapters, ms.toDouble())
        if (chapter != chapterShown && l.chapters.isNotEmpty()) {
            chapterShown = chapter
            file?.let { f -> if (exo.mediaItemCount > 0) exo.replaceMediaItem(0, mediaItem(l, f, chapter)) }
        }
        // The sleep timer (the web player's half-second interval, here in the service).
        if (s.timerMinutes == -1) {
            if (exo.isPlaying) {
                val next = AudioLessonTimeline.nextChapterTarget(l.chapters, ms.toDouble())
                if (next != null && ms >= next - 250) {
                    exo.pause()
                    savePosition()
                    _state.update { it.copy(timerMinutes = 0, timerEndsAt = null) }
                }
            }
        } else if (s.timerEndsAt != null) {
            val left = s.timerEndsAt - SystemClock.elapsedRealtime()
            val fade = AudioLessonTimeline.sleepFadeVolume(left.toDouble())
            exo.volume = fade.toFloat()
            music.update(exo.isPlaying, fade)
            if (left <= 0) {
                exo.pause()
                exo.volume = 1f
                savePosition()
                _state.update { it.copy(timerMinutes = 0, timerEndsAt = null) }
                music.update(lessonPlaying = false)
            }
        }
    }

    /** Voice-only homework (docs/HOMEWORK.md §13) marked done in this load. */
    private var homeworkMarked = false

    /**
     * Sent as homework, the lesson is done at its end or once every say turn is done: the homework's `done` event
     * (Outbox, offline-first) carries the turns' result for the tutor. Tests replace [onHomeworkDone].
     */
    private fun homeworkDone(ended: Boolean) {
        val l = lesson ?: return
        if (homeworkMarked) return
        val summary = handsFree.ui.value.summary
        if (!dev.jeromeswannack.chineselearning.lab.core.AudioLessonSay.homeworkDone(ended, summary)) return
        homeworkMarked = true
        onHomeworkDone(l, dev.jeromeswannack.chineselearning.lab.core.AudioLessonSay.homeworkNote(summary))
    }

    var onHomeworkDone: (AudioLessonDto, String) -> Unit = { l, note ->
        (context.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp)?.let { app ->
            app.scope.launch { app.safely("audio lesson homework") { dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkStore.recordTargetDone(app, "audio_lesson", l.id, note) } }
        }
    }

    /** Once per load: the companion unlocks, the screen shows "Mini lesson ready". */
    private fun markListened(l: AudioLessonDto) {
        if (listenedMarked) return
        listenedMarked = true
        _state.update { it.copy(listened = true) }
        onListened(l)
    }

    fun savePosition() {
        val l = lesson ?: return
        if (exo.playbackState == Player.STATE_ENDED) return
        prefs.savePosition(l.id, exo.currentPosition)
    }

    fun currentLessonId(): String? = lesson?.id

    fun release() {
        savePosition()
        handsFree.release()
        mainScope.coroutineContext[kotlinx.coroutines.Job]?.cancel()
        HandsFreeService.stop(context)
        handler.removeCallbacks(tick)
        exo.removeListener(listener)
        exo.release()
        music.release()
    }

    companion object {
        const val TICK_MS = 250L
        const val SAVE_EVERY_MS = 5000L
    }
}

/** The foreground media service (manifest: foregroundServiceType="mediaPlayback"). */
@OptIn(UnstableApi::class)
class AudioLessonService : MediaSessionService() {
    private var session: MediaSession? = null
    private var engine: AudioLessonEngine? = null
    private val handler = Handler(Looper.getMainLooper())

    /** A headset button was pressed just now: the seek it causes comes from the headset. */
    private var headsetUntil = 0L

    /** Who sent the last player command (lock screen / notification / headset). */
    private var lastWhere: String = AudioLessonFeedback.LOCK_SCREEN

    override fun onCreate() {
        super.onCreate()
        val e = AudioLessonEngine(this)
        val s = MediaSession.Builder(this, e.sessionPlayer)
            .setId("audio-lessons")
            .setCallback(callback)
            .setCustomLayout(listOf(tooHardButton(noted = false)))
            .build()
        e.onLessonChanged = { l -> s.setSessionActivity(openLesson(l.id)) }
        e.sessionWhere = { lastWhere }
        e.onTooHardNoted = {
            // The lock screen can't show a toast: the flag fills in for a moment instead (with the haptic).
            s.setCustomLayout(listOf(tooHardButton(noted = true)))
            handler.removeCallbacksAndMessages(NOTED_TOKEN)
            handler.postAtTime({ session?.setCustomLayout(listOf(tooHardButton(noted = false))) }, NOTED_TOKEN, SystemClock.uptimeMillis() + NOTED_MS)
        }
        engine = e
        session = s
        AudioLessonPlayback.attach(e)
    }

    /** Where a press from [controller] came from (Android doesn't tell the lock screen from the shade: the keyguard does). */
    private fun whereFor(controller: MediaSession.ControllerInfo): String = when {
        SystemClock.elapsedRealtime() < headsetUntil -> AudioLessonFeedback.HEADSET
        controller.packageName == packageName && session?.isMediaNotificationController(controller) != true -> AudioLessonFeedback.PLAYER
        (getSystemService(KEYGUARD_SERVICE) as? KeyguardManager)?.isKeyguardLocked == true -> AudioLessonFeedback.LOCK_SCREEN
        else -> AudioLessonFeedback.NOTIFICATION
    }

    private val callback = object : MediaSession.Callback {
        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult =
            MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon().add(TOO_HARD_COMMAND).build())
                .build()

        override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo, customCommand: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
            if (customCommand.customAction == TOO_HARD_ACTION) {
                engine?.tooHard(whereFor(controller))
                return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }
            return super.onCustomCommand(session, controller, customCommand, args)
        }

        override fun onPlayerCommandRequest(session: MediaSession, controller: MediaSession.ControllerInfo, playerCommand: Int): Int {
            lastWhere = whereFor(controller)
            return super.onPlayerCommandRequest(session, controller, playerCommand)
        }

        override fun onMediaButtonEvent(session: MediaSession, controllerInfo: MediaSession.ControllerInfo, intent: Intent): Boolean {
            // Media3's own notification buttons arrive as media-button intents from the notification
            // controller; anything else (a Bluetooth / wired headset's ⏮ ⏯ ⏭) is the headset. Best effort.
            if (!session.isMediaNotificationController(controllerInfo)) {
                headsetUntil = SystemClock.elapsedRealtime() + HEADSET_WINDOW_MS
                lastWhere = AudioLessonFeedback.HEADSET
            }
            return super.onMediaButtonEvent(session, controllerInfo, intent)
        }
    }

    private fun tooHardButton(noted: Boolean): CommandButton =
        CommandButton.Builder(if (noted) CommandButton.ICON_FLAG_FILLED else CommandButton.ICON_FLAG_UNFILLED)
            .setDisplayName(if (noted) "Noted — too hard" else "Too hard")
            .setSessionCommand(TOO_HARD_COMMAND)
            .build()

    /** A tap on the notification / lock screen opens the lesson's player. */
    private fun openLesson(id: String): PendingIntent = PendingIntent.getActivity(
        this,
        0,
        dev.jeromeswannack.chineselearning.lab.shell.ShellLinks.viewIntent(this, "/audio-lessons/${Uri.encode(id)}")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        engine?.let { AudioLessonPlayback.detach(it); it.release() }
        session?.release()
        session = null
        engine = null
        super.onDestroy()
    }

    companion object {
        /** The lock screen / notification's "Too hard" (a custom session command). */
        const val TOO_HARD_ACTION = "dev.jeromeswannack.chineselearning.lab.audiolesson.TOO_HARD"
        val TOO_HARD_COMMAND = SessionCommand(TOO_HARD_ACTION, Bundle.EMPTY)
        private const val NOTED_MS = 2500L
        private const val HEADSET_WINDOW_MS = 1500L
        private val NOTED_TOKEN = Any()
    }
}
