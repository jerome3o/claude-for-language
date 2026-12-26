package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import dev.jeromeswannack.chineselearning.lab.data.api.OwnCalendarDto
import dev.jeromeswannack.chineselearning.lab.data.api.WeeklyDto
import dev.jeromeswannack.chineselearning.lab.data.api.msIso
import dev.jeromeswannack.chineselearning.lab.data.calls.LessonTimePush
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The lesson calendar's flows on the phone, against [FakeCalendar] (the web's e2e/tests/calendar.spec.ts):
 * Wang in Shanghai and Ana in London say when they are free, Ana asks, Wang answers, each on their own
 * clock; then the travel question, the warning, and offline.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi", application = android.app.Application::class)
class CalendarScreenTest {
    @get:Rule val compose = createComposeRule()
    private val fake = FakeCalendar()
    private var asTutor by mutableStateOf(true)
    private var zone by mutableStateOf(SHANGHAI)
    private var day by mutableStateOf(TUESDAY)
    private var online by mutableStateOf(true)
    private var toast by mutableStateOf<String?>(null)

    private fun show() = compose.setContent {
        LabTheme {
            androidx.compose.runtime.key(asTutor) {
                PairCalendarScreen(fake.ui(asTutor, zone, day, online).copy(toast = toast), CalendarActions(onDay = { day = it }, onDone = { toast = it }, onTravelAnswer = { _, _ -> fake.answered = fake.answered + "Europe/London>$zone" }), fake.saves(asTutor))
            }
        }
    }

    private fun turn(tutor: Boolean, z: String) {
        asTutor = tutor
        zone = z
        toast = null
        compose.waitForIdle()
    }

    private fun scrollTo(tag: String) = compose.onAllNodes(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).onFirst().performScrollToNode(hasTestTag(tag))

    @Test fun eachSaysWhenTheyAreFreeThenAnaAsksAndWangAcceptsOnTheirOwnClocks() {
        show()
        // Wang, in Shanghai: Tuesdays 18:00–21:00, the form's own times.
        scrollTo("add-weekly")
        compose.onNodeWithTag("add-weekly").performClick()
        compose.onNodeWithTag("weekday-2").performClick()
        compose.onNodeWithTag("entry-save").performClick()
        compose.waitForIdle()
        assertEquals(listOf("weekly [2] 18:00-21:00 Asia/Shanghai"), fake.calls)
        scrollTo("weekly-row")
        compose.onNodeWithTag("weekly-row").assertIsDisplayed()

        // Ana, in London, sees Wang's evening in her morning and taps 10:00.
        turn(false, LONDON)
        compose.onNodeWithTag("calendar-zone-line").assertTextContains("Shown in London time. Wang: 17:00 now in Shanghai, 8 h ahead of you.")
        scrollTo("calendar-grid")
        compose.onAllNodesWithTag("calendar-free-them").assertCountEquals(1)
        compose.onAllNodesWithTag("calendar-both").assertCountEquals(0)
        tapGrid(10)
        compose.onAllNodesWithText("Tomorrow, 10:00–11:00").onFirst().assertIsDisplayed()
        compose.onAllNodesWithText("18:00–19:00 for Wang").onFirst().assertIsDisplayed()
        compose.onNodeWithTag("calendar-free-once").performClick()
        compose.waitForIdle()
        scrollTo("calendar-grid")
        compose.onAllNodesWithTag("calendar-both").assertCountEquals(1)

        // The one hour that suits both: she asks.
        scrollTo("suits-both")
        compose.onAllNodesWithTag("suits-slot").onFirst().performClick()
        compose.onNodeWithTag("calendar-status").assertTextContains("You are both free.")
        compose.onNodeWithTag("calendar-lesson-go").performClick()
        compose.waitForIdle()
        assertEquals("lesson Any outsideOk=false", fake.calls.last())
        scrollTo("lesson-request")
        compose.onNodeWithText("You asked for a lesson").assertExists()
        // The one time that suited both is asked about now, so it isn't offered again.
        compose.onAllNodesWithTag("suits-slot").assertCountEquals(0)
        assertEquals(emptyList<Any>(), fake.lessons)

        // Wang reads it on the Shanghai clock and says yes.
        turn(true, SHANGHAI)
        scrollTo("lesson-request")
        compose.onNodeWithText("Ana asks for a lesson").assertExists()
        compose.onNodeWithText("Tomorrow, 18:00–19:00").assertExists()
        compose.onNodeWithText("10:00–11:00 for Ana").assertExists()
        compose.onNodeWithTag("request-accept").performClick()
        compose.waitForIdle()
        assertEquals("answer accept rev=1", fake.calls.last())
        assertEquals(listOf("2027-01-05T10:00:00Z"), fake.lessons.map { msIso(it.start) })
        assertEquals("Booked. Ana has been told", toast)
        assertEquals("Lesson with Ana, Tomorrow, 18:00–19:00", lessonSays())
        turn(false, LONDON)
        assertEquals("Lesson with Wang, Tomorrow, 10:00–11:00", lessonSays())
    }

    private fun tapGrid(hour: Int) {
        val column = compose.onNodeWithTag("calendar-day-$day")
        // Touches count from the visible part's corner, and the grid opens scrolled down.
        val node = column.fetchSemanticsNode()
        val hidden = node.boundsInRoot.top - node.positionInRoot.y
        column.performTouchInput { click(androidx.compose.ui.geometry.Offset(width * 0.25f, (hour * 48 + 6) * density - hidden)) }
        compose.waitForIdle()
    }

