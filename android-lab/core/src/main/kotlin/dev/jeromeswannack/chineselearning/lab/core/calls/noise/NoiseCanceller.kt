package dev.jeromeswannack.chineselearning.lab.core.calls.noise

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Port of shared/calls/noise/canceller.ts — "Strong" noise cancellation as a stream: [block] samples in, [block]
 * samples out, a fixed ≈ 30 ms later ([delay]). A 32 ms window at the sound's own rate, whose first 257 bins are
 * what the network ([Gtcrn]) expects; above 8 kHz follows what it did to 5–8 kHz; a little of the untouched sound
 * stays in. Allocates nothing per call. Not thread-safe: one thread at a time.
 */
class NoiseCanceller(weights: FloatArray, rate: Int, private val block: Int) {
    private val m: Int
    private val hop: Int
    private val net: Gtcrn
    private val fft: Spectrum
    private val window: DoubleArray
    /** The last two hops of input. */
    private val heard: DoubleArray
    private var filled = 0
    private val tail: DoubleArray
    private val out: FloatArray
    private var outRead = 0
    private var outCount = 0
    private val re: DoubleArray
    private val im: DoubleArray
    private val netRe = FloatArray(Gtcrn.BINS)
    private val netIm = FloatArray(Gtcrn.BINS)

    /** Samples between a sound going in and coming out. */
    val delay: Int

    init {
        require(rateSupported(rate)) { "noise model: $rate Hz is not supported" }
        m = rate / 16000
        hop = FFT / 2 * m
        net = Gtcrn(weights)
        fft = Spectrum(m)
        val size = FFT * m
        window = DoubleArray(size) { sqrt(0.5 - 0.5 * cos(2 * PI * it / size)) }
        heard = DoubleArray(size)
        tail = DoubleArray(hop)
        out = FloatArray(2 * hop + block)
        re = DoubleArray(size)
        im = DoubleArray(size)
        outCount = hop - gcd(hop, block)
        delay = hop + outCount
    }

    /** Forget what was heard: nothing said before comes out after this (used on mute). */
    fun reset() {
        net.reset()
        heard.fill(0.0)
        tail.fill(0.0)
        out.fill(0f)
        filled = 0
        outRead = 0
        outCount = delay - hop
    }

    /** [block] samples in, [block] samples out ([to] may be [from]). */
    fun process(from: FloatArray, to: FloatArray) {
        for (i in 0 until block) {
            heard[hop + filled] = from[i].toDouble()
            if (++filled == hop) {
                frame()
                filled = 0
            }
        }
        for (i in 0 until block) {
            to[i] = out[outRead]
            if (++outRead == out.size) outRead = 0
        }
        outCount -= block
    }

    private fun frame() {
        val size = 2 * hop
        for (i in 0 until size) {
            re[i] = heard[i] * window[i]
            im[i] = 0.0
        }
        System.arraycopy(heard, hop, heard, 0, hop)
        fft.forward(re, im)
        for (k in 0 until Gtcrn.BINS) {
            netRe[k] = (re[k] / m).toFloat()
            netIm[k] = (im[k] / m).toFloat()
        }
        net.process(netRe, netIm)
        var before = 1e-12
        var after = 0.0
        for (k in 0 until Gtcrn.BINS) {
            val a = (1 - KEEP) * net.maskRe[k] + KEEP
            val b = (1 - KEEP) * net.maskIm[k]
            val r = re[k] * a - im[k] * b
            val i = im[k] * a + re[k] * b
            if (k >= EDGE_FROM) {
                before += re[k] * re[k] + im[k] * im[k]
                after += r * r + i * i
            }
            re[k] = r
            im[k] = i
        }
        val top = min(1.0, sqrt(after / before))
        for (k in Gtcrn.BINS..hop) {
            re[k] *= top
            im[k] *= top
        }
        // Back to sound: the conjugate trick — the forward transform of the conjugate, over the size.
        im[0] = 0.0
        im[hop] = 0.0
        for (k in 1 until hop) {
            re[size - k] = re[k]
            im[size - k] = im[k]
            im[k] = -im[k]
        }
        fft.forward(re, im)
        var w = (outRead + outCount) % out.size
        for (i in 0 until hop) {
            out[w] = (tail[i] + re[i] * window[i] / size).toFloat()
            tail[i] = re[hop + i] * window[hop + i] / size
            if (++w == out.size) w = 0
        }
        outCount += hop
    }

    /** Complex FFT of 512 × m points (m = 1, 2, 3): m interleaved 512-point ones, then combined. In place. */
    private class Spectrum(private val m: Int) {
        private val size = FFT * m
        private val cos = DoubleArray(size) { cos(-2 * PI * it / size) }
        private val sin = DoubleArray(size) { sin(-2 * PI * it / size) }
        private val bit = IntArray(FFT) { i -> (0 until 9).fold(0) { r, b -> if (i and (1 shl b) != 0) r or (1 shl (8 - b)) else r } }
        private val pr = DoubleArray(size)
        private val pi = DoubleArray(size)

        fun forward(re: DoubleArray, im: DoubleArray) {
            for (p in 0 until m) {
                val o = p * FFT
                for (i in 0 until FFT) {
                    pr[o + bit[i]] = re[i * m + p]
                    pi[o + bit[i]] = im[i * m + p]
                }
                var len = 2
                while (len <= FFT) {
                    val half = len / 2
                    val step = size / len
                    for (j in 0 until half) {
                        val c = cos[j * step]
                        val s = sin[j * step]
                        var i = o + j
                        while (i < o + FFT) {
                            val q = i + half
                            val xr = pr[q] * c - pi[q] * s
                            val xi = pr[q] * s + pi[q] * c
                            pr[q] = pr[i] - xr
                            pi[q] = pi[i] - xi
                            pr[i] += xr
                            pi[i] += xi
                            i += len
                        }
                    }
                    len *= 2
                }
            }
            for (k in 0 until size) {
                val b = k % FFT
                var r = pr[b]
                var i = pi[b]
                for (p in 1 until m) {
                    val t = p * k % size
                    val xr = pr[p * FFT + b]
                    val xi = pi[p * FFT + b]
                    r += xr * cos[t] - xi * sin[t]
                    i += xr * sin[t] + xi * cos[t]
                }
                re[k] = r
                im[k] = i
            }
        }
    }

    companion object {
        private const val FFT = 512
        /** 5–8 kHz: what decides the level above 8 kHz. */
        private const val EDGE_FROM = 160
        /** This much of the untouched sound always stays in (≈ −18 dB), so that no syllable is ever swallowed whole. */
        private const val KEEP = 0.12

        fun rateSupported(rate: Int): Boolean = rate == 16000 || rate == 32000 || rate == 48000

        private tailrec fun gcd(a: Int, b: Int): Int = if (b == 0) a else gcd(b, a % b)
    }
}
