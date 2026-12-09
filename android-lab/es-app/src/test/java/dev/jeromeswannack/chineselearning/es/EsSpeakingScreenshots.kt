package dev.jeromeswannack.chineselearning.es

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.ui.DueCounts
import dev.jeromeswannack.chineselearning.es.ui.HeardProblem
import dev.jeromeswannack.chineselearning.es.ui.HeardUi
import dev.jeromeswannack.chineselearning.es.ui.HomeActions
import dev.jeromeswannack.chineselearning.es.ui.HomeScreen
import dev.jeromeswannack.chineselearning.es.ui.HomeUi
import dev.jeromeswannack.chineselearning.es.ui.SpeakPhase
import dev.jeromeswannack.chineselearning.es.ui.SpeakUi
import dev.jeromeswannack.chineselearning.es.ui.StudyActions
import dev.jeromeswannack.chineselearning.es.ui.StudyCardUi
import dev.jeromeswannack.chineselearning.es.ui.StudyScreen
import dev.jeromeswannack.chineselearning.es.ui.StudyUi
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 口语卡片 (the Chinese → Spanish speaking card) at the Pixel Fold's folded size, Chinese UI:
 * `./gradlew :es-app:recordRoborazziDebug` writes es-app/screenshots/es-speak-*.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class EsSpeakingScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val throat = StudyCardUi(
        cardType = CardTypes.MEANING_TO_HANZI,
        spanish = "Me duele la garganta desde hace tres días.",
        meaning = "告诉医生你喉咙痛了三天",
        explanation = "me duele = 我（某处）疼，主语是疼的部位：me duele la garganta。\ndesde hace + 时间 = 已经……了（到现在还在）。\n常见错误：说成 tengo dolor garganta——要说 tengo dolor de garganta，或者直接用 me duele。",
        sentence = "Doctora, me duele la garganta desde hace tres días y tengo un poco de fiebre.",
        hasAudio = true,
    )
    private val intervals = listOf("1 分钟", "6 分钟", "10 分钟", "2 天")

    private fun heard(said: String, card: StudyCardUi = throat) = HeardUi(text = said, check = EsAnswer.check(said, card.spanish))

    @Test fun front() = shoot("es-speak-01-front") {
        StudyScreen(StudyUi(card = throat, intervals = intervals, remaining = 8), StudyActions())
    }

    @Test fun recording() = shoot("es-speak-02-recording-live-words") {
        StudyScreen(StudyUi(card = throat, intervals = intervals, remaining = 8, speak = SpeakUi(phase = SpeakPhase.RECORDING, level = 0.55f, live = "Me duele la garganta desde")), StudyActions())
    }

    private val pharmacy = StudyCardUi(
        cardType = CardTypes.MEANING_TO_HANZI, spanish = "¿Me podría decir dónde está la farmacia?", meaning = "礼貌地问路人：药店在哪儿？",
        explanation = "¿Me podría decir…? = 您能告诉我……吗？比 ¿Dónde está…? 更礼貌，问陌生人时用。", hasAudio = true,
    )

    @Test fun rightWithAccent() = shoot("es-speak-03-right-accent") {
        StudyScreen(
            StudyUi(card = pharmacy, revealed = true, intervals = intervals, remaining = 8, speak = SpeakUi(heard = heard("me podría decir donde está la farmacia", pharmacy), hasTake = true)),
            StudyActions(),
        )
    }

    @Test fun numbersAsDigits() = shoot("es-speak-12-digits-are-words") {
        StudyScreen(
            StudyUi(card = throat, revealed = true, intervals = intervals, remaining = 8, speak = SpeakUi(heard = heard("me duele la garganta desde hace 3 días"), hasTake = true)),
            StudyActions(),
        )
    }

    @Test fun micRefusedForGood() = shoot("es-speak-13-mic-refused-settings") {
        StudyScreen(StudyUi(card = throat, intervals = intervals, remaining = 8, speak = SpeakUi(notice = Zh.MIC_DENIED, noticeSettings = true)), StudyActions())
    }

    @Test fun close() = shoot("es-speak-04-close-diff") {
        StudyScreen(
            StudyUi(card = throat, revealed = true, intervals = intervals, remaining = 8, speak = SpeakUi(heard = heard("eh me duelen garganta desde tres días"), hasTake = true)),
            StudyActions(),
        )
    }

    @Test fun chunkMore() = shoot("es-speak-05-chunk-more-ratings") {
        val card = pharmacy
        StudyScreen(
            StudyUi(card = card, revealed = true, intervals = intervals, remaining = 3, speakingOnly = true, speak = SpeakUi(heard = heard("me puede decir dónde está farmacia", card), hasTake = true, more = true)),
            StudyActions(),
        )
    }

    @Test fun offline() = shoot("es-speak-06-offline-compare-by-ear") {
        StudyScreen(
            StudyUi(card = throat, revealed = true, intervals = intervals, remaining = 8, speak = SpeakUi(heard = HeardUi(problem = HeardProblem.OFFLINE), hasTake = true)),
            StudyActions(),
        )
    }

    @Test fun skipped() = shoot("es-speak-07-turned-without-speaking") {
        StudyScreen(StudyUi(card = throat, revealed = true, intervals = intervals, remaining = 8), StudyActions())
    }

    @Test fun micDenied() = shoot("es-speak-08-mic-denied") {
        StudyScreen(StudyUi(card = throat, intervals = intervals, remaining = 8, speak = SpeakUi(notice = Zh.MIC_DENIED)), StudyActions())
    }

    @Test fun darkRevealed() = shoot("es-speak-09-dark", dark = true) {
        StudyScreen(
            StudyUi(card = throat, revealed = true, intervals = intervals, remaining = 8, speak = SpeakUi(heard = heard("me duelen la garganta desde hace tres días"), hasTake = true)),
            StudyActions(),
        )
    }

    @Test fun unclear() = shoot("es-speak-11-unclear-words") {
        StudyScreen(
            StudyUi(
                card = throat, revealed = true, intervals = intervals, remaining = 8,
                speak = SpeakUi(heard = heard("me duelen la garganta desde hace tres días").copy(unclear = setOf("duelen")), hasTake = true),
            ),
            StudyActions(),
        )
    }

    @Test fun home() = shoot("es-speak-10-home-entry") {
        HomeScreen(HomeUi(due = DueCounts(new = 3, learning = 2, review = 9), reviewedToday = 6, syncLine = "已同步 · 2 分钟前", speakingDue = 5), HomeActions())
    }

    // ---- behaviour ----

    @Test fun theButtonsDoWhatTheySay() {
        val calls = mutableListOf<String>()
        val actions = StudyActions(
            onMic = { calls += "mic" }, onReveal = { calls += "skip" }, onRate = { calls += "rate$it" }, onMore = { calls += "more" },
            onPlay = { calls += "model" }, onPlayMine = { calls += "mine" },
        )
        compose.setContent { LabTheme { StudyScreen(StudyUi(card = throat, intervals = intervals, remaining = 8), actions) } }
        compose.onNodeWithText(Zh.SPEAK_PROMPT).assertIsDisplayed()
        compose.onNodeWithTag("speak-mic").performClick()
        compose.onNodeWithTag("speak-skip").performClick()
        assertEquals(listOf("mic", "skip"), calls)
    }

    @Test fun turnedItRatesWithTwoBigButtonsAndMore() {
        val calls = mutableListOf<String>()
        val actions = StudyActions(onRate = { calls += "rate$it" }, onMore = { calls += "more" }, onPlay = { calls += "model" }, onPlayMine = { calls += "mine" })
        compose.setContent {
            LabTheme { StudyScreen(StudyUi(card = throat, revealed = true, intervals = intervals, remaining = 8, speak = SpeakUi(heard = heard("me duele la garganta"), hasTake = true, more = true)), actions) }
        }
        compose.onNodeWithText(Zh.SPEAK_GOT_IT).assertIsDisplayed()
        compose.onNodeWithTag("rate-2").performClick()
        compose.onNodeWithTag("rate-0").performClick()
        compose.onNodeWithTag("rate-1").performClick()
        compose.onNodeWithTag("rate-3").performClick()
        compose.onNodeWithTag("rate-more").performClick()
        compose.onNodeWithTag("play").performClick()
        compose.onNodeWithTag("play-mine").performClick()
        assertEquals(listOf("rate2", "rate0", "rate1", "rate3", "more", "model", "mine"), calls)
        compose.onNodeWithTag("speak-said").assertIsDisplayed()
    }
}
