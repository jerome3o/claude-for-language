package dev.jeromeswannack.chineselearning.lab.ui.shadow

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.jeromeswannack.chineselearning.lab.core.shadow.Shadow
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals

/** 🗣 Shadow's panel (docs/WATCH.md "Shadow"): every state renders from [ShadowUi]; the buttons reach the loop. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class ShadowPanelTest {
    @get:Rule val compose = createComposeRule()

    private val line = ShadowSamples.line

    private fun show(ui: ShadowUi, actions: ShadowActions = ShadowActions()) {
        compose.setContent { LabTheme { ShadowPanel(ui, actions, line, voiceNote = null, speedLabel = "1×") } }
    }

    @Test fun readyWaitsForTheBigMic() {
        var mic = 0
        var next = 0
        var again = 0
        var done = 0
        show(ShadowSamples.ready, ShadowActions(onMic = { mic++ }, onNext = { next++ }, onHearAgain = { again++ }, onDone = { done++ }))
        compose.onNodeWithText("Line 3 of 12").assertIsDisplayed()
        compose.onNodeWithText(line.zh).assertIsDisplayed()
        compose.onNodeWithText("Your turn — tap 🎤 and say it").assertIsDisplayed()
        compose.onNodeWithTag(ShadowTags.MIC).performClick()
        compose.onNodeWithTag(ShadowTags.NEXT).performClick()
        compose.onNodeWithTag(ShadowTags.AGAIN).performClick()
        compose.onNodeWithTag(ShadowTags.DONE).performClick()
        assertEquals(listOf(1, 1, 1, 1), listOf(mic, next, again, done))
    }

    @Test fun listenFirstCoversTheChineseUntilHisGo() {
        show(ShadowSamples.ready.copy(listenFirst = true, attempted = false))
        compose.onNodeWithTag(ShadowTags.COVERED, useUnmergedTree = true).assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithText(line.zh).fetchSemanticsNodes().size)
    }

    @Test fun aResultShowsYouSaidAndTheScore() {
        show(ShadowSamples.result)
        compose.onNodeWithTag(ShadowTags.RESULT, useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag(ShadowTags.SCORE, useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText(Shadow.scoreLine(ShadowSamples.partial.score, false)).assertIsDisplayed()
        compose.onNodeWithTag(ShadowTags.SUMMARY, useUnmergedTree = true).assertExists()
    }

    @Test fun listeningSaysStopAndShowsTheLiveWords() {
        show(ShadowSamples.listening)
        compose.onNodeWithText("Stop").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithTag(ShadowTags.RESULT).fetchSemanticsNodes().size)
    }
}

object ShadowSamples {
    val line = ShadowPanelLine("我明天想跟同学去图书馆复习。", "Wǒ míngtiān xiǎng gēn tóngxué qù túshūguǎn fùxí.", "Tomorrow I want to go to the library with classmates to revise.", "0:34", "儿子")
    val partial: Shadow.Take = Shadow.take("我明天想和同学去图书馆", line.zh)
    val good: Shadow.Take = Shadow.take("我明天想跟同学去图书馆复习", line.zh)
    private val results = listOf(Shadow.LineResult(100, 100, 1, true), Shadow.LineResult(64, 64, 2, false))
    val ready = ShadowUi(active = true, index = 2, count = 12, phase = "ready", handsFree = false, attempted = false, summary = Shadow.summary(results))
    val listening = ready.copy(phase = "listening", handsFree = true, liveFinal = "我明天想跟同学", livePartial = "去图书")
    val result = ready.copy(phase = "result", take = partial, attempted = true, summary = Shadow.summary(results + Shadow.record(null, partial.accepted, partial.score)))
    val resultGood = ready.copy(phase = "result", take = good, attempted = true, listenFirst = true, autoAdvance = true, summary = Shadow.summary(results + Shadow.record(null, true, 100)))
}
