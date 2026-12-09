package dev.jeromeswannack.chineselearning.lab.data.audiolessons

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSay
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSayPoint
import dev.jeromeswannack.chineselearning.lab.core.SayEvent
import dev.jeromeswannack.chineselearning.lab.core.SayMachine
import dev.jeromeswannack.chineselearning.lab.core.SaySummary
import dev.jeromeswannack.chineselearning.lab.core.SayTake
import dev.jeromeswannack.chineselearning.lab.core.SayTurn
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.liveTranscriptionSession
import dev.jeromeswannack.chineselearning.lab.data.api.transcribe
import dev.jeromeswannack.chineselearning.lab.ui.study.LiveSessionCache
import dev.jeromeswannack.chineselearning.lab.ui.study.LiveStream
import dev.jeromeswannack.chineselearning.lab.ui.study.SonioxProtocol
import dev.jeromeswannack.chineselearning.lab.ui.study.SonioxStream
import dev.jeromeswannack.chineselearning.lab.ui.study.VoiceRecorder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/*
 * Say it back in the Lab app (docs/AUDIO_LESSONS.md "Say it back"): hands-free turns in a composed lesson,
 * run HERE in the background service's engine (not the screen), so they work with the screen off and the
 * phone locked — the lesson stops at a turn, the "your turn" chime, the microphone (the study cards'
 * recorder + live Soniox stream, the upload as fallback; a Bluetooth headset's microphone when one is
 * connected), the check (core AudioLessonSay → CoachPractise: the spoken-answer rule), ding / buzz, the model
 * again from the file, 很好, and on. The pure rules are core AudioLessonSay (parity-tested with
 * shared/audio-lesson/say.ts); this runs its steps. The microphone needs [HandsFreeService] (a microphone
 * foreground service) started while the app is on screen — the player screen starts it.
 */

/** What the screen shows of the hands-free turns. */
data class HandsFreeUi(
    /** The lesson has turns. */
    val available: Boolean = false,
    val on: Boolean = false,
    /** idle / cue / listening / checking / feedback / model / praise. */
    val phase: String = HandsFree.IDLE,
    val point: AudioLessonSayPoint? = null,
    val turn: SayTurn? = null,
    val take: SayTake? = null,
    /** What he is saying now (live words). */
    val live: String = "",
    val notice: String? = null,
    val summary: SaySummary = AudioLessonSay.summary(emptyList()),
    val points: List<AudioLessonSayPoint> = emptyList(),
    /** Done / not, per point (the transcript's 🎤 badges). */
    val done: List<Boolean> = emptyList(),
)

/** The lesson's player as a turn uses it (ExoPlayer in the service; a fake in tests). */
interface HandsFreeAudio {
    val positionMs: Long
    val isPlaying: Boolean
    val speed: Double
    fun pause()
    fun play()
    fun seekTo(ms: Long)
}

/** The turn's own sounds (fakeable). */
interface HandsFreeSounds {
    suspend fun turnChime()
    suspend fun ding()
    suspend fun buzz()
    suspend fun praise()
    suspend fun notice()
}

/** One take's result. */
sealed interface TakeOutcome {
    data class Text(val text: String) : TakeOutcome
    data object Silence : TakeOutcome
    data class Unavailable(val reason: String) : TakeOutcome
}

/** The microphone for one take at a time (fakeable). */
interface HandsFreeMic {
    /** Opens it; [onText] gets the live words so far, [onVoice] each time it hears something voice-loud. False = can't. */
    fun start(onText: (String) -> Unit, onVoice: () -> Unit): Boolean
    /** Stops and transcribes (live, else the upload). */
    suspend fun finish(): TakeOutcome
    fun cancel()
    /** Why listening can't work right now (offline / no permission), null = it can. */
    fun blocked(): String?
}

