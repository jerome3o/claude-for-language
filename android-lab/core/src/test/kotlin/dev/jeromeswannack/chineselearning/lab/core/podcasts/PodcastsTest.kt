package dev.jeromeswannack.chineselearning.lab.core.podcasts

import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts.Reveal
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The podcast player's rules (Podcasts.kt; docs/PODCASTS.md). Lab-only, so pinned here rather than parity-tested. */
class PodcastsTest {
    @Test
    fun revealGoesChinesePinyinEnglishThenCoversAgain() {
        assertEquals(Reveal.HANZI, Podcasts.nextReveal(Reveal.LISTEN, hasPinyin = true, hasEnglish = true))
        assertEquals(Reveal.PINYIN, Podcasts.nextReveal(Reveal.HANZI, hasPinyin = true, hasEnglish = true))
        assertEquals(Reveal.ENGLISH, Podcasts.nextReveal(Reveal.PINYIN, hasPinyin = true, hasEnglish = true))
        assertEquals(Reveal.LISTEN, Podcasts.nextReveal(Reveal.ENGLISH, hasPinyin = true, hasEnglish = true))
    }

    @Test
    fun revealSkipsStepsTheSegmentHasNot() {
        // English-only line: no pinyin step.
        assertEquals(Reveal.ENGLISH, Podcasts.nextReveal(Reveal.HANZI, hasPinyin = false, hasEnglish = true))
        // Still being translated: Chinese → pinyin → covered.
        assertEquals(Reveal.LISTEN, Podcasts.nextReveal(Reveal.PINYIN, hasPinyin = true, hasEnglish = false))
        assertEquals(Reveal.HANZI, Podcasts.nextReveal(Reveal.LISTEN, hasPinyin = false, hasEnglish = false))
        assertEquals(Reveal.LISTEN, Podcasts.nextReveal(Reveal.HANZI, hasPinyin = false, hasEnglish = false))
    }

    @Test
    fun segmentAtFindsTheOnePlaying() {
        val starts = listOf(0L, 4000L, 9000L, 15000L)
        assertEquals(-1, Podcasts.segmentAt(listOf(500L), 100))
        assertEquals(0, Podcasts.segmentAt(starts, 0))
        assertEquals(0, Podcasts.segmentAt(starts, 3999))
        assertEquals(1, Podcasts.segmentAt(starts, 4000))
        assertEquals(2, Podcasts.segmentAt(starts, 14_999))
        assertEquals(3, Podcasts.segmentAt(starts, 99_999))
        assertEquals(-1, Podcasts.segmentAt(emptyList(), 10))
    }

    @Test
    fun gapsKeepThePreviousSegmentAndOverlapsNeverFlicker() {
        // 0: 0–3.8 s · gap · 1: 4.2–9.5 s overlapping 2: 9.1–15 s · 3: 15–20 s
        val starts = listOf(0L, 4200L, 9100L, 15000L)
        assertEquals(0, Podcasts.segmentAt(starts, 4000)) // in the gap: the previous one stays current
        assertEquals(1, Podcasts.segmentAt(starts, 9000))
        assertEquals(2, Podcasts.segmentAt(starts, 9300)) // in the overlap: the later one has taken over
        // Sweeping the position forward the index only moves forward, each change once.
        val seen = (0L..20_000L step 20).map { Podcasts.followIndex(starts, it) }
        assertEquals(seen.sorted(), seen)
        assertEquals(listOf(0, 1, 2, 3), seen.distinct())
    }

    // ---- ▶ on a segment plays just that segment; ▶ on the bar plays on (Dec 2026)

    private val spans = listOf(
        Podcasts.Span(0, 3800), // a gap of 400 ms before the next
        Podcasts.Span(4200, 9500), // overlaps the next (9100)
        Podcasts.Span(9100, 15000), // the next starts right at its end
        Podcasts.Span(15000, 15050), // its end + tail runs into the next only 30 ms later
        Podcasts.Span(15080, 20000), // the last
    )

    @Test
    fun aSegmentOnlyPlayStopsAtItsEndPlusATailNeverIntoTheNextSegment() {
        assertEquals(3800 + Podcasts.TAIL_MS, Podcasts.segmentStop(spans, 0)) // the gap leaves room for the tail
        assertEquals(9500, Podcasts.segmentStop(spans, 1)) // overlap: its own end, never cut short
        assertEquals(15000, Podcasts.segmentStop(spans, 2)) // the next starts at its end: stop exactly there
        assertEquals(15080, Podcasts.segmentStop(spans, 3)) // the tail is clamped to the next segment's start
        assertEquals(20000 + Podcasts.TAIL_MS, Podcasts.segmentStop(spans, 4)) // the last: end + tail (the file's end stops it anyway)
        for (i in spans.indices) {
            val stop = Podcasts.segmentStop(spans, i)
            assertTrue(stop >= spans[i].endMs, "segment $i: the last syllable is never cut")
            spans.getOrNull(i + 1)?.let { next -> if (next.startMs >= spans[i].endMs) assertTrue(stop <= next.startMs, "segment $i never bleeds into ${i + 1}") }
        }
    }

