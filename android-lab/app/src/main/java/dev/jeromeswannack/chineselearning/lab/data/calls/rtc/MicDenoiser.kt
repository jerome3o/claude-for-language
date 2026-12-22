package dev.jeromeswannack.chineselearning.lab.data.calls.rtc

import dev.jeromeswannack.chineselearning.lab.core.calls.noise.Gtcrn
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseCanceller
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseFallback
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/**
 * 🎧 "Strong" noise cancellation of my own mic in a call (core NoiseMode / NoiseCanceller; docs/VIDEO_CALLS.md
 * "Noise cancellation"): every 10 ms of captured sound, after WebRTC's own echo cancelling, noise suppression and
 * level and before the encoder, is cleaned in place ([process], called by [CapturePostHook] on WebRTC's thread).
 *
 * - The recorder, the word pop-ups, the English check and the structure listener are fed BEFORE this ([MicTap]
 *   reads what AudioRecord delivered), so they keep the standard sound.
 * - Mute is WebRTC's own: a disabled track is silenced after this step, in every mode. While [muted] this step
 *   writes zeros too and forgets what it heard.
 * - Whenever it can't do its job — no model, a rate it doesn't know, too slow, an exception — the sound passes
 *   untouched (= Standard) and [onStatus] says why.
 *
 * The network is built and run for a while on [worker] first: a fresh app interprets its code (many times too
 * slow for the audio thread) until Android has compiled it. That run also tells whether this phone is fast enough.
 */
