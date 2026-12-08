package dev.jeromeswannack.chineselearning.lab.ui.podcasts

import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts.PlayMode
import dev.jeromeswannack.chineselearning.lab.data.podcasts.PodcastPlayer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A player that plays in 40 ms ticks of wall time (the media position moves speed × as fast) and, like [EpisodePlayer]'s
 * player message, pauses at a stop exactly when its own position reaches it.
 */
class FakePodcastPlayer(durationMs: Long = 60_000) : PodcastPlayer {
    private val _state = MutableStateFlow(PodcastPlayer.State(loaded = true, durationMs = durationMs))
    override val state = _state
    override var onSegmentEnd: (() -> Unit)? = null

    /** Every play: from, speed, stop. */
    val plays = mutableListOf<Triple<Long, Double, Long?>>()
    var resumes = 0
    var stopAt: Long? = null
        private set
    private var speed = 1.0

    override fun play(fromMs: Long, speed: Double, stopAtMs: Long?) {
        plays += Triple(fromMs, speed, stopAtMs)
        this.speed = speed
        stopAt = stopAtMs
        _state.update { it.copy(playing = true, positionMs = fromMs) }
    }

    override fun resume(speed: Double) {
        resumes++
        this.speed = speed
        stopAt = null
        _state.update { it.copy(playing = true) }
    }

    override fun pause() {
        stopAt = null
        _state.update { it.copy(playing = false) }
    }

    override fun seek(ms: Long) {
        stopAt = null
        _state.update { it.copy(positionMs = ms) }
    }

    /** Play [wallMs]; [onTick] = the view model's collector (the transcript following). */
    fun advance(wallMs: Long, onTick: (Long) -> Unit = {}) {
        var left = wallMs
        while (left > 0 && _state.value.playing) {
            left -= 40
            val pos = _state.value.positionMs + (40 * speed).toLong()
            val stop = stopAt
            if (stop != null && Podcasts.reachedStop(pos, stop)) {
                stopAt = null
                _state.update { it.copy(playing = false, positionMs = stop) }
                onSegmentEnd?.invoke()
                return
            }
            _state.update { it.copy(positionMs = pos) }
            onTick(pos)
        }
    }
}

/** The episode screen's playback, the way the view model wires it, with a fake player. */
class TransportRig(val spans: List<Podcasts.Span> = PodcastSamples.episode.segments.map { Podcasts.Span(it.start_ms, it.end_ms) }) {
    val player = FakePodcastPlayer()
    var current = 0
    var speed = 1.0
    var micOpen = false
    val played = mutableListOf<Pair<String, PlayMode>>()

    val transport = EpisodeTransport(
        player,
        object : EpisodeTransport.Host {
            override val spans get() = this@TransportRig.spans
            override val current get() = this@TransportRig.current
            override val speed get() = this@TransportRig.speed
            override fun setCurrent(i: Int, positionMs: Long?) { this@TransportRig.current = i }
            override fun mayPlay() = !micOpen
            override fun canSeek() = true
            override fun played(from: String, mode: PlayMode) { this@TransportRig.played += from to mode }
        },
    )

    val playing get() = player.state.value.playing
    val position get() = player.state.value.positionMs

    /** Play on for [wallMs], the transcript following as the view model's collector does. */
    fun advance(wallMs: Long) = player.advance(wallMs) { pos -> current = transport.follow(pos).takeIf { it >= 0 } ?: current }

    fun stopOf(i: Int) = Podcasts.segmentStop(spans, i)
}

/** ▶ on a segment plays just that segment; ▶ on the bar plays on; ⏮ / ⏭ keep the mode (docs/PODCASTS.md "The player"). */
class EpisodeTransportTest {
    @Test fun aSegmentsPlayStopsAtItsEnd() {
        val r = TransportRig()
        r.transport.playSegment(1)
        assertEquals(Triple(Podcasts.playFrom(r.spans[1].startMs), 1.0, r.stopOf(1)), r.player.plays.single())
        assertEquals(listOf("segment" to PlayMode.SEGMENT), r.played)
        r.advance(3_000)
        assertTrue(r.playing)
        assertEquals(1, r.current)
        r.advance(30_000)
        assertFalse(r.playing, "paused itself at the segment's end")
        assertEquals(r.stopOf(1), r.position)
        assertTrue(r.position >= r.spans[1].endMs && r.position <= r.spans[2].startMs, "not cut, not into segment 3")
        assertEquals(1, r.current, "the segment stays current")
        assertTrue(r.transport.playback.endedAtSegmentEnd)
    }

    @Test fun itStopsAtTheSamePlaceAtEverySpeed() {
        for (speed in listOf(0.75, 1.0)) {
            val r = TransportRig()
            r.speed = speed
            r.transport.playSegment(2)
            r.advance(30_000)
            assertEquals(r.stopOf(2), r.position, "at $speed×")
        }
    }

