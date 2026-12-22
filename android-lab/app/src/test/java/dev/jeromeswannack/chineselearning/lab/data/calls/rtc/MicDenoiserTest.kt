package dev.jeromeswannack.chineselearning.lab.data.calls.rtc

import dev.jeromeswannack.chineselearning.lab.core.calls.noise.Gtcrn
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseFallback
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executor
import kotlin.math.sqrt

/** 🎧 Strong on the phone (MicDenoiser): what WebRTC's capture hook gets back, frame by frame. */
class MicDenoiserTest {
    private val said = ArrayList<NoiseStatus>()
    private val jobs = ArrayDeque<Runnable>()
    private var clock = 0L
    /** How long everything takes: the time between two looks at the clock. */
    private var tick = 10_000L

    private fun make(weights: () -> FloatArray = Gtcrn::loadWeights) =
        MicDenoiser({ s, _ -> said += s }, worker = Executor { jobs += it }, loadWeights = weights, nanoTime = { clock += tick; clock })

    private fun runJobs() { while (jobs.isNotEmpty()) jobs.removeFirst().run() }

    private var seed = 5
    private fun hiss(n: Int, level: Float = 2000f) = FloatArray(n) { seed = seed * 1664525 + 1013904223; seed / 2147483648f * level }

    private fun MicDenoiser.push(x: FloatArray): FloatArray {
        val b = ByteBuffer.allocateDirect(x.size * 4) // big-endian by default, as JNI hands it over
        b.duplicate().order(ByteOrder.nativeOrder()).asFloatBuffer().put(x)
        process(x.size, b)
        return FloatArray(x.size).also { b.duplicate().order(ByteOrder.nativeOrder()).asFloatBuffer().get(it) }
    }

    private fun rms(x: FloatArray) = sqrt(x.sumOf { (it * it).toDouble() } / x.size)

    @Test fun standardTouchesNothing() {
        val d = make()
        val x = hiss(480)
        assertTrue(d.push(x).contentEquals(x))
        assertFalse(d.wantsSound)
        assertTrue(said.isEmpty())
    }

    @Test fun strongPassesTheMicOnUntilItIsReadyThenCleansIt() {
        val d = make()
        d.setMode(NoiseMode.STRONG)
        assertTrue(d.wantsSound)
        val x = hiss(480)
        assertTrue("the mic is never lost while it starts", d.push(x).contentEquals(x))
        assertEquals(NoiseStatus(NoiseMode.STRONG, NoiseMode.STANDARD, starting = true), said.last())
        runJobs()
        assertEquals(NoiseStatus(NoiseMode.STRONG, NoiseMode.STRONG), said.last())
        repeat(100) { d.push(hiss(480)) }
        val quiet = (0 until 20).map { rms(d.push(hiss(480))) }.average()
        assertTrue("hiss of ~1150 goes down by > 14 dB, was $quiet", quiet < 1150 / 5.0)
        assertTrue("but never to nothing", quiet > 1.0)
        d.setMode(NoiseMode.STANDARD)
        assertTrue(d.push(x).contentEquals(x))
        assertEquals(NoiseStatus(), said.last())
    }

    @Test fun mutedIsZerosAndNothingOfBeforeComesOutAfter() {
        val d = make()
        d.setMode(NoiseMode.STRONG)
        runJobs()
        repeat(50) { d.push(hiss(480, 20_000f)) }
        d.muted = true
        repeat(10) { assertTrue(d.push(hiss(480, 20_000f)).all { it == 0f }) }
        d.muted = false
        // Silence in from here on: anything heard would be a leftover from before the mute.
        repeat(10) { assertTrue(d.push(FloatArray(480)).all { it == 0f }) }
    }

    @Test fun anotherRateIsBuiltWhenItTurnsUp() {
        val d = make()
        d.setMode(NoiseMode.STRONG)
        runJobs()
        val x = hiss(160)
        assertTrue("16 kHz (a Bluetooth headset): untouched until built", d.push(x).contentEquals(x))
        assertTrue(said.last().starting)
        runJobs()
        repeat(100) { d.push(hiss(160)) }
        assertTrue(rms(d.push(hiss(160))) < 1150 / 4.0)
        assertEquals(NoiseMode.STRONG, said.last().active)
        // 8 kHz has no place in the model.
        d.push(hiss(80))
        runJobs()
        assertEquals(NoiseFallback.UNSUPPORTED, said.last().fallback)
        val y = hiss(80)
        assertTrue(d.push(y).contentEquals(y))
    }

    @Test fun noModelOrTooSlowFallsBackToTheUntouchedMic() {
        val broken = make { error("no file") }
        broken.setMode(NoiseMode.STRONG)
        runJobs()
        assertEquals(NoiseFallback.LOAD, said.last().fallback)
        val x = hiss(480)
        assertTrue(broken.push(x).contentEquals(x))

        val slow = make()
        tick = 40 * 8_000_000L // 8 ms per 10 ms frame while warming up
        slow.setMode(NoiseMode.STRONG)
        runJobs()
        assertEquals(NoiseFallback.SLOW, said.last().fallback)
        // "Try again" when the phone is free.
        tick = 10_000L
        slow.setMode(NoiseMode.STRONG)
        runJobs()
        assertEquals(NoiseMode.STRONG, said.last().active)
        // Busy again in the middle of the call: two seconds of it is enough.
        tick = 9_000_000L
        repeat(250) { slow.push(hiss(480)) }
        assertEquals(NoiseFallback.SLOW, said.last().fallback)
        assertTrue(slow.push(x).contentEquals(x))
    }

    @Test fun aBuildForAnOlderChoiceIsDropped() {
        val d = make()
        d.setMode(NoiseMode.STRONG)
        d.setMode(NoiseMode.STANDARD)
        runJobs()
        assertEquals(NoiseStatus(), said.last())
        val x = hiss(480)
        assertTrue(d.push(x).contentEquals(x))
        d.setMode(NoiseMode.STRONG)
        d.release()
        runJobs()
        assertTrue(d.push(x).contentEquals(x))
    }
}
