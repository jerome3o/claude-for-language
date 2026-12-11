package dev.jeromeswannack.chineselearning.lab.data.audiolessons

import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSayPoint
import dev.jeromeswannack.chineselearning.lab.core.SayExample
import dev.jeromeswannack.chineselearning.lab.core.SayPointProgress
import dev.jeromeswannack.chineselearning.lab.core.SayRange
import dev.jeromeswannack.chineselearning.lab.core.SayVerdict
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Say it back in the Lab app (docs/AUDIO_LESSONS.md): the engine's hands-free runner with a fake player, fake
 * sounds and a fake microphone — the lesson stops at a turn, listens, dings / buzzes, plays the model again,
 * praises and carries on from the end of the turn's pause; silence re-prompts once then moves on; offline is one
 * notice and plain pauses; anything he does himself ends the turn and closes the microphone; progress is saved.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class HandsFreeTest {
    private class FakeAudio : HandsFreeAudio {
        val calls = mutableListOf<String>()
        override var positionMs = 0L
        override var isPlaying = false
        override val speed = 1.0
        override fun pause() { calls += "pause"; isPlaying = false }
        override fun play() { calls += "play@$positionMs"; isPlaying = true }
        override fun seekTo(ms: Long) { calls += "seek $ms"; positionMs = ms }
    }

    private class FakeSounds(val log: MutableList<String>) : HandsFreeSounds {
        override suspend fun turnChime() { log += "chime" }
        override suspend fun ding() { log += "ding" }
        override suspend fun buzz() { log += "buzz" }
        override suspend fun praise() { log += "很好" }
        override suspend fun notice() { log += "notice" }
        override suspend fun thinking() { log += "thinking" }
    }

    private class FakeJudge(val log: MutableList<String>) : HandsFreeJudge {
        val verdicts = ArrayDeque<SayVerdict>()
        var speaks = true
        override suspend fun judge(lessonId: String, index: Int, said: String): SayVerdict { log += "judge $said"; return verdicts.removeFirstOrNull() ?: SayVerdict(null) }
        override suspend fun speak(text: String): Boolean { log += "say $text"; return speaks }
    }

    private class FakeMic(val log: MutableList<String>) : HandsFreeMic {
        val takes = ArrayDeque<TakeOutcome>()
        var blockedWhy: String? = null
        var open = false
        var text: ((String) -> Unit)? = null
        override fun start(onText: (String) -> Unit, onVoice: () -> Unit): Boolean { log += "mic"; open = true; text = onText; return true }
        override suspend fun finish(): TakeOutcome { open = false; return takes.removeFirstOrNull() ?: TakeOutcome.Silence }
        override fun cancel() { if (open) log += "mic cancelled"; open = false }
        override fun blocked(): String? = blockedWhy
    }

    private class MemStore : HandsFree.Store {
        override var off = false
        val saved = HashMap<String, List<SayPointProgress>>()
        override fun progress(id: String, version: String?, points: Int) = saved["$id/$version"]
        override fun save(id: String, version: String?, progress: List<SayPointProgress>) { saved["$id/$version"] = progress }
    }

    private val points = listOf(
        AudioLessonSayPoint(0, atMs = 10_000, resumeMs = 14_000, modelStartMs = 8_000, modelEndMs = 10_000, hanzi = "我打算去爬山。", english = "I'm planning to go hiking.", times = 2, maxTries = 3, listenMs = 2000),
        AudioLessonSayPoint(1, atMs = 30_000, resumeMs = 34_000, modelStartMs = 34_000, modelEndMs = 36_000, hanzi = "周末快乐。", times = 1, maxTries = 1, listenMs = 2000),
    )

    private class Rig(scope: TestScope, store: MemStore = MemStore()) {
        val log = mutableListOf<String>()
        val judged = mutableListOf<String>()
        val audio = FakeAudio()
        val mic = FakeMic(log)
        val judge = FakeJudge(judged)
        val store = store
        val hf = HandsFree(scope.backgroundScope, audio, FakeSounds(log), mic, store, now = { scope.testScheduler.currentTime }, judge = judge)
    }

    /** An open question ("respond"): the examples are after the pause. */
    private val respondPoints = listOf(
        AudioLessonSayPoint(
            0, atMs = 10_000, resumeMs = 18_000, modelStartMs = 19_000, modelEndMs = 21_000, check = "respond", hanzi = "我周末去爬山了。",
            times = 1, maxTries = 2, listenMs = 2000, question = "你周末做了什么？", expect = "says what they did at the weekend",
            examples = listOf(SayExample("我周末去爬山了。"), SayExample("我周末在家看书了。")),
            exampleRanges = listOf(SayRange(19_000, 21_000), SayRange(21_700, 24_000)),
        ),
    )

    private fun TestScope.rig(store: MemStore = MemStore()) = Rig(this, store).also { it.hf.load("al1", "v1", points, "composed") }

    @Test fun rightWrongRightPassesThenCarriesOn() = runTest(StandardTestDispatcher()) {
        val r = rig()
        assertTrue(r.hf.ui.value.on)
        r.mic.takes += listOf(TakeOutcome.Text("我打算去爬山"), TakeOutcome.Text("我打算去吃饭"), TakeOutcome.Text("我打蒜去爬山。"))
        r.audio.isPlaying = true
        r.hf.onPosition(9_800, true)
        r.hf.onPosition(10_050, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertEquals(listOf("chime", "mic", "ding", "mic", "buzz", "mic", "ding", "很好"), r.log)
        // Paused at the turn, the model played from the file after the wrong take, then on from the end of the pause.
        assertEquals(listOf("pause", "seek 8000", "play@8000", "pause", "seek 14000", "play@14000"), r.audio.calls)
        val ui = r.hf.ui.value
        assertNull(ui.point)
        assertEquals(listOf(true, false), ui.done)
        assertEquals("1 / 2 right first time", ui.summary.line)
        assertEquals(SayPointProgress(2, 3, "right", true, "passed"), r.store.saved["al1/v1"]!![0].copy(last = null))
        assertEquals(true, r.store.saved["al1/v1"]!![0].last?.ok)
    }

    @Test fun respondAsksTheJudgeSaysTheBetterVersionThenCarriesOn() = runTest(StandardTestDispatcher()) {
        val r = Rig(this).also { it.hf.load("al2", "v1", respondPoints, "composed") }
        r.mic.takes += listOf(TakeOutcome.Text("我明天去爬山"), TakeOutcome.Text("我周末跟朋友吃饭"))
        r.judge.verdicts += listOf(
            SayVerdict(false, "That's about tomorrow.", "我周末去爬山了。", "Wǒ zhōumò qù páshān le."),
            SayVerdict(true, "Answers the question.", "我周末跟朋友吃饭了。"),
        )
        r.hf.onPosition(9_900, true)
        r.hf.onPosition(10_100, true)
        advanceTimeBy(60_000)
        assertEquals(listOf("chime", "mic", "thinking", "buzz", "mic", "thinking", "ding", "很好"), r.log)
        assertEquals(listOf("judge 我明天去爬山", "say 我周末去爬山了。", "judge 我周末跟朋友吃饭", "say 更自然的说法：我周末跟朋友吃饭了。"), r.judged)
        // No model from the file (the better version was spoken), then on from the end of the pause.
        assertEquals(listOf("pause", "seek 18000", "play@18000"), r.audio.calls)
        val saved = r.store.saved["al2/v1"]!![0]
        assertEquals("passed", saved.outcome)
        assertEquals("wrong", saved.first)
        assertEquals("我周末跟朋友吃饭了。", saved.last?.betterZh)
    }

    @Test fun respondUnjudgedOrUnspokenPlaysAnExampleFromTheFile() = runTest(StandardTestDispatcher()) {
        val r = Rig(this).also { it.hf.load("al2", "v1", respondPoints, "composed") }
        r.judge.speaks = false
        r.mic.takes += listOf(TakeOutcome.Text("我周末去游泳"), TakeOutcome.Text("我周末看电视"))
        // ✕ with a better version that can't be spoken (offline TTS): the first example; then the judge can't answer: unjudged.
        r.judge.verdicts += SayVerdict(false, "Say what you did.", "我周末去游泳了。")
        r.hf.onPosition(9_900, true)
        r.hf.onPosition(10_100, true)
        advanceTimeBy(60_000)
        assertEquals(listOf("chime", "mic", "thinking", "buzz", "mic", "thinking"), r.log)
        // The first example after the miss, the second (take 2) for the unjudged answer, then on.
        assertEquals(listOf("pause", "seek 19000", "play@19000", "pause", "seek 21700", "play@21700", "pause", "seek 18000", "play@18000"), r.audio.calls)
        val saved = r.store.saved["al2/v1"]!![0]
        assertEquals("passed", saved.outcome)
        assertEquals("unjudged", saved.last?.state)
        assertEquals(1, r.hf.ui.value.summary.points)
    }

    @Test fun silenceRepromptsOnceThenMovesOn() = runTest(StandardTestDispatcher()) {
        val r = rig()
        r.mic.takes += listOf(TakeOutcome.Silence, TakeOutcome.Silence)
        r.hf.onPosition(9_900, true)
        r.hf.onPosition(10_100, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertEquals(listOf("chime", "mic", "chime", "mic"), r.log)
        assertEquals(listOf("pause", "seek 8000", "play@8000", "pause", "seek 14000", "play@14000"), r.audio.calls)
        assertEquals("skipped", r.store.saved["al1/v1"]!![0].outcome)
    }

    @Test fun aWrongLastTakeGivesUpWithTheModelAfterThePause() = runTest(StandardTestDispatcher()) {
        val r = rig()
        r.mic.takes += TakeOutcome.Text("你好")
        r.hf.onPosition(29_900, true)
        r.hf.onPosition(30_100, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertEquals(listOf("chime", "mic", "buzz"), r.log)
        // model_before false: the model is the answer after the pause.
        assertEquals(listOf("pause", "seek 34000", "play@34000", "pause", "seek 34000", "play@34000"), r.audio.calls)
        assertEquals("gave_up", r.store.saved["al1/v1"]!![1].outcome)
    }

    @Test fun offlineIsOneNoticeAndPlainPauses() = runTest(StandardTestDispatcher()) {
        val r = rig()
        r.mic.blockedWhy = "offline"
        r.hf.onPosition(9_900, true)
        r.hf.onPosition(10_100, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertEquals(listOf("chime", "notice"), r.log)
        assertEquals(HandsFree.NOTICE_LINE, r.hf.ui.value.notice)
        assertEquals(listOf("pause", "seek 14000", "play@14000"), r.audio.calls)
        // The next turn: no stop, no second notice.
        r.audio.calls.clear()
        r.hf.onPosition(29_900, true)
        r.hf.onPosition(30_100, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertTrue(r.audio.calls.isEmpty())
        assertEquals(listOf("chime", "notice"), r.log)
        // Back online: turns again.
        r.mic.blockedWhy = null
        r.hf.available()
        assertNull(r.hf.ui.value.notice)
    }

    @Test fun anythingHeDoesEndsTheTurnAndClosesTheMicrophone() = runTest(StandardTestDispatcher()) {
        val r = rig()
        r.hf.onPosition(9_900, true)
        r.hf.onPosition(10_100, true)
        advanceTimeBy(500) // listening
        assertTrue(r.mic.open)
        assertEquals(HandsFree.LISTENING, r.hf.ui.value.phase)
        r.hf.interrupt()
        assertFalse(r.mic.open)
        assertNull(r.hf.ui.value.turn)
        assertFalse(r.hf.busy)
        // Skip from another turn: on from its end.
        r.hf.onPosition(29_900, true)
        r.hf.onPosition(30_100, true)
        advanceTimeBy(500)
        r.hf.skip()
        assertFalse(r.mic.open)
        assertEquals("seek 34000", r.audio.calls[r.audio.calls.size - 2])
        assertEquals("play@34000", r.audio.calls.last())
    }

    @Test fun aSeekNeverStartsATurnAndOffMeansPassive() = runTest(StandardTestDispatcher()) {
        val r = rig()
        r.hf.onPosition(2_000, true)
        r.hf.onPosition(12_000, true) // a seek across the point
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertTrue(r.log.isEmpty())
        r.hf.setOn(false)
        assertTrue(r.store.off)
        r.hf.onPosition(29_900, true)
        r.hf.onPosition(30_100, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertTrue(r.log.isEmpty())
        assertFalse(r.hf.ui.value.on)
    }

    @Test fun progressIsKeptPerFileVersionAndPractiseAgainOpensIt() = runTest(StandardTestDispatcher()) {
        val store = MemStore()
        store.saved["al1/v1"] = listOf(SayPointProgress(2, 2, "right", true, "passed"), SayPointProgress())
        val r = rig(store)
        assertEquals(listOf(true, false), r.hf.ui.value.done)
        // A done point is passed through.
        r.hf.onPosition(9_900, true)
        r.hf.onPosition(10_100, true)
        advanceTimeBy(60_000) // the turn runs in the background scope (advanceUntilIdle skips it)
        assertTrue(r.log.isEmpty())
        r.hf.practiseAgain()
        assertEquals(listOf(false, false), r.hf.ui.value.done)
        // Another file version starts afresh.
        r.hf.load("al1", "v2", points, "composed")
        assertEquals(listOf(false, false), r.hf.ui.value.done)
    }
}
