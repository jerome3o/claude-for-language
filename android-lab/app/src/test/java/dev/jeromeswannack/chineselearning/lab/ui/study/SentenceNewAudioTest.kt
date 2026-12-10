package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Test
import java.io.IOException
import kotlin.test.assertEquals

/**
 * 🔁 New audio in a sentence's long-press menu (docs/AUDIO.md "New audio on one sentence"; the web's
 * SentenceSet.newAudio.test.tsx): the sheet offers it above the hide reasons; a tap shows "Making new audio…", then
 * the sheet closes and the NEW clip plays; busy / the hourly cap stay in the sheet with a line; offline the button is
 * off with "Needs a connection" and nothing is asked; what a failed ask means; screenshots.
 */
class SentenceNewAudioTest : LabScreenshotTest() {
    private val note = Samples.note.copy(
        id = "n1", hanzi = "只好", pinyin = "zhǐhǎo", english = "to have no choice but to",
        sentenceClue = "地铁停了，我只好打车回家。", sentenceCluePinyin = "Dìtiě tíng le, wǒ zhǐhǎo dǎchē huí jiā.",
        sentenceClueTranslation = "The subway stopped, so I had to take a taxi home.",
    )
    private val set = listOf(
        SentenceEntity("s1", "n1", 0, "没有咖啡了，他只好喝茶。", "Méiyǒu kāfēi le, tā zhǐhǎo hē chá.", "There was no coffee left, so he had to drink tea.", "generated/s1-sentence_old.mp3", "core", null),
        SentenceEntity("s2", "n1", 1, "下雨了，我们只好在家。", "Xià yǔ le, wǒmen zhǐhǎo zài jiā.", "It rained, so we had to stay home.", "generated/s2.mp3", "core", null),
    )

    private val played = mutableListOf<Pair<String?, String>>()
    private val asked = mutableListOf<Pair<String, String>>()

