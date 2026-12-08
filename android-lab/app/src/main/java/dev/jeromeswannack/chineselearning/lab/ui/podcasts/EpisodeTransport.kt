package dev.jeromeswannack.chineselearning.lab.ui.podcasts

import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts.PlayMode
import dev.jeromeswannack.chineselearning.lab.data.podcasts.PodcastPlayer

/**
 * The episode player's buttons (docs/PODCASTS.md "The player") — what ▶ on a segment, the bar's ▶ / ⏸, ⏮ / ⏭,
 * ⏪ / ⏩ and the timeline do to the [player], in the mode in use ([Podcasts.Playback]; the rules are core's,
 * PodcastsTest). Jerome, Dec 2026: ▶ on a segment plays JUST that segment (it pauses itself at the segment's end,
 * so one line repeats tap after tap); ▶ on the bar plays on until he pauses or plays a segment. ⏮ / ⏭ keep the mode:
 * segment by segment during / after a segment-only play, playing on in continuous play, just moving when paused.
 * Kept apart from the view model so EpisodeTransportTest drives it with a fake player.
 */
class EpisodeTransport(private val player: PodcastPlayer, private val host: Host) {
    /** The screen around it (the view model; a fake in the tests). */
    interface Host {
        val spans: List<Podcasts.Span>
        val current: Int
        val speed: Double

        /** Make [i] the current segment (and the position [positionMs] when it moved there). */
        fun setCurrent(i: Int, positionMs: Long? = null)

        /** Allowed to start playing now (no microphone open, the audio is on the phone and loaded). */
        fun mayPlay(): Boolean

        /** The player has the file (loading it when it is on the phone): a seek can land. */
        fun canSeek(): Boolean

        /** A ▶ started it ([from] = segment / bar / step, the analytics' `from`). */
        fun played(from: String, mode: PlayMode)
    }

    var playback = Podcasts.Playback()
        private set

    init {
        player.onSegmentEnd = { playback = playback.reachedSegmentEnd() }
    }

    /** ▶ on segment [i]: play just that segment from its start (⏸ when it is the one playing). Again = again from its start. */
    fun playSegment(i: Int) {
        if (i !in host.spans.indices) return
        if (player.state.value.playing && i == host.current) return pause()
        host.setCurrent(i)
        startSegment(i, "segment")
    }

    /** The bar's ▶ / ⏸: play on from where it stopped (a segment-only stop included — no jump back), or from the current segment when it was moved. */
    fun bar() {
        val st = player.state.value
        if (st.playing) return pause()
        val spans = host.spans
        val c = host.current
        if (c !in spans.indices || !host.mayPlay()) return
        playback = playback.barPlayed()
        if (st.loaded && Podcasts.barResumes(spans, st.positionMs, c)) player.resume(host.speed)
        else player.play(Podcasts.playFrom(spans[c].startMs), host.speed)
        host.played("bar", PlayMode.CONTINUOUS)
    }

    fun pause() {
        player.pause()
        playback = playback.paused()
    }

    /** ⏮ (−1) / ⏭ (+1): the segment before / after, in the mode in use. */
    fun step(d: Int) {
        val spans = host.spans
        if (spans.isEmpty()) return
        val i = (host.current + d).coerceIn(0, spans.size - 1)
        if (i == host.current) return
        when (playback.step(player.state.value.playing)) {
            Podcasts.Step.PLAY_SEGMENT -> {
                host.setCurrent(i, Podcasts.playFrom(spans[i].startMs))
                if (!startSegment(i, "step") && host.canSeek()) player.seek(Podcasts.playFrom(spans[i].startMs))
            }
            Podcasts.Step.PLAY_ON, Podcasts.Step.MOVE -> moveTo(i, Podcasts.playFrom(spans[i].startMs))
        }
    }

    /** ⏪ / ⏩ and the timeline: to [ms] in segment [i]; playing on (or just that segment, in segment mode) when it was playing. */
    fun moveTo(i: Int, ms: Long) {
        if (i < 0) return
        host.setCurrent(i, ms)
        if (player.state.value.playing) player.play(ms, host.speed, playback.stopAt(host.spans, i))
        else if (host.canSeek()) player.seek(ms)
    }

    /** The segment to highlight while it plays at [positionMs]: followed in continuous play, the one being played in segment mode. */
    fun follow(positionMs: Long): Int {
        val spans = host.spans
        if (spans.isEmpty()) return -1
        return playback.follow(host.current, Podcasts.followIndex(spans.map { it.startMs }, positionMs))
    }

    private fun startSegment(i: Int, from: String): Boolean {
        if (!host.mayPlay()) return false
        playback = playback.segmentPlayed()
        val spans = host.spans
        player.play(Podcasts.playFrom(spans[i].startMs), host.speed, playback.stopAt(spans, i))
        host.played(from, PlayMode.SEGMENT)
        return true
    }
}
