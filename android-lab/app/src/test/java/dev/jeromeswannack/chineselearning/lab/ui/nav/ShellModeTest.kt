package dev.jeromeswannack.chineselearning.lab.ui.nav

import android.os.Looper
import androidx.lifecycle.viewModelScope
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AppModes
import dev.jeromeswannack.chineselearning.lab.core.AppModes.Layout
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.api.MyRelationshipsDto
import dev.jeromeswannack.chineselearning.lab.data.api.RelationshipDto
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The shell's first state on a phone with no connection (docs/ROUTES.md "Learner or teacher"): a learner who
 * got a student keeps the learner's tabs and opens on Study; "Use the app as" changes both.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = LabApp::class)
class ShellModeTest {
    private val app: LabApp = ApplicationProvider.getApplicationContext()
    private val models = mutableListOf<ShellViewModel>()

    @After fun tearDown() = models.forEach { it.viewModelScope.cancel() }

    private fun seed(decks: Int, students: Int, syncedOnce: Boolean = true) {
        app.prefs.accountRole = "student"
        app.prefs.lastSyncAt = if (syncedOnce) 1_790_000_000_000L else 0L
        runBlocking {
            app.repo.dao.upsertDecks((0 until decks).map { DeckEntity("d$it", "Deck $it", null, 3, 6, it, "2026-09-01T00:00:00.000Z") })
            app.cache.put(
                NavKeys.RELATIONSHIPS, NavKeys.KIND,
                MyRelationshipsDto(students = (0 until students).map { RelationshipDto(id = "r$it", requester_id = "me", recipient_id = "s$it", requester_role = "tutor", status = "active") }),
            )
        }
    }

    private fun boot(): ShellViewModel = ShellViewModel(app).also { models += it; waitFor(it) { s -> s.role.loaded } }

    private fun waitFor(vm: ShellViewModel, check: (ShellState) -> Boolean) {
        repeat(1500) {
            shadowOf(Looper.getMainLooper()).idle()
            if (vm.state.value?.let(check) == true) return
            Thread.sleep(10)
        }
        throw AssertionError("timed out; the shell is ${vm.state.value}")
    }

    private fun tabs(vm: ShellViewModel) = vm.state.value!!.tabs.map { it.label }

    @Test fun aLearnerWithAStudentKeepsTheLearnersApp() {
        seed(decks = 3, students = 1)
        val vm = boot()
        assertEquals(listOf("Study", "Chats", "Add", "Progress", "More"), tabs(vm))
        assertEquals("/", vm.state.value!!.landing)
        assertEquals(true, vm.state.value!!.role.hasStudents)
        assertEquals("learner", app.prefs.navLayout)

        // Settings → "Use the app as: Teacher": the tabs follow at once.
        app.prefs.appMode = AppModes.Mode.TEACHER
        app.repo.notifyLocalChange()
        waitFor(vm) { it.role.layout == Layout.TEACHER }
        assertEquals(listOf("Students", "Chats", "Study", "Progress", "More"), tabs(vm))
        assertEquals("/connections", boot().state.value!!.landing)
    }

    @Test fun studentsAndNothingToStudyOpensOnStudents() {
        seed(decks = 0, students = 1)
        val vm = boot()
        assertEquals(listOf("Students", "Chats", "Study", "More"), tabs(vm))
        assertEquals("/connections", vm.state.value!!.landing)
    }

    @Test fun anEmptyPhoneBeforeTheFirstSyncIsNotATeacher() {
        seed(decks = 0, students = 1, syncedOnce = false)
        assertEquals(Layout.LEARNER, boot().state.value!!.role.layout)
        // What this phone last settled on stands in until the counts are known.
        app.prefs.navLayout = "teacher_only"
        assertEquals(Layout.TEACHER_ONLY, boot().state.value!!.role.layout)
    }

    @Test fun aTutorAccountIsUntouchedUntilItChoosesLearner() {
        seed(decks = 3, students = 2)
        app.prefs.accountRole = "tutor"
        assertEquals(listOf("Students", "Chats", "Decks", "Library", "More"), tabs(boot()))
        app.prefs.appMode = AppModes.Mode.LEARNER
        val vm = boot()
        assertEquals(listOf("Study", "Chats", "Add", "Progress", "More"), tabs(vm))
        assertEquals("/", vm.state.value!!.landing)
    }
}
