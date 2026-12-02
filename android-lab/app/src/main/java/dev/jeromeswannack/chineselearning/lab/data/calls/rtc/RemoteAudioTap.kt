package dev.jeromeswannack.chineselearning.lab.data.calls.rtc

import dev.jeromeswannack.chineselearning.lab.core.calls.PcmTo48kMono
import org.webrtc.AudioTrack
import org.webrtc.AudioTrackSink
import java.nio.ByteBuffer

/**
 * The OTHER person's voice in a call as 48 kHz mono PCM — 🔔 Word pop-ups (docs/CONVERSATION_HELPER.md
 * "In a video call"), the web's remote audio track streamed to Soniox. [PeerLink] reports every remote
 * audio track it receives; the first one of a link is their microphone (a later one is their screen's
 * sound) and is the one tapped, through WebRTC's [AudioTrackSink] (decoded audio, before playout).
 * Nothing is recorded: the samples go only to the consumer, while one is set.
 */
object RemoteAudioTap {
    @Volatile private var consumer: ((ShortArray) -> Unit)? = null
    private var track: AudioTrack? = null
    private var converter: Pair<Pair<Int, Int>, PcmTo48kMono>? = null
    private var scratch = ByteArray(0)

    private val sink = AudioTrackSink { data: ByteBuffer, bitsPerSample: Int, sampleRate: Int, channels: Int, frames: Int, _: Long ->
        val c = consumer ?: return@AudioTrackSink
        if (bitsPerSample != 16 || channels <= 0) return@AudioTrackSink
        val bytes = frames * channels * 2
        if (bytes <= 0 || data.remaining() < bytes) return@AudioTrackSink
        if (scratch.size < bytes) scratch = ByteArray(bytes)
        data.duplicate().get(scratch, 0, bytes)
        val key = sampleRate to channels
        val conv = converter?.takeIf { it.first == key }?.second ?: PcmTo48kMono(sampleRate, channels).also { converter = key to it }
        runCatching { c(conv.convert(scratch, bytes)) }
    }

    /** A remote audio track arrived ([first] = the link's first audio track: their microphone). */
    @Synchronized
    fun onTrack(t: AudioTrack, first: Boolean) {
        if (!first || t === track) return
        runCatching { track?.removeSink(sink) }
        track = t
        if (consumer != null) runCatching { t.addSink(sink) }
    }

    /** The link closed: its track is gone. */
    @Synchronized
    fun onLinkClosed() {
        runCatching { track?.removeSink(sink) }
        track = null
    }

    /** Deliver their voice to [onPcm] (48 kHz mono, on WebRTC's audio thread — keep it quick); null stops. */
    @Synchronized
    fun setConsumer(onPcm: ((ShortArray) -> Unit)?) {
        val had = consumer != null
        consumer = onPcm
        val t = track ?: return
        if (onPcm != null && !had) runCatching { t.addSink(sink) }
        if (onPcm == null && had) runCatching { t.removeSink(sink) }
    }
}
