package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.YouSaidEnglish
import dev.jeromeswannack.chineselearning.lab.data.api.YouSaidEnglishCache
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"; the web's YouSaidEnglish.test.tsx): the EN chip on
 * a sentence take only, a tap shows the line (remembered on the device), the translation already fetched shows at once
 * with "Could also mean …", offline says so. Made-up sentences.
 */
class YouSaidEnglishUiTest : LabScreenshotTest() {
    private val prefs get() = StudyPrefs.get(ApplicationProvider.getApplicationContext())
    private fun count(tag: String) = compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size
    private val spoken = YouSaidEnglishArgs(online = true, cardType = "meaning_to_hanzi", surface = "spoken")

    @Before fun reset() { YouSaidEnglishCache.clear(); prefs.setYouSaidEnglishOn(false) }
    @After fun off() { YouSaidEnglishCache.clear(); prefs.setYouSaidEnglishOn(false) }

    @Test fun theWordAloneHasNoChip() {
        compose.setContent { LabTheme { SpokenResultRow("银行", "银行", AnswerKey.Verdict.EXACT, english = spoken) } }
        assertEquals(0, count("$YOU_SAID_EN_TAG-off"))
        assertEquals(0, count("$YOU_SAID_EN_TAG-on"))
    }

    @Test fun noArgsNoChip() {
        compose.setContent { LabTheme { SpokenResultRow("我每天都去银行", "银行", AnswerKey.Verdict.CONTAINS, sentence = true) } }
        assertEquals(0, count("$YOU_SAID_EN_TAG-off"))
    }

    @Test fun aSentenceTapShowsTheEnglishRemembered() {
        YouSaidEnglishCache.put(YouSaidEnglish.text("这是我的身份"), YouSaidEnglish.Reply("This is my identity.", "This is my status."))
        compose.setContent {
            LabTheme { Box(Modifier.padding(16.dp)) { SpokenResultRow("这是我的身份", "身份", AnswerKey.Verdict.CONTAINS, sentence = true, sentenceTone = "right", english = spoken) } }
        }
        assertEquals(0, count("$YOU_SAID_EN_LINE_TAG-done"))
        compose.onNodeWithTag("$YOU_SAID_EN_TAG-off", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertTrue(prefs.youSaidEnglishOn.value)
        compose.onNodeWithText("“This is my identity.”", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Could also mean: This is my status.", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("$YOU_SAID_EN_TAG-on", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertFalse(prefs.youSaidEnglishOn.value)
        assertEquals(0, count("$YOU_SAID_EN_LINE_TAG-done"))
    }

    @Test fun offlineSaysSo() {
        prefs.setYouSaidEnglishOn(true)
        compose.setContent {
            LabTheme {
                YouSaidBox(
                    TranscriptionComparison(transcribedHanzi = "这是我的身份", transcribedPinyin = "", isMatch = false, containsExpected = true),
                    expected = "身份", sentence = true, sentenceTone = "right",
                    english = YouSaidEnglishArgs(online = false, cardType = "hanzi_to_meaning", surface = "read"),
                )
            }
        }
        assertEquals(1, count("$YOU_SAID_EN_LINE_TAG-offline"))
        compose.onNodeWithText(YouSaidEnglish.OFFLINE, useUnmergedTree = true).assertExists()
    }

    @Test fun shots() {
        YouSaidEnglishCache.put(YouSaidEnglish.text("这是我的身份"), YouSaidEnglish.Reply("This is my identity.", "This is my status."))
        prefs.setYouSaidEnglishOn(true)
        shoot("you-said-en-01-read-box") {
            Box(Modifier.padding(16.dp)) {
                YouSaidBox(
                    TranscriptionComparison(transcribedHanzi = "这是我的身份", transcribedPinyin = "", isMatch = false, containsExpected = true),
                    expected = "身份", sentence = true, sentenceTone = "right",
                    english = YouSaidEnglishArgs(online = true, cardType = "hanzi_to_meaning", surface = "read"),
                )
            }
        }
    }
}
