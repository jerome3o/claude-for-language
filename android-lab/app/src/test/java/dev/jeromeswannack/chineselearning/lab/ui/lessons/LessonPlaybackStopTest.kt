package dev.jeromeswannack.chineselearning.lab.ui.lessons

import android.content.Context
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.LessonSection
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.ui.study.VoiceRecorder
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * docs/AUDIO.md "Playback rules" — Jerome (Nov 2026): the answer a scramble plays went on over the next
 * exercise, and into the take when he tapped 🎤. Moving on stops every player; a conversation stops for good
 * (no next line after the gap); a recorder stops everything and nothing starts while it records.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class LessonPlaybackStopTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()

    private class Fake : PlaybackBus.Member {
        val stops = mutableListOf<PlaybackBus.Reason>()
        override fun stopForBus(reason: PlaybackBus.Reason) { stops += reason }
    }

    @Before fun clean() {
        PlaybackBus.resetForTests()
        context.getSharedPreferences("lab_lesson_progress", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @After fun reset() = PlaybackBus.resetForTests()

    @Test fun continueToTheNextExerciseStopsWhatIsPlaying() {
        val spec = CustomLessonSpec("Moving on", sections = listOf(LessonSection(exercises = listOf(LessonSamples.note, LessonSamples.choice))))
        val playing = Fake() // e.g. the note's example sentence still playing
        PlaybackBus.register(playing)
        compose.setContent {
            LabTheme { LessonPlayer("Moving on", "🧱", spec, ExerciseEnv(random = kotlin.random.Random(1)), PlayerContext.Homework, onComplete = {}, onEnd = {}) }
        }
        assertTrue(playing.stops.isEmpty())
        compose.onNodeWithText("Continue").performClick()
        compose.waitForIdle()
        compose.onNodeWithText(LessonSamples.choice.question).assertExists()
        assertEquals(listOf(PlaybackBus.Reason.MOVED_ON), playing.stops)
    }

    @Test fun aConversationStoppedByTheBusPlaysNoMoreLines() {
        val spec = CustomLessonSpec("Hotel", sections = listOf(LessonSection(exercises = listOf(LessonSamples.conversation))))
        val played = mutableListOf<String>()
        val env = ExerciseEnv(
            random = kotlin.random.Random(1),
            playLine = { clip, _ ->
                played += clip.text
                // The microphone opens while the first line plays (🎤): the line ends, and the conversation with it.
                if (played.size == 1) PlaybackBus.holdMic().close()
                true
            },
        )
        compose.setContent {
            LabTheme { LessonPlayer("Hotel", "💬", spec, env, PlayerContext.Homework, onComplete = {}, onEnd = {}) }
        }
        compose.mainClock.advanceTimeBy(5_000)
        compose.waitForIdle()
        assertEquals(listOf(LessonSamples.conversation.lines[0].hanzi), played)
    }

    @Test fun withoutAStopEveryLinePlays() {
        val spec = CustomLessonSpec("Hotel", sections = listOf(LessonSection(exercises = listOf(LessonSamples.conversation))))
        val played = mutableListOf<String>()
        val env = ExerciseEnv(random = kotlin.random.Random(1), playLine = { clip, _ -> played += clip.text; true })
        compose.setContent {
            LabTheme { LessonPlayer("Hotel", "💬", spec, env, PlayerContext.Homework, onComplete = {}, onEnd = {}) }
        }
        compose.mainClock.advanceTimeBy(5_000)
        compose.waitForIdle()
        assertEquals(LessonSamples.conversation.lines.map { it.hanzi }, played)
    }

    @Test fun aTakeStopsEveryPlayerAndNothingStartsUntilItEnds() {
        val playing = Fake()
        PlaybackBus.register(playing)
        val recorder = VoiceRecorder(context, CoroutineScope(Dispatchers.Unconfined))
        val started = recorder.start()
        assertEquals(listOf(PlaybackBus.Reason.MIC), playing.stops)
        if (started) {
            assertFalse(PlaybackBus.mayPlay())
            recorder.stop()?.delete()
        }
        // Stopped (or never started): the hold is gone.
        assertTrue(PlaybackBus.mayPlay())
        recorder.release()
    }

    @Test fun theLessonRecorderHoldsTheMicToo() {
        val playing = Fake()
        PlaybackBus.register(playing)
        val dir = File(context.cacheDir, "rec-test").apply { mkdirs() }
        val recorder = LessonRecorder(context, CoroutineScope(Dispatchers.Unconfined)) { File(dir, "take-${System.nanoTime()}.m4a") }
        val started = recorder.start()
        assertEquals(listOf(PlaybackBus.Reason.MIC), playing.stops)
        if (started) {
            assertFalse(PlaybackBus.mayPlay())
            recorder.stop()
        }
        assertTrue(PlaybackBus.mayPlay())
        recorder.release()
    }
}