class MicDenoiser(
    private val onStatus: (NoiseStatus, detail: String?) -> Unit,
    private val worker: Executor = Executors.newSingleThreadExecutor { Thread(it, "call-denoise-build").apply { isDaemon = true } },
    private val loadWeights: () -> FloatArray = Gtcrn::loadWeights,
    private val nanoTime: () -> Long = System::nanoTime,
) : CapturePostHook.Processor {
    /** A canceller and the rate it was built for; only the audio thread runs it once it is here. */
    private class Net(val rate: Int, val canceller: NoiseCanceller) {
        val sound = FloatArray(rate / 100)
        var clean = true
    }

    @Volatile var muted = false
    @Volatile private var mode = NoiseMode.STANDARD
    @Volatile private var net: Net? = null
    /** Bumped by every choice; a build that finishes for an older one is dropped. */
    @Volatile private var turn = 0
    @Volatile private var building = false
    @Volatile var status = NoiseStatus()
        private set

    // The audio thread's own.
    private var spentNs = 0L
    private var frames = 0
    private var strikes = 0

    /** Is there anything to do for a captured frame? (Standard: WebRTC skips the hook altogether.) */
    override val wantsSound: Boolean get() = mode == NoiseMode.STRONG

    @Synchronized
    fun setMode(next: NoiseMode) {
        if (next == mode && (next == NoiseMode.STANDARD || net != null || building)) return
        turn++
        mode = next
        net = null
        building = false
        if (next == NoiseMode.STANDARD) say(NoiseStatus(next)) else build(FIRST_RATE)
    }

    fun release() {
        synchronized(this) { turn++; mode = NoiseMode.STANDARD; net = null; building = false }
        (worker as? java.util.concurrent.ExecutorService)?.shutdown()
    }

    @Synchronized
    private fun build(rate: Int) {
        if (building || mode != NoiseMode.STRONG) return
        building = true
        val mine = turn
        say(NoiseStatus(NoiseMode.STRONG, NoiseMode.STANDARD, starting = true))
        val job = Runnable {
            val built = runCatching {
                if (!NoiseCanceller.rateSupported(rate)) throw NotHere(NoiseFallback.UNSUPPORTED, "$rate Hz")
                val made = Net(rate, NoiseCanceller(loadWeights(), rate, rate / 100))
                val perFrame = warmUp(made)
                if (perFrame > MAX_NS) throw NotHere(NoiseFallback.SLOW, "${perFrame / 1000} µs per 10 ms after warming up")
                made to perFrame
            }
            synchronized(this) {
                if (turn != mine) return@synchronized
                building = false
                built.onSuccess { (made, perFrame) ->
                    net = made
                    say(NoiseStatus(NoiseMode.STRONG, NoiseMode.STRONG), "ready at $rate Hz, ${perFrame / 1000} µs per 10 ms")
                }.onFailure { e -> fail((e as? NotHere)?.reason ?: NoiseFallback.LOAD, e.message ?: e.javaClass.simpleName) }
            }
        }
        runCatching { worker.execute(job) }.onFailure { building = false; fail(NoiseFallback.LOAD, "no worker") }
    }

    private class NotHere(val reason: NoiseFallback, message: String) : Exception(message)

    /** Runs it until it is quick (Android compiled it) or [WARM_FRAMES] are done; the last stretch's time per 10 ms. */
    private fun warmUp(n: Net): Long {
        var seed = 7
        var perFrame = Long.MAX_VALUE
        var done = 0
        while (done < WARM_FRAMES && perFrame > QUICK_NS) {
            val from = nanoTime()
            repeat(WARM_STRETCH) {
                for (i in n.sound.indices) { seed = seed * 1664525 + 1013904223; n.sound[i] = seed / 2.0e10f }
                n.canceller.process(n.sound, n.sound)
            }
            perFrame = (nanoTime() - from) / WARM_STRETCH
            done += WARM_STRETCH
        }
        n.canceller.reset()
        return perFrame
    }

    /** One 10 ms frame, 16-bit-scaled floats, cleaned in place. WebRTC's capture thread. */
    override fun process(numFrames: Int, buffer: ByteBuffer) {
        if (mode != NoiseMode.STRONG) return
        val n = net ?: return
        val rate = numFrames * 100
        if (n.rate != rate) { // a headset switched the capture to another rate
            synchronized(this) { if (net === n) { net = null; build(rate) } }
            return
        }
        val from = nanoTime()
        val floats = buffer.order(ByteOrder.nativeOrder()).asFloatBuffer()
        if (muted) {
            if (!n.clean) { n.canceller.reset(); n.clean = true }
            for (i in 0 until numFrames) floats.put(i, 0f)
            return
        }
        try {
            val s = n.sound
            for (i in 0 until numFrames) s[i] = floats.get(i) / 32768f
            n.canceller.process(s, s)
            for (i in 0 until numFrames) floats.put(i, (s[i] * 32768f).coerceIn(-32768f, 32767f))
            n.clean = false
        } catch (e: Throwable) { // WebRTC's native thread called us: anything thrown would take the app down
            stop(n, NoiseFallback.CRASHED, "${e.javaClass.simpleName}: ${e.message}")
            return
        }
        spentNs += nanoTime() - from
        if (++frames == CHECK_FRAMES) {
            strikes = if (spentNs / CHECK_FRAMES > MAX_NS) strikes + 1 else 0
            if (strikes >= 2) stop(n, NoiseFallback.SLOW, "${spentNs / CHECK_FRAMES / 1000} µs per 10 ms")
            frames = 0
            spentNs = 0
        }
    }

    @Synchronized
    private fun stop(n: Net, reason: NoiseFallback, detail: String) {
        if (net !== n) return
        net = null
        strikes = 0
        fail(reason, detail)
    }

    private fun fail(reason: NoiseFallback, detail: String) = say(NoiseStatus(NoiseMode.STRONG, NoiseMode.STANDARD, fallback = reason), detail)

    private fun say(s: NoiseStatus, detail: String? = null) {
        if (s == status && detail == null) return
        status = s
        onStatus(s, detail)
    }

    companion object {
        /** What a phone's own mic is captured at; another rate is built when it turns up. */
        private const val FIRST_RATE = 48_000
        /** More than this per 10 ms of sound is too much. */
        const val MAX_NS = 5_000_000L
        private const val QUICK_NS = 1_500_000L
        private const val WARM_STRETCH = 40
        private const val WARM_FRAMES = 800
        private const val CHECK_FRAMES = 100
    }
}
