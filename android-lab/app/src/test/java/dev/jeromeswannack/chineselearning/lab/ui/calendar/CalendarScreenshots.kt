package dev.jeromeswannack.chineselearning.lab.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarSpan
import dev.jeromeswannack.chineselearning.lab.data.api.LessonTimeRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.TripDto
import dev.jeromeswannack.chineselearning.lab.data.api.WeeklyDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.Instant

/** The lesson calendar: the pair's day and week, a request, the sheets, the travel question, several people, dark. */
class CalendarScreenshots : LabScreenshotTest() {
    private fun span(from: String, to: String) = CalendarSpan(Instant.parse(from).toEpochMilli(), Instant.parse(to).toEpochMilli())
    private val fake = FakeCalendar().apply {
        tutor = tutor.copy(weekly = (1..5).map { WeeklyDto("t$it", it, 960, 1230, "Asia/Shanghai") })
        student = student.copy(weekly = listOf(1, 3, 5).map { WeeklyDto("s$it", it, 480, 780, "Europe/London") } + listOf(2, 4).map { WeeklyDto("s$it", it, 1080, 1260, "Europe/London") }, trips = listOf(TripDto("t", "Asia/Tokyo", "2027-01-18", "2027-01-24")))
        lessons = listOf(span("2027-01-06T09:00:00Z", "2027-01-06T10:00:00Z"))
        asked = LessonTimeRequestDto("q", "rel", "book", starts_at = "2027-01-08T11:00:00Z", ends_at = "2027-01-08T12:00:00Z", note = "Could we do pronunciation?", awaiting_me = true, proposed_by_me = true)
    }

    @OptIn(ExperimentalRoborazziApi::class)
    private fun shootScreen(name: String, content: @Composable () -> Unit) {
        compose.setContent { LabTheme { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    @Composable private fun Page(content: @Composable () -> Unit) = Column(Modifier.fillMaxSize().background(Lab.colors.background).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { content() }
    private val none = object : CalendarSaves {}

    @Test fun request() = shoot("calendar-01-request") { PairCalendarScreen(fake.ui(true, "Asia/Shanghai", "2027-01-06"), CalendarActions(), none) }
    @Test fun day() = shoot("calendar-02-day") { Page { Day(false, "Europe/London", "2027-01-06") } }
    @Test fun dayDark() = shoot("calendar-03-day-dark", dark = true) { Page { Day(false, "Europe/London", "2027-01-06") } }
    @Test fun mine() = shoot("calendar-04-mine") { Page { MyTimes(fake.mine(false), "Europe/London", fake.now, true, none) {} } }

    @Composable private fun Day(tutor: Boolean, zone: String, day: String) {
        val model = PairModel(fake.pair(tutor))
        SuitsBothCard(model, span("2027-01-04T00:00:00Z", "2027-01-11T00:00:00Z"), zone, fake.now, true, {})
        CalendarGrid(model, listOf(day), zone, fake.now, null, false, {}, {}, {})
    }

    @Test fun travel() = shoot("calendar-05-travel") { PairCalendarScreen(fake.ui(false, "Asia/Tokyo", "2027-01-06"), CalendarActions(), none) }
    @Test fun people() = shoot("calendar-06-people") {
        val ui = fake.ui(true, "Asia/Shanghai", "2027-01-06")
        CalendarPeopleScreen(ui.copy(mine = ui.mine!!.copy(pairs = ui.mine.pairs + ui.mine.pairs[0].copy(relationship_id = "b", name = "Ben Cole", zone = null, awaiting_me = 0, next_lesson_at = "2027-01-07T09:00:00Z"))), CalendarActions(), none)
    }

    @Test fun timeSheet() = shootScreen("calendar-07-ask") {
        TimeSheet(PairModel(fake.pair(false)), fake.student.toPerson(), 1, span("2027-01-05T19:00:00Z", "2027-01-05T20:00:00Z"), TimeIntent.Any, "Europe/London", fake.now, none, null, {}, {})
    }

    @Test fun weeklySheet() = shootScreen("calendar-08-weekly") { WeeklySheet(fake.student.toPerson().weekly.take(3), fake.student.toPerson(), fake.mine(false).pairs, "Europe/London", fake.now, none, {}, {}) }
    @Test fun tripSheet() = shootScreen("calendar-09-trip") { TripSheet(fake.student.toPerson().trips[0], fake.student.toPerson(), "Europe/London", fake.now, none, {}, {}) }

    @Config(qualifiers = LabScreenshotTest.UNFOLDED)
    @Test fun week() = shoot("calendar-10-unfolded") {
        Page { CalendarGrid(PairModel(fake.pair(true)), dev.jeromeswannack.chineselearning.lab.core.calendar.CalendarZones.weekDates("2027-01-06"), "Asia/Shanghai", fake.now, null, false, {}, {}, {}, height = 560.dp) }
    }
}
