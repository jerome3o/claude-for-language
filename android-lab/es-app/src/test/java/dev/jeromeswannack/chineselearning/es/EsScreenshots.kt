package dev.jeromeswannack.chineselearning.es

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.ui.DueCounts
import dev.jeromeswannack.chineselearning.es.ui.HomeActions
import dev.jeromeswannack.chineselearning.es.ui.HomeScreen
import dev.jeromeswannack.chineselearning.es.ui.HomeUi
import dev.jeromeswannack.chineselearning.es.ui.SettingsActions
import dev.jeromeswannack.chineselearning.es.ui.SettingsScreen
import dev.jeromeswannack.chineselearning.es.ui.SettingsUi
import dev.jeromeswannack.chineselearning.es.ui.SignInScreen
import dev.jeromeswannack.chineselearning.es.ui.StudyActions
import dev.jeromeswannack.chineselearning.es.ui.StudyCardUi
import dev.jeromeswannack.chineselearning.es.ui.StudyScreen
import dev.jeromeswannack.chineselearning.es.ui.StudyUi
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Roborazzi shots of the Spanish app's screens (Chinese UI) at the Pixel Fold's folded size.
 * `./gradlew :es-app:recordRoborazziDebug` writes es-app/screenshots/<name>.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class EsScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val read = StudyCardUi(
        cardType = CardTypes.HANZI_TO_MEANING,
        spanish = "la cita previa",
        meaning = "预约（去政府部门、医院办事前要先预约）",
        explanation = "cita = 约会、预约；previa = 事先的。\n在西班牙办居留、看家庭医生、办登记，几乎都要先 pedir cita previa（申请预约）。\n常见错误：说成 la reserva——reserva 用于餐厅、酒店。",
        sentence = "Tengo cita previa en el centro de salud a las diez.",
        hasAudio = true,
    )
    private val intervals = listOf("1 分钟", "6 分钟", "10 分钟", "2 天")

    @Test fun signIn() = shoot("es-01-sign-in") { SignInScreen(error = null, onSignIn = {}) }

    @Test fun signInError() = shoot("es-02-sign-in-not-es") { SignInScreen(error = Zh.SIGN_IN_NOT_ES, onSignIn = {}) }

    @Test fun home() = shoot("es-03-home") {
        HomeScreen(HomeUi(due = DueCounts(new = 3, learning = 2, review = 9), reviewedToday = 6, syncLine = "已同步 · 2 分钟前"), HomeActions())
    }

    @Test fun homeDone() = shoot("es-04-home-all-done") {
        HomeScreen(HomeUi(due = DueCounts(0, 0, 0), reviewedToday = 21, syncLine = "已同步 · 刚刚 · 3 条待上传"), HomeActions())
    }

    @Test fun homeEmptySignedOut() = shoot("es-05-home-empty-signed-out") {
        HomeScreen(HomeUi(due = null, syncLine = "还没有同步", signedOut = true), HomeActions())
    }

    @Test fun studyFront() = shoot("es-06-study-front") { StudyScreen(StudyUi(card = read, intervals = intervals, remaining = 14), StudyActions()) }

    @Test fun studyRevealed() = shoot("es-07-study-revealed") {
        StudyScreen(StudyUi(card = read, revealed = true, intervals = intervals, remaining = 14), StudyActions())
    }

    @Test fun studyMeaningToSpanish() = shoot("es-08-study-say-it-revealed") {
        val card = StudyCardUi(
            cardType = CardTypes.MEANING_TO_HANZI, spanish = "el móvil", meaning = "手机",
            explanation = "西班牙说 el móvil；拉美多说 el celular。", sentence = "Me he dejado el móvil en casa.", hasAudio = true,
        )
        StudyScreen(StudyUi(card = card, revealed = true, intervals = listOf("1 分钟", "6 分钟", "3 天", "8 天"), remaining = 13), StudyActions())
    }

    @Test fun studyListening() = shoot("es-09-study-listening") {
        val card = StudyCardUi(cardType = CardTypes.AUDIO_TO_HANZI, spanish = "empadronarse", meaning = "办理居住登记（在市政府登记住址）", hasAudio = true)
        StudyScreen(StudyUi(card = card, intervals = intervals, remaining = 12), StudyActions())
    }

    @Test fun studyDone() = shoot("es-10-study-done") { StudyScreen(StudyUi(done = true), StudyActions()) }

    @Test fun settings() = shoot("es-11-settings") {
        SettingsScreen(
            SettingsUi(name = "测试学员", email = "learner@example.com", version = "0.12", syncLine = "已同步 · 刚刚", debugStatus = "已发送：48 张卡片 · 120 次复习"),
            SettingsActions(),
        )
    }

    @Test fun settingsSignOutAsk() = shoot("es-12-settings-sign-out-unsynced") {
        SettingsScreen(SettingsUi(name = "测试学员", email = "learner@example.com", version = "0.12", syncLine = "同步失败：没有网络连接，联网后再试。 · 3 条待上传", confirmSignOut = 3), SettingsActions())
    }

    @Test fun homeDark() = shoot("es-13-home-dark", dark = true) {
        HomeScreen(HomeUi(due = DueCounts(new = 3, learning = 0, review = 5), reviewedToday = 0, syncLine = "已同步 · 1 小时前"), HomeActions())
    }
}
