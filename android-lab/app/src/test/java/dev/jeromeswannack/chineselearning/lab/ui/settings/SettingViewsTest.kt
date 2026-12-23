package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AppMenu
import dev.jeromeswannack.chineselearning.lab.core.AppModes
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreActions
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreScreen
import dev.jeromeswannack.chineselearning.lab.ui.more.MoreUi
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasSetTextAction
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.annotation.Config

/** Settings by category: every setting of core AppMenu has a control, every category page draws with the real app. */
@Config(application = LabApp::class)
class SettingViewsTest : LabScreenshotTest() {
    private val app: LabApp get() = ApplicationProvider.getApplicationContext()
    private val env = SettingsEnv(role = NavRole(hasStudents = true, hasTutor = true, loaded = true), isAdmin = true)

    @Test fun everySettingHasAControlAndNoneIsLeftOver() {
        val lab = AppMenu.SETTINGS.filter { it.app != AppMenu.App.WEB }.map { it.id }.toSet()
        assertEquals(lab, SETTING_VIEWS.keys + APP_SETTING_VIEWS.keys)
        assertTrue((SETTING_VIEWS.keys intersect APP_SETTING_VIEWS.keys).isEmpty())
        assertTrue(ROW_SETTINGS.all { it in lab })
    }

    @Test fun study() = page("study")
    @Test fun cards() = page("cards")
    @Test fun cardsFocused() = page("cards", focus = "tone-check", suffix = "-focus")
    @Test fun lessons() = page("lessons")
    @Test fun listening() = page("listening")
    @Test fun chat() = page("chat")
    @Test fun notifications() = page("notifications")
    @Test fun appPage() = page("app")
    @Test fun account() = page("account")
    @Test fun advanced() = page("advanced")

    private fun page(category: String, focus: String? = null, suffix: String = "") =
        shoot("settings-20-$category$suffix", settleMs = 600) { SettingsCategoryScreen(category, SettingsUi(), env, SettingsActions(onBack = {}), app, focus) }

    @Test fun searchOpensAFeatureOrTheSettingItself() {
        val opened = mutableListOf<String>()
        val items = mutableListOf<Pair<String, String>>()
        val searches = mutableListOf<Triple<String, String?, Int>>()
        compose.setContent {
            LabTheme {
                MoreScreen(
                    MoreUi(userName = "Alex Chen", role = NavRole(loaded = true)),
                    MoreActions(open = { opened += it }, openItem = { i, from -> items += i.id to from }, onSearchDone = { k, id, n -> searches += Triple(k, id, n) }),
                )
            }
        }
        val field = compose.onNode(hasSetTextAction())
        field.performTextInput("麻将")
        compose.waitForIdle()
        compose.onNodeWithText("Mahjong", substring = true).performClick()
        assertEquals(listOf("mahjong" to "search"), items)
        compose.onNodeWithText("✕").performClick()
        field.performTextInput("tone check")
        compose.waitForIdle()
        compose.onNodeWithTag("menu-row-setting-tone-check").performClick()
        assertEquals(listOf("/settings/cards?focus=tone-check"), opened)
        assertEquals(listOf(Triple("item", "mahjong", 1), Triple("setting", "tone-check", 1)), searches)
    }

    @Test fun theProfileCardSaysWhichAppAndLeadsToTheSwitch() {
        val opened = mutableListOf<String>()
        compose.setContent { LabTheme { MoreScreen(MoreUi(userName = "Alex Chen", role = NavRole(hasStudents = true, loaded = true), appMode = AppModes.Mode.LEARNER), MoreActions(open = { opened += it })) } }
        compose.onNodeWithTag("menu-app-mode").performClick()
        assertEquals(listOf("/settings/app?focus=app-mode"), opened)
        compose.onNodeWithText("My students").assertExists()
    }
}
