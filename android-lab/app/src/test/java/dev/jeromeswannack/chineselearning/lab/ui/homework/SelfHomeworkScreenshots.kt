package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.core.HomeHomework
import dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment
import dev.jeromeswannack.chineselearning.lab.core.HomeworkRowActions
import dev.jeromeswannack.chineselearning.lab.core.SelfHomework
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Self-set homework (docs/HOMEWORK.md §3f; `./gradlew :app:recordRoborazziDebug` → app/screenshots/selfhw-*.png):
 * the Mini Lessons menu with "📌 Add to my homework", its due-date step, and Home's card with a self-set row
 * ("Set by you") beside the tutor's homework.
 */
class SelfHomeworkScreenshots : LabScreenshotTest() {
    private val today = "2026-11-30"

    private val tutorDeck = HomeworkAssignment(
        id = "deck", relationship_id = "rel-1", kind = "deck", target_id = "d1", title = "餐厅点菜", mode = "one_off", due_date = "2026-12-01",
        item_ids = (1..8).map { "n$it" }, item_count = 8, created_at = "2026-11-28T10:00:00Z", updated_at = "2026-11-28T10:00:00Z", tutor_name = "明慧老师",
    )
    private val selfLesson = HomeworkAssignment(
        id = "self", relationship_id = Homework.SELF_RELATIONSHIP_ID, tutor_id = "me", student_id = "me", kind = "lesson", target_id = "l-hotel",
        title = "订酒店 Booking a hotel", mode = "one_off", due_date = today, created_at = "2026-11-30T08:00:00Z", updated_at = "2026-11-30T08:00:00Z",
    )
    private val sorted = Homework.sortHomeworkItems(Homework.toHomeworkItems(listOf(tutorDeck, selfLesson), emptyList(), today))
    private val homeUi = HomeHomeworkUi(card = HomeHomework.build(sorted.todo, emptyList(), sizes = mapOf("l-hotel" to "9 exercises · ~6 min")))

    @Test fun rowsMatchTheRules() {
        val rows = homeUi.card.rows
        assertEquals(listOf("self", "deck"), rows.map { it.key })
        assertTrue(rows[0].self)
        assertEquals(null, rows[0].tutorName)
        assertEquals("Homework", homeUi.card.heading)
        assertEquals(HomeworkRowActions.SELF_ASSIGNMENT, HomeworkRowActions.homeRowKind(rows[0].key, rows[0].self))
        assertEquals(
            listOf(HomeworkRowActions.ADD_TO_HOMEWORK, HomeworkRowActions.DONE_FOR_GOOD, HomeworkRowActions.DELETE_LESSON),
            HomeworkRowActions.actions("lesson", null, "l-hotel", false, false, canAddToHomework = true),
        )
    }

    @Test fun menu() = shoot("selfhw-01-menu") {
        Column(Modifier.padding(vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
            RowActionsSheetContent(
                RowActionTarget("lesson", "订酒店 Booking a hotel", null, null, null, "l-hotel", canAddToHomework = true),
                listOf(HomeworkRowActions.ADD_TO_HOMEWORK, HomeworkRowActions.DONE_FOR_GOOD, HomeworkRowActions.DELETE_LESSON),
            ) {}
            SelfHomeworkDueContent("订酒店 Booking a hotel", today, today, busy = false, onDue = {}, onCancel = {}, onAdd = {})
            RowActionToastPill(SelfHomework.addedToast(today, today), undo = false) {}
        }
    }

    @Test fun home() = shoot("selfhw-02-home") {
        Column(Modifier.padding(16.dp)) { CompactHomeworkCard(homeUi, HomeHomeworkActions(onMenu = {})) }
    }

    @Test fun homeDark() = shoot("selfhw-02b-home-dark", dark = true) {
        Column(Modifier.padding(16.dp)) { CompactHomeworkCard(homeUi, HomeHomeworkActions(onMenu = {})) }
    }
}
