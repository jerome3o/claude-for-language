package dev.jeromeswannack.chineselearning.lab.data.calls.rtc

import org.webrtc.AudioProcessingFactory
import org.webrtc.ExternalAudioProcessingFactory
import java.nio.ByteBuffer

/**
 * Where captured sound can be changed before it is sent: WebRTC's "capture post-processor", the last step of its
 * audio processing (after echo cancelling, noise suppression and level, before the encoder). stream-webrtc-android
 * carries the hook as [ExternalAudioProcessingFactory].
 *
 * One for the life of the app, never destroyed, on purpose. The native side is a single process-wide object;
 * `destroy()` deletes it without forgetting its address, so the next call would use freed memory, and every new
 * Java factory would leak the previous processor. So the processor is registered once and hands each frame to
 * whichever call is on ([current]). While nobody wants it the native side skips it (`bypass`), and the sound takes
 * exactly the path it took before this existed.
 */
object CapturePostHook {
    /** Something that changes the captured sound in place, 10 ms at a time, on WebRTC's capture thread. */
    interface Processor {
        /** false: the frames may skip it. */
        val wantsSound: Boolean
        /** [numFrames] mono samples as native-order floats in the 16-bit range. */
        fun process(numFrames: Int, buffer: ByteBuffer)
    }

    @Volatile private var current: Processor? = null

    private val processor = object : ExternalAudioProcessingFactory.AudioProcessing {
        override fun initialize(sampleRateHz: Int, numChannels: Int) = Unit
        override fun reset(newRate: Int) = Unit
        override fun process(numBands: Int, numFrames: Int, buffer: ByteBuffer) {
            current?.process(numFrames, buffer)
        }
    }

    private val external: ExternalAudioProcessingFactory by lazy {
        ExternalAudioProcessingFactory().apply {
            setBypassFlagForCapturePost(true)
            setBypassFlagForRenderPre(true)
            setCapturePostProcessing(processor)
        }
    }

    /** For PeerConnectionFactory.Builder; only after PeerConnectionFactory.initialize (it loads the library). */
    fun factory(): AudioProcessingFactory = external

    /** [p] gets the frames from now on, when it wants them (call again when that changes). */
    @Synchronized
    fun use(p: Processor) {
        current = p
        external.setBypassFlagForCapturePost(!p.wantsSound)
    }

    /** The call of [p] is over (another one may already have taken its place). */
    @Synchronized
    fun drop(p: Processor) {
        if (current !== p) return
        external.setBypassFlagForCapturePost(true)
        current = null
    }
}
