package dev.jeromeswannack.chineselearning.lab.data.podcasts

import android.content.Context
import android.net.Uri
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.PlayerMessage
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.mp3.Mp3Extractor
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File

/**
 * Plays a podcast episode (docs/PODCASTS.md "The player"): one [ExoPlayer] over the saved file. [play]
 * seeks and plays on, or — with a stop — pauses by itself at that position: ▶ on a segment plays just
 * that segment, ▶ on the bar plays on (Jerome, Dec 2026, reversing the earlier "there is no stop at a
 * segment's end" — "the chopping and deciding when to cut the audio isn't quite right"). The stop is the player's OWN position reaching the stop, never a
 * wall-clock timer: a [androidx.media3.exoplayer.PlayerMessage] at that media position (exact at every
 * speed), with the 40 ms ticker checking [Podcasts.reachedStop] as a safety net; [onSegmentEnd] says it
 * stopped there. The screen follows the position ([state] ticks every 40 ms while playing) to highlight
 * the segment playing. Speed with the pitch kept.
 *
 * **Exact seeking** (docs/PODCASTS.md "Checking the timing", Dec 2026 — Jerome: "the actual spoken
 * stuff gets ahead of the segmented stuff"): until Dec 2026 this was a [android.media.MediaPlayer].
 * On a variable-bitrate MP3 (most podcasts) MediaPlayer seeks by bitrate arithmetic — the first frame's
 * bitrate when the file has no Xing table, the table's 100 coarse points when it has — then REPORTS the
 * time it was asked for while it plays from wherever that byte is: every resume / ▶ on a segment / ⏩
 * left the audio seconds away from the highlighted text, more the further into the episode. ExoPlayer
 * with [Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING] builds a time → byte index by reading the frames, so a
 * seek lands on the exact frame and the position is the audio's (the audio lessons' player does the
 * same). The cost: a seek far ahead reads the file up to there once (a local file: well under a second);
 * MP3 only — other formats' own seek tables are exact. [SeekParameters.EXACT]: never snap to a sync point.
 *
 * A partial wake lock is held while it plays ([C.WAKE_MODE_LOCAL]), so it goes on with the screen off
 * for as long as the app's process lives (there is no media service / lock-screen controls for podcasts
 * yet). Audio focus is handled (a call pauses it) and unplugging headphones pauses it. Main thread only.
 */
@OptIn(UnstableApi::class)
class EpisodePlayer(private val scope: CoroutineScope, private val context: Context) : PodcastPlayer {
    private val _state = MutableStateFlow(PodcastPlayer.State())
    override val state: StateFlow<PodcastPlayer.State> = _state.asStateFlow()

    /** Called once when playback reaches the end of the file. */
    var onEnded: (() -> Unit)? = null

    /** Called when a play with a stop ([play] `stopAtMs`) paused itself there. */
    override var onSegmentEnd: (() -> Unit)? = null

    /** Called when the file can't be played (a readable reason). */
    var onError: ((String) -> Unit)? = null

    private var player: ExoPlayer? = null
    private var file: File? = null
    /** Where [play] seeked to: the position only counts once the player reports one near it. */
    private var seekedTo: Long? = null
    private var seekedAt = 0L
    private var ticker: Job? = null
    /** Where the current play pauses by itself (null = it plays on), and the player message that does it. */
    private var stopAtMs: Long? = null
    private var stopMessage: PlayerMessage? = null