/** The engine's hands-free turns. Main thread only. */
class HandsFree(
    private val scope: CoroutineScope,
    private val audio: HandsFreeAudio,
    private val sounds: HandsFreeSounds,
    private val mic: HandsFreeMic,
    private val store: Store,
    private val now: () -> Long = System::currentTimeMillis,
) {
    /** Where the switch and the progress are kept (AudioLessonPrefs in the app). */
    interface Store {
        var off: Boolean
        fun progress(id: String, version: String?, points: Int): List<dev.jeromeswannack.chineselearning.lab.core.SayPointProgress>?
        fun save(id: String, version: String?, progress: List<dev.jeromeswannack.chineselearning.lab.core.SayPointProgress>)
    }

    private var lessonId: String? = null
    private var version: String? = null
    private var format: String = "composed"
    private var points: List<AudioLessonSayPoint> = emptyList()
    private var machine: SayMachine = AudioLessonSay.newMachine(0, AudioLessonSay.PASSIVE)
    private var generation = 0
    private var job: Job? = null
    private var lastMs = -1L
    /** The point on screen: kept through the last ding / model after the machine closed the turn. */
    private var shown: Int? = null

    private val _ui = MutableStateFlow(HandsFreeUi())
    val ui: StateFlow<HandsFreeUi> = _ui.asStateFlow()

    /** Set by the engine: the switch / a turn changed (the service starts or stops the microphone service). */
    var onChanged: () -> Unit = {}

    val on: Boolean get() = points.isNotEmpty() && machine.mode == AudioLessonSay.HANDSFREE
    val busy: Boolean get() = machine.turn != null || shown != null

    fun load(id: String, audioVersion: String?, sayPoints: List<AudioLessonSayPoint>, lessonFormat: String) {
        if (id == lessonId && audioVersion == version && sayPoints == points) return
        cancelTurn()
        lessonId = id
        version = audioVersion
        format = lessonFormat
        points = sayPoints
        machine = AudioLessonSay.newMachine(points.size, AudioLessonSay.modeDefault(points.size, store.off), store.progress(id, audioVersion, points.size))
        shown = null
        lastMs = -1
        publish(phase = IDLE, take = null, live = "", notice = null)
        onChanged()
    }

    private fun publish(phase: String? = null, take: SayTake? = _ui.value.take, live: String? = null, notice: String? = _ui.value.notice) {
        val index = machine.turn?.point ?: shown
        val point = index?.let { points.getOrNull(it) }
        val progress = index?.let { machine.progress.getOrNull(it) }
        val turn = machine.turn ?: if (point != null && progress != null) SayTurn(point.index, progress.right, progress.tries, 0) else null
        _ui.update {
            it.copy(
                available = points.isNotEmpty(),
                on = on,
                phase = phase ?: it.phase,
                point = point,
                turn = turn,
                take = take,
                live = live ?: it.live,
                notice = notice,
                summary = AudioLessonSay.summary(machine.progress),
                points = points,
                done = machine.progress.map { p -> p.done },
            )
        }
    }

    private fun setMachine(m: SayMachine) {
        machine = m
        lessonId?.let { if (points.isNotEmpty()) store.save(it, version, m.progress) }
    }

    /** Every tick of the engine: a turn starts when the audio PLAYS into a point (never by a seek). */
    fun onPosition(ms: Long, playing: Boolean) {
        val prev = lastMs
        lastMs = ms
        if (!playing || !on || machine.turn != null || shown != null || points.isEmpty()) return
        val i = AudioLessonSay.pointReached(points, prev.toDouble(), ms.toDouble(), STEP_MS)
        if (i >= 0) dispatch(SayEvent.Reach(i))
    }

    fun dispatch(e: SayEvent) {
        val before = machine
        val r = AudioLessonSay.reduce(before, points, e)
        setMachine(r.machine)
        val index = r.take?.point ?: r.done?.point ?: r.machine.turn?.point ?: before.turn?.point
        val point = index?.let { points.getOrNull(it) }
        var take = _ui.value.take
        if (e is SayEvent.Reach && r.machine.turn != null) {
            shown = e.point
            take = null
        }
        r.take?.let { t ->
            take = t
            Analytics.track("audio_lesson.say_attempt", mapOf("ok" to t.ok, "attempt" to t.attempt, "mode" to (point?.check ?: "repeat"), "state" to t.state))
        }
        r.done?.let { d ->
            Analytics.track("audio_lesson.say_point_done", mapOf("right_first_time" to d.rightFirstTime, "tries" to d.tries, "outcome" to d.outcome))
            val s = AudioLessonSay.summary(r.machine.progress)
            if (s.done == s.points) Analytics.track("audio_lesson.say_summary", mapOf("points" to s.points, "right_first_time" to s.rightFirstTime, "passed" to s.passed))
        }
        publish(take = take)
        if (r.steps.isNotEmpty()) {
            val g = generation
            job = scope.launch { run(r.steps, point, g) }
        }
        onChanged()
    }

    private suspend fun run(steps: List<String>, point: AudioLessonSayPoint?, g: Int) {
        for (step in steps) {
            if (g != generation) return
            when (step) {
                AudioLessonSay.PAUSE -> audio.pause()
                AudioLessonSay.CUE -> { publish(phase = CUE); sounds.turnChime() }
                AudioLessonSay.DING -> { publish(phase = FEEDBACK); sounds.ding() }
                AudioLessonSay.BUZZ -> { publish(phase = FEEDBACK); sounds.buzz() }
                AudioLessonSay.MODEL -> if (point != null) { publish(phase = MODEL); playRange(point.modelStartMs, point.modelEndMs, g) }
                AudioLessonSay.PRAISE -> { publish(phase = PRAISE); sounds.praise() }
                AudioLessonSay.NOTICE -> { publish(notice = NOTICE_LINE); sounds.notice() }
                AudioLessonSay.RESUME -> {
                    if (point != null) audio.seekTo(point.resumeMs)
                    audio.play()
                }
                AudioLessonSay.LISTEN -> {
                    if (point == null) return
                    val out = listen(point, g)
                    if (g != generation) return
                    when (out) {
                        is TakeOutcome.Text -> dispatch(SayEvent.Heard(out.text))
                        TakeOutcome.Silence -> dispatch(SayEvent.Silence)
                        is TakeOutcome.Unavailable -> {
                            Analytics.track("audio_lesson.say_unavailable", mapOf("reason" to unavailableReason(out.reason)))
                            dispatch(SayEvent.Unavailable)
                        }
                    }
                    return
                }
            }
        }
        if (g == generation && machine.turn == null) {
            shown = null
            publish(phase = IDLE, live = "")
            onChanged()
        }
    }

    private suspend fun playRange(fromMs: Long, toMs: Long, g: Int) {
        if (toMs <= fromMs) return
        audio.seekTo(fromMs)
        audio.play()
        val limit = now() + ((toMs - fromMs) / audio.speed.coerceAtLeast(0.5)).toLong() + 2500
        delay(80)
        while (g == generation && audio.isPlaying && audio.positionMs < toMs - 30 && now() < limit) delay(40)
        if (g == generation) audio.pause()
    }

    private suspend fun listen(point: AudioLessonSayPoint, g: Int): TakeOutcome {
        mic.blocked()?.let { return TakeOutcome.Unavailable(it) }
        var text = ""
        var changedAt = now()
        var voiceAt: Long? = null
        val started = now()
        val opened = mic.start(
            onText = { t -> scope.launch { if (t != text) { text = t; changedAt = now(); if (g == generation) publish(live = t) } } },
            onVoice = { scope.launch { voiceAt = now() } },
        )
        if (!opened) return TakeOutcome.Unavailable("mic")
        publish(phase = LISTENING, live = "")
        while (g == generation) {
            val t = now()
            val why = AudioLessonSay.listenStop(t - started, t - changedAt, text, point.listenMs, point.hanzi, voiceAt?.let { t - it })
            if (why != null) break
            delay(150)
        }
        if (g != generation) {
            mic.cancel()
            return TakeOutcome.Unavailable("stopped")
        }
        publish(phase = CHECKING)
        return withTimeoutOrNull(15_000) { mic.finish() } ?: TakeOutcome.Unavailable("timeout")
    }

    /** He took over (play / pause / seek / Skip / hands-free off): the turn ends, the microphone closes. */
    fun interrupt() {
        if (machine.turn == null && shown == null) return
        cancelTurn()
        setMachine(AudioLessonSay.reduce(machine, points, SayEvent.Stop).machine)
        publish(phase = IDLE, live = "")
        onChanged()
    }

    private fun cancelTurn() {
        generation++
        job?.cancel()
        job = null
        mic.cancel()
        shown = null
    }

    /** Skip ⏭: on with the lesson from the end of the turn's pause. */
    fun skip() {
        val point = (machine.turn?.point ?: shown)?.let { points.getOrNull(it) }
        interrupt()
        if (point != null) {
            audio.seekTo(point.resumeMs)
            audio.play()
        }
    }

    fun setOn(on: Boolean) {
        if (!on) interrupt()
        store.off = !on
        setMachine(AudioLessonSay.setMode(machine, if (on) AudioLessonSay.HANDSFREE else AudioLessonSay.PASSIVE))
        publish()
        Analytics.track("audio_lesson.handsfree", mapOf("on" to on, "format" to format))
        onChanged()
    }

    fun practiseAgain() {
        setMachine(AudioLessonSay.reset(machine))
        publish(take = null)
    }

    /** Back online / the microphone allowed: turns are offered again. */
    fun available() {
        if (!machine.unavailable) return
        setMachine(AudioLessonSay.reduce(machine, points, SayEvent.Available).machine)
        publish(notice = null)
    }

    fun release() {
        cancelTurn()
    }

    companion object {
        const val IDLE = "idle"
        const val CUE = "cue"
        const val LISTENING = "listening"
        const val CHECKING = "checking"
        const val FEEDBACK = "feedback"
        const val MODEL = "model"
        const val PRAISE = "praise"
        /** The engine ticks every 250 ms: a jump longer than this is a seek. */
        const val STEP_MS = 1500.0
        const val NOTICE_LINE = "Listening isn't available right now — the lesson just pauses at your turns."

        fun unavailableReason(r: String): String = when (r) {
            "offline" -> "offline"
            "mic", "permission" -> "mic"
            else -> "transcription"
        }
    }
}

