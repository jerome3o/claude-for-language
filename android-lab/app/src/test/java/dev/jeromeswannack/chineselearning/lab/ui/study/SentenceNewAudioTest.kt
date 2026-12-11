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
import androidx.compose.ui.test.assertIsEnabled
import dev.jeromeswannack.chineselearning.lab.core.ClipChoice
import dev.jeromeswannack.chineselearning.lab.data.api.AudioChoicesDto
import dev.jeromeswannack.chineselearning.lab.data.api.AudioPreviewDto
import dev.jeromeswannack.chineselearning.lab.data.api.AudioVoiceDto
import org.junit.Test
import java.io.IOException
import kotlin.test.assertEquals

/**
 * 🔁 New audio in a sentence's long-press menu → pick a voice + speed (docs/AUDIO.md "Pick the voice and speed"; the
 * web's SentenceSet.newAudio.test.tsx): the menu offers it above the hide reasons; a tap opens the picker (voice chips
 * with the current one marked, the speed slider at the card speed), ▶ Preview makes a take (not the clip), ↻ Try
 * again makes another (discarding the one it replaces), ✓ Use this stores it, the sheet closes and the NEW clip plays;
 * busy / the hourly cap stay in the panel with a line; offline the button is off and nothing is asked; screenshots.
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
    private val voices = listOf(
        // The curated catalogue (shared/tts/config.ts MINIMAX_POOL_VOICES) since News Anchor / Mature Woman were removed by ear.
        AudioVoiceDto("Chinese (Mandarin)_Radio_Host", "Radio Host", "male"),
        AudioVoiceDto("Chinese (Mandarin)_Kind-hearted_Antie", "Kind-hearted Auntie", "female"),
        AudioVoiceDto("Chinese (Mandarin)_Male_Announcer", "Male Announcer", "male"),
        AudioVoiceDto("Chinese (Mandarin)_Gentleman", "Gentleman", "male"),
        AudioVoiceDto("Chinese (Mandarin)_Sincere_Adult", "Sincere Adult", "male"),
        AudioVoiceDto("Chinese (Mandarin)_Reliable_Executive", "Reliable Executive", "male"),
        AudioVoiceDto("Chinese (Mandarin)_Gentle_Youth", "Gentle Youth", "male"),
        AudioVoiceDto("Chinese (Mandarin)_Warm-HeartedAunt", "Warm-hearted Aunt", "female"),
    )
    private val choices = AudioChoicesDto(voices, current_voice = voices[0].id, current_speed = 0.6, speed = 0.8)

    private val played = mutableListOf<Pair<String?, String>>()
    private val previews = mutableListOf<Triple<String, Double, String?>>()
    private val used = mutableListOf<String>()
    private val discarded = mutableListOf<String>()
    private val takePlays = mutableListOf<String>()

    private inner class Ops(val failPreview: ArrayDeque<Exception> = ArrayDeque()) : SentencePickOps {
        var n = 0
        override suspend fun choices(sentenceId: String) = choices
        override suspend fun preview(sentenceId: String, voice: String, speed: Double, discard: String?): AudioPreviewDto {
            failPreview.removeFirstOrNull()?.let { throw it }
            previews += Triple(voice, speed, discard)
            return AudioPreviewDto("ready", "generated/$sentenceId-sentence_take${++n}-r${Math.round(speed * 100)}.mp3", voice, speed)
        }
        override suspend fun use(sentenceId: String, key: String): String { used += key; return key }
        override fun discard(sentenceId: String, key: String) { discarded += key }
        override fun play(key: String) { takePlays += key }
        override fun stop() {}
        override fun listeningTargetPct(): Long? = null
    }

    private fun list(online: Boolean = true, ops: SentencePickOps = Ops()) {
        compose.setContent {
            LabTheme {
                Column(Modifier.padding(16.dp)) {
                    SentenceList(
                        note, set, 1, online, null,
                        SentenceActions(newAudio = ops),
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

    private fun tag(t: String) = compose.onNodeWithTag(t, useUnmergedTree = true)
    private fun step() { compose.mainClock.advanceTimeBy(800); compose.waitForIdle() }

    @Test fun pickPreviewTryAgainUseThenTheNewClipPlays() {
        list()
        openSheet()
        tag(SentenceHideTags.NEW_AUDIO_NOTE).assertTextEquals(SentenceHistory.NEW_AUDIO_HINT)
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        step()
        tag(SentencePickTags.PICKER).assertExists()
        compose.onNodeWithText("${ClipChoice.SPEED}: 80% · A little slow", useUnmergedTree = true).assertExists()
        tag(SentencePickTags.USE).assertIsNotEnabled()
        tag("${SentencePickTags.VOICE}-1").performClick()
        tag(SentencePickTags.PREVIEW).performClick()
        step()
        assertEquals(listOf(Triple(voices[1].id, 0.8, null as String?)), previews)
        assertEquals(listOf("generated/s1-sentence_take1-r80.mp3"), takePlays)
        assertEquals(emptyList(), played) // the sentence's clip is untouched by a preview
        tag(SentencePickTags.RETRY).performClick()
        step()
        assertEquals("generated/s1-sentence_take1-r80.mp3", previews.last().third)
        tag(SentencePickTags.USE).assertIsEnabled().performClick()
        step()
        assertEquals(listOf("generated/s1-sentence_take2-r80.mp3"), used)
        assertEquals(listOf<Pair<String?, String>>("generated/s1-sentence_take2-r80.mp3" to "没有咖啡了，他只好喝茶。"), played)
        assertEquals(emptyList(), discarded)
        assertEquals(0, compose.onAllNodesWithTag(SentencePickTags.PICKER, useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun busyAndTheHourlyCapStayInThePanelAndBackDiscardsTheTake() {
        val ops = Ops(ArrayDeque(listOf(HttpException(503, "busy"), HttpException(429, "x", """{"error":"You've made new audio 30 times in the last hour — please wait a little before making more."}"""))))
        list(ops = ops)
        openSheet()
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        step()
        tag(SentencePickTags.PREVIEW).performClick()
        step()
        tag(SentencePickTags.STATUS).assertTextEquals(SentenceHistory.NEW_AUDIO_BUSY)
        tag(SentencePickTags.PREVIEW).performClick()
        step()
        tag(SentencePickTags.STATUS).assertTextEquals("You've made new audio 30 times in the last hour — please wait a little before making more.")
        tag(SentencePickTags.PREVIEW).performClick()
        step()
        tag(SentencePickTags.BACK).performClick()
        step()
        assertEquals(listOf("generated/s1-sentence_take1-r80.mp3"), discarded)
        assertEquals(emptyList(), played)
    }

    @Test fun offlineTheButtonIsOff() {
        list(online = false)
        openSheet()
        tag(SentenceHideTags.NEW_AUDIO_NOTE).assertTextEquals(SentenceHistory.NEW_AUDIO_OFFLINE)
        tag(SentenceHideTags.NEW_AUDIO).assertIsNotEnabled()
        tag(SentenceHideTags.NEW_AUDIO).performClick()
        step()
        assertEquals(0, compose.onAllNodesWithTag(SentencePickTags.PICKER, useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun theRoundsMenuHasItToo() {
        val ops = Ops()
        compose.setContent {
            LabTheme {
                Box(Modifier.fillMaxSize().padding(12.dp)) {
                    SentenceRoundPage(
                        "只好", true, sentenceRows(note, set), previewSentencePractise(), null, { key, text -> played += key to text }, {}, {},
                        stats = emptyMap(),
                        newAudio = ops,
                    )
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
        compose.onAllNodesWithTag(SentenceRoundTags.MORE, useUnmergedTree = true)[0].performClick()
        compose.mainClock.advanceTimeBy(800)
        compose.onNodeWithText(SentenceHistory.NEW_AUDIO, useUnmergedTree = true).performClick()
        step()
        tag(SentencePickTags.PREVIEW).performClick()
        step()
        tag(SentencePickTags.USE).performClick()
        step()
        assertEquals(1, used.size)
        assertEquals(used.single(), played.single().first)
    }

    @Test fun whatAFailedStepMeans() {
        assertEquals(PickOutcome.Busy, PickOutcome.of(HttpException(503, "busy")))
        assertEquals(PickOutcome.Limited("Too many"), PickOutcome.of(HttpException(429, "x", """{"error":"Too many","code":"rate_limited"}""")))
        assertEquals(PickOutcome.Gone, PickOutcome.of(HttpException(404, "x")))
        assertEquals(PickOutcome.Changed, PickOutcome.of(HttpException(409, "x")))
        assertEquals(PickOutcome.Failed, PickOutcome.of(HttpException(502, "x")))
        assertEquals(PickOutcome.Offline, PickOutcome.of(IOException("no route")))
        assertEquals(SentenceHistory.NEW_AUDIO_FAILED, PickOutcome.message(PickOutcome.Limited("")))
        assertEquals(ClipChoice.CHANGED, PickOutcome.message(PickOutcome.Changed))
    }

    // ---- screenshots (docs/pr-screenshots/audio-voice-speed/)

    @Test fun shotSheet() = shoot("sentence-new-audio-01-sheet") {
        Column(Modifier.padding(vertical = 24.dp)) {
            SentenceHideBody(set[0].hanzi, set[0].translation, {}, {}, NewAudioControl(making = false, offline = false, error = null, onNewAudio = {}))
        }
    }

    @Test fun shotPicker() = shoot("sentence-new-audio-02-picker") {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 24.dp)) {
            SentenceAudioPickerBody(set[0].hanzi, set[0].translation, PickerUi(choices = choices, voice = voices[1].id, speed = 0.75), PickerActions())
            androidx.compose.foundation.layout.Row(horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(10.dp)) {
                SentenceAudioPickerFooter(PickerUi(choices = choices, voice = voices[1].id, speed = 0.75), PickerActions())
            }
        }
    }

    @Test fun shotTake() = shoot("sentence-new-audio-03-take") {
        val ui = PickerUi(choices = choices, voice = voices[1].id, speed = 0.75, take = Triple("generated/s1-sentence_take1-r75.mp3", voices[1].id, 0.75), listeningPct = 70)
        Column(Modifier.padding(horizontal = 20.dp, vertical = 24.dp)) {
            SentenceAudioPickerBody(set[0].hanzi, set[0].translation, ui, PickerActions())
            androidx.compose.foundation.layout.Row(horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(10.dp)) {
                SentenceAudioPickerFooter(ui, PickerActions())
            }
        }
    }
}
