package dev.jeromeswannack.chineselearning.es.ui.monologue

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.es.ui.DueCounts
import dev.jeromeswannack.chineselearning.es.ui.HomeActions
import dev.jeromeswannack.chineselearning.es.ui.HomeScreen
import dev.jeromeswannack.chineselearning.es.ui.HomeUi
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorItemDto
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorTypeActions
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorTypeScreen
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorTypeStatsDto
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorTypeUi
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsActions
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsDto
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsScreen
import dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 一分钟独白 and 我的常见错误 (Chinese UI) at the Pixel Fold's folded size.
 * `./gradlew :es-app:recordRoborazziDebug` writes es-app/screenshots/<name>.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class MonologueScreenshots {
    @get:Rule val compose = createComposeRule()

    private fun shoot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        compose.setContent { LabTheme(dark = dark) { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onRoot().captureRoboImage("screenshots/$name.png")
    }

    private val topic = MonologueZh.topic("weekend")!!

    private fun item(id: String, topic: String, at: String, wpm: Int?, pauses: Int?, status: String = "ready") =
        HistoryItem(id, topic, at.take(10), at, 62_000, status, if (wpm != null) FluencyDto(words = wpm, wpm = wpm, fillers = 3, pauses = pauses, duration_ms = 62_000, speech_ms = 60_000) else null, corrections = 4)

    private val history = listOf(
        item("w", "plato", "2026-12-09T20:40:00Z", null, null, "local"),
        item("m6", "weekend", "2026-12-08T19:30:00Z", 94, 3),
        item("m5", "movil", "2026-12-06T19:10:00Z", 90, 4),
        item("m4", "barrio", "2026-12-04T21:05:00Z", 86, 5),
        item("m3", "medico", "2026-12-03T18:45:00Z", 81, 6),
        item("m2", "morning", "2026-12-02T08:20:00Z", 77, 7),
        item("m1", "compra", "2026-12-01T19:00:00Z", 72, 8),
    )

    @Test fun home() = shoot("es-monologue-01-home-rows") {
        HomeScreen(
            HomeUi(due = DueCounts(new = 3, learning = 1, review = 8), reviewedToday = 4, syncLine = "已同步 · 刚刚", monologueTopic = "今天：${topic.zh}"),
            HomeActions(),
        )
    }

    @Test fun today() = shoot("es-monologue-02-today") {
        MonologueHomeScreen(MonologueHomeUi(topic = topic, history = history), actions = MonologueHomeActions())
    }

    @Test fun recording() = shoot("es-monologue-03-recording") {
        MonologueHomeScreen(
            MonologueHomeUi(topic = topic, phase = RecPhase.RECORDING, elapsedMs = 38_000, history = history),
            levelOf = { 0.6f },
            liveOf = { "El fin de semana fui a la playa con mis amigas. Hacía mucho sol y comimos paella en un restaurante" },
            actions = MonologueHomeActions(),
        )
    }

    @Test fun analysing() = shoot("es-monologue-04-analysing") {
        MonologueHomeScreen(MonologueHomeUi(topic = topic, phase = RecPhase.ANALYZING, history = history), actions = MonologueHomeActions())
    }

    private val result = MonologueResultUi(
        id = "m6",
        topic = topic,
        whenLabel = "12月8日 20:30",
        fluency = FluencyDto(words = 94, wpm = 94, fillers = 3, pauses = 3, longest_pause_ms = 2100, pause_share = 0.08, duration_ms = 62_000, speech_ms = 60_000),
        transcript = "El fin de semana fui a la playa con mi amigas. Eh, hacía mucho sol y comimos paella. El domingo estaba cansada y me quedé en casa, o sea, vi una película.",
        unsure = listOf("mi amigas"),
        overall = "你把周末的事讲得很清楚，过去时用得不错！注意名词和形容词的阴阳性、单复数要一致。",
        items = listOf(
            CorrectionItemUi(MonologueCorrectionDto("fui a la playa con mi amigas", "Fui a la playa con mis amigas", "我和朋友们去了海滩", "amigas 是复数，物主形容词也要用复数 mis。", "gender_agreement"), CardAdd.ADDED),
            CorrectionItemUi(MonologueCorrectionDto("estaba cansada y me quedé en casa", "Como estaba cansada, me quedé en casa", "因为我累了，所以待在家里", "用 como 开头说原因，比两个句子用 y 连起来更自然。", "other")),
            CorrectionItemUi(MonologueCorrectionDto("", "Me lo pasé genial", "我玩得特别开心", "西班牙人说“玩得开心”最常用的说法。", "other"), CardAdd.FAILED),
        ),
    )

    @Test fun feedback() = shoot("es-monologue-05-feedback") { MonologueResultScreen(result, MonologueResultActions()) }

    @Test fun feedbackDark() = shoot("es-monologue-06-feedback-dark", dark = true) { MonologueResultScreen(result, MonologueResultActions()) }

    @Test fun waiting() = shoot("es-monologue-07-offline") {
        MonologueHomeScreen(
            MonologueHomeUi(topic = topic, notice = MonologueZh.OFFLINE_SAVED, noticeKind = NoticeKind.Info, history = history.take(1), offline = true),
            actions = MonologueHomeActions(),
        )
    }

    private val stats = ErrorsDto(
        types = listOf(
            ErrorTypeStatsDto("ser_estar", 7, 2, listOf(0, 1, 2, 0, 1, 1, 0, 2), 3),
            ErrorTypeStatsDto("por_para", 2, 0, listOf(0, 0, 1, 0, 0, 1, 0, 0), 0),
            ErrorTypeStatsDto("articles", 9, 1, listOf(1, 2, 1, 2, 1, 1, 0, 1), 4),
            ErrorTypeStatsDto("gender_agreement", 12, 3, listOf(2, 1, 2, 1, 1, 1, 1, 3), 5),
            ErrorTypeStatsDto("verb_tense", 6, 1, listOf(0, 0, 1, 2, 1, 0, 1, 1), 2),
            ErrorTypeStatsDto("preposition", 0, 0, List(8) { 0 }, 0),
            ErrorTypeStatsDto("other", 4, 1, listOf(0, 1, 0, 0, 1, 1, 0, 1), 1),
        ),
        total = 40,
    )

    @Test fun errors() = shoot("es-errors-01-list") { ErrorsScreen(ErrorsUi(stats = stats), ErrorsActions()) }

    @Test fun errorType() = shoot("es-errors-02-type") {
        ErrorTypeScreen(
            ErrorTypeUi(
                "gender_agreement",
                stats = stats.types[3],
                items = listOf(
                    ErrorItemDto("a", "monologue", "m6", "fui a la playa con mi amigas", "Fui a la playa con mis amigas", "我和朋友们去了海滩", "amigas 是复数，物主形容词也要用复数 mis。", "n1", "2026-12-08 19:30:00"),
                    ErrorItemDto("b", "roleplay", "r2", "quiero pedir un cita", "Quería pedir una cita", "我想预约（看病）", "cita 是阴性名词，要用 una。", null, "2026-12-05 11:02:00"),
                    ErrorItemDto("c", "roleplay", "r1", "la problema es el calentador", "El problema es el calentador", "问题出在热水器", "problema 虽然以 -a 结尾，却是阳性名词。", null, "2026-12-02 18:40:00"),
                ),
            ),
            ErrorTypeActions(),
        )
    }

    @Test fun errorsEmpty() = shoot("es-errors-03-empty") { ErrorsScreen(ErrorsUi(stats = ErrorsDto(types = stats.types.map { it.copy(total = 0, recent = 0, weekly = List(8) { 0 }) }, total = 0)), ErrorsActions()) }
}
