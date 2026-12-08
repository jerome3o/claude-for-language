package dev.jeromeswannack.chineselearning.lab.ui.watch

import android.os.Handler
import android.os.Looper
import android.view.TextureView
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/*
 * 📺 Watch — one of his own video files in ExoPlayer (docs/WATCH.md "Video files"; web
 * components/watch/player.ts `createFilePlayer`): the file picked on this phone (its persistable
 * document — offline, no streaming), the copy kept with ⬇ Keep on this phone, or the stream from his
 * account (`/api/user-video-media/:id` with his Bearer, HTTP Range). Same controls as YouTube's player
 * ([WatchVideoController]); ticks every 150 ms like the YouTube page, so the line rules are the same.
 */

/** What the player screen drives: YouTube's page ([YouTubeController]) or ExoPlayer ([FileVideoController]). */
interface WatchVideoController {
    fun play()
    fun pause()
    fun seekTo(ms: Long)
    fun setRate(rate: Double)
}

/** Where a video file plays from: `local` (the picked document), `kept` (⬇ Keep on this phone) or `stream`. */
data class FileVideoSource(val uri: String, val kind: String, val headers: Map<String, String> = emptyMap())

interface FileVideoListener {
    /** Ready to play (its length, and its picture's size). */
    fun onFileReady(durationMs: Long, width: Int, height: Int)

    /** Every ~150 ms: like YouTube's tick (state 1 = playing — buffering while meant to play counts — 2 paused, 0 ended). */
    fun onFileTick(positionMs: Long, durationMs: Long, state: Int)

    /** It didn't play: failure = unsupported | network | missing | other (Watch.filePlayerProblem words it). */
    fun onFileError(failure: String, code: Int)
}

class FileVideoController : WatchVideoController {
    @Volatile internal var player: ExoPlayer? = null
    private val main = Handler(Looper.getMainLooper())

    private fun on(block: (ExoPlayer) -> Unit) {
        main.post { player?.let { runCatching { block(it) } } }
    }

    override fun play() = on { it.play() }
    override fun pause() = on { it.pause() }
    override fun seekTo(ms: Long) = on { it.seekTo(ms.coerceAtLeast(0)) }
    override fun setRate(rate: Double) = on { it.setPlaybackSpeed(rate.toFloat()) }
}

/** ExoPlayer's error → what to tell him (shared/watch/files.ts `WatchFileFailure`). */
@OptIn(UnstableApi::class)
internal fun fileFailureOf(e: PlaybackException): String = when (e.errorCode) {
    PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND, PlaybackException.ERROR_CODE_IO_NO_PERMISSION -> "missing"
    PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> if ((e.cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode == 404) "missing" else "network"
    in 2000..2999 -> "network"
    in 3000..4999 -> "unsupported"
    else -> "other"
}

@OptIn(UnstableApi::class)
@Composable
fun FileVideoPlayerView(
    source: FileVideoSource,
    startMs: Long,
    rate: Double,
    controller: FileVideoController,
    listener: FileVideoListener,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var aspect by remember(source) { mutableFloatStateOf(16f / 9f) }
    val player = remember(source) {
        val http = DefaultHttpDataSource.Factory().setDefaultRequestProperties(source.headers).setConnectTimeoutMs(15_000).setReadTimeoutMs(30_000)
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(context, http)))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .build()
            .apply {
                setMediaItem(MediaItem.fromUri(source.uri))
                setPlaybackSpeed(rate.toFloat())
                playWhenReady = false
                prepare()
                if (startMs > 0) seekTo(startMs)
            }
    }
    DisposableEffect(player) {
        controller.player = player
        var readied = false
        val l = object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY && !readied) {
                    readied = true
                    val size = player.videoSize
                    listener.onFileReady(player.duration.takeIf { it != C.TIME_UNSET } ?: 0L, size.width, size.height)
                }
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (videoSize.width > 0 && videoSize.height > 0) aspect = videoSize.width * videoSize.pixelWidthHeightRatio / videoSize.height
            }

            override fun onPlayerError(error: PlaybackException) {
                listener.onFileError(fileFailureOf(error), error.errorCode)
            }
        }
        player.addListener(l)
        onDispose {
            player.removeListener(l)
            if (controller.player === player) controller.player = null
            player.release()
        }
    }
    LaunchedEffect(player) {
        while (isActive) {
            val state = when {
                player.playbackState == Player.STATE_ENDED -> 0
                player.isPlaying || (player.playWhenReady && player.playbackState == Player.STATE_BUFFERING) -> 1
                else -> 2
            }
            val duration = player.duration.takeIf { it != C.TIME_UNSET } ?: 0L
            listener.onFileTick(player.currentPosition, duration, state)
            delay(150)
        }
    }
    Box(modifier.background(Color.Black), contentAlignment = Alignment.Center) {
        AndroidView(
            factory = { TextureView(it) },
            update = { player.setVideoTextureView(it) },
            modifier = Modifier.aspectRatio(aspect, matchHeightConstraintsFirst = aspect < 16f / 9f),
        )
    }
}
