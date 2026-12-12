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
 * homework card, a card, a missed card coming back, the explanation offer after 2 misses, the explanation sheet, the
 * resumed stack and the cleared stack.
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
        LabScreen("Home") { item { HomeHomeworkSection(HomeHomeworkUi(card = HomeHomework.build(todo, emptyList()), stackCount = 9), HomeHomeworkActions()) } }
    }

    @Test fun card() = shoot("homework-stack-02-card") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 9, card = baCard), ExerciseEnv(), HomeworkStackActions())
    }

    @Test fun backIn3() = shoot("homework-stack-03-back-in-3") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 9, card = card(ba.copy(question = "How do you ask for the bill?", options = listOf(
            LessonSentence("服务员，买单！", "Fúwùyuán, mǎidān!", "Waiter, the bill!"),
            LessonSentence("服务员，菜单！", "Fúwùyuán, càidān!", "Waiter, the menu!"),
        )), "在餐厅 · At the restaurant", "🍜"), flash = "↻ ${HomeworkStack.backLine(3, false)}"), ExerciseEnv(), HomeworkStackActions())
    }

    @Test fun missedCardBack() = shoot("homework-stack-04-missed-card-back") {
        HomeworkStackScreen(HomeworkStackUi(loading = false, left = 6, card = card(ba, "把字句 · 我把书放好了", "🧩", again = true)), ExerciseEnv(), HomeworkStackActions())
    }

    @Test fun explainOffer() = shoot("homework-stack-05-explain-offer") {
        HomeworkStackScreen(
            HomeworkStackUi(loading = false, left = 6, card = noodleCard, flash = "↻ ${HomeworkStack.backLine(3, false)}", offerLessonId = "l", offerTitle = "把字句 · 我把书放好了"),
            ExerciseEnv(), HomeworkStackActions(),
        )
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
