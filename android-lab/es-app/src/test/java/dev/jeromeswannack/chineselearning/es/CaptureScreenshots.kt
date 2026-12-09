package dev.jeromeswannack.chineselearning.es

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.ui.DueCounts
import dev.jeromeswannack.chineselearning.es.ui.HomeActions
import dev.jeromeswannack.chineselearning.es.ui.HomeScreen
import dev.jeromeswannack.chineselearning.es.ui.HomeUi
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureInputActions
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureInputScreen
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureInputUi
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureRowState
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureRowUi
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureZh
import dev.jeromeswannack.chineselearning.es.ui.capture.CapturesActions
import dev.jeromeswannack.chineselearning.es.ui.capture.CapturesScreen
import dev.jeromeswannack.chineselearning.es.ui.capture.CapturesUi
import dev.jeromeswannack.chineselearning.es.ui.capture.UnsaidHomeUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 「我没说出口的话」screens (Chinese UI) at the Pixel Fold's folded size, plus their taps.
 * `./gradlew :es-app:recordRoborazziDebug` writes es-app/screenshots/<name>.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class CaptureScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val pharmacy = CaptureRowUi(
        id = "c1", text = "想跟药剂师说我对青霉素过敏", state = CaptureRowState.READY,
        spanish = "Perdone, soy alérgica a la penicilina.",
        explanation = "ser alérgico a = 对……过敏（女性说 alérgica）。\nPerdone 用 usted，对药剂师、医生这样说更礼貌。\n也可以说：Tengo alergia a la penicilina.",
        hasAudio = true, whenLabel = "今天", expanded = true,
    )
    private val landlord = CaptureRowUi(id = "c2", text = "想问房东暖气什么时候能修好", state = CaptureRowState.PENDING, whenLabel = "今天")
    private val offline = CaptureRowUi(id = "c3", text = "想说我已经在网上预约了", state = CaptureRowState.LOCAL, whenLabel = "今天")
    private val queue = CaptureRowUi(
        id = "c4", text = "想问后面还有人排队吗", state = CaptureRowState.READY, spanish = "¿Quién es el último?",
        hasAudio = true, whenLabel = "昨天",
    )
    private val card = CaptureRowUi(
        id = "c5", text = "想说我用卡付", state = CaptureRowState.READY, spanish = "Pago con tarjeta, ¿vale?",
        hasAudio = true, used = true, whenLabel = "3 天前",
    )

    @Test fun homeWithPrompt() = shoot("es-20-home-unsaid") {
        HomeScreen(
            HomeUi(
                due = DueCounts(new = 1, learning = 0, review = 7), reviewedToday = 0, syncLine = "已同步 · 刚刚",
                unsaid = UnsaidHomeUi(today = 1, waiting = 1, used = 4, streak = 3, toAsk = listOf(queue)),
            ),
            HomeActions(),
        )
    }

    @Test fun captureTyped() = shoot("es-21-capture-typed") {
        CaptureInputScreen(CaptureInputUi(text = "想跟药剂师说我对青霉素过敏，但是不知道“过敏”怎么说"), CaptureInputActions())
    }

    @Test fun captureRecording() = shoot("es-22-capture-recording") {
        CaptureInputScreen(CaptureInputUi(recording = true, recordSeconds = 7), CaptureInputActions())
    }

    @Test fun captureRecordedOffline() = shoot("es-23-capture-recorded-offline") {
        CaptureInputScreen(CaptureInputUi(recordingKept = true), CaptureInputActions())
    }

    @Test fun capturesList() = shoot("es-24-captures-today") {
        CapturesScreen(
            CapturesUi(today = listOf(pharmacy, landlord, offline), earlier = listOf(queue, card), toAsk = listOf(queue), usedCount = 4, streak = 3, notice = CaptureZh.SAVED),
            CapturesActions(),
        )
    }

    @Test fun capturesEmpty() = shoot("es-25-captures-empty") {
        CapturesScreen(CapturesUi(), CapturesActions())
    }

    @Test fun capturesFailedAndDeleting() = shoot("es-26-captures-failed-delete") {
        val failed = CaptureRowUi(id = "c6", text = "想跟老板说我明天请假", state = CaptureRowState.FAILED, whenLabel = "今天", problem = "没能生成西语说法，请点「重试」。")
        CapturesScreen(CapturesUi(today = listOf(failed, pharmacy), confirmDelete = "c1", usedCount = 0), CapturesActions())
    }

    @Test fun capturesDark() = shoot("es-27-captures-dark", dark = true) {
        CapturesScreen(CapturesUi(today = listOf(pharmacy, landlord), earlier = listOf(card), usedCount = 1, streak = 1), CapturesActions())
    }

    @Test fun saveNeedsWordsOrARecording() {
        var saved = 0
        val ui = androidx.compose.runtime.mutableStateOf(CaptureInputUi(text = ""))
        compose.setContent {
            LabTheme { CaptureInputScreen(ui.value, CaptureInputActions(onSave = { saved++ })) }
        }
        compose.onNodeWithTag("capture-save").assertIsNotEnabled()
        ui.value = CaptureInputUi(recordingKept = true)
        compose.onNodeWithTag("capture-save").assertIsEnabled()
        ui.value = CaptureInputUi(text = "我想说谢谢")
        compose.onNodeWithTag("capture-save").assertIsEnabled().performClick()
        assertEquals(1, saved)
    }

    @Test fun thePromptTicksAndPutsOff() {
        val used = mutableListOf<String>()
        val later = mutableListOf<String>()
        compose.setContent {
            LabTheme {
                HomeScreen(
                    HomeUi(due = DueCounts(0, 0, 0), unsaid = UnsaidHomeUi(toAsk = listOf(queue))),
                    HomeActions(onCaptureUsed = { used += it }, onCaptureNotYet = { later += it }),
                )
            }
        }
        compose.onNodeWithText(CaptureZh.USED).performClick()
        compose.onNodeWithText(CaptureZh.NOT_YET).performClick()
        assertEquals(listOf("c4"), used)
        assertEquals(listOf("c4"), later)
    }
}
