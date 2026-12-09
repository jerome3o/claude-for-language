package dev.jeromeswannack.chineselearning.es

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.ui.DueCounts
import dev.jeromeswannack.chineselearning.es.ui.HeardProblem
import dev.jeromeswannack.chineselearning.es.ui.HeardUi
import dev.jeromeswannack.chineselearning.es.ui.HomeActions
import dev.jeromeswannack.chineselearning.es.ui.HomeScreen
import dev.jeromeswannack.chineselearning.es.ui.HomeUi
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillDoneUi
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillPhase
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillPickActions
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillPickScreen
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillPickUi
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillPromptUi
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillResult
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillActions
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillScreen
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillStore
import dev.jeromeswannack.chineselearning.es.ui.drills.DrillUi
import dev.jeromeswannack.chineselearning.es.ui.drills.drillOutcome
import dev.jeromeswannack.chineselearning.es.ui.drills.drillResultUi
import dev.jeromeswannack.chineselearning.es.ui.drills.drillSetRows
import dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowActions
import dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowPhase
import dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowScreen
import dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowSentenceUi
import dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowUi
import dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer
import dev.jeromeswannack.chineselearning.lab.core.es.EsDrills
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 跟读 and 动词变位 (Chinese UI) at the Pixel Fold's folded size.
 * `./gradlew :es-app:recordRoborazziDebug` writes es-app/screenshots/<name>.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class ShadowDrillScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val sentence = ShadowSentenceUi("Me duele la garganta desde hace tres días.", "我喉咙痛了三天了。")
    private val base = ShadowUi(phase = ShadowPhase.READY, index = 2, total = 8, sentence = sentence)

    @Test fun home() = shoot("es-practice-01-home") {
        HomeScreen(HomeUi(due = DueCounts(new = 3, learning = 1, review = 6), reviewedToday = 9, syncLine = "已同步 · 刚刚", speakingDue = 4, shadowSentences = 37), HomeActions())
    }

    @Test fun shadowReady() = shoot("es-shadow-01-ready") { ShadowScreen(base, ShadowActions()) }

    @Test fun shadowHiddenText() = shoot("es-shadow-02-text-hidden-075") { ShadowScreen(base.copy(showText = false, speed = 0.75f), ShadowActions()) }

    @Test fun shadowPlaying() = shoot("es-shadow-03-playing") { ShadowScreen(base.copy(phase = ShadowPhase.PLAYING, playing = "model", thenRecord = true), ShadowActions()) }

    @Test fun shadowRecording() = shoot("es-shadow-04-recording") {
        ShadowScreen(base.copy(phase = ShadowPhase.RECORDING, levelOf = { 0.55f }, liveOf = { "me duele la garganta desde" }), ShadowActions())
    }

    @Test fun shadowCompare() = shoot("es-shadow-05-compare") {
        val said = "me duele la garganta desde tres días"
        val heard = HeardUi(text = said, check = EsAnswer.check(said, sentence.text))
        ShadowScreen(base.copy(phase = ShadowPhase.COMPARE, heard = heard, hasTake = true, playing = "both"), ShadowActions())
    }

    @Test fun shadowCompareOffline() = shoot("es-shadow-06-compare-offline") {
        ShadowScreen(base.copy(phase = ShadowPhase.COMPARE, heard = HeardUi(problem = HeardProblem.OFFLINE), hasTake = true, showText = false), ShadowActions())
    }

    @Test fun shadowDone() = shoot("es-shadow-07-done") { ShadowScreen(ShadowUi(phase = ShadowPhase.DONE, practised = 8, again = 3), ShadowActions()) }

    @Test fun shadowEmpty() = shoot("es-shadow-08-empty") { ShadowScreen(ShadowUi(phase = ShadowPhase.EMPTY), ShadowActions()) }

    @Test fun shadowCompareDark() = shoot("es-shadow-09-compare-dark", dark = true) {
        val said = "me duele la garganta desde hace tres días"
        ShadowScreen(base.copy(phase = ShadowPhase.COMPARE, heard = HeardUi(text = said, check = EsAnswer.check(said, sentence.text)), hasTake = true), ShadowActions())
    }

    // ---------------------------------------------------------------- 动词变位

    private val stats = mapOf(
        "pasado" to DrillStore.SetStats(best = 7, lastRight = 17, lastTotal = 22, lastAt = 1, runs = 3),
        "indefinido" to DrillStore.SetStats(best = 4, lastRight = 12, lastTotal = 20, lastAt = 1, runs = 1),
    )

    private fun item(id: String) = EsDrills.SETS.flatMap { it.items }.first { it.id == id }
    private fun prompt(id: String) = item(id).let { i -> DrillPromptUi(i.zh, i.verb, if (EsDrills.SETS.first { s -> i in s.items }.hideTense) null else i.tenseOf.zh) }
    private val run = DrillUi(setTitle = "简单过去时 vs 过去未完成时", index = 4, total = 22, streak = 3, prompt = prompt("pasado-2"), timer = 10)

    @Test fun drillPick() = shoot("es-drills-01-sets") { DrillPickScreen(DrillPickUi(drillSetRows(stats), 10), DrillPickActions()) }

    @Test fun drillPickOffline() = shoot("es-drills-02-sets-offline") { DrillPickScreen(DrillPickUi(drillSetRows(emptyMap()), 0, offline = true), DrillPickActions()) }

    @Test fun drillRecording() = shoot("es-drills-03-prompt-recording") {
        DrillScreen(run.copy(recording = true, timeLeft = { 0.62f }, levelOf = { 0.5f }, liveOf = { "de pequeña iba a casa de" }), DrillActions())
    }

    @Test fun drillRight() = shoot("es-drills-04-right") {
        val (r, c) = drillOutcome(EsTranscript.Text("de pequeña iba a casa de mi abuela todos los fines de semana", "live"), item("pasado-2"), false)!!
        DrillScreen(run.copy(phase = DrillPhase.RESULT, streak = 4, result = drillResultUi(item("pasado-2"), r, c)), DrillActions())
    }

    @Test fun drillOtherForm() = shoot("es-drills-05-other-form") {
        val (r, c) = drillOutcome(EsTranscript.Text("ayer iba al supermercado", "live"), item("pasado-1"), false)!!
        DrillScreen(run.copy(phase = DrillPhase.RESULT, streak = 0, prompt = prompt("pasado-1"), result = drillResultUi(item("pasado-1"), r, c)), DrillActions())
    }

    @Test fun drillSubjunctive() = shoot("es-drills-06-subjuntivo-recording") {
        DrillScreen(
            DrillUi(setTitle = "虚拟式现在时", index = 0, total = 20, prompt = prompt("subjuntivo-1"), timer = 10, recording = true, timeLeft = { 0.2f }, liveOf = { "espero que tengáis" }),
            DrillActions(),
        )
    }

    @Test fun drillSelfReveal() = shoot("es-drills-07-self-check") {
        DrillScreen(
            run.copy(phase = DrillPhase.SELF_REVEAL, selfMode = true, prompt = prompt("pasado-15"), result = drillResultUi(item("pasado-15"), DrillResult.SELF_WRONG, null), notice = "现在没网：说完后点「看答案」，自己判断说没说对。"),
            DrillActions(),
        )
    }

    @Test fun drillDone() = shoot("es-drills-08-done") {
        val missed = listOf("pasado-1", "pasado-13", "pasado-20").map { item(it).zh to EsDrills.sentence(item(it)) }
        DrillScreen(DrillUi(setTitle = "简单过去时 vs 过去未完成时", phase = DrillPhase.DONE, done = DrillDoneUi(19, 22, 9, missed)), DrillActions())
    }

    @Test fun drillNoPronoun() = shoot("es-drills-10-no-pronoun") {
        val (r, c) = drillOutcome(EsTranscript.Text("lo importante es que divirtáis", "live"), item("subjuntivo-17"), false)!!
        DrillScreen(
            DrillUi(setTitle = "虚拟式现在时", phase = DrillPhase.RESULT, index = 6, total = 20, prompt = prompt("subjuntivo-17"), timer = 10, result = drillResultUi(item("subjuntivo-17"), r, c)),
            DrillActions(),
        )
    }

    @Test fun drillOtherFormDark() = shoot("es-drills-09-other-form-dark", dark = true) {
        val (r, c) = drillOutcome(EsTranscript.Text("ayer me levanto a las siete", "live"), item("pasado-15"), false)!!
        DrillScreen(run.copy(phase = DrillPhase.RESULT, streak = 0, prompt = prompt("pasado-15"), result = drillResultUi(item("pasado-15"), r, c)), DrillActions())
    }
}
