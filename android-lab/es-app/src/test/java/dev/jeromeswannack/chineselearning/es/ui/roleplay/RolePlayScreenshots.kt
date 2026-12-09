package dev.jeromeswannack.chineselearning.es.ui.roleplay

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.ui.DueCounts
import dev.jeromeswannack.chineselearning.es.ui.HomeActions
import dev.jeromeswannack.chineselearning.es.ui.HomeScreen
import dev.jeromeswannack.chineselearning.es.ui.HomeUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 情景对话's screens (Chinese UI) at the Pixel Fold's folded size.
 * `./gradlew :es-app:recordRoborazziDebug` writes es-app/screenshots/<name>.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class RolePlayScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val past = listOf(
        RolePlayConversationDto("c1", "在医疗中心预约看病", "centro_salud", "A2", turns = 7, ended = true),
        RolePlayConversationDto("c2", "自定义：跟楼上的邻居说晚上太吵了", "custom", "B1", custom = "跟楼上的邻居说晚上太吵了", turns = 3),
    )

    private val lines = listOf(
        RolePlayLine("a1", false, "Buenos días. ¿En qué le puedo ayudar?", hasAudio = true),
        RolePlayLine("u1", true, "Hola, quiero pedir un cita con mi médico, por favor.", unsure = listOf("un cita")),
        RolePlayLine("a2", false, "Claro. ¿Me dice su nombre y su fecha de nacimiento?", hasAudio = true),
        RolePlayLine("u2", true, "Me llamo Li Na, nací el doce de marzo de mil novecientos noventa."),
        RolePlayLine("a3", false, "Vale, gracias. ¿Qué le pasa? ¿Desde cuándo se encuentra mal?", hasAudio = true),
    )

    private val summary = RolePlaySummaryUi(
        title = "在医疗中心预约看病",
        overall = "你把意思都说清楚了，对方完全听懂了！注意名词的阴阳性，再多用礼貌的说法。",
        items = listOf(
            CorrectionUi(RolePlayCorrectionDto("quiero pedir un cita", "Quería pedir una cita", "我想预约（看病）", "cita 是阴性名词，要用 una。用 quería 代替 quiero，听起来更礼貌。"), AddState.ADDED),
            CorrectionUi(RolePlayCorrectionDto("estoy mal de garganta desde tres días", "Me duele la garganta desde hace tres días", "我喉咙痛了三天了", "说“某处痛”用 me duele + 部位；“……以来”是 desde hace + 时间。")),
            CorrectionUi(RolePlayCorrectionDto("", "¿Me lo puede repetir, por favor?", "您能再说一遍吗？", "没听懂时最常用的一句，用 usted 很礼貌。"), AddState.FAILED),
        ),
        lines = lines,
    )

    @Test fun home() = shoot("es-roleplay-01-home-tile") {
        HomeScreen(HomeUi(due = DueCounts(new = 3, learning = 1, review = 8), reviewedToday = 4, syncLine = "已同步 · 刚刚"), HomeActions())
    }

    @Test fun pick() = shoot("es-roleplay-02-scenarios") { RolePlayPickScreen(RolePlayPickUi(level = "A2", past = past), RolePlayPickActions()) }

    @Test fun pickCustom() = shoot("es-roleplay-03-custom") {
        RolePlayPickScreen(RolePlayPickUi(level = "B1", customOpen = true, customText = "跟楼上的邻居说他们晚上太吵了，希望十一点以后小声一点"), RolePlayPickActions())
    }

    @Test fun pickOffline() = shoot("es-roleplay-04-offline") { RolePlayPickScreen(RolePlayPickUi(offline = true), RolePlayPickActions()) }

    @Test fun chatReady() = shoot("es-roleplay-05-chat") {
        RolePlayChatScreen(RolePlayChatUi(title = "在医疗中心预约看病", level = "A2", lines = lines, phase = TalkPhase.READY, playingId = "a3"), 0f, RolePlayChatActions())
    }

    @Test fun chatRecording() = shoot("es-roleplay-06-recording") {
        RolePlayChatScreen(RolePlayChatUi(title = "在医疗中心预约看病", level = "A2", lines = lines, phase = TalkPhase.RECORDING, partial = "Tengo fiebre y me duele la"), 0.6f, RolePlayChatActions())
    }

    @Test fun chatReview() = shoot("es-roleplay-06b-heard-review") {
        RolePlayChatScreen(
            RolePlayChatUi(
                title = "在医疗中心预约看病", level = "A2", lines = lines, phase = TalkPhase.REVIEW,
                review = PendingTurn("Tengo fiebre y me duele la garganta desde hace tres días.", "live", listOf("la garganta"), 0L),
            ),
            0f, RolePlayChatActions(),
        )
    }

    @Test fun chatThinking() = shoot("es-roleplay-07-thinking") {
        RolePlayChatScreen(
            RolePlayChatUi(title = "在药店买药", level = "B1", lines = lines.take(2), phase = TalkPhase.THINKING),
            0f, RolePlayChatActions(),
        )
    }

    @Test fun chatFailed() = shoot("es-roleplay-08-failed-retry") {
        RolePlayChatScreen(
            RolePlayChatUi(title = "在药店买药", level = "B1", lines = lines.take(2), phase = TalkPhase.FAILED, notice = RolePlayNotice(RolePlayZh.NO_NETWORK, RolePlayNoticeKind.OFFLINE, retry = true, discard = true)),
            0f, RolePlayChatActions(),
        )
    }

    @Test fun summary() = shoot("es-roleplay-09-summary") { RolePlaySummaryScreen(summary, RolePlaySummaryActions()) }

    @Test fun summaryDark() = shoot("es-roleplay-10-summary-dark", dark = true) { RolePlaySummaryScreen(summary.copy(items = summary.items.drop(1)), RolePlaySummaryActions()) }
}
