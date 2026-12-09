package dev.jeromeswannack.chineselearning.es.ui.drills

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * 动词变位's ding (right) and buzz (wrong): short tones made on the phone (no files, works offline), played through
 * AudioTrack. Never throws: a phone that can't play them just stays quiet.
 */
object DrillChime {
    private const val RATE = 22_050

    /** A bright two-note ding: E6 then A6 with a soft decay. */
    internal fun ding(): ShortArray = tone(listOf(1318.5 to 0.09, 1760.0 to 0.22), decay = 9.0, volume = 0.35)

    /** A low, short buzz: two detuned low notes. */
    internal fun buzz(): ShortArray {
        val n = (RATE * 0.28).toInt()
        return ShortArray(n) { i ->
            val t = i.toDouble() / RATE
            val env = minOf(1.0, t * 60) * exp(-t * 6)
            val v = (sin(2 * PI * 140 * t) + 0.6 * sin(2 * PI * 147 * t) + 0.25 * sin(2 * PI * 280 * t)) / 1.85
            (v * env * 0.32 * Short.MAX_VALUE).toInt().toShort()
        }
    }

    private fun tone(notes: List<Pair<Double, Double>>, decay: Double, volume: Double): ShortArray {
        val out = ArrayList<Short>()
        for ((hz, secs) in notes) {
            val n = (RATE * secs).toInt()
            for (i in 0 until n) {
                val t = i.toDouble() / RATE
                val env = minOf(1.0, t * 200) * exp(-t * decay)
                out += (sin(2 * PI * hz * t) * env * volume * Short.MAX_VALUE).toInt().toShort()
            }
        }
        return out.toShortArray()
    }

    fun right() = play(ding())

    fun wrong() = play(buzz())

    private fun play(pcm: ShortArray) {
        runCatching {
            val track = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(pcm.size * 2)
                .build()
            track.write(pcm, 0, pcm.size)
            track.play()
            // Released once it has played (a static track keeps its buffer until then).
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ runCatching { track.release() } }, pcm.size * 1000L / RATE + 300)
        }
    }
}
