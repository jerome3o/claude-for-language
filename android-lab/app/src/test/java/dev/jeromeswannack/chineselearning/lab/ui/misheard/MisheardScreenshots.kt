package dev.jeromeswannack.chineselearning.lab.ui.misheard

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.study.NewAudioControl
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceHideBody
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarActions
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarSamples
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarScreen
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarUi
import org.junit.Test

/** 👂 Things you misheard — `./gradlew :app:recordRoborazziDebug` → app/screenshots/misheard-*.png. */
class MisheardScreenshots : LabScreenshotTest() {
    private val s = MisheardSamples

    @Composable
    private fun Sheet(content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth().background(Lab.colors.card).padding(vertical = 20.dp)) { content() }

    private fun compared(h: FakeMisheardHost = FakeMisheardHost(listOf(s.phone), clipsHere = true)) = MisheardSheetState(h, s.source, "list").apply {
        type(s.phone.heard)
        compare()
    }

    @Test fun menu() = shoot("misheard-01-menu") {
        Sheet { SentenceHideBody(s.source.said, s.source.english, {}, {}, NewAudioControl(making = false, offline = false, error = null, onNewAudio = {}), onMisheard = {}) }
    }

    @Test fun edit() {
        val state = MisheardSheetState(FakeMisheardHost(), s.source, "list").apply { type(s.phone.heard) }
        shoot("misheard-02-edit") { Sheet { MisheardSheetBody(state) {} } }
    }

    @Test fun hear() {
        val state = compared()
        shoot("misheard-03-hear") { Sheet { MisheardSheetBody(state) {} } }
    }

    @Test fun hearOffline() {
        val state = compared(FakeMisheardHost(connected = false))
        shoot("misheard-04-hear-offline") { Sheet { MisheardSheetBody(state) {} } }
    }

    @Test fun whichOne() {
        val state = compared().apply { test() }
        shoot("misheard-05-which-one") { Sheet { MisheardSheetBody(state) {} } }
    }

    @Test fun whichOneMiss() {
        val state = compared().apply { test() }
        val round = state.round!!
        round.pick(Misheard.other(round.current!!.played))
        shoot("misheard-06-which-one-miss", dark = true) { Sheet { MisheardSheetBody(state) {} } }
    }

    @Test fun score() {
        val state = compared().apply { test() }
        val round = state.round!!
        repeat(round.questions.size) { i -> round.pick(round.current!!.played.let { if (i == 0) Misheard.other(it) else it }); round.next() }
        state.testDone()
        shoot("misheard-07-score") { Sheet { MisheardSheetBody(state) {} } }
    }

    @Test fun list() {
        fun a(i: Int, pair: String, right: Boolean) = MisheardAnswer("a$i$pair", pair, i.toLong(), Misheard.SAID, if (right) Misheard.SAID else Misheard.HEARD, 0, Misheard.PRACTICE)
        val answers = (0 until 5).map { a(it, "p1", it % 2 == 0) } + (0 until 6).map { a(it, "p3", true) }
        val state = MisheardPageState(FakeMisheardHost(listOf(s.phone, s.soup, s.train, s.same), answers, clipsHere = true))
        shoot("misheard-08-list") { MisheardPage(state, onBack = {}) }
    }

    @Test fun empty() {
        val state = MisheardPageState(FakeMisheardHost())
        shoot("misheard-09-empty") { MisheardPage(state, onBack = {}) }
    }

    @Test fun toneEarRow() = shoot("misheard-10-tone-ear") {
        ToneEarScreen(ToneEarUi(notes = ToneEarSamples.notes, sentences = ToneEarSamples.sentences), ToneEarActions(), misheard = 4, onMisheard = {})
    }
}