    @Test fun theBarPlaysOnPastASegmentsEnd() {
        val r = TransportRig()
        r.transport.bar()
        assertNull(r.player.plays.single().third, "no stop")
        assertEquals(listOf("bar" to PlayMode.CONTINUOUS), r.played)
        r.advance(15_000)
        assertTrue(r.playing)
        assertTrue(r.current >= 2, "the transcript follows past segment 0's and 1's ends")
    }

    @Test fun afterASegmentOnlyPlayTheBarPlaysOnFromThereWithNoJumpBack() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(30_000)
        val stoppedAt = r.position
        r.transport.bar()
        assertEquals(1, r.player.resumes, "resumed where it stopped")
        assertEquals(1, r.player.plays.size, "no new play from a segment's start")
        assertEquals(stoppedAt, r.position)
        assertNull(r.player.stopAt)
        r.advance(10_000)
        assertTrue(r.playing)
        assertTrue(r.current >= 2, "plays on into the following segments")
    }

    @Test fun tappingTheSegmentAgainReplaysItFromItsStart() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(30_000)
        r.transport.playSegment(1)
        assertEquals(2, r.player.plays.size)
        assertEquals(Triple(Podcasts.playFrom(r.spans[1].startMs), 1.0, r.stopOf(1)), r.player.plays[1])
        r.advance(30_000)
        assertEquals(r.stopOf(1), r.position)
        assertEquals(1, r.current)
    }

    @Test fun whilePlayingTheSegmentsButtonPauses() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(1_000)
        r.transport.playSegment(1)
        assertFalse(r.playing)
        assertEquals(1, r.player.plays.size)
        assertFalse(r.transport.playback.endedAtSegmentEnd)
    }

    @Test fun nextAfterASegmentOnlyPlayPlaysOnlyTheNextSegment() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(30_000)
        r.transport.step(+1)
        assertEquals(2, r.current)
        assertEquals(Triple(Podcasts.playFrom(r.spans[2].startMs), 1.0, r.stopOf(2)), r.player.plays.last())
        assertEquals("step" to PlayMode.SEGMENT, r.played.last())
        r.advance(30_000)
        assertFalse(r.playing)
        assertEquals(r.stopOf(2), r.position)
        assertEquals(2, r.current)
        // ⏮ steps back the same way.
        r.transport.step(-1)
        assertEquals(1, r.current)
        assertEquals(r.stopOf(1), r.player.plays.last().third)
    }

    @Test fun nextDuringASegmentOnlyPlayPlaysJustTheNextOne() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(1_000)
        r.transport.step(+1)
        assertEquals(r.stopOf(2), r.player.plays.last().third)
        assertTrue(r.playing)
    }

    @Test fun nextDuringContinuousPlayPlaysOn() {
        val r = TransportRig()
        r.transport.bar()
        r.transport.step(+1)
        assertEquals(1, r.current)
        assertEquals(Triple(Podcasts.playFrom(r.spans[1].startMs), 1.0, null), r.player.plays.last())
        r.advance(15_000)
        assertTrue(r.playing)
    }

    @Test fun nextWhenPausedJustMoves() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(1_000)
        r.transport.pause()
        r.transport.step(+1)
        assertEquals(2, r.current)
        assertFalse(r.playing)
        assertEquals(1, r.player.plays.size, "nothing played")
        assertEquals(Podcasts.playFrom(r.spans[2].startMs), r.position, "moved there")
    }

    @Test fun aSegmentTappedDuringContinuousPlaySwitchesToJustThatSegment() {
        val r = TransportRig()
        r.transport.bar()
        r.advance(2_000)
        r.transport.playSegment(3)
        assertEquals(PlayMode.SEGMENT, r.transport.playback.mode)
        r.advance(30_000)
        assertFalse(r.playing)
        assertEquals(r.stopOf(3), r.position)
        assertEquals(3, r.current)
    }

    @Test fun aMicrophoneOpenPlaysNothing() {
        val r = TransportRig()
        r.micOpen = true
        r.transport.playSegment(1)
        r.transport.bar()
        assertTrue(r.player.plays.isEmpty())
        assertEquals(0, r.player.resumes)
        assertTrue(r.played.isEmpty())
    }

    @Test fun skippingDuringASegmentOnlyPlayStopsAtThatSegmentsEnd() {
        val r = TransportRig()
        r.transport.playSegment(1)
        r.advance(500)
        val to = r.spans[2].startMs + 1000
        r.transport.moveTo(2, to)
        assertEquals(Triple(to, 1.0, r.stopOf(2)), r.player.plays.last())
        r.advance(30_000)
        assertEquals(r.stopOf(2), r.position)
    }
}
