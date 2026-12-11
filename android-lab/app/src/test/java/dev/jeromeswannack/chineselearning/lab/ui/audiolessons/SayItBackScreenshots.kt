package dev.jeromeswannack.chineselearning.lab.ui.audiolessons

import dev.jeromeswannack.chineselearning.lab.core.AudioLessonChapter
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSay
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSayPoint
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonTranscriptLine
import dev.jeromeswannack.chineselearning.lab.core.SayExample
import dev.jeromeswannack.chineselearning.lab.core.SayPointProgress
import dev.jeromeswannack.chineselearning.lab.core.SayTake
import dev.jeromeswannack.chineselearning.lab.core.SayTurn
import dev.jeromeswannack.chineselearning.lab.data.api.AudioLessonDto
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFree
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFreeUi
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollToIndex
import com.github.takahirom.roborazzi.captureRoboImage
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Say it back (docs/AUDIO_LESSONS.md): the player at a hands-free turn while it listens, after a right take, the
 * summary at the end, and the transcript's 🎤 badges. (The lock screen's notification is drawn by Android and
 * can't be rendered here.)
 */
class SayItBackScreenshots : LabScreenshotTest() {
    private fun l(ms: Long, voice: String, text: String, pinyin: String? = null, english: String? = null) =
        AudioLessonTranscriptLine(ms, if (voice == "narrator") "en" else "zh", voice, text, pinyin, english, 0)

    private val points = listOf(
        AudioLessonSayPoint(0, 9_000, 13_000, 6_500, 9_000, hanzi = "我打算去爬山。", pinyin = "wǒ dǎsuàn qù páshān.", english = "I'm planning to go hiking.", times = 3, maxTries = 6, listenMs = 6000),
        AudioLessonSayPoint(1, 24_000, 28_000, 21_500, 24_000, hanzi = "要是下雨，我们就在家看电影。", pinyin = "yàoshi xià yǔ, wǒmen jiù zài jiā kàn diànyǐng.", english = "If it rains, we'll watch a film at home.", times = 3, maxTries = 6, listenMs = 6000),
    )

    private val lesson = AudioLessonDto(
        id = "al9",
        format = "composed",
        title = "课上的错误：12月8日（跟我说）",
        status = "ready",
        duration_ms = 180_000,
        audio_version = "v1",
        chapters = listOf(AudioLessonChapter("跟我说", 0, "跟我说", "gēn wǒ shuō")),
        transcript = listOf(
            l(500, "teacher", "我打算去爬山。", "wǒ dǎsuàn qù páshān.", "I'm planning to go hiking."),
            l(3_000, "teacher", "我打算去爬山。"),
            l(5_200, "teacher", "你来说：", "nǐ lái shuō:"),
            l(6_500, "teacher", "我打算去爬山。", "wǒ dǎsuàn qù páshān.", "I'm planning to go hiking."),
            l(14_500, "teacher", "要是下雨，我们就在家看电影。", "yàoshi xià yǔ, wǒmen jiù zài jiā kàn diànyǐng.", "If it rains, we'll watch a film at home."),
            l(20_200, "teacher", "你来说：", "nǐ lái shuō:"),
            l(21_500, "teacher", "要是下雨，我们就在家看电影。", "yàoshi xià yǔ, wǒmen jiù zài jiā kàn diànyǐng.", "If it rains, we'll watch a film at home."),
        ),
        say_points = points,
    )

    private fun ui(hf: HandsFreeUi, position: Long = 9_000, playing: Boolean = false, ended: Boolean = false) = AudioLessonPlayerUi(
        lesson = lesson, savedOnPhone = true, canPlay = true, playing = playing, positionMs = position, handsFree = hf, ended = ended,
    )

    private val base = HandsFreeUi(available = true, on = true, points = points, done = listOf(false, false), summary = AudioLessonSay.summary(listOf(SayPointProgress(), SayPointProgress())))

    @Test fun listening() = shoot("say-01-listening") {
        AudioLessonPlayerScreen(
            ui(base.copy(phase = HandsFree.LISTENING, point = points[0], turn = SayTurn(0, 1, 1, 0), live = "我打算去")),
            AudioLessonPlayerActions(),
        )
    }

    @Test fun rightTake() = shoot("say-02-right") {
        AudioLessonPlayerScreen(
            ui(base.copy(phase = HandsFree.FEEDBACK, point = points[0], turn = SayTurn(0, 2, 2, 0), take = SayTake(0, "我打算去爬山", true, "match", 2))),
            AudioLessonPlayerActions(),
        )
    }

    @Test fun wrongTake() = shoot("say-03-wrong") {
        AudioLessonPlayerScreen(
            ui(base.copy(phase = HandsFree.MODEL, point = points[1], turn = SayTurn(1, 0, 1, 0), take = SayTake(1, "要是下雨我们就在家看电视", false, "wrong", 1), done = listOf(true, false)), position = 24_000),
            AudioLessonPlayerActions(),
        )
    }

