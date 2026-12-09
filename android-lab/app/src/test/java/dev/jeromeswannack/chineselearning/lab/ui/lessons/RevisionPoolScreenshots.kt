package dev.jeromeswannack.chineselearning.lab.ui.lessons

import dev.jeromeswannack.chineselearning.lab.core.ChoiceExercise
import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.HomeHomework
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.core.LessonSection
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.NoteExercise
import dev.jeromeswannack.chineselearning.lab.core.PoolOption
import dev.jeromeswannack.chineselearning.lab.core.RevisionPool
import dev.jeromeswannack.chineselearning.lab.core.RevisionPoolSummary
import dev.jeromeswannack.chineselearning.lab.core.TranslateExercise
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeHomeworkActions
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeHomeworkSection
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeHomeworkUi
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeworkScreenshots
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.settings.RevisionBoxSettingsView
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import org.junit.Test

/**
 * 🔁 Today's revision (`./gradlew :app:recordRoborazziDebug` → app/screenshots/revision-pool-*.png): Home's ONE row
 * beside the tutor's homework, the mixed run (two lessons' questions, each titled with its lesson), the finish screen
 * with each lesson's outcome and ▶ Another round, and Settings → "Revision a day".
 */
class RevisionPoolScreenshots : LabScreenshotTest() {
    private val ba = CustomLessonSpec("把字句 · 我把书放好了", icon = "🧩", sections = listOf(LessonSection(exercises = listOf(LessonSamples.note, LessonSamples.choice, LessonSamples.translate))))
    private val le = CustomLessonSpec("了 · 我吃了饭", icon = "🍜", sections = listOf(LessonSection(exercises = listOf(
        NoteExercise(
            title = "了 after the verb: it happened",
            body = "了 right after a verb says the action is finished: 我吃了饭。 — I ate.",
            sentences = listOf(LessonSentence("我吃了饭。", "Wǒ chī le fàn.", "I ate.")),
        ),
        ChoiceExercise(
            "Which one says \"I bought two books\"?",
            listOf(
                LessonSentence("我买了两本书。", "Wǒ mǎi le liǎng běn shū.", "I bought two books."),
                LessonSentence("我买两本书了吗？", "Wǒ mǎi liǎng běn shū le ma?", "(a question)"),
            ),
            0,
            "Verb + 了 + number + measure word + noun.",
        ),
        TranslateExercise("Yesterday I watched a film.", "我昨天看了一部电影。", "Wǒ zuótiān kàn le yí bù diànyǐng."),
    ))))
    private val parts = listOf(
        RevisionPool.Part("ba", ba.title, ba.icon, ba, listOf("s0e1", "s0e2")),
        RevisionPool.Part("le", le.title, le.icon, le, listOf("s0e1", "s0e2")),
    )
    private val build = RevisionPool.build(parts)

    /** Home: the tutor's due-dated homework first, then ONE "Today's revision" row (no row per revision). */
    private val homeUi = HomeHomeworkUi(
        card = HomeHomework.build(
            Homework.sortHomeworkItems(Homework.toHomeworkItems(HomeworkScreenshots.assignments.take(2), emptyList(), HomeworkScreenshots.TODAY)).todo,
            emptyList(),
            pool = PoolOption(true, RevisionPoolSummary(lessons = 3, seconds = 1140, waiting = 4, inProgress = false, bar = null)),
        ),
    )
    @Test fun home() = shoot("revision-pool-01-home") { LabScreen("Home") { item { HomeHomeworkSection(homeUi, HomeHomeworkActions()) } } }
    @Test fun homeDark() = shoot("revision-pool-02-home-dark", dark = true) { LabScreen("Home") { item { HomeHomeworkSection(homeUi, HomeHomeworkActions()) } } }

    /** The mixed run: the first lesson's note, then its question — each section titled with its lesson. */
    @Test fun run() = shoot("revision-pool-03-run", settleMs = 800) {
        LessonPlayer(
            RevisionPool.TITLE, RevisionPool.ICON, build.spec, ExerciseEnv(), PlayerContext.Lesson("revision_pool"), onComplete = {}, onEnd = {},
            kicker = "2 LESSONS · MIXED", topLabel = RevisionPool.TITLE, sectionEveryStep = true,
        )
    }

    /** Half-way: the second lesson's question, titled with its lesson. */
    @Test fun runMixed() = shoot("revision-pool-06-run-mixed", settleMs = 800) {
        val saved = dev.jeromeswannack.chineselearning.lab.data.lessons.SavedLessonRun(
            RevisionPool.RUN_ID, dev.jeromeswannack.chineselearning.lab.core.LessonRun.shape(build.spec),
            state = dev.jeromeswannack.chineselearning.lab.core.LessonRun.State(pos = 3), startedAt = 0, savedAt = 0,
            attempts = listOf(
                dev.jeromeswannack.chineselearning.lab.core.ExerciseAttempt(0, 0, "note"),
                dev.jeromeswannack.chineselearning.lab.core.ExerciseAttempt(0, 1, "choice", true, 1, 1),
                dev.jeromeswannack.chineselearning.lab.core.ExerciseAttempt(1, 0, "note"),
            ),
        )
        LessonPlayer(
            RevisionPool.TITLE, RevisionPool.ICON, build.spec, ExerciseEnv(), PlayerContext.Lesson("revision_pool"), onComplete = {}, onEnd = {},
            kicker = "2 LESSONS · MIXED", topLabel = RevisionPool.TITLE, sectionEveryStep = true, resume = LessonResumeHandle(saved),
        )
    }

    private val lines = listOf(
        PoolLessonLine(ba.title, RevisionPool.lessonEndLine(dev.jeromeswannack.chineselearning.lab.core.LessonRevision.Outcome(listOf("s0e1", "s0e2"), listOf("s0e2"))), false),
        PoolLessonLine(le.title, RevisionPool.lessonEndLine(dev.jeromeswannack.chineselearning.lab.core.LessonRevision.Outcome(listOf("s0e1", "s0e2"), emptyList())), true),
    )
    @Test fun done() = shoot("revision-pool-04-done", settleMs = 800) {
        LabScreen(RevisionPool.TITLE) {
            item { RevisionPoolDone("today", 4, lines) }
            item {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryPill("▶ Another round", Modifier.fillMaxWidth().height(48.dp)) {}
                    PrimaryPill("Done", Modifier.fillMaxWidth().height(54.dp)) {}
                }
            }
        }
    }

    @Test fun setting() = shoot("revision-pool-05-setting") { LabScreen("Settings") { item { RevisionBoxSettingsView(20) {} } } }
}
