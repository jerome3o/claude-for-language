package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.calls.noise.Gtcrn
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseCanceller
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseFallback
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.float
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🎧 Noise cancellation: the Kotlin port says and does what shared/calls/noise does (parity/fixtures/calls-noise.ts). */
class CallsNoiseParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "calls-noise.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content

    @Test fun words() {
        assertEquals(str(root["title"]), NoiseMode.TITLE)
        assertEquals(str(root["scope"]), NoiseMode.SCOPE_NOTE)
        assertEquals(root["modes"]!!.jsonArray.map { m -> m.jsonObject.let { Triple(str(it["wire"]), str(it["label"]), str(it["hint"])) } }, NoiseMode.entries.map { Triple(it.wire, it.label, it.hint) })
        assertEquals(root["fallbacks"]!!.jsonArray.map { f -> f.jsonObject.let { str(it["wire"]) to str(it["note"]) } }, NoiseFallback.entries.map { it.wire to it.note })
        for (p in root["parsed"]!!.jsonArray.map { it.jsonObject }) assertEquals(str(p["mode"]), NoiseMode.of(str(p["stored"])).wire)
        for (l in root["logs"]!!.jsonArray.map { it.jsonObject }) {
            val s = NoiseStatus(
                NoiseMode.of(str(l["wanted"])), NoiseMode.of(str(l["active"])), l["starting"]!!.jsonPrimitive.boolean,
                str(l["fallback"])?.let { w -> NoiseFallback.entries.first { it.wire == w } },
            )
            assertEquals(str(l["line"]), s.logLine())
        }
    }

    private fun input(rate: Int, n: Int): FloatArray {
        val x = FloatArray(n)
        var s = 11
        for (i in 0 until n) {
            s = s * 1664525 + 1013904223
            val t = i.toDouble() / rate
            var v = 0.0
            for (h in 1..12) v += sin(2 * PI * 150 * h * t) / h
            x[i] = (0.05 * v * max(0.0, sin(2 * PI * 1.5 * t)) + 0.02 * s / 2147483648.0).toFloat()
        }
        return x
    }

    /** Floats here, doubles in between there: equal to within a tenth of a 16-bit step. */
    @Test fun theSameSoundComesOut() {
        val weights = Gtcrn.loadWeights()
        for (st in root["streams"]!!.jsonArray.map { it.jsonObject }) {
            val rate = st["rate"]!!.jsonPrimitive.int
            val block = st["block"]!!.jsonPrimitive.int
            val every = st["every"]!!.jsonPrimitive.int
            val n = NoiseCanceller(weights, rate, block)
            assertEquals(st["delay"]!!.jsonPrimitive.int, n.delay)
            val x = input(rate, rate / block * block)
            val y = FloatArray(x.size)
            val buf = FloatArray(block)
            for (i in x.indices step block) {
                x.copyInto(buf, 0, i, i + block)
                n.process(buf, buf)
                buf.copyInto(y, i)
            }
            var loud = 0f
            st["out"]!!.jsonArray.forEachIndexed { i, want ->
                val w = want.jsonPrimitive.float
                loud = max(loud, abs(w))
                assertTrue(abs(w - y[i * every]) < 3e-6, "$rate Hz / $block: sample ${i * every} is ${y[i * every]}, expected $w")
            }
            assertTrue(loud > 0.02, "the voice came through")
        }
    }

    @Test fun resetForgets() {
        val n = NoiseCanceller(Gtcrn.loadWeights(), 48000, 480)
        val x = input(48000, 480 * 60)
        val buf = FloatArray(480)
        for (i in x.indices step 480) { x.copyInto(buf, 0, i, i + 480); n.process(buf, buf) }
        n.reset()
        repeat(20) {
            buf.fill(0f)
            n.process(buf, buf)
            assertTrue(buf.all { it == 0f })
        }
    }
}
