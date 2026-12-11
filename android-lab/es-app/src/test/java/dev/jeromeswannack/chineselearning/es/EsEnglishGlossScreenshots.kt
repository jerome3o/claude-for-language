package dev.jeromeswannack.chineselearning.es

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.ui.StudyActions
import dev.jeromeswannack.chineselearning.es.ui.StudyCardUi
import dev.jeromeswannack.chineselearning.es.ui.StudyScreen
import dev.jeromeswannack.chineselearning.es.ui.StudyUi
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A card her own Claude added (MCP es_add_cards) carries an English gloss: shown small under the Chinese
 * meaning on the back, never on the front. `./gradlew :es-app:recordRoborazziDebug` writes the shots.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class EsEnglishGlossScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val intervals = listOf("1 分钟", "6 分钟", "10 分钟", "2 天")

    private val read = StudyCardUi(
        cardType = CardTypes.HANZI_TO_MEANING,
        spanish = "empadronarse",
        meaning = "办理居住登记",
        english = "to register at the town hall",
        explanation = "自反动词：me empadrono, te empadronas…\n在西班牙租房后要去 el ayuntamiento（市政府）办理，很多手续都需要 el certificado de empadronamiento。\n常见错误：忘了 se——说 Voy a empadronarme。",
        sentence = "Mañana voy a empadronarme en el ayuntamiento.",
        hasAudio = true,
    )

    @Test fun readRevealedWithEnglish() = shoot("es-14-study-revealed-english") {
        StudyScreen(StudyUi(card = read, revealed = true, intervals = intervals, remaining = 9), StudyActions())
    }

    @Test fun sayItRevealedWithEnglish() = shoot("es-15-study-say-it-english") {
        val card = StudyCardUi(
            cardType = CardTypes.MEANING_TO_HANZI, spanish = "el abono", meaning = "交通月票", english = "travel pass",
            explanation = "阳性名词：el abono。\n马德里的 el abono transporte 每月充值。\n另外：abono 也指“肥料”。", sentence = "Tengo que recargar el abono.", hasAudio = true,
        )
        StudyScreen(StudyUi(card = card, revealed = true, intervals = listOf("1 分钟", "6 分钟", "3 天", "8 天"), remaining = 8), StudyActions())
    }

    @Test fun readRevealedWithEnglishDark() = shoot("es-16-study-revealed-english-dark", dark = true) {
        StudyScreen(StudyUi(card = read, revealed = true, intervals = intervals, remaining = 9), StudyActions())
    }

    @Test fun theGlossIsNotOnTheFront() {
        compose.setContent { LabTheme(dark = false) { StudyScreen(StudyUi(card = read, intervals = intervals, remaining = 9), StudyActions()) } }
        compose.onNodeWithTag("english-gloss", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test fun theGlossIsOnTheBack() {
        compose.setContent { LabTheme(dark = false) { StudyScreen(StudyUi(card = read, revealed = true, intervals = intervals, remaining = 9), StudyActions()) } }
        compose.onNodeWithTag("english-gloss", useUnmergedTree = true).assertIsDisplayed()
    }
}
