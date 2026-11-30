package dev.jeromeswannack.chineselearning.lab.data.audio

import java.lang.ref.WeakReference
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The playback bus (docs/AUDIO.md "Playback rules"; the web's `stopAllPlayback` / `holdMic` in
 * utils/audioPlayback.ts). Jerome (Nov 2026): a scramble's answer kept playing over the next exercise,
 * and into the take when he tapped 🎤 Say it again. So, in ONE place:
 *
 * - [stopAll] stops every app player registered here — card audio (WordAudio), lesson / reader clips
 *   and conversations (LessonAudio), the device voice, "Play my recording", chat voice / listening, the
 *   reader's scrubber, quest / explorer / editor speech, clips' voice-over. The lesson player, the homework
 *   pass and the study session call it whenever they move on (next / skip / undo / leave).
 * - [holdMic] is taken by every recorder (VoiceRecorder, LessonRecorder, ChatVoiceRecorder) before the
 *   microphone opens: it stops everything, and while any hold is open [mayPlay] is false — every player
 *   refuses to start, so an auto-play queued before the tap can't leak into the take. Calls hold no mic
 *   here: they are live media.
 *
 * Exempt by design (never registered): the audio lesson / podcast players (continuous listening), the
 * music beds (lesson music, clips' music), call chimes and audio, sound effects. The podcast episode
 * watches [micOpen] instead: its own 🎤 Say it pauses it, and it won't start while [mayPlay] is false.
 *
 * Members are held weakly: a player that is never released can't leak through the bus.
 */
object PlaybackBus {
    /** A player the bus can stop. Called on the thread that calls [stopAll] / [holdMic] (the main thread). */
    fun interface Member {
        fun stopForBus(reason: Reason)
    }

    enum class Reason { MIC, MOVED_ON, LEFT }

    private val members = CopyOnWriteArrayList<WeakReference<Member>>()
    private val holds = AtomicInteger(0)
    private val _generation = MutableStateFlow(0)
    private val _micOpen = MutableStateFlow(false)

    /** Bumped by every [stopAll]: a sequence (a conversation) compares it before its next line. */
    val generation: StateFlow<Int> = _generation

    /** A recorder holds the microphone. */
    val micOpen: StateFlow<Boolean> = _micOpen

    /** Join the bus (idempotent). Players register once, at construction. */
    fun register(member: Member) {
        members.removeAll { it.get() == null }
        if (members.none { it.get() === member }) members.add(WeakReference(member))
    }

    fun unregister(member: Member) {
        members.removeAll { it.get() == null || it.get() === member }
    }

    /** Stop every registered player; a clip still loading for one of them never plays. */
    fun stopAll(reason: Reason = Reason.MOVED_ON) {
        _generation.value = _generation.value + 1
        for (ref in members) {
            val m = ref.get() ?: continue
            runCatching { m.stopForBus(reason) }
        }
        members.removeAll { it.get() == null }
    }

    /** False while a recorder holds the microphone: nothing may start playing. */
    fun mayPlay(): Boolean = holds.get() == 0

    /**
     * The microphone is opening: everything stops and nothing plays until the hold is closed (idempotent).
     * Take it before the recorder starts; close it when the recorder stops (or failed to start).
     */
    fun holdMic(): MicHold {
        holds.incrementAndGet()
        _micOpen.value = true
        stopAll(Reason.MIC)
        return MicHold()
    }

    class MicHold internal constructor() : AutoCloseable {
        private var closed = false

        override fun close() {
            synchronized(this) {
                if (closed) return
                closed = true
            }
            val left = holds.updateAndGet { maxOf(0, it - 1) }
            _micOpen.value = left > 0
        }
    }

    /** Tests only. */
    fun resetForTests() {
        members.clear()
        holds.set(0)
        _micOpen.value = false
        _generation.value = 0
    }
}
