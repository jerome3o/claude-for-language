package dev.jeromeswannack.chineselearning.lab.core

import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** `GhostDecks.parseServerTime` reads the server's usual shape digit by digit: the same answers as the full rules. */
class ServerTimeTest {
    @Test fun theUsualShapeReadsLikeTheFullRules() {
        for (year in listOf(1, 1900, 1969, 1970, 1999, 2000, 2024, 2026, 2100, 2400)) for (month in 1..12) for (day in 1..31) {
            val d = "%04d-%02d-%02d".format(year, month, day)
            // The offset spelt out takes the full rules ("+00:00" is not the usual shape).
            assertEquals(GhostDecks.parseServerTime("${d}T23:59:58.123+00:00"), GhostDecks.parseServerTime("${d}T23:59:58.123Z"), d)
            assertEquals(GhostDecks.parseServerTime("$d 00:00:07"), GhostDecks.parseServerTime("${d}T00:00:07Z"), d)
        }
        assertEquals(Instant.parse("2026-12-26T07:20:31.042Z").toEpochMilli(), GhostDecks.parseServerTime("2026-12-26T07:20:31.042Z"))
        assertEquals(LocalDate.of(2026, 3, 1).toEpochDay() * 86_400_000L, GhostDecks.parseServerTime("2026-02-29T00:00:00.000Z"), "a day too many is the next month, as in JS")
    }

    @Test fun whatIsNotADateStaysNone() {
        for (bad in listOf("2026-13-01T00:00:00.000Z", "2026-00-01T00:00:00Z", "2026-01-32T00:00:00Z", "2026-01-01T25:00:00Z", "2026-01-01T00:60:00.000Z", "2026-01-0xT00:00:00Z", "nonsense")) {
            assertNull(GhostDecks.parseServerTime(bad), bad)
        }
        assertEquals(GhostDecks.parseServerTime("2026-01-02T00:00:00Z"), GhostDecks.parseServerTime("2026-01-01T24:00:00Z"))
    }
}
