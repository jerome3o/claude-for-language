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