    @Test fun summary() = shoot("say-04-summary") {
        val progress = listOf(SayPointProgress(3, 3, "right", true, "passed"), SayPointProgress(3, 5, "wrong", true, "passed"))
        AudioLessonPlayerScreen(
            ui(base.copy(done = listOf(true, true), summary = AudioLessonSay.summary(progress)), position = 180_000, ended = true),
            AudioLessonPlayerActions(),
        )
    }

    /** An open question ("respond"): judged by meaning. */
    private val question = AudioLessonSayPoint(
        0, 9_000, 18_000, 19_000, 21_000, check = "respond", hanzi = "我周末去爬山了。", english = "What did you do at the weekend?", times = 1, maxTries = 3, listenMs = 6000,
        question = "你周末做了什么？", questionPinyin = "Nǐ zhōumò zuò le shénme?", expect = "says what they did at the weekend", mustUse = "了",
        examples = listOf(SayExample("我周末去爬山了。"), SayExample("我周末在家看书了。")),
    )
    private val respondBase = base.copy(points = listOf(question), done = listOf(false), summary = AudioLessonSay.summary(listOf(SayPointProgress())))

    @Test fun respondRight() = shoot("say-07-respond-right") {
        AudioLessonPlayerScreen(
            ui(respondBase.copy(phase = HandsFree.BETTER, point = question, turn = SayTurn(0, 1, 1, 0), take = SayTake(0, "我周末跟朋友吃饭", true, "judged", 1, "Answers the question.", "我周末跟朋友吃饭了。", "Wǒ zhōumò gēn péngyou chīfàn le."))),
            AudioLessonPlayerActions(),
        )
    }

    @Test fun respondNeedsWork() = shoot("say-08-respond-better") {
        AudioLessonPlayerScreen(
            ui(respondBase.copy(phase = HandsFree.FEEDBACK, point = question, turn = SayTurn(0, 0, 1, 0), take = SayTake(0, "我明天去爬山", false, "judged", 1, "That's about tomorrow — the question asks about last weekend.", "我周末去爬山了。", "Wǒ zhōumò qù páshān le."))),
            AudioLessonPlayerActions(),
        )
    }

    @Test fun respondUnjudged() = shoot("say-09-respond-unjudged") {
        AudioLessonPlayerScreen(
            ui(respondBase.copy(phase = HandsFree.MODEL, point = question, turn = SayTurn(0, 1, 1, 0), take = SayTake(0, "我周末去游泳了", true, "unjudged", 1, AudioLessonSay.REASON_UNJUDGED))),
            AudioLessonPlayerActions(),
        )
    }

    /** The lessons list: an interactive lesson ("🎤 Interactive · 16 turns") beside plain listens. */
    @Test fun listBadge() {
        val lessons = listOf(
            lesson.copy(chapters = emptyList(), transcript = emptyList(), say_points = emptyList(), say_count = 16, word_count = 24, source_label = "Mistakes from the 8 Dec lesson"),
            AudioLessonDto(id = "al8", format = "dialogue", title = "Ordering at a noodle shop", status = "ready", duration_ms = 540_000, word_count = 32, audio_version = "v1"),
            AudioLessonDto(id = "al7", format = "composed", title = "周末的计划（跟我说）", status = "ready", duration_ms = 95_000, word_count = 8, audio_version = "v1", say_count = 1),
            AudioLessonDto(id = "al6", format = "sleep", title = "我家旁边有一个邮局", status = "ready", duration_ms = 1_200_000, word_count = 18, audio_version = "v1"),
        )
        compose.setContent { LabTheme { AudioLessonsScreen(AudioLessonsUi(lessons = Loadable(data = lessons), saved = setOf("al9")), AudioLessonsActions()) } }
        compose.mainClock.advanceTimeBy(2_000)
        // The list sits under the new-lesson card: scroll it into view.
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(2) // intro, the new-lesson card, then the rows
        compose.mainClock.advanceTimeBy(1_000)
        compose.onNodeWithTag("al-interactive-al9", useUnmergedTree = true).assertTextEquals("🎤 Interactive · 16 turns")
        compose.onRoot().captureRoboImage("screenshots/say-06-list-badge.png")
    }

    @Config(qualifiers = LabScreenshotTest.UNFOLDED)
    @Test fun listeningUnfolded() = shoot("say-05-listening-unfolded") {
        AudioLessonPlayerScreen(
            ui(base.copy(phase = HandsFree.LISTENING, point = points[0], turn = SayTurn(0, 1, 1, 0), live = "我打算去")),
            AudioLessonPlayerActions(),
        )
    }
}