    @Test
    fun aSegmentWithoutAUsableEndStopsWhereTheNextStarts() {
        val odd = listOf(Podcasts.Span(1000, 1000), Podcasts.Span(6000, 9000), Podcasts.Span(12000, 0))
        assertEquals(6000, Podcasts.segmentStop(odd, 0))
        assertEquals(12000 + Podcasts.FALLBACK_SEGMENT_MS, Podcasts.segmentStop(odd, 2))
    }

    @Test
    fun theStopIsThePlayersOwnPositionReachingIt() {
        val stop = Podcasts.segmentStop(spans, 0)
        assertFalse(Podcasts.reachedStop(stop - 1, stop))
        assertTrue(Podcasts.reachedStop(stop, stop))
        assertTrue(Podcasts.reachedStop(stop + 40, stop))
    }

    @Test
    fun theModeDecidesWhetherAPlayStops() {
        val segment = Podcasts.Playback().segmentPlayed()
        assertEquals(Podcasts.PlayMode.SEGMENT, segment.mode)
        assertEquals(Podcasts.segmentStop(spans, 1), segment.stopAt(spans, 1))
        assertNull(segment.barPlayed().stopAt(spans, 1))
        assertNull(Podcasts.Playback().stopAt(spans, 1)) // continuous by default
        assertNull(segment.stopAt(spans, 9))
        assertEquals("segment", Podcasts.PlayMode.SEGMENT.analytics)
        assertEquals("continuous", Podcasts.PlayMode.CONTINUOUS.analytics)
    }

    @Test
    fun stepKeepsTheModeInUse() {
        val continuous = Podcasts.Playback().barPlayed()
        assertEquals(Podcasts.Step.PLAY_ON, continuous.step(playing = true))
        assertEquals(Podcasts.Step.MOVE, continuous.step(playing = false))
        val segment = Podcasts.Playback().segmentPlayed()
        assertEquals(Podcasts.Step.PLAY_SEGMENT, segment.step(playing = true)) // during a segment-only play
        assertEquals(Podcasts.Step.PLAY_SEGMENT, segment.reachedSegmentEnd().step(playing = false)) // right after it stopped itself
        assertEquals(Podcasts.Step.MOVE, segment.paused().step(playing = false)) // he paused it: just move
        assertEquals(Podcasts.Step.MOVE, segment.reachedSegmentEnd().paused().step(playing = false))
        // Only a segment-only play ends at a segment's end.
        assertFalse(continuous.reachedSegmentEnd().endedAtSegmentEnd)
        // A new ▶ starts afresh.
        assertFalse(segment.reachedSegmentEnd().segmentPlayed().endedAtSegmentEnd)
        assertEquals(Podcasts.PlayMode.CONTINUOUS, segment.reachedSegmentEnd().barPlayed().mode)
    }

    @Test
    fun aSegmentOnlyPlayKeepsItsSegmentHighlightedContinuousFollowsThePosition() {
        assertEquals(2, Podcasts.Playback().segmentPlayed().follow(current = 2, following = 3))
        assertEquals(3, Podcasts.Playback().barPlayed().follow(current = 2, following = 3))
    }

    @Test
    fun theBarPlaysOnFromASegmentOnlyStopWithNoJumpBack() {
        // Stopped at segment 2's end — exactly where segment 3 starts, so the position follows into 3 —
        // with segment 2 still current: the bar's ▶ carries on from there.
        val stop = Podcasts.segmentStop(spans, 2)
        assertTrue(Podcasts.followIndex(spans.map { it.startMs }, stop) > 2)
        assertTrue(Podcasts.barResumes(spans, stop, current = 2))
        assertTrue(Podcasts.barResumes(spans, stop + 200, current = 2)) // reported a little late
        // Segment 0's stop is in the gap: still segment 0.
        assertTrue(Podcasts.barResumes(spans, Podcasts.segmentStop(spans, 0), current = 0))
        // Paused mid-segment (either mode): carry on.
        assertTrue(Podcasts.barResumes(spans, 6000, current = 1))
        // Moved elsewhere (⏮ / ⏭ while paused seek the player too, so this is only a stale position): start the segment.
        assertFalse(Podcasts.barResumes(spans, 6000, current = 4))
        assertFalse(Podcasts.barResumes(spans, 0, current = 0)) // nothing played yet
        assertFalse(Podcasts.barResumes(spans, 6000, current = 9))
    }