    /** The stop armed now (tests). */
    internal val pendingStopMs: Long? get() = stopAtMs

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            val p = player ?: return
            if (playbackState == Player.STATE_READY) {
                val d = p.duration
                if (d != C.TIME_UNSET && d > 0) _state.update { it.copy(durationMs = d) }
            }
            if (playbackState == Player.STATE_ENDED) {
                clearStop()
                stopTicker()
                _state.update { it.copy(playing = false, positionMs = it.durationMs) }
                p.playWhenReady = false
                onEnded?.invoke()
            }
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            // Paused by something else (audio focus lost to a call, headphones unplugged).
            if (!playWhenReady && _state.value.playing) {
                stopTicker()
                _state.update { it.copy(playing = false, positionMs = position()) }
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            stopTicker()
            _state.update { it.copy(playing = false) }
            onError?.invoke("The audio couldn't be played (${error.errorCodeName}).")
        }
    }

    /** Load [f] (a no-op when it is already loaded). False when there is no file to play. */
    fun load(f: File): Boolean {
        if (file == f && player != null) return true
        release()
        if (!f.exists() || f.length() == 0L) return false
        val exo = runCatching { build(context) }.getOrNull() ?: return false
        exo.addListener(listener)
        exo.setMediaItem(MediaItem.fromUri(Uri.fromFile(f)))
        exo.prepare()
        player = exo
        file = f
        _state.value = PodcastPlayer.State(loaded = true)
        return true
    }

    /** Seek to [fromMs] and play at [speed]: on, or until the position reaches [stopAtMs] (then pause there). */
    override fun play(fromMs: Long, speed: Double, stopAtMs: Long?) {
        val p = player ?: return
        clearStop()
        markSeek(fromMs)
        runCatching {
            p.playbackParameters = PlaybackParameters(speed.toFloat(), 1f)
            p.seekTo(fromMs)
            p.playWhenReady = true
        }.onFailure { return }
        if (stopAtMs != null && stopAtMs > fromMs) armStop(p, stopAtMs)
        _state.update { it.copy(playing = true, positionMs = fromMs) }
        startTicker()
    }

    /** Continue from where it is, at [speed], playing on. */
    override fun resume(speed: Double) {
        val p = player ?: return
        clearStop()
        runCatching {
            p.playbackParameters = PlaybackParameters(speed.toFloat(), 1f)
            p.playWhenReady = true
        }.onFailure { return }
        _state.update { it.copy(playing = true) }
        startTicker()
    }

    fun setSpeed(speed: Double) {
        player?.playbackParameters = PlaybackParameters(speed.toFloat(), 1f)
    }

    override fun pause() {
        clearStop()
        _state.update { it.copy(playing = false) }
        runCatching { player?.playWhenReady = false }
        stopTicker()
        _state.update { it.copy(positionMs = if (seekedTo != null) it.positionMs else position()) }
    }

    /** Move to [ms] without changing whether it plays (any stop is dropped). */
    override fun seek(ms: Long) {
        val p = player ?: return
        clearStop()
        markSeek(ms)
        runCatching { p.seekTo(ms) }
        _state.update { it.copy(positionMs = ms) }
    }

    fun release() {
        clearStop()
        stopTicker()
        player?.let { p ->
            p.removeListener(listener)
            runCatching { p.release() }
        }
        player = null
        file = null
        _state.value = PodcastPlayer.State()
    }

    /**
     * Pause by itself when the playback position reaches [at]: a message the player delivers at that media position
     * (the position it is playing — exact whatever the speed), handled on the main thread.
     */
    private fun armStop(p: ExoPlayer, at: Long) {
        stopAtMs = at
        stopMessage = runCatching {
            p.createMessage { _, _ -> if (stopAtMs == at) stopHere() }
                .setLooper(Looper.getMainLooper())
                .setPosition(at)
                .setDeleteAfterDelivery(true)
                .send()
        }.getOrNull()
    }

    private fun clearStop() {
        stopMessage?.let { m -> runCatching { m.cancel() } }
        stopMessage = null
        stopAtMs = null
    }

    /** The position reached the stop: pause there and say so. */
    private fun stopHere() {
        if (stopAtMs == null) return
        clearStop()
        stopTicker()
        runCatching { player?.playWhenReady = false }
        _state.update { it.copy(playing = false, positionMs = position()) }
        onSegmentEnd?.invoke()
    }

    private fun markSeek(ms: Long) {
        seekedTo = ms
        seekedAt = System.currentTimeMillis()
    }

    private fun position(): Long = runCatching { player?.currentPosition }.getOrNull() ?: _state.value.positionMs

    private fun startTicker() {
        ticker?.cancel()
        ticker = scope.launch {
            while (isActive) {
                val pos = position()
                val target = seekedTo
                val settled = target == null || (pos >= target - 400 && pos < target + 5_000) || System.currentTimeMillis() - seekedAt > 2_000
                if (settled) seekedTo = null
                if (settled) _state.update { it.copy(positionMs = pos) }
                // The safety net behind the stop message: the player's own position has reached the stop.
                val stop = stopAtMs
                if (settled && stop != null && Podcasts.reachedStop(pos, stop)) {
                    stopHere()
                    break
                }
                delay(40)
            }
        }
    }

    private fun stopTicker() {
        ticker?.cancel()
        ticker = null
    }

    companion object {
        /**
         * The MP3 extractor's flags: index seeking (exact on VBR files, with or without a Xing table) and
         * never constant-bitrate seeking. Tested in EpisodePlayerSeekTest.
         */
        const val MP3_FLAGS: Int = Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING

        /** The extractors the player reads episodes with. */
        fun extractors(): DefaultExtractorsFactory = DefaultExtractorsFactory().setMp3ExtractorFlags(MP3_FLAGS)

        fun build(context: Context): ExoPlayer =
            ExoPlayer.Builder(context)
                .setMediaSourceFactory(DefaultMediaSourceFactory(context, extractors()))
                .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(), /* handleAudioFocus = */ true)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_LOCAL)
                .setSeekParameters(SeekParameters.EXACT)
                .setLooper(Looper.getMainLooper())
                .build()
    }
}
