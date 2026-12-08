package dev.jeromeswannack.chineselearning.lab.data.podcasts

import kotlinx.coroutines.flow.StateFlow

/**
 * What the episode screen's transport ([dev.jeromeswannack.chineselearning.lab.ui.podcasts.EpisodeTransport]) asks
 * of a player: [EpisodePlayer] (ExoPlayer) in the app, a fake in the tests.
 */
interface PodcastPlayer {
    data class State(val playing: Boolean = false, val positionMs: Long = 0, val durationMs: Long = 0, val loaded: Boolean = false)

    val state: StateFlow<State>

    /** Called when a play with a stop paused itself there (a segment-only play reached its segment's end). */
    var onSegmentEnd: (() -> Unit)?

    /** Seek to [fromMs] and play at [speed]: on (null), or until the player's own position reaches [stopAtMs], then pause there. */
    fun play(fromMs: Long, speed: Double, stopAtMs: Long? = null)

    /** Carry on from where it stands, playing on. */
    fun resume(speed: Double)

    fun pause()

    /** Move to [ms] without changing whether it plays. */
    fun seek(ms: Long)
}