    @Test
    fun playFromSeeksJustBeforeTheSegmentAndItIsCurrentAtOnce() {
        assertEquals(0, Podcasts.playFrom(50))
        assertEquals(850, Podcasts.playFrom(1000))
        val starts = listOf(0L, 1000L, 6000L)
        assertEquals(1, Podcasts.followIndex(starts, Podcasts.playFrom(1000)))
        assertEquals(2, Podcasts.followIndex(starts, Podcasts.playFrom(6000)))
        // Before the first segment starts, the first is the one to follow.
        assertEquals(0, Podcasts.followIndex(listOf(3000L, 8000L), 0))
        assertEquals(-1, Podcasts.followIndex(emptyList(), 500))
    }

    @Test
    fun skipStaysInsideTheEpisode() {
        assertEquals(0, Podcasts.skip(4000, -Podcasts.SKIP_MS, 60_000))
        assertEquals(14_000, Podcasts.skip(4000, Podcasts.SKIP_MS, 60_000))
        assertEquals(60_000, Podcasts.skip(55_000, Podcasts.SKIP_MS, 60_000))
        assertEquals(65_000, Podcasts.skip(55_000, Podcasts.SKIP_MS, 0))
    }

    @Test
    fun followPausesOnAHandScrollAndComesBack() {
        var f = Podcasts.Follow()
        assertTrue(f.scrolls)
        assertFalse(f.showChip(playing = true, currentVisible = true))
        f = f.scrolledByHand()
        assertFalse(f.scrolls)
        assertTrue(f.showChip(playing = true, currentVisible = false))
        assertFalse(f.showChip(playing = false, currentVisible = false)) // paused: no chip
        assertFalse(f.showChip(playing = true, currentVisible = true)) // the one playing is on screen anyway
        // Playback moves on to a segment he can't see: still paused.
        f = f.currentChanged(visible = false)
        assertFalse(f.scrolls)
        // …to one on screen again: following again.
        f = f.currentChanged(visible = true)
        assertTrue(f.scrolls)
        // "↓ Follow" / play from a segment.
        assertTrue(f.scrolledByHand().resumed().scrolls)
        assertTrue(Podcasts.Follow().currentChanged(visible = false).scrolls)
    }

    @Test
    fun practiseScoreOnlyForLongSegmentsNotAllRight() {
        val long = "这个周末你一般做什么？我比较喜欢去公园散步。"
        // Short line: the row's marks say it all.
        assertNull(Podcasts.practiseScore("大家好", "大家", accepted = false))
        assertNull(Podcasts.practiseScore(long, long, accepted = true))
        val pct = Podcasts.practiseScore(long, "这个周末你一般做什么我比较喜欢去公园", accepted = false)!!
        // Stopped two characters short of 20: the missing ones count.
        assertEquals(90, pct)
        assertEquals("≈ 82% of the characters right", Podcasts.practiseScoreLine(82))
        assertEquals("≈ 95% of the characters right", Podcasts.practiseScoreLine(95))
        assertEquals("✕ 40% of the characters right", Podcasts.practiseScoreLine(40))
    }

    @Test
    fun labels() {
        assertEquals("0:00", Podcasts.clock(-5))
        assertEquals("4:05", Podcasts.clock(245_400))
        assertEquals("1:02:03", Podcasts.clock(3_723_000))
        assertEquals("31 min", Podcasts.minutes(1856))
        assertEquals("1 h 05 min", Podcasts.minutes(3900))
        assertEquals("45 s", Podcasts.minutes(45))
        assertNull(Podcasts.minutes(null))
        assertEquals("71 MB", Podcasts.size(74_719_232))
        assertEquals("800 KB", Podcasts.size(819_200))
        assertNull(Podcasts.size(0))
        assertEquals("6 Oct 2026", Podcasts.date("2026-10-06T08:00:00.000Z"))
        assertNull(Podcasts.date("yesterday"))
        assertEquals("Speaker 2", Podcasts.speakerLabel("2", 2))
        assertNull(Podcasts.speakerLabel("1", 1))
        assertEquals("from the start", Podcasts.lessonFromLabel(0))
        assertEquals("from 4:05", Podcasts.lessonFromLabel(245_000))
        assertEquals(3, Podcasts.lessonFrom(3, 10))
        assertEquals(0, Podcasts.lessonFrom(-1, 10))
    }

    @Test
    fun statusLines() {
        assertEquals("Not transcribed yet", Podcasts.statusLine(null, null, null, null, null))
        assertEquals("Translating 12 / 40 — you can start listening", Podcasts.statusLine("translating", null, 12, 40, null))
        assertEquals("Transcribed · 40 segments", Podcasts.statusLine("ready", null, 40, 40, null))
        assertEquals("Couldn't transcribe: too big", Podcasts.statusLine("failed", null, null, null, "too big"))
        assertTrue(Podcasts.isWorking("transcribing"))
        assertFalse(Podcasts.isWorking("ready"))
        assertTrue(Podcasts.isListenable("translating"))
        assertFalse(Podcasts.isListenable("transcribing"))
        assertEquals(0.25f, Podcasts.fraction("translating", 10, 40))
        assertNull(Podcasts.fraction("transcribing", null, null))
    }
}
