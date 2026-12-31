package dev.jeromeswannack.chineselearning.lab.ui.misheard

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceHideSheet
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceHideTags
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 👂 Things you misheard (the web's e2e/tests/misheard.spec.ts on the phone): from the sentence's long-press menu through
 * the whole sheet — change the word, hear both, which one is it, the score — and the page in Tone ear.
 */
class MisheardFlowTest : LabScreenshotTest() {
    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)
    private fun count(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size
    /** Idle first: a change the test makes itself (not through a tap) is only seen then, and needs a frame after it. */
    private fun step(ms: Long = 300) { compose.waitForIdle(); compose.mainClock.advanceTimeBy(ms); compose.waitForIdle() }
    private fun tap(tag: String) { node(tag).performClick(); step() }

    private fun sheet(host: FakeMisheardHost, source: MisheardSource = MisheardSamples.source): MisheardSheetState {
        val state = MisheardSheetState(host, source, "list")
        compose.mainClock.autoAdvance = false
        compose.setContent { LabTheme { Column { MisheardSheetBody(state) {} } } }
        step()
        return state
    }

    @Test fun fromTheMenuToTheScore() {
        val h = FakeMisheardHost()
        var closed = 0
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(LocalMisheardHost provides h) {
                LabTheme { SentenceHideSheet(MisheardSamples.source.said, MisheardSamples.source.english, {}, { closed++ }, misheard = MisheardSamples.source, misheardFrom = "round") }
            }
        }
        step(800)
        node("${SentenceHideTags.REASON}-weird").assertExists() // the menu keeps what it had
        tap(MisheardTags.MENU)
        step(800)

        // 1: the box starts as the sentence; Compare is off until something spoken changed.
        node(MisheardTags.COMPARE).assertIsNotEnabled()
        node(MisheardTags.INPUT).performTextReplacement("I heard sell")
        step()
        node(MisheardTags.DRAFT).assertTextEquals("Type it in Chinese characters.")
        node(MisheardTags.INPUT).performTextReplacement("我想卖一个手机。")
        step()
        node(MisheardTags.DRAFT).assertTextEquals("You heard: 我想卖一个手机。")
        node(MisheardTags.COMPARE).assertIsEnabled()
        tap(MisheardTags.COMPARE)

        // 2: kept with the clip's own voice; both play once by themselves; the English comes on its own.
        val pair = h.kept.value.single()
        assertEquals(listOf("v9", "n1", "s1"), listOf(pair.voice, pair.note_id, pair.sentence_id))
        assertEquals("Wǒ xiǎng mài yí gè shǒujī", pair.heard_pinyin)
        assertEquals(listOf("voice 我想卖一个手机。 s1", "english 我想卖一个手机。"), h.asked)
        assertEquals("misheard.compare" to mapOf<String, Any?>("from" to "round", "again" to false), h.tracked.single())
        assertEquals(listOf(Misheard.SAID to 1f, Misheard.HEARD to 1f), h.played.map { it.second to it.third })
        assertNull(pair.heard_english)
        h.english.complete("I want to sell a phone.")
        step()
        compose.onNodeWithText("I want to sell a phone.", useUnmergedTree = true).assertExists()
        assertEquals("I want to sell a phone.", h.kept.value.single().heard_english)
        assertTrue(h.kept.value.single().updated_at > pair.updated_at)
        tap(MisheardTags.SLOWER)
        h.played.clear()
        tap("${MisheardTags.PLAY}-${Misheard.HEARD}")
        tap(MisheardTags.BOTH)
        assertEquals(listOf(Misheard.HEARD, Misheard.SAID, Misheard.HEARD), h.played.map { it.second })
        assertTrue(h.played.all { it.third == MISHEARD_SLOW_RATE })

        // 3: six questions; the first missed, the rest right.
        h.played.clear()
        tap(MisheardTags.TEST)
        node(MisheardTags.PROGRESS).assertTextEquals("1 / 6")
        assertEquals(1f, h.played.single().third)
        tap(MisheardTags.REPLAY)
        tap(MisheardTags.SLOW)
        val first = h.played.first().second
        tap("${MisheardTags.CHOICE}-${wrongSide(first)}")
        compose.onNodeWithText(MisheardCopy.WRONG, useUnmergedTree = true).assertExists()
        assertEquals(1, h.misses)
        tap("${MisheardTags.CHOICE}-${wrongSide(first)}") // hear the other one: not an answer
        assertEquals(wrongSide(first), h.played.last().second)
        step(MISHEARD_RIGHT_ADVANCE_MS + 300)
        node(MisheardTags.PROGRESS).assertTextEquals("1 / 6") // a miss waits for Next
        tap(MisheardTags.NEXT)
        for (n in 2..6) {
            node(MisheardTags.PROGRESS).assertTextEquals("$n / 6")
            tap("${MisheardTags.CHOICE}-${h.played.last().second}")
            node(MisheardTags.VERDICT).assertExists()
            step(MISHEARD_RIGHT_ADVANCE_MS + 300)
        }
        node(MisheardTags.SCORE).assertTextEquals("5 of 6 right")
        // Every question had its own recording, another voice than the one before; ▶ Replay and 🐢 played the same one again.
        assertEquals(listOf("take0", "take0", "take0", "take1", "take2", "take3", "take4", "take5"), h.takesPlayed)
        assertEquals(h.takesPlayed.distinct(), h.heardTakes)
        assertTrue(h.claimed.zipWithNext().all { (a, b) -> a.voice != b.voice })
        assertEquals(listOf(listOf("id1"), listOf("id1")), h.stocked) // when the audio came, and after the round
        node("${MisheardTags.ROW}-${Misheard.SAID}").assertExists()
        assertEquals(6, h.answered.value.size)
        val miss = h.answered.value.first()
        assertEquals(listOf<Any>(first, wrongSide(first), 2, Misheard.COMPARE), listOf<Any>(miss.played, miss.picked, miss.replays, miss.where))
        assertEquals("misheard.round" to mapOf<String, Any?>("place" to "compare", "right" to 5, "total" to 6, "pairs" to 1), h.tracked.last())
        assertEquals(1, h.done)
        tap(MisheardTags.TEST) // ↻ Again
        node(MisheardTags.PROGRESS).assertTextEquals("1 / 6")
        tap(MisheardTags.STOP)
        tap(MisheardTags.DONE)
        assertEquals(1, closed)
    }

    @Test fun aQuestionWaitsForItsRecordingAndWithoutOneTheOldClipPlays() {
        val h = FakeMisheardHost(listOf(MisheardSamples.phone), clipsHere = true).apply { making = CompletableDeferred() }
        val state = MisheardSheetState(h, MisheardSamples.phone.source(), null, kept = MisheardSamples.phone)
        compose.mainClock.autoAdvance = false
        compose.setContent { LabTheme { Column { MisheardSheetBody(state) {} } } }
        step()
        h.played.clear()
        tap(MisheardTags.TEST)
        compose.onNodeWithText(MisheardCopy.MAKING, useUnmergedTree = true).assertExists()
        node(MisheardTags.REPLAY).assertIsNotEnabled()
        tap("${MisheardTags.CHOICE}-${Misheard.SAID}")
        assertTrue(h.played.isEmpty() && h.answered.value.isEmpty()) // nothing heard, nothing answered
        h.connected = false // it can't be made after all
        h.making!!.complete(Unit)
        step()
        compose.onNodeWithText(MisheardCopy.FRESH, useUnmergedTree = true).assertDoesNotExist()
        assertEquals(1, h.played.size)
        assertTrue(h.takesPlayed.isEmpty())
        h.connected = true
        tap("${MisheardTags.CHOICE}-${h.played.last().second}")
        step(MISHEARD_RIGHT_ADVANCE_MS + 300)
        node(MisheardTags.PROGRESS).assertTextEquals("2 / 6")
        tap(MisheardTags.STOP)
        step()
        assertEquals(h.claimed.map { it.id }.toSet(), h.released)
    }

    @Test fun comparingTheSameAgainKeepsOnePair() {
        val h = FakeMisheardHost(listOf(MisheardSamples.phone), clipsHere = true)
        val state = sheet(h)
        state.type("我想卖一个手机")
        state.compare()
        step()
        assertEquals("p1", state.pair?.id)
        assertEquals(1, h.kept.value.size)
        assertEquals(true, h.tracked.single().second["again"])
        assertTrue(h.asked.isEmpty()) // its English is known, its voice too
        tap(MisheardTags.CHANGE)
        node(MisheardTags.EDIT).assertExists()
    }

    @Test fun offlineItIsKeptAndSaysWhereToFindIt() {
        val h = FakeMisheardHost(connected = false)
        val state = sheet(h)
        state.type("我想卖一个手机。")
        state.compare()
        step()
        node(MisheardTags.AUDIO_NOTE).assertTextEquals(MisheardCopy.OFFLINE)
        node(MisheardTags.TEST).assertIsNotEnabled()
        assertNull(h.kept.value.single().voice)
        assertTrue(h.asked.isEmpty())
        assertTrue(h.played.isEmpty())
    }

    @Test fun whenTheAudioFailsItCanBeTriedAgain() {
        val h = FakeMisheardHost().apply { ttsUp = false; english.complete(null) }
        val state = sheet(h)
        state.type("我想卖一个手机。")
        state.compare()
        step()
        node(MisheardTags.AUDIO_NOTE).assertTextEquals(MisheardCopy.FAILED)
        h.ttsUp = true
        compose.onNodeWithText("Try again", useUnmergedTree = true).performClick()
        step()
        node(MisheardTags.TEST).assertIsEnabled()
        assertEquals(2, h.played.size)
    }

    @Test fun twoThatSoundTheSameHaveNoTest() {
        val h = FakeMisheardHost().apply { english.complete(null) }
        val state = sheet(h, MisheardSource("她在公园里等你。", "Tā zài gōngyuán lǐ děng nǐ", null))
        state.type("他在公园里等你。")
        state.compare()
        step()
        node(MisheardTags.SAME_SOUND).assertExists()
        assertEquals(0, count(MisheardTags.TEST))
        assertEquals("Tā zài gōngyuán lǐ děng nǐ", h.kept.value.single().heard_pinyin) // the card's own spelling
    }

    @Test fun closedWhileTheAudioComesItStaysQuiet() {
        val h = FakeMisheardHost()
        val state = MisheardSheetState(h, MisheardSamples.source, "list")
        state.dispose()
        state.type("我想卖一个手机。")
        state.compare()
        assertEquals(1, h.kept.value.size)
        assertTrue(h.played.isEmpty())
    }

    // ---------------------------------------------------------------- the page

    private fun page(h: FakeMisheardHost): MisheardPageState {
        val state = MisheardPageState(h)
        compose.mainClock.autoAdvance = false
        compose.setContent { LabTheme { MisheardPage(state, onBack = {}) } }
        step()
        return state
    }

    @Test fun removingIsOnlyWrittenOnceTheUndoHasPassed() {
        val h = FakeMisheardHost(listOf(MisheardSamples.phone, MisheardSamples.soup), clipsHere = true)
        val state = page(h)
        assertEquals(2, count(MisheardTags.ITEM))
        compose.onAllNodesWithTag(MisheardTags.REMOVE, useUnmergedTree = true)[0].performClick()
        step(1_000)
        assertEquals(listOf("p2"), state.shown.map { it.id })
        assertTrue(h.kept.value.none { it.deleted })
        tap(SentenceHideTags.UNDO)
        step(8_000)
        assertEquals(listOf("p1", "p2"), state.shown.map { it.id })
        assertTrue(h.kept.value.none { it.deleted })

        state.remove(MisheardSamples.phone)
        step(MISHEARD_UNDO_MS + 500)
        assertEquals(listOf("p1"), h.kept.value.filter { it.deleted }.map { it.id })
        assertEquals(1, h.uploads)
        // Leaving the page settles the last one.
        state.remove(MisheardSamples.soup)
        state.dispose()
        assertTrue(h.kept.value.all { it.deleted })
    }

    @Test fun aRoundOverEveryPairThatCanBeAsked() {
        val h = FakeMisheardHost(listOf(MisheardSamples.phone, MisheardSamples.train, MisheardSamples.same))
        val state = page(h)
        assertEquals(setOf("p1", "p3", "p4"), h.clips) // fetched on opening
        assertEquals(listOf("p1", "p3"), state.askable.map { it.id })
        tap(MisheardTags.PRACTISE)
        val round = assertNotNull(state.round)
        assertEquals(Misheard.ROUND_SIZE, round.questions.size)
        repeat(Misheard.ROUND_SIZE) {
            tap("${MisheardTags.CHOICE}-${h.played.last().second}")
            step(MISHEARD_RIGHT_ADVANCE_MS + 300)
        }
        node(MisheardTags.SCORE).assertExists()
        assertEquals("misheard.round" to mapOf<String, Any?>("place" to "practice", "right" to 10, "total" to 10, "pairs" to 2), h.tracked.last())
        tap("misheard-list")
        compose.onAllNodesWithTag(MisheardTags.ITEM, useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(3, it.size) }
        assertEquals(10, state.answers.size)
    }

    @Test fun offlineWithNoClipsSaysWhy() {
        page(FakeMisheardHost(listOf(MisheardSamples.phone), connected = false))
        node(MisheardTags.PRACTISE).assertIsNotEnabled()
        node(MisheardTags.AUDIO_NOTE).assertTextContains("needs a connection once", substring = true)
    }
}