    private fun lessonSays(): String {
        scrollTo("calendar-grid")
        return compose.onNodeWithTag("calendar-lesson").fetchSemanticsNode().config[SemanticsProperties.ContentDescription].first()
    }

    @Test fun suggestingAnotherTimeNamesWhoIsNotFreeAndHandsTheTurnOver() {
        fake.student = fake.student.copy(weekly = listOf(WeeklyDto("w", 2, 600, 660, LONDON)))
        fake.tutor = fake.tutor.copy(weekly = listOf(WeeklyDto("v", 2, 1080, 1260, SHANGHAI)))
        asTutor = false
        zone = LONDON
        show()
        scrollTo("suits-both")
        compose.onAllNodesWithTag("suits-slot").onFirst().performClick()
        compose.onNodeWithTag("calendar-lesson-go").performClick()
        compose.waitForIdle()
        turn(true, SHANGHAI)
        scrollTo("lesson-request")
        compose.onNodeWithTag("request-suggest").performClick()
        // Pick it on the calendar instead: 20:00, when Ana isn't free.
        compose.onNodeWithText("On the calendar").performClick()
        scrollTo("calendar-grid")
        tapGrid(20)
        compose.onNodeWithTag("calendar-status").assertTextContains("You are free; Ana isn’t free. You can still ask if you two agreed on it.")
        compose.onNodeWithText("Suggest this time anyway").performClick()
        compose.waitForIdle()
        assertEquals("lesson Suggest outsideOk=true", fake.calls.last())
        turn(false, LONDON)
        scrollTo("lesson-request")
        compose.onNodeWithText("Wang suggests another time").assertExists()
        compose.onNodeWithText("Tomorrow, 12:00–13:00").assertExists()
        compose.onNodeWithTag("request-accept").performClick()
        compose.waitForIdle()
        assertEquals("answer accept rev=2", fake.calls.last())
        assertEquals(listOf("2027-01-05T12:00:00Z"), fake.lessons.map { msIso(it.start) })
    }

    @Test fun inTokyoItAsksOnceAndTheHoursFollow() {
        fake.student = OwnCalendarDto("Europe/London", weekly = listOf(WeeklyDto("w", 2, 1080, 1260, LONDON)))
        asTutor = false
        zone = TOKYO
        show()
        compose.onNodeWithText("You’re in Tokyo now").assertIsDisplayed()
        compose.onNodeWithText("Tue 18:00–21:00, Tokyo time").assertExists()
        compose.onNodeWithText("Wed 03:00–06:00, Tokyo time").assertExists()
        compose.onNodeWithTag("travel-clock").performClick()
        compose.waitForIdle()
        assertEquals(listOf("arrived Asia/Tokyo clock"), fake.calls)
        compose.onAllNodesWithTag("travel-question").assertCountEquals(0)
        assertEquals("Europe/London", fake.student.home_zone)
        // 18:00 in Tokyo is 09:00Z.
        assertEquals("2027-01-05T09:00:00Z", fake.pair(false).me.free.first { it.start >= "2027-01-05" }.start)
    }

    @Test fun justThisPhoneChangesNothing() {
        fake.student = OwnCalendarDto("Europe/London", weekly = listOf(WeeklyDto("w", 2, 1080, 1260, LONDON)))
        asTutor = false
        zone = TOKYO
        show()
        compose.onNodeWithTag("travel-not-now").performClick()
        compose.waitForIdle()
        compose.onAllNodesWithTag("travel-question").assertCountEquals(0)
        assertEquals(emptyList<String>(), fake.calls)
    }

    @Test fun offlineItOnlyReads() {
        fake.lessons = listOf(dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan(java.time.Instant.parse("2027-01-05T10:00:00Z").toEpochMilli(), java.time.Instant.parse("2027-01-05T11:00:00Z").toEpochMilli()))
        online = false
        show()
        compose.onNode(hasText("No connection.", substring = true)).assertIsDisplayed()
        scrollTo("calendar-grid")
        tapGrid(3)
        compose.onAllNodesWithTag("calendar-lesson-go").assertCountEquals(0)
        compose.onNodeWithTag("calendar-lesson").performClick()
        compose.onNodeWithText("Changing a lesson needs a connection.").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("lesson-move").performClick()
        compose.onAllNodesWithTag("calendar-lesson-go").assertCountEquals(0)
        assertEquals(emptyList<String>(), fake.calls)
    }

    @Test fun aPushOpensOnlyACalendar() {
        val data = mapOf("type" to "lesson_calendar", "title" to "Ana asks for a lesson", "body" to "Tomorrow, 18:00–19:00 Shanghai time", "url" to "/calendar/rel-1", "tag" to "t", "recipient_id" to "me")
        assertEquals(LessonTimePush.News("Ana asks for a lesson", "Tomorrow, 18:00–19:00 Shanghai time", "/calendar/rel-1", "t", "me"), LessonTimePush.parse(data))
        assertNull(LessonTimePush.parse(data + ("url" to "/settings/account")))
        assertNull(LessonTimePush.parse(data + ("url" to "https://example.com/calendar/x")))
        assertNull(LessonTimePush.parse(data + ("type" to "chat_message")))
    }

    private companion object {
        const val LONDON = "Europe/London"
        const val SHANGHAI = "Asia/Shanghai"
        const val TOKYO = "Asia/Tokyo"
        const val TUESDAY = "2027-01-05"
    }
}
