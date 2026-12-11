package dev.jeromeswannack.chineselearning.lab.data.audiolessons

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSay
import dev.jeromeswannack.chineselearning.lab.fx.DeviceChineseVoice
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * The sounds of a hands-free turn (docs/AUDIO_LESSONS.md "Say it back") — the web's services/sayTurns.ts:
 * synthesised (no asset), played through an AudioTrack as media so they are heard with the screen off: the
 * "your turn" blip, a clear ding, a soft low buzz, 很好 in the phone's Chinese voice (a bright arpeggio when it
 * has none) and, once, the English notice when listening can't work. Not on the playback bus (docs/AUDIO.md:
 * sound effects are exempt) — they only play while the microphone is closed.
 */
class AppHandsFreeSounds(private val context: Context) : HandsFreeSounds {
    private val voice by lazy { DeviceChineseVoice(context) }
    private var english: TextToSpeech? = null

    override suspend fun turnChime() = play(listOf(Tone(1046.5, 0.0, 0.18, 0.18)), 260)
    override suspend fun ding() = play(listOf(Tone(1568.0, 0.0, 0.45, 0.22), Tone(3136.0, 0.0, 0.25, 0.05)), 450)
    override suspend fun buzz() = play(listOf(Tone(196.0, 0.0, 0.32, 0.12, triangle = true, endFreq = 165.0)), 420)
    /** respond: "thinking…" — two soft quick blips while the judge decides. */
    override suspend fun thinking() = play(listOf(Tone(784.0, 0.0, 0.09, 0.08), Tone(988.0, 0.14, 0.09, 0.08)), 260)

    override suspend fun praise() {
        val done = CompletableDeferred<Unit>()
        val started = System.currentTimeMillis()
        runCatching { voice.speak(AudioLessonSay.PRAISE_TEXT, null) { done.complete(Unit) } }.onFailure { done.complete(Unit) }
        withTimeoutOrNull(2_500) { done.await() }
        // Nothing said (no Chinese voice on the phone): the arpeggio instead.
        if (System.currentTimeMillis() - started < 250) {
            play(listOf(1046.5, 1318.5, 1568.0, 2093.0).mapIndexed { i, f -> Tone(f, i * 0.09, 0.4, 0.14) }, 700)
        }
    }

    override suspend fun notice() {
        val done = CompletableDeferred<Unit>()
        val tts = english ?: TextToSpeech(context) { status ->
            if (status != TextToSpeech.SUCCESS) done.complete(Unit)
        }.also { english = it }
        delay(300)
        runCatching {
            tts.language = Locale.US
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { done.complete(Unit) }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { done.complete(Unit) }
            })
            if (tts.speak(AudioLessonSay.NOTICE_TEXT, TextToSpeech.QUEUE_FLUSH, null, "say-notice") != TextToSpeech.SUCCESS) done.complete(Unit)
        }.onFailure { done.complete(Unit) }
        withTimeoutOrNull(7_000) { done.await() }
    }

    fun release() {
        runCatching { english?.shutdown() }
        english = null
    }

    private data class Tone(val freq: Double, val start: Double, val dur: Double, val gain: Double, val triangle: Boolean = false, val endFreq: Double? = null)

    private suspend fun play(tones: List<Tone>, waitMs: Long) {
        val pcm = render(tones)
        val track = runCatching {
            AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(pcm.size * 2)
                .build()
        }.getOrNull()
        if (track != null) {
            runCatching {
                track.write(pcm, 0, pcm.size)
                track.play()
            }
        }
        delay(waitMs)
        runCatching { track?.release() }
    }

    private fun render(tones: List<Tone>): ShortArray {
        val len = ((tones.maxOf { it.start + it.dur } + 0.03) * RATE).toInt()
        val out = DoubleArray(len)
        for (t in tones) {
            val start = (t.start * RATE).toInt()
            val n = (t.dur * RATE).toInt()
            var phase = 0.0
            for (i in 0 until n) {
                if (start + i >= len) break
                val time = i.toDouble() / RATE
                val f = t.endFreq?.let { e -> t.freq * Math.pow(e / t.freq, time / t.dur) } ?: t.freq
                phase += 2 * PI * f / RATE
                val wave = if (t.triangle) (2 / PI) * Math.asin(sin(phase)) else sin(phase)
                val attack = if (time < 0.01) time / 0.01 else 1.0
                val env = attack * exp(-time * 5.0 / t.dur)
                out[start + i] += t.gain * env * wave
            }
        }
        return ShortArray(len) { i -> (out[i].coerceIn(-1.0, 1.0) * 32767).toInt().toShort() }
    }

    private companion object {
        const val RATE = 24_000
    }
}
