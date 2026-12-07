package dev.jeromeswannack.chineselearning.lab.ui.shadow

import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.watch.VideoStandIn
import dev.jeromeswannack.chineselearning.lab.ui.watch.WatchPlayerActions
import dev.jeromeswannack.chineselearning.lab.ui.watch.WatchPlayerScreen
import dev.jeromeswannack.chineselearning.lab.ui.watch.WatchSamples
import org.junit.After
import org.junit.Before
import org.junit.Test

/**
 * 🗣 Shadow (docs/WATCH.md "Shadow"): `shadow-*.png` → docs/pr-screenshots/shadow-each-line/lab/. The YouTube player is
 * the drawn stand-in box — no frame of a real video.
 */
class ShadowScreenshots : LabScreenshotTest() {
    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun reset() = DeviceWords.setForTests(null)

    private fun watchUi(focus: Int) = WatchSamples.player(positionMs = 9_600).copy(playing = false, focus = focus)

    @Test fun watchReady() = shoot("shadow-01-watch-your-turn") {
        val ui = watchUi(2)
        WatchPlayerScreen(ui, WatchPlayerActions(), shadow = ShadowSamples.ready.copy(index = 2, count = ui.lines.size)) { m -> VideoStandIn(m, "0:11  ❚❚") }
    }

    @Test fun watchListening() = shoot("shadow-02-watch-listening") {
        val ui = watchUi(2)
        WatchPlayerScreen(ui, WatchPlayerActions(), shadow = ShadowSamples.listening.copy(index = 2, count = ui.lines.size)) { m -> VideoStandIn(m, "0:11  ❚❚") }
    }

    @Test fun watchResult() = shoot("shadow-03-watch-result") {
        val ui = watchUi(2)
        WatchPlayerScreen(ui, WatchPlayerActions(), shadow = ShadowSamples.result.copy(index = 2, count = ui.lines.size)) { m -> VideoStandIn(m, "0:11  ❚❚") }
    }

    @Test fun readerShadow() = shoot("shadow-04-watch-reader-app-voice") {
        val ui = watchUi(2).copy(ready = false, playerProblem = Watch.playerProblem(Watch.PlayerFailure.Error(150)))
        WatchPlayerScreen(ui, WatchPlayerActions(), shadow = ShadowSamples.resultGood.copy(index = 2, count = ui.lines.size)) { m -> VideoStandIn(m) }
    }

    @Test fun readerNoShadow() = shoot("shadow-05-watch-reader") {
        val ui = watchUi(2).copy(ready = false, playerProblem = Watch.playerProblem(Watch.PlayerFailure.Error(150)))
        WatchPlayerScreen(ui, WatchPlayerActions()) { m -> VideoStandIn(m) }
    }
}
