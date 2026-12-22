package dev.jeromeswannack.chineselearning.lab.core.calls.noise

import kotlin.math.exp
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Port of shared/calls/noise/gtcrn.ts — the noise-cancelling network of "Strong" (docs/VIDEO_CALLS.md "Noise
 * cancellation"): GTCRN (Rong et al. 2024, MIT), 23.5k weights, written out by hand so that the phone needs no
 * native library. One call = one 16 ms frame of a 257-bin spectrum; it answers a complex mask. Allocates nothing
 * per frame, so it can run on WebRTC's audio thread. Parity-tested against the TypeScript.
 *
 * Not thread-safe: one thread at a time.
 */
class Gtcrn(weights: FloatArray) {
    /** The answer of the last [process]: a complex factor per bin. */
    val maskRe = FloatArray(BINS)
    val maskIm = FloatArray(BINS)

    private val ranges: IntArray
    private val bandW: FloatArray
    private val down1: Conv5
    private val slope1: Float
    private val down2: Conv5
    private val slope2: Float
    private val enc: Array<TimeBlock>
    private val paths: Array<DualPath>
    private val dec: Array<TimeBlock>
    private val up1: Conv5
    private val slope3: Float
    private val up2: Conv5

    private val bands = FloatArray(3 * W1)
    private val near = FloatArray(9 * W1)
    private val e1 = FloatArray(CH * W2)
    private val e2 = FloatArray(CH * W3)
    private val eb = Array(3) { FloatArray(CH * W3) }
    private val turned = FloatArray(W3 * CH)
    private val d = FloatArray(CH * W3)
    private val s = FloatArray(CH * W3)
    private val u1 = FloatArray(CH * W2)
    private val u2 = FloatArray(2 * W1)

    init {
        require(weights.size == WEIGHTS) { "noise model: ${weights.size} weights, expected $WEIGHTS" }
        val rd = Reader(weights)
        ranges = rd.take(2 * BANDS).let { r -> IntArray(r.size) { r[it].toInt() } }
        bandW = rd.take((0 until BANDS).sumOf { ranges[2 * it + 1] })
        down1 = Conv5(rd, CH, 9, 1)
        slope1 = rd.one()
        down2 = Conv5(rd, CH, CH, 2)
        slope2 = rd.one()
        enc = arrayOf(TimeBlock(rd, 1), TimeBlock(rd, 2), TimeBlock(rd, 5))
        paths = arrayOf(DualPath(rd), DualPath(rd))
        dec = arrayOf(TimeBlock(rd, 5), TimeBlock(rd, 2), TimeBlock(rd, 1))
        up1 = Conv5(rd, CH, CH, 2)
        slope3 = rd.one()
        up2 = Conv5(rd, 2, CH, 1)
    }

    /** Forget everything heard so far. */
    fun reset() {
        for (b in enc) b.reset()
        for (p in paths) p.reset()
        for (b in dec) b.reset()
    }

    fun process(re: FloatArray, im: FloatArray) {
        for (f in 0 until LOW) {
            bands[f] = sqrt(re[f] * re[f] + im[f] * im[f] + 1e-12f)
            bands[W1 + f] = re[f]
            bands[2 * W1 + f] = im[f]
        }
        var w = 0
        for (b in 0 until BANDS) {
            val from = LOW + ranges[2 * b]
            val len = ranges[2 * b + 1]
            var m = 0f
            var r = 0f
            var i = 0f
            for (j in 0 until len) {
                val x = re[from + j]
                val y = im[from + j]
                val g = bandW[w++]
                m += g * sqrt(x * x + y * y + 1e-12f)
                r += g * x
                i += g * y
            }
            bands[LOW + b] = m
            bands[W1 + LOW + b] = r
            bands[2 * W1 + LOW + b] = i
        }
        neighbours(bands, 3, W1, near)
        down1.down(near, W1, e1, W2)
        prelu(e1, slope1)
        down2.down(e1, W2, e2, W3)
        prelu(e2, slope2)
        enc[0].apply(e2, eb[0])
        enc[1].apply(eb[0], eb[1])
        enc[2].apply(eb[1], eb[2])

        for (c in 0 until CH) for (f in 0 until W3) turned[f * CH + c] = eb[2][c * W3 + f]
        paths[0].apply(turned)
        paths[1].apply(turned)
        for (c in 0 until CH) for (f in 0 until W3) d[c * W3 + f] = turned[f * CH + c]

        val n3 = CH * W3
        for (b in 0 until 3) {
            val skip = eb[2 - b]
            for (i in 0 until n3) s[i] = d[i] + skip[i]
            dec[b].apply(s, d)
        }
        for (i in 0 until n3) s[i] = d[i] + e2[i]
        up1.up(s, W3, u1, W2)
        prelu(u1, slope3)
        for (i in 0 until CH * W2) u1[i] += e1[i]
        up2.up(u1, W2, u2, W1)
        for (i in 0 until 2 * W1) u2[i] = tanh(u2[i])

        maskRe.fill(0f)
        maskIm.fill(0f)
        for (f in 0 until LOW) {
            maskRe[f] = u2[f]
            maskIm[f] = u2[W1 + f]
        }
        w = 0
        for (b in 0 until BANDS) {
            val from = LOW + ranges[2 * b]
            val len = ranges[2 * b + 1]
            val r = u2[LOW + b]
            val i = u2[W1 + LOW + b]
            for (j in 0 until len) {
                val g = bandW[w++]
                maskRe[from + j] += g * r
                maskIm[from + j] += g * i
            }
        }
    }

    private class Reader(private val all: FloatArray) {
        private var at = 0
        fun take(n: Int): FloatArray = all.copyOfRange(at, at + n).also { at += n }
        fun one(): Float = all[at++]
    }

    /** One GRU direction: gates in ONNX order (update, reset, candidate); the reset gate acts after the recurrent product. */
    private class Gru(rd: Reader, private val input: Int, private val hidden: Int) {
        private val w = rd.take(3 * hidden * input)
        private val r = rd.take(3 * hidden * hidden)
        private val wb = rd.take(3 * hidden)
        private val rb = rd.take(3 * hidden)
        private val next = FloatArray(hidden)

        /** h[ho…] ← one step on x[xo…]. */
        fun step(x: FloatArray, xo: Int, h: FloatArray, ho: Int) {
            for (i in 0 until hidden) {
                var z = wb[i] + rb[i]
                var g = wb[hidden + i] + rb[hidden + i]
                var c = wb[2 * hidden + i]
                var cr = rb[2 * hidden + i]
                val wz = i * input
                val wg = (hidden + i) * input
                val wc = (2 * hidden + i) * input
                for (j in 0 until input) {
                    val v = x[xo + j]
                    z += w[wz + j] * v
                    g += w[wg + j] * v
                    c += w[wc + j] * v
                }
                val rz = i * hidden
                val rg = (hidden + i) * hidden
                val rc = (2 * hidden + i) * hidden
                for (j in 0 until hidden) {
                    val v = h[ho + j]
                    z += r[rz + j] * v
                    g += r[rg + j] * v
                    cr += r[rc + j] * v
                }
                z = sigmoid(z)
                next[i] = (1 - z) * tanh(c + sigmoid(g) * cr) + z * h[ho + i]
            }
            for (i in 0 until hidden) h[ho + i] = next[i]
        }
    }

    /** y = M x + b, [rows] × [cols]. */
    private class Dense(rd: Reader, private val rows: Int, private val cols: Int) {
        private val m = rd.take(rows * cols)
        private val b = rd.take(rows)
        fun apply(x: FloatArray, xo: Int, y: FloatArray, yo: Int) {
            for (i in 0 until rows) {
                var s = b[i]
                val o = i * cols
                for (j in 0 until cols) s += m[o + j] * x[xo + j]
                y[yo + i] = s
            }
        }
    }

    /** Channels × width, kernel 5 along the frequency axis, stride 2 — down (encoder) or up (decoder). */
    private class Conv5(rd: Reader, private val out: Int, inp: Int, groups: Int) {
        private val gi = inp / groups
        private val go = out / groups
        private val k = rd.take(out * gi * 5)
        private val b = rd.take(out)

        fun down(x: FloatArray, wx: Int, y: FloatArray, wy: Int) {
            for (o in 0 until out) {
                val first = o / go * gi
                val yo = o * wy
                for (f in 0 until wy) y[yo + f] = b[o]
                for (c in 0 until gi) {
                    val xo = (first + c) * wx
                    val ko = (o * gi + c) * 5
                    val k0 = k[ko]; val k1 = k[ko + 1]; val k2 = k[ko + 2]; val k3 = k[ko + 3]; val k4 = k[ko + 4]
                    y[yo] += k2 * x[xo] + k3 * x[xo + 1] + k4 * x[xo + 2]
                    for (f in 1 until wy - 1) {
                        val p = xo + 2 * f
                        y[yo + f] += k0 * x[p - 2] + k1 * x[p - 1] + k2 * x[p] + k3 * x[p + 1] + k4 * x[p + 2]
                    }
                    val p = xo + 2 * (wy - 1)
                    y[yo + wy - 1] += k0 * x[p - 2] + k1 * x[p - 1] + k2 * x[p]
                }
            }
        }

        fun up(x: FloatArray, wx: Int, y: FloatArray, wy: Int) {
            for (o in 0 until out) {
                val first = o / go * gi
                val yo = o * wy
                for (f in 0 until wy) y[yo + f] = b[o]
                for (c in 0 until gi) {
                    val xo = (first + c) * wx
                    val ko = (o * gi + c) * 5
                    for (f in 0 until wx) {
                        val v = x[xo + f]
                        val p = 2 * f - 2
                        for (j in 0 until 5) {
                            val q = p + j
                            if (q in 0 until wy) y[yo + q] += k[ko + j] * v
                        }
                    }
                }
            }
        }
    }

    /** Every output channel from every input channel, one frequency at a time. */
    private class Conv1(rd: Reader, private val out: Int, private val inp: Int) {
        private val k = rd.take(out * inp)
        private val b = rd.take(out)
        fun apply(x: FloatArray, y: FloatArray, w: Int) {
            for (o in 0 until out) {
                val yo = o * w
                for (f in 0 until w) y[yo + f] = b[o]
                // Four inputs at a time (there are 16 or 24): a quarter of the trips to y.
                for (c in 0 until inp step 4) {
                    val ko = o * inp + c
                    val g0 = k[ko]; val g1 = k[ko + 1]; val g2 = k[ko + 2]; val g3 = k[ko + 3]
                    val x0 = c * w; val x1 = x0 + w; val x2 = x1 + w; val x3 = x2 + w
                    for (f in 0 until w) y[yo + f] += g0 * x[x0 + f] + g1 * x[x1 + f] + g2 * x[x2 + f] + g3 * x[x3 + f]
                }
            }
        }
    }

    /** Half the channels go through a small convolution that looks back in time, weighted by how loud they have been. */
    private class TimeBlock(rd: Reader, private val dilation: Int) {
        private val in1 = Conv1(rd, CH, 3 * HALF)
        private val slope1 = rd.one()
        private val depth = rd.take(CH * 9)
        private val depthBias = rd.take(CH)
        private val slope2 = rd.one()
        private val in2 = Conv1(rd, HALF, CH)
        private val gru = Gru(rd, HALF, 2 * HALF)
        private val att = Dense(rd, HALF, 2 * HALF)

        /** The last 2 × dilation frames, as a ring. */
        private val past = FloatArray(2 * dilation * CH * W3)
        private var pos = 0
        private val h = FloatArray(2 * HALF)
        private val near = FloatArray(3 * HALF * W3)
        private val a = FloatArray(CH * W3)
        private val d = FloatArray(CH * W3)
        private val e = FloatArray(HALF * W3)
        private val loud = FloatArray(HALF)
        private val gain = FloatArray(HALF)

        fun reset() {
            past.fill(0f)
            h.fill(0f)
            pos = 0
        }

        fun apply(x: FloatArray, y: FloatArray) {
            val frame = CH * W3
            neighbours(x, HALF, W3, near)
            in1.apply(near, a, W3)
            prelu(a, slope1)
            // Rows of the kernel: 2 × dilation frames ago, dilation ago, now.
            val oldest = pos * frame
            val middle = (pos + dilation) % (2 * dilation) * frame
            for (c in 0 until CH) {
                val o = c * W3
                val k = c * 9
                for (f in 0 until W3) d[o + f] = depthBias[c]
                row(past, oldest + o, d, o, depth, k)
                row(past, middle + o, d, o, depth, k + 3)
                row(a, o, d, o, depth, k + 6)
            }
            a.copyInto(past, oldest)
            pos = (pos + 1) % (2 * dilation)
            prelu(d, slope2)
            in2.apply(d, e, W3)
            for (c in 0 until HALF) {
                var s = 0f
                for (f in 0 until W3) s += e[c * W3 + f] * e[c * W3 + f]
                loud[c] = s / W3
            }
            gru.step(loud, 0, h, 0)
            att.apply(h, 0, gain, 0)
            for (c in 0 until HALF) {
                val g = sigmoid(gain[c])
                for (f in 0 until W3) {
                    y[2 * c * W3 + f] = e[c * W3 + f] * g
                    y[(2 * c + 1) * W3 + f] = x[(HALF + c) * W3 + f]
                }
            }
        }

        private fun row(x: FloatArray, xo: Int, y: FloatArray, yo: Int, k: FloatArray, ko: Int) {
            val k0 = k[ko]; val k1 = k[ko + 1]; val k2 = k[ko + 2]
            y[yo] += k1 * x[xo] + k2 * x[xo + 1]
            for (f in 1 until W3 - 1) y[yo + f] += k0 * x[xo + f - 1] + k1 * x[xo + f] + k2 * x[xo + f + 1]
            y[yo + W3 - 1] += k0 * x[xo + W3 - 2] + k1 * x[xo + W3 - 1]
        }
    }

    /** Looks along the frequencies (both ways), then along time (one memory per frequency). Data is width × channels. */
    private class DualPath(rd: Reader) {
        private val across = Array(4) { Gru(rd, HALF, 4) }
        private val acrossOut = Dense(rd, CH, CH)
        private val norm1w = rd.take(W3 * CH)
        private val norm1b = rd.take(W3 * CH)
        private val along = Array(2) { Gru(rd, HALF, HALF) }
        private val alongOut = Dense(rd, CH, CH)
        private val norm2w = rd.take(W3 * CH)
        private val norm2b = rd.take(W3 * CH)
        private val memory = FloatArray(W3 * CH)
        private val t = FloatArray(W3 * CH)
        private val u = FloatArray(W3 * CH)
        private val h = FloatArray(4)

        fun reset() = memory.fill(0f)

        fun apply(x: FloatArray) {
            for (g in 0 until 4) {
                val gru = across[g]
                val half = if (g < 2) 0 else HALF
                val back = g % 2 == 1
                h.fill(0f)
                for (i in 0 until W3) {
                    val f = if (back) W3 - 1 - i else i
                    gru.step(x, f * CH + half, h, 0)
                    for (j in 0 until 4) t[f * CH + g * 4 + j] = h[j]
                }
            }
            for (f in 0 until W3) acrossOut.apply(t, f * CH, u, f * CH)
            addNormed(x, u, norm1w, norm1b)
            for (f in 0 until W3) {
                along[0].step(x, f * CH, memory, f * CH)
                along[1].step(x, f * CH + HALF, memory, f * CH + HALF)
                alongOut.apply(memory, f * CH, u, f * CH)
            }
            addNormed(x, u, norm2w, norm2b)
        }

        /** x += layerNorm(u). */
        private fun addNormed(x: FloatArray, u: FloatArray, w: FloatArray, b: FloatArray) {
            val size = W3 * CH
            var mean = 0f
            for (i in 0 until size) mean += u[i]
            mean /= size
            var v = 0f
            for (i in 0 until size) v += (u[i] - mean) * (u[i] - mean)
            val inv = 1f / sqrt(v / size + 1e-8f)
            for (i in 0 until size) x[i] += (u[i] - mean) * inv * w[i] + b[i]
        }
    }

    companion object {
        const val BINS = 257
        /** Numbers in gtcrn.bin — anything else is not our model. */
        const val WEIGHTS = 23537

        private const val LOW = 65
        private const val BANDS = 64
        private const val W1 = LOW + BANDS
        private const val W2 = 65
        private const val W3 = 33
        private const val CH = 16
        private const val HALF = 8

        private fun sigmoid(x: Float): Float = 1f / (1f + exp(-x))

        private fun prelu(y: FloatArray, slope: Float) {
            for (i in y.indices) if (y[i] < 0f) y[i] *= slope
        }

        /** Each channel followed by its left and right neighbours along the frequency axis (3× the channels). */
        private fun neighbours(x: FloatArray, channels: Int, w: Int, y: FloatArray) {
            for (c in 0 until channels) {
                val xo = c * w
                val yo = c * 3 * w
                y[yo] = 0f
                System.arraycopy(x, xo, y, yo + 1, w - 1)
                System.arraycopy(x, xo, y, yo + w, w)
                System.arraycopy(x, xo + 1, y, yo + 2 * w, w - 1)
                y[yo + 3 * w - 1] = 0f
            }
        }

        /** The weights both apps ship (shared/data/noise/gtcrn.bin, on the classpath as /noise/gtcrn.bin). */
        fun loadWeights(): FloatArray {
            val bytes = Gtcrn::class.java.getResourceAsStream("/noise/gtcrn.bin")?.use { it.readBytes() } ?: error("noise model: /noise/gtcrn.bin is missing")
            require(bytes.size == WEIGHTS * 4) { "noise model: ${bytes.size} bytes, expected ${WEIGHTS * 4}" }
            val floats = java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            return FloatArray(WEIGHTS).also { floats.get(it) }
        }
    }
}
