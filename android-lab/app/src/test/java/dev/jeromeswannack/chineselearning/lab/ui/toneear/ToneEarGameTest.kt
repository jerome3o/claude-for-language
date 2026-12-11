package dev.jeromeswannack.chineselearning.lab.ui.toneear

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEar
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * 🎧 Tone ear in the Lab app — the web's e2e/tests/tone-ear.spec.ts on the phone: the start screen counts his tone
 * mates; a Which word? round plays the answer's clip, a right tap moves on by itself, a wrong tap shows the answer and
 * both words side by side and comes back later; the answers are kept; ✕ ends the round on the end screen with the
 * score and the miss; with no tone mates the drill leans on Which tones?.
 */
class ToneEarGameTest : LabScreenshotTest() {
    private fun click(tag: String) {
        compose.onNodeWithTag(tag).performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(50)
    }

    private fun tap(tag: String) {
        compose.onNodeWithTag(tag).performClick()
        compose.mainClock.advanceTimeBy(50)
    }

    @Test
    fun aWhichWordRoundFromStartToTheEndScreen() {
        var now = 1_700_000_000_000L
        val h = FakeToneEarHost(clock = { now })
        val state = ToneEarState(h)
        compose.setContent { LabTheme { ToneEarGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithText("tone-mate groups").assertExists()
        compose.onNodeWithTag("tone-ear-mates").assertTextContains("买 / 卖", substring = true)
        assertEquals(1, h.refreshed)
        click("tone-ear-mode-word")
        assertEquals("word", h.settings.mode)
        compose.mainClock.autoAdvance = false
        tap("tone-ear-start")
        assertEquals(ToneEarPhase.PLAY, state.phase)
        assertEquals("tone_ear.start" to mapOf("mode" to "word", "groups" to 6, "questions" to ToneEar.ROUND_SIZE, "offline" to false), h.tracked.first())

        // 1: right — the answer's clip played; a tap on the right choice moves on by itself.
        val first = assertNotNull(state.current)
        assertEquals("word", first.kind)
        assertEquals(ToneEarSamples.audio[first.answer.noteId] to 1f, h.played.first())
        tap("tone-ear-choice-${first.correct}")
        compose.onNodeWithTag("tone-ear-right").assertExists()
        compose.onNodeWithTag("tone-ear-tally").assertTextContains("✓ 1", substring = true)
        compose.mainClock.advanceTimeBy(TONE_EAR_RIGHT_ADVANCE_MS + 200)
        assertEquals(1, state.index)

        // 2: wrong — the answer and both words side by side; it waits for Next →, and comes back later.
        // He heard it again (once slowed down) before answering, 2.5 s after it showed.
        val second = assertNotNull(state.current)
        tap("tone-ear-replay")
        tap("tone-ear-slow")
        now += 2_500
        val wrong = (second.correct + 1) % second.choices.size
        tap("tone-ear-choice-$wrong")
        tap("tone-ear-replay") // after answering: not counted
        compose.onNodeWithTag("tone-ear-wrong").assertExists()
        compose.onNodeWithTag("tone-ear-side-by-side").performScrollTo()
        tap("tone-ear-side-1")
        assertEquals(ToneEarSamples.audio[second.choices[wrong].noteId] to 1f, h.played.last())
        assertEquals(1, h.misses)
        assertEquals(ToneEar.ROUND_SIZE + 1, state.questions.size)
        assertTrue(state.questions[2 + ToneEar.RETRY_GAP].retry)
        compose.mainClock.advanceTimeBy(TONE_EAR_RIGHT_ADVANCE_MS + 200)
        assertEquals(1, state.index) // a miss waits for Next →
        tap("tone-ear-next")
        assertEquals(2, state.index)
        compose.mainClock.advanceTimeBy(200)
        assertEquals(2, h.recorded.size)
        assertEquals(listOf(true, false), h.recorded.map { it.right })

        // Each answer is queued for upload with the device result's id, what played, the choices, the signals.
        assertEquals(h.recorded.map { it.id }, h.answers.map { it.id })
        val (a1, a2) = h.answers
        assertEquals(listOf("word", "word"), h.answers.map { it.mode })
        assertEquals(listOf(0, 2), h.answers.map { it.replays })
        assertEquals(listOf(false, true), h.answers.map { it.slow })
        assertEquals(listOf(0L, 2_500L), h.answers.map { it.ms_to_answer })
        assertEquals(a1.round_id, a2.round_id)
        assertEquals("lab", a2.client)
        assertEquals(780, a2.tz_offset_min)
        assertEquals(4, a2.seed)
        assertEquals(second.answer.hanzi, a2.hanzi)
        assertEquals(second.choices[wrong].hanzi, a2.picked_hanzi)
        assertEquals(second.choices[wrong].noteId, a2.picked_note_id)
        assertEquals(second.choices.map { it.pinyin }, a2.choices!!.map { it.pinyin })
        assertEquals(false, a2.legacy)
        assertEquals(0, h.uploads) // never during the round

        // ✕ ends the round: the end screen with the score, the miss, a new best.
        tap("tone-ear-end")
        compose.mainClock.advanceTimeBy(200)
        compose.onNodeWithTag("tone-ear-done").assertExists()
        compose.onNodeWithTag("tone-ear-score").assertTextContains("1")
        assertEquals(1, compose.onAllNodesWithTag("tone-ear-miss").fetchSemanticsNodes().size)
        compose.onNodeWithTag("tone-ear-new-best").assertExists()
        assertEquals(
            "tone_ear.finish" to mapOf("mode" to "word", "right" to 1, "total" to 2, "streak" to 1, "best" to true, "ended_early" to true),
            h.tracked.last(),
        )
        assertEquals(1, h.celebrated)
        assertEquals(1, h.uploads) // the round's answers go up once it's over
    }

    @Test
    fun withoutToneMatesItLeansOnWhichTones() {
        val few = ToneEarSamples.notes.filter { it.hanzi in setOf("你好", "谢谢", "时间") }
        val h = FakeToneEarHost(words = ToneEarWords(few, ToneEarSamples.audio), sentences = emptyList())
        val state = ToneEarState(h)
        compose.setContent { LabTheme { ToneEarGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithTag("tone-ear-few").assertExists()
        compose.onNodeWithTag("tone-ear-mode-word").assertIsNotEnabled()
        compose.onNodeWithTag("tone-ear-start").assertIsEnabled()
        state.start()
        assertTrue(state.questions.isNotEmpty())
        assertTrue(state.questions.all { it.kind == "tones" })
        assertEquals("mix", state.roundMode) // the Mix, drawing only Which tones? (nothing else to ask)
    }

    @Test
    fun withNoWordsTheStartIsOff() {
        val h = FakeToneEarHost(words = ToneEarWords(emptyList(), emptyMap()), sentences = emptyList())
        val state = ToneEarState(h)
        compose.setContent { LabTheme { ToneEarGame(state, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithTag("tone-ear-start").assertIsNotEnabled()
    }
}
