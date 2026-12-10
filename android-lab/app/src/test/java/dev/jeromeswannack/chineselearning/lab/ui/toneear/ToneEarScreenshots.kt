package dev.jeromeswannack.chineselearning.lab.ui.toneear

import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEar
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneQuestion
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test
import org.robolectric.annotation.Config

/** 🎧 Tone ear — `./gradlew :app:recordRoborazziDebug` → app/screenshots/tone-ear-*.png (the PR's Lab shots). */
class ToneEarScreenshots : LabScreenshotTest() {
    private val notes = ToneEarSamples.notes

    private fun first(mode: String, pred: (ToneQuestion) -> Boolean = { true }): Pair<List<ToneQuestion>, Int> {
        for (seed in 0 until 200) {
            val qs = ToneEarSamples.round(mode, seed)
            val i = qs.indexOfFirst(pred)
            if (i >= 0) return qs to i
        }
        error("no question")
    }

    private fun result(q: ToneQuestion, pick: Int, at: Long) = ToneEar.resultOf(q, pick, at, "r$at")

    /** Earlier answers: 2nd tones often heard as 3rd (the end screen's plain words). */
    private val history: List<ToneResult> = (0 until 24).map { i ->
        val right = i % 5 != 0 && i % 7 != 3
        ToneResult("h$i", i.toLong(), "word", "k$i", "n4", "汤|糖", right, "táng", if (right) "táng" else "tǎng")
    }

    private fun playing(qs: List<ToneQuestion>, i: Int, pick: Int? = null, results: List<ToneResult> = emptyList(), showPinyin: Boolean = false) = ToneEarUi(
        phase = ToneEarPhase.PLAY,
        settings = ToneEarSettings(showPinyin = showPinyin),
        notes = notes,
        questions = qs,
        index = i,
        picks = qs.indices.map { if (it == i) pick else null },
        results = results,
    )

    @Test fun start() = shoot("tone-ear-01-start") {
        ToneEarScreen(ToneEarUi(notes = notes, sentences = ToneEarSamples.sentences, history = history, status = ToneSentenceStatus(1, 2)), ToneEarActions())
    }

    @Test fun whichWord() = shoot("tone-ear-02-which-word") {
        val (qs, i) = first("word") { it.answer.hanzi == "卖" && it.choices.size == 2 }
        val done = (0 until 4).map { k -> result(qs[k], qs[k].correct, k.toLong()) }
        ToneEarScreen(playing(qs, i, results = done), ToneEarActions())
    }

    @Test fun whichTones() = shoot("tone-ear-03-which-tones") {
        val (qs, i) = first("tones") { it.answer.hanzi == "时间" }
        ToneEarScreen(playing(qs, i), ToneEarActions())
    }

    @Test fun inASentence() = shoot("tone-ear-04-sentence") {
        val (qs, i) = first("sentence") { it.answer.hanzi == "糖" }
        ToneEarScreen(playing(qs, i, showPinyin = true), ToneEarActions())
    }

    @Test fun missSideBySide() = shoot("tone-ear-05-miss-side-by-side") {
        val (qs, i) = first("word") { it.answer.hanzi == "汤" && it.choices.size == 2 }
        val wrong = (qs[i].correct + 1) % qs[i].choices.size
        ToneEarScreen(playing(qs, i, pick = wrong, results = listOf(result(qs[i], wrong, 9))), ToneEarActions())
    }

    @Test fun right() = shoot("tone-ear-06-right", settleMs = 3_000) {
        val (qs, i) = first("word") { it.answer.hanzi == "有" }
        val done = (0 until 6).map { k -> result(qs[k], qs[k].correct, k.toLong()) }
        ToneEarScreen(playing(qs, i, pick = qs[i].correct, results = done), ToneEarActions())
    }

    @Test fun end() = shoot("tone-ear-07-end", settleMs = 600) {
        val qs = ToneEarSamples.round("mix", 4)
        val picks = qs.mapIndexed { k, q -> if (k == 3 || k == 11 || k == 16) (q.correct + 1) % q.choices.size else q.correct }
        val results = qs.mapIndexed { k, q -> result(q, picks[k], 100L + k) }
        ToneEarScreen(
            ToneEarUi(
                phase = ToneEarPhase.DONE, notes = notes, questions = qs, picks = picks, results = results, roundMode = "mix",
                history = history + results, newBest = true,
            ),
            ToneEarActions(),
        )
    }

    @Config(qualifiers = UNFOLDED)
    @Test fun unfolded() = shoot("tone-ear-08-unfolded") {
        val (qs, i) = first("word") { it.answer.hanzi == "时间" }
        ToneEarScreen(playing(qs, i, showPinyin = true), ToneEarActions())
    }
}
