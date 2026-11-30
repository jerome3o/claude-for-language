package dev.jeromeswannack.chineselearning.lab.ui.chats

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertContentDescriptionContains
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachQuickActions
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachQuickScreen
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachQuickTags
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachQuickUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRules
import dev.jeromeswannack.chineselearning.lab.ui.nav.ShellFrame
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/**
 * The Coach's ⚡ Quick toggle on the Chats box (docs/CHAT.md "⚡ Quick check (beta)"): never on the suggestions row
 * (Jerome, Nov 2026 — it clipped the chips); under the box at the end of the hint row, only while ✏️ Check is offered;
 * a switch flips ✏️ Check ↔ ⚡ Quick check and shows the mode's note for a few seconds. Plus the Roborazzi shots.
 */
class ChatsCoachToggleTest : LabScreenshotTest() {
    private val S = UnifiedSamples
    private val typing = VoiceDictationUi(mode = "type")
    private val idle = VoiceDictationUi()
    private val tabs = NavRules.tabsFor(NavRole(hasTutor = true, loaded = true))
    private val draft = "我吃了饭先"

    /** The Chats screen with the mode kept in state, like ChatsNav (Prefs.coachMode). */
    @Composable
    private fun Learner(ui: ChatsUi, voice: VoiceDictationUi, start: String, seen: MutableList<String>) {
        var mode by remember { mutableStateOf(start) }
        ChatsScreen(ui, ChatsActions(compose = ChatsComposeActions(onChip = {}, coachMode = mode, onCoachMode = { seen += it; mode = it })), voicePreview = voice)
    }

    private fun show(ui: ChatsUi = S.learner.copy(draft = draft), voice: VoiceDictationUi = typing, start: String = "full", seen: MutableList<String> = mutableListOf()) {
        compose.setContent { LabTheme { Learner(ui, voice, start, seen) } }
        compose.waitForIdle()
    }

    @Test fun noToggleBeforeThereIsTextAndNeverOnTheChipsRow() {
        show(S.learner, voice = idle)
        compose.onNodeWithTag(ChatsComposeTags.CHIPS).assertExists()
        compose.onNodeWithTag(CoachQuickTags.TOGGLE).assertDoesNotExist()
    }

    @Test fun theToggleSitsWithCheckAndFlipsItsLabel() {
        val seen = mutableListOf<String>()
        show(seen = seen)
        val toggle = compose.onNode(hasTestTag(CoachQuickTags.TOGGLE))
        toggle.assertIsOff().assertContentDescriptionContains(CoachQuick.TOGGLE_A11Y)
        compose.onNodeWithTag(ChatsComposeTags.HINT_ROW).assertExists()
        compose.onNodeWithTag(ChatsComposeTags.intent("check")).assertExists()
        toggle.performClick()
        toggle.assertIsOn()
        assertEquals(listOf("quick"), seen)
        compose.onNodeWithTag(ChatsComposeTags.HINT).assertTextEquals(CoachQuick.MODE_NOTE.getValue("quick"))
        // The note gives way to the hint again.
        compose.mainClock.advanceTimeBy(CoachQuick.MODE_NOTE_MS + 500)
        compose.waitForIdle()
        compose.onNodeWithTag(ChatsComposeTags.HINT).assertTextEquals(ChatsCompose.composerFor(draft, false).hint!!)
        toggle.performClick()
        toggle.assertIsOff()
        assertEquals(listOf("quick", "full"), seen)
    }

    @Test fun theTutorsBoxHasNoToggle() {
        compose.setContent {
            LabTheme { ChatsScreen(S.tutor.copy(draft = "我想学中文"), ChatsActions(compose = ChatsComposeActions(coachMode = "full", onCoachMode = {})), voicePreview = typing) }
        }
        compose.waitForIdle()
        compose.onNodeWithTag(CoachQuickTags.TOGGLE).assertDoesNotExist()
    }

    // ---------------- shots ----------------

    private fun shotInShell(name: String, dark: Boolean = false, ui: ChatsUi = S.learner.copy(draft = draft), voice: VoiceDictationUi = typing, start: String = "full") =
        shoot(name, dark) { ShellFrame(tabs, TabId.CHATS, showBar = true, onSelect = {}, badges = mapOf(TabId.CHATS to 1)) { Learner(ui, voice, start, mutableListOf()) } }

    @Test fun shotIdle() = shotInShell("coach-toggle-01-idle-chips-only", voice = idle, ui = S.learner)

    @Test fun shotFull() = shotInShell("coach-toggle-02-typing-full")

    @Test fun shotQuick() = shotInShell("coach-toggle-03-typing-quick", start = "quick")

    /** Right after the switch: the note in the hint's place. */
    @Test fun shotQuickNote() {
        compose.setContent { LabTheme { ShellFrame(tabs, TabId.CHATS, showBar = true, onSelect = {}, badges = mapOf(TabId.CHATS to 1)) { Learner(S.learner.copy(draft = draft), typing, "full", mutableListOf()) } } }
        compose.waitForIdle()
        compose.onNodeWithTag(CoachQuickTags.TOGGLE).performClick()
        compose.mainClock.advanceTimeBy(400)
        compose.onRoot().captureRoboImage("screenshots/coach-toggle-04-switched-note.png")
    }

    @Test fun shotSpokenReview() = shotInShell("coach-toggle-05-spoken-review-quick", ui = S.learner, voice = VoiceDictationUi(phase = "review", finalText = "我吃了饭先"), start = "quick")

    @Test fun shotQuickDark() = shotInShell("coach-toggle-06-typing-quick-dark", dark = true, start = "quick")

    @Config(qualifiers = UNFOLDED) @Test fun shotUnfolded() = shotInShell("coach-toggle-07-unfolded-quick", start = "quick")

    @Test fun shotQuickScreen() = shoot("coach-toggle-08-quick-check-screen") { CoachQuickScreen(CoachQuickUi(), CoachQuickActions()) }
}