/**
 * The real microphone: the study cards' [VoiceRecorder] (16 kHz PCM, the playback bus's mic hold) streaming to
 * Soniox; the take uploaded when live gives nothing. A connected Bluetooth headset's microphone is used for the
 * take (Android 12+: the headset as the communication device while it listens).
 */
class AppHandsFreeMic(private val app: dev.jeromeswannack.chineselearning.lab.LabApp, private val scope: CoroutineScope) : HandsFreeMic {
    private val keys = LiveSessionCache { app.repo.api.liveTranscriptionSession() }
    private var recorder: VoiceRecorder? = null
    private var stream: LiveStream? = null
    private var meter: Job? = null
    private val headset = HeadsetMic(app)

    override fun blocked(): String? = when {
        !app.online.value -> "offline"
        androidx.core.content.ContextCompat.checkSelfPermission(app, android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED -> "permission"
        else -> null
    }

    override fun start(onText: (String) -> Unit, onVoice: () -> Unit): Boolean {
        cancel()
        keys.prefetch(scope)
        headset.use()
        val s = keys.stream(scope) { session -> SonioxStream(app.repo.api.http, session) { t -> onText(t.text) } }
        val r = VoiceRecorder(app, scope)
        if (!r.startLive { pcm, n -> s?.send(pcm, n) }) {
            s?.abort()
            r.release()
            headset.release()
            return false
        }
        recorder = r
        stream = s
        meter = scope.launch { r.level.collect { if (it >= VOICE_PEAK) onVoice() } }
        return true
    }

    override suspend fun finish(): TakeOutcome {
        val r = recorder ?: return TakeOutcome.Unavailable("mic")
        val s = stream
        recorder = null
        stream = null
        meter?.cancel()
        val file = r.stop()
        headset.release()
        var liveError: String? = null
        if (s != null) {
            val live = runCatching { s.finish(4_000) }
            live.onSuccess { text -> if (text.isNotBlank()) { file?.delete(); return TakeOutcome.Text(text) } }
            live.onFailure { e ->
                liveError = e.message ?: "live failed"
                if (SonioxProtocol.invalidatesKey(liveError!!)) keys.invalidate()
            }
            if (live.isSuccess) { file?.delete(); return TakeOutcome.Silence }
        }
        if (file == null) return TakeOutcome.Silence
        if (!app.online.value) { file.delete(); return TakeOutcome.Unavailable("offline") }
        return try {
            val text = app.repo.api.transcribe(file, r.mime, liveError).text
            if (text.isBlank()) TakeOutcome.Silence else TakeOutcome.Text(text)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Throwable) {
            TakeOutcome.Unavailable("transcription")
        } finally {
            file.delete()
        }
    }

    override fun cancel() {
        meter?.cancel()
        stream?.abort()
        stream = null
        recorder?.release()
        recorder = null
        headset.release()
    }

    private companion object {
        /** The recorder's peak (0..1) at which a sound counts as his voice. */
        const val VOICE_PEAK = 0.18f
    }
}

/** No microphone here (an engine outside the app, e.g. a test without one): every turn is a plain pause. */
object NoHandsFreeMic : HandsFreeMic {
    override fun start(onText: (String) -> Unit, onVoice: () -> Unit): Boolean = false
    override suspend fun finish(): TakeOutcome = TakeOutcome.Unavailable("mic")
    override fun cancel() {}
    override fun blocked(): String = "mic"
}

/**
 * A connected Bluetooth headset's microphone for the take (best effort, Android 12+): the headset becomes the
 * communication device while it listens (that is what routes its microphone), and is let go right after so the
 * lesson plays in full quality again.
 */
class HeadsetMic(private val context: Context) {
    private var active = false

    fun use() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        runCatching {
            val am = context.getSystemService(AudioManager::class.java) ?: return
            val device = am.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET } ?: return
            active = am.setCommunicationDevice(device)
        }
    }

    fun release() {
        if (!active || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        active = false
        runCatching { context.getSystemService(AudioManager::class.java)?.clearCommunicationDevice() }
    }
}
