package dev.jeromeswannack.chineselearning.lab.ui.bumps

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.BumpPicker
import dev.jeromeswannack.chineselearning.lab.core.SiblingStatus
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * "Hold ⚡ to choose the card" (core BumpPicker; docs/STUDY_SESSION.md): the picker opened from the homework pass for
 * 哪有哪有 (the tap's listening card ticked → English → 中文 picked), the picker on a word already in today, and the
 * toggle once English → 中文 is in today. Plus the sheet's content driven on its own (outside the dialog window).
 */
class BumpPickerScreenshots : LabScreenshotTest() {
    @OptIn(ExperimentalRoborazziApi::class)
    private fun shootScreen(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    private val cutoff = 1_796_011_199_999L // 2026-11-30 03:59:59.999 UTC
    private val today = "2026-11-29"
    private val newCards = listOf(
        SiblingStatus.Card("c-h", "hanzi_to_meaning", 0, null),
        SiblingStatus.Card("c-m", "meaning_to_hanzi", 0, null),
        SiblingStatus.Card("c-a", "audio_to_hanzi", 0, null),
    )

    private fun state(inToday: List<String>?, cards: List<SiblingStatus.Card> = newCards) =
        BumpStore.PickerState(BumpPicker.rows(cards, inToday, listOf("audio_to_hanzi"), cutoff, today), inToday, "哪有哪有", 1)

    /** What is behind the sheet: the pass's answer side, roughly. */
    @Composable
    private fun Behind(on: Boolean, types: List<String>?) {
        Box(Modifier.fillMaxSize().background(Lab.colors.background).padding(24.dp)) {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("哪有哪有", style = MaterialTheme.typography.displaySmall, color = Lab.colors.ink)
                Text("nǎ yǒu nǎ yǒu", style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted)
                Text("Not at all! — modest reply to a compliment", style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
                BumpToggle(on = on, bumpedBy = null, onChange = {}, label = if (on) BumpPicker.bumpedLabel(types) else "⚡ Study it today · listening card")
                val hint = if (on) BumpPicker.bumpedHint(types, newCards.map { it.cardType }, started = false) else BumpPicker.HOLD_HINT
                Text(hint, style = MaterialTheme.typography.labelSmall, color = Lab.colors.muted)
            }
        }
    }

    @Test fun pickerFromThePass() = shootScreen("bump-picker-01-pass") {
        Behind(on = false, types = null)
        BumpPickerSheet(state(null), picked = listOf("meaning_to_hanzi"), busy = false, onToggle = {}, onDismiss = {}, onSave = {})
    }

    @Test fun pickerOnABumpedWord() = shootScreen("bump-picker-02-bumped") {
        Behind(on = true, types = listOf("audio_to_hanzi"))
        BumpPickerSheet(state(listOf("audio_to_hanzi")), picked = listOf("meaning_to_hanzi", "audio_to_hanzi"), busy = false, onToggle = {}, onDismiss = {}, onSave = {})
    }

    @Test fun toggleOnEnglishToChinese() = shootScreen("bump-picker-03-toggle-on") {
        Behind(on = true, types = listOf("meaning_to_hanzi"))
    }

    @Test fun pickerDark() = shootScreen("bump-picker-04-dark", dark = true) {
        Behind(on = false, types = null)
        BumpPickerSheet(state(null), picked = listOf("meaning_to_hanzi"), busy = false, onToggle = {}, onDismiss = {}, onSave = {})
    }

    /** The sheet's content on its own: tick / untick, the button follows, a missing card can't be ticked, Save fires. */
    @Test
    fun theContentTogglesAndSaves() {
        val noAudio = newCards.filter { it.cardType != "audio_to_hanzi" }
        val s = BumpStore.PickerState(BumpPicker.rows(noAudio, null, listOf("hanzi_to_meaning"), cutoff, today), null, "哪有哪有", 1)
        var saved: List<String>? = null
        compose.setContent {
            LabTheme {
                var picked by remember { mutableStateOf(s.rows.filter { it.checked }.map { it.cardType }) }
                Column {
                    BumpPickerBody(s, picked, busy = false) { t -> picked = if (t in picked) picked - t else picked + t }
                    Row { BumpPickerFooter(s, picked, busy = false, onDismiss = {}, onSave = { saved = picked }) }
                }
            }
        }
        compose.onNodeWithTag(bumpPickerRowTag("hanzi_to_meaning")).assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, ToggleableState.On))
        compose.onNodeWithTag(bumpPickerRowTag("audio_to_hanzi")).assertIsNotEnabled()
        compose.onNodeWithText("⚡ Study 中文 → meaning today").assertExists()
        compose.onNodeWithTag(bumpPickerRowTag("hanzi_to_meaning")).performClick()
        compose.onNodeWithText("Choose a card").assertExists()
        compose.onNodeWithTag(bumpPickerRowTag("meaning_to_hanzi")).performClick()
        compose.onNodeWithText("⚡ Study English → 中文 today").assertExists()
        compose.onNodeWithTag(BUMP_PICKER_SAVE_TAG).performClick()
        assertEquals(listOf("meaning_to_hanzi"), saved)
    }
}
