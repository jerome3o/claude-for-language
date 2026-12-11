package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.api.CharScoreDto
import dev.jeromeswannack.chineselearning.lab.data.api.PronunciationAssessDto
import dev.jeromeswannack.chineselearning.lab.data.study.StudyDayStore
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config as RoboConfig
import java.time.Duration
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

/**
 * The tone check of a spoken answer (docs/STUDY_SESSION.md "Tone check"; the web's toneCheck.test.ts): the take goes to
 * the check the moment it ends, against the card's word; the answer never waits for it; a flagged tone is judged
 * under the phone's mode; slow / failing / offline → "not checked"; Off → nothing is sent.
 */
@RunWith(RobolectricTestRunner::class)
@RoboConfig(sdk = [34], application = LabApp::class)
class ToneCheckFlowTest {
    private lateinit var app: LabApp
    private val fake = SpokenAnswerTest.FakeTranscription().apply { live = "只有" }
    private var calls = mutableListOf<String>()
    private var sentTones = mutableListOf<String>()
    private var answer: suspend () -> PronunciationAssessDto = {
        PronunciationAssessDto(true, "Success", 90.0, listOf(CharScoreDto("只", 81.0, "None", true), CharScoreDto("有", 97.0, "None", true)))
    }

    @Before
    fun setUp() = runBlocking {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = null
        app.prefs.budget = StudyBudget(5, 0)
        app.prefs.toneCheck = ToneCheck.FUSSY
        StudyPrefs.get(app).spokenSkipReview = true
        StudyDayStore.forTest(app, ZoneId.systemDefault())
        online(true)
        val dao = app.repo.dao
        dao.upsertDecks(listOf(DeckEntity("d1", "Words", null, 20, 20, 1, "2026-01-01T00:00:00.000Z")))
        dao.upsertNotes(listOf(NoteEntity("n1", "d1", "只有", "zhǐyǒu", "only", null, null, null, null, null, null, null, null, null)))
        dao.insertCardsIfMissing(listOf(CardEntity("c1", "n1", "d1", "meaning_to_hanzi")))
        Unit
    }

    private fun online(on: Boolean) {
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as MutableStateFlow<Boolean>).value = on
    }

    private fun idleFor(ms: Long) = shadowOf(android.os.Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    private fun session(): StudyViewModel {
        val vm = StudyViewModel(
            app, null,
            newRecorder = { scope -> SpokenAnswerTest.FakeRecorder(app, scope) },
            newSpokenTranscription = fake,
            newToneCheck = { _, _, reference, mode, tones -> calls += "$reference/$mode"; sentTones += tones; answer() },
        )
        return dev.jeromeswannack.chineselearning.lab.testing.awaitOnMain(describe = { "no card: ${vm.ui.value}" }) {
            vm.takeIf { it.ui.value.phase is StudyPhase.Showing }
        }
    }

    private fun waitFor(what: String, cond: () -> Boolean) {
        repeat(300) {
            idleFor(20)
            if (cond()) return
            Thread.sleep(10)
        }
        error("timed out waiting for $what")
    }

    private fun StudyViewModel.tone(): ToneCheckUi? = ui.value.extras.spoken.result?.takePath?.let { ui.value.extras.toneChecks[it] }

    @Test
    fun aFlaggedToneIsJudgedUnderTheModeAndKeptWithTheTake() {
        val vm = session()
        vm.startSpokenAnswer()
        vm.stopSpokenAnswer()
        waitFor("the answer and its check") { vm.tone()?.status == "done" }
        assertEquals(listOf("只有/fussy"), calls)
        assertEquals(listOf("3 3"), sentTones, "the expected tones from the card's pinyin go with the take")
        val t = vm.tone()!!
        assertEquals(false, t.result!!.pass)
        assertEquals(listOf("tone", null), t.result!!.chars.map { it.issue })
        assertEquals("只有", vm.ui.value.extras.spoken.result!!.text, "the answer itself is the transcript, unchanged")
    }

    @Test
    fun aNeutralToneIsNeverAToneProblem() = runBlocking {
        app.repo.dao.upsertNotes(listOf(NoteEntity("n1", "d1", "只有", "zhǐyou", "only", null, null, null, null, null, null, null, null, null)))
        answer = { PronunciationAssessDto(true, "Success", 90.0, listOf(CharScoreDto("只", 95.0, "None", false), CharScoreDto("有", 82.0, "None", true, 95.0, 60.0, 3))) }
        val vm = session()
        vm.startSpokenAnswer()
        vm.stopSpokenAnswer()
        waitFor("the check") { vm.tone()?.status == "done" }
        assertEquals(listOf("3 5"), sentTones)
        val t = vm.tone()!!
        assertEquals(true, t.result!!.pass, "有 written neutral here: Azure's lexicon tone loses to the card's pinyin")
        assertEquals(listOf(85, 80), t.result!!.chars.map { it.line })
    }

    @Test
    fun slowFailingOrOfflineIsNotChecked() {
        answer = { delay(10_000); error("never") }
        var vm = session()
        vm.startSpokenAnswer()
        vm.stopSpokenAnswer()
        waitFor("the answer") { vm.ui.value.extras.spoken.result != null }
        assertEquals("checking", vm.tone()?.status, "the answer lands while the check is still out")
        idleFor(ToneCheck.TIMEOUT_MS + 200)
        waitFor("timeout") { vm.tone()?.status == "unchecked" }
        assertEquals("timeout", vm.tone()!!.reason)

        answer = { error("502") }
        vm = session()
        vm.startSpokenAnswer()
        vm.stopSpokenAnswer()
        waitFor("failed") { vm.tone()?.status == "unchecked" }
        assertEquals("failed", vm.tone()!!.reason)
    }

    @Test
    fun offIsNeverSent() {
        app.prefs.toneCheck = ToneCheck.OFF
        val vm = session()
        vm.startSpokenAnswer()
        vm.stopSpokenAnswer()
        waitFor("the answer") { vm.ui.value.extras.spoken.result != null }
        assertNotNull(vm.ui.value.extras.spoken.result)
        assertEquals(null, vm.tone())
        assertEquals(emptyList(), calls)
    }
}
