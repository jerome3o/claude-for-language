package dev.jeromeswannack.chineselearning.lab.data.audio

import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The playback bus (docs/AUDIO.md "Playback rules"): moving on stops every registered player, a microphone
 * hold stops them AND keeps anything from starting until it is closed.
 */
class PlaybackBusTest {
    private class Fake : PlaybackBus.Member {
        val stops = mutableListOf<PlaybackBus.Reason>()
        override fun stopForBus(reason: PlaybackBus.Reason) { stops += reason }
    }

    @Before @After fun reset() = PlaybackBus.resetForTests()

    @Test fun stopAllStopsEveryMemberOnceAndBumpsTheGeneration() {
        val a = Fake()
        val b = Fake()
        PlaybackBus.register(a)
        PlaybackBus.register(a) // idempotent
        PlaybackBus.register(b)
        val before = PlaybackBus.generation.value
        PlaybackBus.stopAll(PlaybackBus.Reason.MOVED_ON)
        assertEquals(listOf(PlaybackBus.Reason.MOVED_ON), a.stops)
        assertEquals(listOf(PlaybackBus.Reason.MOVED_ON), b.stops)
        assertEquals(before + 1, PlaybackBus.generation.value)
    }

    @Test fun anUnregisteredMemberIsLeftAlone() {
        val a = Fake()
        PlaybackBus.register(a)
        PlaybackBus.unregister(a)
        PlaybackBus.stopAll()
        assertTrue(a.stops.isEmpty())
    }

    @Test fun aFailingMemberNeverStopsTheOthers() {
        val after = Fake()
        val broken = PlaybackBus.Member { throw IllegalStateException("released") } // held: members are weak
        PlaybackBus.register(broken)
        PlaybackBus.register(after)
        PlaybackBus.stopAll(PlaybackBus.Reason.LEFT)
        assertEquals(listOf(PlaybackBus.Reason.LEFT), after.stops)
    }

    @Test fun holdingTheMicStopsEverythingAndBlocksPlayUntilEveryHoldIsClosed() {
        val a = Fake()
        PlaybackBus.register(a)
        assertTrue(PlaybackBus.mayPlay())
        val first = PlaybackBus.holdMic()
        assertEquals(listOf(PlaybackBus.Reason.MIC), a.stops)
        assertFalse(PlaybackBus.mayPlay())
        assertTrue(PlaybackBus.micOpen.value)

        val second = PlaybackBus.holdMic() // Record again before the last recorder let go
        first.close()
        first.close() // idempotent: one close never releases another hold
        assertFalse(PlaybackBus.mayPlay())
        second.close()
        assertTrue(PlaybackBus.mayPlay())
        assertFalse(PlaybackBus.micOpen.value)
    }
}
