package dev.jeromeswannack.chineselearning.lab.ui.homework

import dev.jeromeswannack.chineselearning.lab.core.ChoiceExercise
import dev.jeromeswannack.chineselearning.lab.core.HomeHomework
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.core.HomeworkStack
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.NoteExercise
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseEnv
import org.junit.Test

/**
 * 📚 The homework stack (`./gradlew :app:recordRoborazziDebug` → app/screenshots/homework-stack-*.png): the entry on Home's
 * homework card, a card with the counts, a missed card coming back, a green revision card, a revision done, the
 * explanation sheet, the resumed stack, the cleared stack and the "Revisions in the homework stack a day" setting.
 */
class HomeworkStackScreenshots : LabScreenshotTest() {
    private val ba = ChoiceExercise(
        "Which one is a correct 把 sentence?",
        listOf(
            LessonSentence("我把书放在桌子上了。", "Wǒ bǎ shū fàng zài zhuōzi shang le.", "I put the book on the table."),
            LessonSentence("我书把放在桌子上了。", "Wǒ shū bǎ fàng zài zhuōzi shang le.", "(wrong order)"),
        ),
        0,
    )
    private val noodles = ChoiceExercise(
        "Which one means “I'd like a bowl of noodles”?",
        listOf(
            LessonSentence("我要一碗面。", "Wǒ yào yì wǎn miàn.", "I'd like a bowl of noodles."),
            LessonSentence("我要一杯面。", "Wǒ yào yì bēi miàn.", "(wrong measure word)"),
        ),
        0,
    )
    private fun card(ex: ChoiceExercise, title: String, icon: String, again: Boolean = false) =
        StackCardUi("k", "l", title, icon, ex, again = again, canExplain = true, canLater = true)

    private val baCard = card(ba, "把字句 · 我把书放好了", "🧩")
    private val noodleCard = card(noodles, "在餐厅 · At the restaurant", "🍜")

    @Test fun homeEntry() = shoot("homework-stack-01-home-entry") {
        val todo = Homework.sortHomeworkItems(Homework.toHomeworkItems(HomeworkScreenshots.assignments, emptyList(), HomeworkScreenshots.TODAY)).todo
        LabScreen("Home") { item { HomeHomeworkSection(HomeHomeworkUi(card = HomeHomework.build(todo, emptyList()), stack = HomeworkStack.Summary(9)), HomeHomeworkActions()) } }
    }

    /** What matters first: the important count and what is set aside, "Bring back", and when each homework was sent. */
    @Test fun whatMattersFirst() = shoot("homework-stack-13-what-matters-first") {
        val sorted = Homework.sortHomeworkItems(Homework.toHomeworkItems(HomeworkScreenshots.assignments, emptyList(), HomeworkScreenshots.TODAY))
        HomeworkListScreen(
            HomeworkListUi(true, sorted.todo, sorted.done, HomeworkScreenshots.TODAY, stack = HomeworkStack.Summary(count = 382, high = 190, setAside = 258)),
            onBack = {}, onOpen = {},
        )
    }

    @Test fun card() = shoot("homework-stack-02-card") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 9, counts = HomeworkStack.Counts(6, 0, 3), card = baCard), ExerciseEnv(), HomeworkStackActions())
    }

    @Test fun backIn3() = shoot("homework-stack-03-back-in-3") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 9, card = card(ba.copy(question = "How do you ask for the bill?", options = listOf(
            LessonSentence("服务员，买单！", "Fúwùyuán, mǎidān!", "Waiter, the bill!"),
            LessonSentence("服务员，菜单！", "Fúwùyuán, càidān!", "Waiter, the menu!"),
        )), "在餐厅 · At the restaurant", "🍜"), flash = "↻ ${HomeworkStack.backLine(3, false)}"), ExerciseEnv(), HomeworkStackActions())
    }

    @Test fun missedCardBack() = shoot("homework-stack-04-missed-card-back") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 6, card = card(ba, "把字句 · 我把书放好了", "🧩", again = true), counts = HomeworkStack.Counts(4, 2, 0)), ExerciseEnv(), HomeworkStackActions())
    }

    /** Revisions folded in: the counts at the top (blue new · red coming back · green revision) and a green revision card. */
    @Test fun revisionCard() = shoot("homework-stack-05-revision-card") {
        HomeworkStackScreen(
            HomeworkStackUi(
                loading = false, left = 9, counts = HomeworkStack.Counts(new = 5, missed = 1, revision = 3),
                card = card(ba.copy(question = "Which one means “it's getting colder and colder”?", options = listOf(
                    LessonSentence("天气越来越冷了。", "Tiānqì yuè lái yuè lěng le.", "It's getting colder and colder."),
                    LessonSentence("天气越冷越来了。", "Tiānqì yuè lěng yuè lái le.", "(wrong order)"),
                )), "越…越… · 天气越来越冷", "🔁").copy(revision = true),
                flash = "↻ ${HomeworkStack.backLine(7, false)}",
            ),
            ExerciseEnv(), HomeworkStackActions(),
        )
    }

    @Test fun revisionDone() = shoot("homework-stack-11-revision-done") {
        HomeworkStackScreen(
            HomeworkStackUi(
                loading = false, left = 4, counts = HomeworkStack.Counts(new = 3, missed = 0, revision = 1), card = noodleCard,
                flash = HomeworkStack.revisionDoneLine("把字句 · 我把书放好了", dev.jeromeswannack.chineselearning.lab.core.LessonRevision.Outcome(listOf("s0e1", "s0e2"), emptyList())),
                flashDone = true,
            ),
            ExerciseEnv(), HomeworkStackActions(),
        )
    }

    @Test fun revisionsSetting() = shoot("homework-stack-12-setting") {
        LabScreen("Settings") { item { dev.jeromeswannack.chineselearning.lab.ui.settings.StackRevisionsSettingsView(5) {} } }
    }

    @Test fun explanation() = shoot("homework-stack-06-explanation") {
        HomeworkStackScreen(
            HomeworkStackUi(
                loading = false, left = 6, card = noodleCard,
                explain = StackExplainUi("把字句 · 我把书放好了", listOf(NoteExercise(
                    title = "把 + object + verb + result",
                    body = "把 moves the object before the verb, and the verb must finish with a result: 我把书放在桌子上了。",
                    sentences = listOf(LessonSentence("我把门关上了。", "Wǒ bǎ mén guānshang le.", "I closed the door.")),
                ))),
            ),
            ExerciseEnv(), HomeworkStackActions(),
        )
    }

    @Test fun resumed() = shoot("homework-stack-07-resumed") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 6, card = noodleCard, resumed = true), ExerciseEnv(), HomeworkStackActions())
    }

    @Test fun cleared() = shoot("homework-stack-08-cleared", settleMs = 300) {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 0, flash = HomeworkStack.lessonDoneLine("了 · 我吃了饭"), flashDone = true), ExerciseEnv(), HomeworkStackActions())
    }
}
