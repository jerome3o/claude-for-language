package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.jeromeswannack.chineselearning.lab.core.calls.ScheduledLessons
import dev.jeromeswannack.chineselearning.lab.data.api.ScheduledLessonDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.testing.Samples
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeActions
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeScreen
import dev.jeromeswannack.chineselearning.lab.ui.home.HomeUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRules
import dev.jeromeswannack.chineselearning.lab.ui.nav.ShellFrame
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/** Scheduled lessons (docs/VIDEO_CALLS.md): the Join bar over Home, its states, the next-lesson line, the tutor's Lessons section + ＋ Add. */
class LessonBannerScreenshots : LabScreenshotTest() {
    private val zone = ZoneId.of("Europe/London")
    // Thu 10 Dec 2026, 08:55 London.
    private val now = java.time.ZonedDateTime.of(2026, 12, 10, 8, 55, 0, 0, zone).toInstant().toEpochMilli()
    private fun at(day: Int, h: Int, m: Int = 0) = java.time.ZonedDateTime.of(2026, 12, day, h, m, 0, 0, zone).toInstant().toString()

    private val asStudent = listOf(
        ScheduledLessonDto("l1", "rel-1", starts_at = at(10, 9), duration_minutes = 60.0, my_role = "student", other_user_name = "Teacher Wang", note = "第八课 + homework check"),
        ScheduledLessonDto("l2", "rel-1", starts_at = at(17, 9), duration_minutes = 60.0, my_role = "student", other_user_name = "Teacher Wang"),
    )
    private val asTutor = listOf(
        ScheduledLessonDto("t1", "rel-1", starts_at = at(10, 9), duration_minutes = 60.0, my_role = "tutor", other_user_name = "Sam Student", note = "第八课 + homework check"),
        ScheduledLessonDto("t2", "rel-1", starts_at = at(12, 18, 30), duration_minutes = 45.0, my_role = "tutor", other_user_name = "Sam Student"),
        ScheduledLessonDto("t3", "rel-1", starts_at = at(17, 9), duration_minutes = 60.0, my_role = "tutor", other_user_name = "Sam Student", series_id = "s"),
        ScheduledLessonDto("t4", "rel-1", starts_at = at(24, 9), duration_minutes = 60.0, my_role = "tutor", other_user_name = "Sam Student", series_id = "s"),
    )
    private val soon = ScheduledLessons.pickLessonBanner(asStudent.map { it.toLesson() }, now)!!
    private val on = ScheduledLessons.pickLessonBanner(asStudent.map { it.toLesson() }, now + 20 * 60_000)!!

    @OptIn(ExperimentalRoborazziApi::class)
    private fun shootScreen(name: String, content: @Composable () -> Unit) {
        compose.setContent { LabTheme { content() } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.waitForIdle()
        captureScreenRoboImage("screenshots/$name.png")
    }

    @Test fun rules() {
        assertEquals("Lesson with Teacher in 5 min", soon.title)
        assertEquals("Lesson with Teacher now", on.title)
        assertEquals("Next lesson with Teacher: Today 9:00", nextLessonText(asStudent, now, role = "student", showName = true, zone = zone))
        assertEquals("Thu 9:00", formatLessonWhen(java.time.Instant.parse(at(17, 9)).toEpochMilli(), now + 2 * 86_400_000L, zone, java.util.Locale.UK))
        assertEquals("1 h 30", lessonLength(90))
    }

    @Test fun homeWithBanner() = shoot("lessons-01-home-banner") {
        ShellFrame(
            NavRules.tabsFor(NavRole()), TabId.STUDY, showBar = true, onSelect = {},
            topBanner = { androidx.compose.foundation.layout.Box(Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) { LessonBannerView(on, onJoin = {}, onDismiss = {}) } },
        ) {
            HomeScreen(
                HomeUi(loaded = true, userName = "Sam Student", due = Samples.counts, decks = Samples.decks, reviewedToday = 12), Samples.sync(), online = true,
                actions = HomeActions(),
                homework = { NextLessonLine(nextLessonText(asStudent, now + 20 * 60_000, role = "student", showName = true, zone = zone)!!, card = true) },
            )
        }
    }

    @Test fun bannerStates() = shoot("lessons-02-banner-states") {
        Column(Modifier.fillMaxSize().background(Lab.colors.background).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("10 minutes before:", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            LessonBannerView(soon, onJoin = {}, onDismiss = {})
            Text("On now:", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            LessonBannerView(on, onJoin = {}, onDismiss = {})
            Text("Join while offline:", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            LessonBannerView(on, onJoin = {}, onDismiss = {}, error = "You're offline — joining the lesson needs the network.")
            Text("Joining:", style = MaterialTheme.typography.titleSmall, color = Lab.colors.ink)
            LessonBannerView(on, onJoin = {}, onDismiss = {}, busy = true)
        }
    }

    @Test fun tutorSection() = shoot("lessons-03-tutor-section") {
        LabScreen("Sam Student", subtitle = "Studied today · 12 reviews") {
            item { NextLessonLine(nextLessonText(asTutor, now - 3 * 3_600_000L, relationshipId = "rel-1", role = "tutor", zone = zone)!!) }
            item { LessonsSection(LessonsSectionUi("Sam", asTutor, now - 3 * 3_600_000L), onAdd = {}, onDelete = {}, zone = zone) }
            item { LessonsSection(LessonsSectionUi("Alex", emptyList(), now), onAdd = {}, onDelete = {}, zone = zone) }
        }
    }

    @Test fun addSheet() = shootScreen("lessons-04-add-sheet") {
        AddLessonSheet("Sam", onDismiss = {}, onSave = {}, zone = zone, initial = LocalDate.of(2026, 12, 11) to LocalTime.of(9, 0))
    }
}
