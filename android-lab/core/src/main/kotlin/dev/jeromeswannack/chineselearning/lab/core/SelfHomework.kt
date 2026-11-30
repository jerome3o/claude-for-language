package dev.jeromeswannack.chineselearning.lab.core

/**
 * Self-set homework (docs/HOMEWORK.md "Self-set homework") — port of shared/homework/self.ts,
 * parity-tested (parity/fixtures/homework-row-menu.ts → HomeworkRowMenuParityTest): his OWN
 * lesson / reader / deck put on his homework with a due date ("📌 Add to my homework"), so it shows on
 * Home's card like his tutor's homework. The row is an ordinary assignment (relationship_id "self").
 */
object SelfHomework {
    data class DueChoice(val key: String, val label: String, val date: String)

    /** Port of selfHomeworkDueChoices: the picker's quick choices, Today first (the default). */
    fun dueChoices(today: String): List<DueChoice> = listOf(
        DueChoice("today", "Today", today),
        DueChoice("tomorrow", "Tomorrow", Homework.addDays(today, 1)),
        DueChoice("in_3_days", "In 3 days", Homework.addDays(today, 3)),
        DueChoice("in_a_week", "In a week", Homework.addDays(today, 7)),
    )

    /** Port of selfHomeworkAddedToast: "📌 Added to your homework — due today". */
    fun addedToast(dueDate: String?, today: String): String {
        val due = HomeHomework.compactDue(Homework.dueLabel(dueDate, today))
        return if (due.isNotEmpty()) "📌 Added to your homework — $due" else "📌 Added to your homework"
    }

    /** Port of SELF_HOMEWORK_PICKER_TITLE. */
    const val PICKER_TITLE = "Add to my homework — due when?"
}