    private fun list(online: Boolean = true, label: String = SentenceHistory.NEW_AUDIO, newAudio: suspend (String, String) -> NewAudioResult) {
        compose.setContent {
            LabTheme {
                Column(Modifier.padding(16.dp)) {
                    SentenceList(
                        note, set, 1, online, null,
                        SentenceActions(newAudio = { id, where -> asked += id to where; newAudio(id, where) }, newAudioLabel = label),
                        { key, text -> played += key to text },
                        startShowAll = true,
                        history = SentenceListHistory(emptyMap(), { _, _ -> }, {}),
                    )
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
    }

    /** "🙈 Hide" in the second row's tools (the card's own sentence is row 1): the same sheet as a long-press. */
    private fun openSheet() {
        compose.onAllNodesWithTag(SentenceHideTags.HIDE_TOOL, useUnmergedTree = true)[1].performClick()
        compose.mainClock.advanceTimeBy(800)
    }

    private fun note() = compose.onNodeWithTag(SentenceHideTags.NEW_AUDIO_NOTE, useUnmergedTree = true)

    @Test fun newAudioMakesThenPlaysTheNewClip() {
        val gate = CompletableDeferred<NewAudioResult>()
        list { _, _ -> gate.await() }
        openSheet()
        note().assertTextEquals(SentenceHistory.NEW_AUDIO_HINT)
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO_MAKING, useUnmergedTree = true).assertExists()
        assertEquals(listOf("s1" to "list"), asked)
        // A second tap while it works asks nothing more.
        compose.onNodeWithTag(SentenceHideTags.NEW_AUDIO, useUnmergedTree = true).performClick()
        assertEquals(1, asked.size)
        gate.complete(NewAudioResult.Ready("generated/s1-sentence_new.mp3"))
        compose.mainClock.advanceTimeBy(800)
        compose.waitForIdle()
        assertEquals(listOf<Pair<String?, String>>("generated/s1-sentence_new.mp3" to "没有咖啡了，他只好喝茶。"), played)
        assertEquals(0, compose.onAllNodesWithTag(SentenceHideTags.SHEET, useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun busyAndTheHourlyCapStayInTheSheet() {
        val answers = ArrayDeque(listOf<NewAudioResult>(NewAudioResult.Busy, NewAudioResult.Limited("You've made new audio 30 times in the last hour — please wait a little before making more.")))
        list { _, _ -> answers.removeFirst() }
        openSheet()
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(500)
        note().assertTextEquals(SentenceHistory.NEW_AUDIO_BUSY)
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(500)
        note().assertTextEquals("You've made new audio 30 times in the last hour — please wait a little before making more.")
        assertEquals(emptyList(), played)
        compose.onNodeWithTag(SentenceHideTags.SHEET, useUnmergedTree = true).assertExists()
    }

    @Test fun aVoicePoolSaysAnotherVoice() {
        assertEquals(SentenceHistory.NEW_AUDIO, SentenceHistory.newAudioLabel(1))
        assertEquals(SentenceHistory.NEW_AUDIO, SentenceHistory.newAudioLabel(null))
        list(label = SentenceHistory.newAudioLabel(3)) { _, _ -> NewAudioResult.Busy }
        openSheet()
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO_OTHER_VOICE, useUnmergedTree = true).assertExists()
    }

    @Test fun offlineTheButtonIsOff() {
        list(online = false) { _, _ -> NewAudioResult.Ready("x") }
        openSheet()
        note().assertTextEquals(SentenceHistory.NEW_AUDIO_OFFLINE)
        compose.onNodeWithTag(SentenceHideTags.NEW_AUDIO, useUnmergedTree = true).assertIsNotEnabled()
        compose.onNodeWithTag(SentenceHideTags.NEW_AUDIO, useUnmergedTree = true).performClick()
        assertEquals(emptyList(), asked)
    }

    @Test fun theRoundsMenuHasItToo() {
        compose.setContent {
            LabTheme {
                Box(Modifier.fillMaxSize().padding(12.dp)) {
                    SentenceRoundPage(
                        "只好", true, sentenceRows(note, set), previewSentencePractise(), null, { key, text -> played += key to text }, {}, {},
                        stats = emptyMap(),
                        newAudio = { id, where -> asked += id to where; NewAudioResult.Ready("generated/$id-new.mp3") },
                    )
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
        compose.onAllNodesWithTag(SentenceRoundTags.MORE, useUnmergedTree = true)[0].performClick()
        compose.mainClock.advanceTimeBy(800)
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        compose.mainClock.advanceTimeBy(800)
        compose.waitForIdle()
        assertEquals(1, asked.size)
        assertEquals("round", asked[0].second)
        assertEquals("generated/${asked[0].first}-new.mp3", played.single().first)
    }

    @Test fun whatAFailedAskMeans() {
        assertEquals(NewAudioResult.Busy, NewAudioResult.of(HttpException(503, "busy")))
        assertEquals(NewAudioResult.Limited("Too many"), NewAudioResult.of(HttpException(429, "x", """{"error":"Too many","code":"rate_limited"}""")))
        assertEquals(NewAudioResult.Failed, NewAudioResult.of(HttpException(502, "x")))
        assertEquals(NewAudioResult.Offline, NewAudioResult.of(IOException("no route")))
        assertEquals(SentenceHistory.NEW_AUDIO_FAILED, NewAudioResult.message(NewAudioResult.Limited("")))
        assertEquals(null, NewAudioResult.message(NewAudioResult.Offline))
        assertEquals(listOf("ready", "busy", "offline", "limited", "failed"), listOf(NewAudioResult.Ready("k"), NewAudioResult.Busy, NewAudioResult.Offline, NewAudioResult.Limited(""), NewAudioResult.Failed).map { it.outcome })
    }

    // ---- screenshots (docs/pr-screenshots/sentence-new-audio/)

    @Test fun shotSheet() = shoot("sentence-new-audio-01-sheet") {
        Column(Modifier.padding(vertical = 24.dp)) {
            SentenceHideBody(set[0].hanzi, set[0].translation, {}, {}, NewAudioControl(making = false, offline = false, error = null, onNewAudio = {}))
        }
    }

    @Test fun shotMaking() = shoot("sentence-new-audio-02-making") {
        Column(Modifier.padding(vertical = 24.dp)) {
            SentenceHideBody(set[0].hanzi, set[0].translation, {}, {}, NewAudioControl(making = true, offline = false, error = null, onNewAudio = {}))
        }
    }
}
