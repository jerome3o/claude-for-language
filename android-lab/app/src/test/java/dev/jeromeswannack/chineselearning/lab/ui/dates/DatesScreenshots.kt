package dev.jeromeswannack.chineselearning.lab.ui.dates

import dev.jeromeswannack.chineselearning.lab.core.dates.DateGuess
import dev.jeromeswannack.chineselearning.lab.core.dates.DateItem
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesGenerator
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRound
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesScore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test
import org.robolectric.annotation.Config

/** 📅 Dates by ear — `./gradlew :app:recordRoborazziDebug` → app/screenshots/dates-*.png (the PR's Lab shots). */
class DatesScreenshots : LabScreenshotTest() {
    private fun find(level: Int, pred: (DateItem) -> Boolean): DateItem = (0 until 500).map { DatesGenerator.dateItem(level, it) }.first(pred)

    private val l1 = find(1) { it.hanzi == "十二月三十一号" || (it.answer.month >= 10 && it.answer.day >= 20 && it.format == "md_hao") }
    private val l2 = find(2) { it.answer.year != null && it.answer.weekday != null }
    private val l3 = find(3) { it.format == "next_week_q" }

    private fun guessOf(item: DateItem) = DateGuess(item.answer.month, item.answer.day, item.answer.year, item.answer.weekday)

    @Test fun setup() = shoot("dates-01-setup") {
        DatesScreen(DatesUi(level = 2, duration = 120, best = DatesScore(14, 16)), DatesActions())
    }

    @Test fun picking() = shoot("dates-02-item") {
        DatesScreen(
            DatesUi(phase = DatesPhase.PLAY, duration = 60, level = 1, current = l1, guess = DateGuess(month = l1.answer.month), score = DatesScore(4, 5), secondsLeft = 38.4),
            DatesActions(),
        )
    }

    @Test fun right() = shoot("dates-03-right", settleMs = 3_000) {
        DatesScreen(
            DatesUi(
                phase = DatesPhase.PLAY, duration = 60, level = 1, current = l1, guess = guessOf(l1),
                verdict = DatesRound.checkDateGuess(l1, guessOf(l1)), score = DatesScore(5, 6), secondsLeft = 31.0,
            ),
            DatesActions(),
        )
    }

    @Test fun wrongWithYearAndWeekday() = shoot("dates-04-wrong") {
        val g = guessOf(l2).copy(weekday = (l2.answer.weekday!! % 7) + 1)
        DatesScreen(
            DatesUi(phase = DatesPhase.PLAY, duration = 120, level = 2, current = l2, guess = g, verdict = DatesRound.checkDateGuess(l2, g), score = DatesScore(7, 9), secondsLeft = 74.0),
            DatesActions(),
        )
    }

    @Test fun relativeWithToday() = shoot("dates-05-today") {
        DatesScreen(
            DatesUi(phase = DatesPhase.PLAY, duration = 300, level = 3, current = l3, guess = DateGuess(day = 9), score = DatesScore(11, 13), secondsLeft = 8.6),
            DatesActions(),
        )
    }

    @Test fun countdown() = shoot("dates-06-countdown") {
        DatesScreen(DatesUi(phase = DatesPhase.COUNTDOWN, count = 2, level = 1, duration = 60), DatesActions())
    }

    @Test fun done() = shoot("dates-07-end", settleMs = 600) {
        val miss = find(1) { it.answer.month == 7 }
        val missGuess = DateGuess(miss.answer.month, miss.answer.day % 28 + 1)
        val answered = (0 until 9).map { i -> val x = DatesGenerator.dateItem(1, 300 + i); DatesAnswered(x, guessOf(x), DatesRound.checkDateGuess(x, guessOf(x))) } +
            DatesAnswered(miss, missGuess, DatesRound.checkDateGuess(miss, missGuess))
        DatesScreen(DatesUi(phase = DatesPhase.DONE, duration = 60, level = 1, score = DatesScore(9, 10), newBest = true, answered = answered), DatesActions())
    }

    @Config(qualifiers = UNFOLDED)
    @Test fun unfolded() = shoot("dates-08-unfolded") {
        DatesScreen(
            DatesUi(phase = DatesPhase.PLAY, duration = 120, level = 2, current = l2, guess = DateGuess(year = l2.answer.year, month = l2.answer.month), score = DatesScore(3, 3), secondsLeft = 95.0),
            DatesActions(),
        )
    }
}
