package dev.jeromeswannack.chineselearning.lab.data.calls.rtc

import android.Manifest
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.webrtc.AudioTrack
import org.webrtc.AudioTrackSink
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.audio.JavaAudioDeviceModule
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.PI
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 🎧 The one thing no JVM test can show: that the WebRTC library this app ships really calls [CapturePostHook] with
 * the captured sound, that what the hook writes is what the other side hears, and that a muted mic is silent after
 * it. Two peer connections in one process on a phone or an emulator (whose own mic is silence):
 *
 *     ./gradlew :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=…CapturePostHookDeviceTest
 *
 * CI: "Android Lab Build" → Run workflow → device tests.
 */
@RunWith(AndroidJUnit4::class)
class CapturePostHookDeviceTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    /** Loads the native library, as WebRtcMedia does before anything else. */
    @Before fun library() = PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions())

    /** Writes a loud tone over whatever was captured. */
    private class Tone(override val wantsSound: Boolean = true) : CapturePostHook.Processor {
        val frames = AtomicInteger()
        @Volatile var samples = 0
        @Volatile var room = 0
        private var t = 0L
        override fun process(numFrames: Int, buffer: ByteBuffer) {
            val f = buffer.order(ByteOrder.nativeOrder()).asFloatBuffer()
            samples = numFrames
            room = f.remaining()
            for (i in 0 until numFrames) f.put(i, (8000 * sin(2 * PI * 440 * (t++) / (numFrames * 100))).toFloat())
            frames.incrementAndGet()
        }
    }

    private open class Observer : PeerConnection.Observer {
        override fun onSignalingChange(s: PeerConnection.SignalingState?) = Unit
        override fun onIceConnectionChange(s: PeerConnection.IceConnectionState?) = Unit
        override fun onIceConnectionReceivingChange(b: Boolean) = Unit
        override fun onIceGatheringChange(s: PeerConnection.IceGatheringState?) = Unit
        override fun onIceCandidate(c: IceCandidate?) = Unit
        override fun onIceCandidatesRemoved(c: Array<out IceCandidate>?) = Unit
        override fun onAddStream(s: MediaStream?) = Unit
        override fun onRemoveStream(s: MediaStream?) = Unit
        override fun onDataChannel(d: DataChannel?) = Unit
        override fun onRenegotiationNeeded() = Unit
    }

    private fun sdp(run: (SdpObserver) -> Unit): SessionDescription? {
        val done = CountDownLatch(1)
        var made: SessionDescription? = null
        var error: String? = null
        run(object : SdpObserver {
            override fun onCreateSuccess(s: SessionDescription?) { made = s; done.countDown() }
            override fun onSetSuccess() = done.countDown()
            override fun onCreateFailure(e: String?) { error = e; done.countDown() }
            override fun onSetFailure(e: String?) { error = e; done.countDown() }
        })
        assertTrue("SDP step timed out", done.await(10, TimeUnit.SECONDS))
        assertEquals(null, error)
        return made
    }

    /** A call with myself, built like WebRtcMedia builds it; [body] gets the sent track and "how loud is what arrives". */
    private fun call(body: (track: AudioTrack, loudness: (Long) -> Double) -> Unit) {
        val adm = JavaAudioDeviceModule.builder(context).createAudioDeviceModule()
        val factory = PeerConnectionFactory.builder().setAudioDeviceModule(adm).setAudioProcessingFactory(CapturePostHook.factory()).createPeerConnectionFactory()
        var sum = 0.0
        var n = 0L
        val lock = Any()
        val sink = AudioTrackSink { data: ByteBuffer, _: Int, _: Int, channels: Int, frames: Int, _: Long ->
            val s = data.duplicate().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            synchronized(lock) {
                for (i in 0 until minOf(frames * channels, s.remaining())) { val v = s.get(i) / 32768.0; sum += v * v; n++ }
            }
        }
        lateinit var a: PeerConnection
        lateinit var b: PeerConnection
        val connected = CountDownLatch(1)
        a = factory.createPeerConnection(PeerConnection.RTCConfiguration(emptyList()), object : Observer() {
            override fun onIceCandidate(c: IceCandidate?) { c?.let { b.addIceCandidate(it) } }
            override fun onIceConnectionChange(s: PeerConnection.IceConnectionState?) { if (s == PeerConnection.IceConnectionState.CONNECTED) connected.countDown() }
        })!!
        b = factory.createPeerConnection(PeerConnection.RTCConfiguration(emptyList()), object : Observer() {
            override fun onIceCandidate(c: IceCandidate?) { c?.let { a.addIceCandidate(it) } }
            override fun onAddTrack(r: RtpReceiver?, s: Array<out MediaStream>?) { (r?.track() as? AudioTrack)?.addSink(sink) }
        })!!
        val constraints = MediaConstraints().apply {
            for (k in listOf("googEchoCancellation", "googNoiseSuppression", "googAutoGainControl")) mandatory.add(MediaConstraints.KeyValuePair(k, "true"))
        }
        val source = factory.createAudioSource(constraints)
        val track = factory.createAudioTrack("mic", source)
        a.addTrack(track, listOf("s"))
        val offer = sdp { a.createOffer(it, MediaConstraints()) }!!
        sdp { a.setLocalDescription(it, offer) }
        sdp { b.setRemoteDescription(it, offer) }
        val answer = sdp { b.createAnswer(it, MediaConstraints()) }!!
        sdp { b.setLocalDescription(it, answer) }
        sdp { a.setRemoteDescription(it, answer) }
        assertTrue("never connected", connected.await(20, TimeUnit.SECONDS))
        try {
            body(track) { ms ->
                Thread.sleep(600) // what is on its way
                synchronized(lock) { sum = 0.0; n = 0 }
                Thread.sleep(ms)
                synchronized(lock) { assertTrue("nothing arrives at all", n > 0); sqrt(sum / n) }
            }
        } finally {
            a.dispose()
            b.dispose()
            track.dispose()
            source.dispose()
            factory.dispose()
            adm.release()
        }
    }

    @Test fun whatTheHookWritesIsWhatTheyHearAndMutedIsSilence() {
        // Twice: a second call in the same app life (the hook's native side is one object for the process).
        repeat(2) { round ->
            val tone = Tone()
            CapturePostHook.use(tone)
            call { track, loudness ->
                val on = loudness(1500)
                Log.i(TAG, "round $round: hook ran ${tone.frames.get()}×, ${tone.samples} samples in a buffer of ${tone.room}; heard $on")
                assertTrue("the library never called the hook", tone.frames.get() > 100)
                assertEquals("whole 10 ms frames, full band", tone.samples, tone.room)
                assertTrue("the tone (0.17) arrives, heard $on", on > 0.05)
                track.setEnabled(false)
                val muted = loudness(1500)
                Log.i(TAG, "round $round: muted, heard $muted while the hook still writes")
                assertEquals("muted is silence whatever the hook writes", 0.0, muted, 1e-4)
                track.setEnabled(true)
                assertTrue(loudness(1000) > 0.05)
                // Standard: the hook is skipped, the (silent) emulator mic is what they hear.
                CapturePostHook.use(Tone(wantsSound = false))
                assertTrue(loudness(1000) < 0.01)
            }
            CapturePostHook.drop(tone)
        }
    }

    @Test fun strongKeepsUpInACall() {
        val said = ArrayList<Pair<NoiseStatus, String?>>()
        val denoiser = MicDenoiser({ s, d -> synchronized(said) { said += s to d }; Log.i(TAG, "strong: $s $d") })
        denoiser.setMode(NoiseMode.STRONG)
        CapturePostHook.use(denoiser)
        call { _, loudness ->
            val until = System.currentTimeMillis() + 30_000
            while (denoiser.status.starting && System.currentTimeMillis() < until) Thread.sleep(100)
            loudness(6000)
            assertEquals("still running after 6 s", NoiseMode.STRONG, denoiser.status.active)
        }
        CapturePostHook.drop(denoiser)
        denoiser.release()
    }

    private companion object { const val TAG = "CallNoiseTest" }
}
