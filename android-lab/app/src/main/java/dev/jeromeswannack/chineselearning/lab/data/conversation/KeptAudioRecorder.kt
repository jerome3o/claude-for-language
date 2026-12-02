package dev.jeromeswannack.chineselearning.lab.data.conversation

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSessions
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * 💬 "🎙 Keep the audio" (web hooks/useConversationHelper.ts, docs/CONVERSATION_HELPER.md): the same
 * 16 kHz mono PCM the live transcription streams, written to a file as it comes — AAC in an .m4a
 * (~32 kbit/s, ~14 MB an hour) through MediaCodec + MediaMuxer, or a plain WAV when the phone has no
 * AAC encoder (~115 MB an hour, so it stops at the server's limit, ~30 min). The live transcript's
 * times count the same samples ([ConversationListener]), so each kept line points into this file.
 * Fed from the microphone thread; [finish] from another — every call holds the lock.
 */
class KeptAudioRecorder private constructor(val file: File, private val rate: Int) {
    private val lock = Any()
    private var codec: MediaCodec? = null
    private var muxer: MediaMuxer? = null
    private var track = -1
    private var muxing = false
    private var samples = 0L
    private var done = false
    private var wav: RandomAccessFile? = null
    private var wavBytes = 0L

    /** The file's media type once [finish]ed. */
    val mime: String get() = if (wav != null || file.name.endsWith(".wav")) "audio/wav" else "audio/mp4"

    private fun openAac(): Boolean = runCatching {
        val fmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, 32_000)
            setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16_384)
        }
        val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        c.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        c.start()
        codec = c
        muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        true
    }.getOrElse {
        runCatching { codec?.release() }
        codec = null
        false
    }

    private fun openWav(f: File): Boolean = runCatching {
        val r = RandomAccessFile(f, "rw")
        r.setLength(0)
        r.write(ByteArray(44))
        wav = r
        true
    }.getOrDefault(false)

    /** 16-bit mono PCM at the recorder's rate. */
    fun write(pcm: ShortArray, n: Int) = synchronized(lock) {
        if (done || n <= 0) return
        wav?.let { w ->
            if (wavBytes + n * 2 > ConversationSessions.MAX_CONVERSATION_AUDIO_BYTES - 44) return
            val b = ByteBuffer.allocate(n * 2).order(ByteOrder.LITTLE_ENDIAN)
            for (i in 0 until n) b.putShort(pcm[i])
            runCatching { w.write(b.array()) }
            wavBytes += n * 2
            return
        }
        val c = codec ?: return
        var off = 0
        var spins = 0
        while (off < n && spins < 50) {
            val idx = runCatching { c.dequeueInputBuffer(10_000) }.getOrDefault(-1)
            if (idx < 0) {
                spins++
                drain(end = false)
                continue
            }
            val buf = c.getInputBuffer(idx) ?: break
            buf.clear()
            buf.order(ByteOrder.nativeOrder())
            val count = minOf(n - off, buf.remaining() / 2)
            for (i in 0 until count) buf.putShort(pcm[off + i])
            c.queueInputBuffer(idx, 0, count * 2, samples * 1_000_000 / rate, 0)
            samples += count
            off += count
            drain(end = false)
        }
    }

    private fun drain(end: Boolean) {
        val c = codec ?: return
        val m = muxer ?: return
        val info = MediaCodec.BufferInfo()
        var idle = 0
        while (true) {
            val out = runCatching { c.dequeueOutputBuffer(info, if (end) 10_000 else 0) }.getOrDefault(MediaCodec.INFO_TRY_AGAIN_LATER)
            when {
                out == MediaCodec.INFO_TRY_AGAIN_LATER -> if (!end || ++idle > 200) return
                out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> if (!muxing) {
                    track = m.addTrack(c.outputFormat)
                    m.start()
                    muxing = true
                }
                out >= 0 -> {
                    val b = c.getOutputBuffer(out)
                    if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) info.size = 0
                    if (b != null && info.size > 0 && muxing) {
                        b.position(info.offset)
                        b.limit(info.offset + info.size)
                        m.writeSampleData(track, b, info)
                    }
                    c.releaseOutputBuffer(out, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
                }
            }
        }
    }

    /** Close the file: the recording, or null when nothing was kept. */
    fun finish(): File? = synchronized(lock) {
        if (done) return null
        done = true
        wav?.let { w ->
            return runCatching {
                w.seek(0)
                w.write(wavHeader(wavBytes, rate))
                w.close()
                file.takeIf { wavBytes > 0 }
            }.getOrNull()
        }
        val c = codec ?: return null
        runCatching {
            val idx = c.dequeueInputBuffer(10_000)
            if (idx >= 0) c.queueInputBuffer(idx, 0, 0, samples * 1_000_000 / rate, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            drain(end = true)
        }
        runCatching { c.stop() }
        runCatching { c.release() }
        val ok = muxing && runCatching { muxer?.stop() }.isSuccess
        runCatching { muxer?.release() }
        codec = null
        muxer = null
        return if (ok && file.length() > 0) file else null
    }

    /** Throw the recording away (the conversation was left before it ended). */
    fun cancel() {
        finish()
        runCatching { file.delete() }
    }

    companion object {
        /** A recorder writing to [base] (+ .m4a, or .wav when there is no AAC encoder); null when neither opens. */
        fun open(base: File, rate: Int): KeptAudioRecorder? {
            val m4a = KeptAudioRecorder(File(base.path + ".m4a"), rate)
            if (m4a.openAac()) return m4a
            val w = KeptAudioRecorder(File(base.path + ".wav"), rate)
            return if (w.openWav(w.file)) w else null
        }

        /** The 44-byte RIFF / WAVE header for 16-bit mono PCM. */
        fun wavHeader(dataBytes: Long, rate: Int): ByteArray {
            val b = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            b.put("RIFF".toByteArray()).putInt((36 + dataBytes).toInt()).put("WAVE".toByteArray())
            b.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
            b.put("data".toByteArray()).putInt(dataBytes.toInt())
            return b.array()
        }
    }
}
