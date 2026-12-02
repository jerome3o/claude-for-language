package dev.jeromeswannack.chineselearning.lab.ui.lessons

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.SelfAssessRule
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The self-assessment buttons (core SelfAssessRule): an answer with English words in it was "Quite different from the answer" and
 * Claude said wrong — only ✗ Missed it (filled) + the quiet "I think I was right" link, which asks first; otherwise the
 * suggested one is the filled one. Made-up answers.
 */
class SelfAssessScreenshots : LabScreenshotTest() {
    private val said = "再过十年，robots可能就能cook了。"
    private val model = "再过十年，机器人可能就能给我们做饭了。"

    @Test
    fun clearlyWrongOffersOnlyMissedIt() {
        assertTrue(SelfAssessRule.farOff(said, model))
        var answered: Boolean? = null
        shoot("self-assess-01-clearly-wrong") {
            Column(Modifier.fillMaxSize().background(Lab.colors.background).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                YourAnswer(said, false, label = "🎤 You said", model = model, note = null)
                Reference(LessonSentence(model, "Zài guò shí nián, jīqìrén kěnéng jiù néng gěi wǒmen zuòfàn le."), ExerciseEnv(), exerciseType = "translate")
                SelfAssess("Did yours match the meaning? (Different wording is fine.)", no = "✗ Missed it", suggested = false, verdict = "wrong", far = true, exerciseType = "translate") { answered = it }
            }
        }
        assertTrue(compose.onAllNodesWithTag(SelfAssessTags.GOT).fetchSemanticsNodes().isEmpty())
        assertTrue(compose.onAllNodesWithTag(SelfAssessTags.DISPUTE).fetchSemanticsNodes().isNotEmpty())
        compose.onAllNodesWithTag(SelfAssessTags.DISPUTE).onFirst().performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onAllNodesWithTag(SelfAssessTags.DISPUTE_YES).onFirst().performClick()
        assertEquals(true, answered)
    }

    @Test
    fun suggestedIsTheFilledOne() {
        shoot("self-assess-02-suggested-missed") {
            Column(Modifier.fillMaxSize().background(Lab.colors.background).padding(16.dp)) {
                SelfAssess("Did yours match the meaning? (Different wording is fine.)", no = "✗ Missed it", suggested = false, verdict = "almost") {}
            }
        }
        assertTrue(compose.onAllNodesWithTag(SelfAssessTags.GOT).fetchSemanticsNodes().isNotEmpty())
    }
}
