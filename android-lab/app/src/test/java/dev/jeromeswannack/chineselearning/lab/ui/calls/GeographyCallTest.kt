package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.GeographyCall
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 🗺️ China map in a call (docs/VIDEO_CALLS.md): the tutor's tile shows the highlighted place's name and the clue
 * picker and sends what she picks; the student's tile — made from the room's filtered view, as his socket gets it —
 * never shows the name, only the outline and the clues shown; in the basics the tutor marks a claim by hand.
 */
class GeographyCallTest : LabScreenshotTest() {
    private val t = "tutor-1"
    private val s = "student-1"
    private val t0 = 1_766_000_000_000L

    private fun start(): ActivitySession = CallActivities.start(
        GeographyCall.SPEC, CallActivities.StartOptions("sess-geo", s, t, listOf(t, s), mapOf(t to "王老师", s to "Jerome"), t0),
    )
    private fun ActivitySession.by(actor: String, a: ActivityAction) = CallActivities.reduce(this, a, actor, t0 + 1_000) ?: error("refused $a by $actor")

    private val hinted: ActivitySession by lazy {
        start().by(s, ActivityAction.GeoPick("provinces", "china")).by(s, ActivityAction.GeoAnswer("北京 上海")).by(t, ActivityAction.GeoHintAct(id = "fujian"))
            .by(t, ActivityAction.GeoClueAct("char"))
    }

    @Test
    fun theTutorSeesTheNameAndPicksAClue() {
        val acts = mutableListOf<ActivityAction>()
        compose.setContent { LabTheme { Column(Modifier.verticalScroll(rememberScrollState())) { GeographyBody(hinted, t, "b", ActivityActions(act = { acts += it }), wide = false) } } }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-call-secret").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("福建", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("geo-call-clue-capital").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(listOf<ActivityAction>(ActivityAction.GeoClueAct("capital")), acts)
    }

    @Test
    fun theStudentNeverSeesTheName() {
        val view = GeographyCall.viewFor(hinted, s)
        assertNull(view.data.geo!!.round!!.hint)
        assertTrue(view.data.geo!!.spot?.path?.isNotEmpty() == true)
        compose.setContent { LabTheme { Column(Modifier.verticalScroll(rememberScrollState())) { GeographyBody(view, s, "a", ActivityActions(), wide = false) } } }
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodesWithText("福建", substring = true, useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("Fújiàn", substring = true, useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("Give a clue", useUnmergedTree = true).fetchSemanticsNodes().size)
        compose.onNodeWithText("福＿", useUnmergedTree = true).assertIsDisplayed()
    }

    /** Security review: nothing in the student's tile (test tags, descriptions, texts) carries the id of a place not named yet. */
    @Test
    fun theStudentsTileCarriesNoIdOfAnUnnamedPlace() {
        val view = GeographyCall.viewFor(hinted, s)
        compose.setContent { LabTheme { Column(Modifier.verticalScroll(rememberScrollState())) { GeographyBody(view, s, "a", ActivityActions(), wide = false) } } }
        compose.waitForIdle()
        fun all(n: SemanticsNode): List<SemanticsNode> = listOf(n) + n.children.flatMap { all(it) }
        val said = all(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode()).flatMap { node -> node.config.map { (k, v) -> "${k.name}=$v" } }
        assertTrue(said.isNotEmpty())
        val named = hinted.data.geo!!.round!!.named.toSet()
        for (r in ChinaMapData.map.regions) {
            if (r.id in named) continue
            val token = Regex("(^|[^a-z])${r.id}([^a-z]|$)")
            assertEquals(emptyList(), said.filter { token.containsMatchIn(it) }, r.id)
        }
    }

    private val facts: ActivitySession by lazy {
        val claims = Json.parseToJsonElement(
            """[{"claim":"It is in the northeast","quote":"在东北","verdict":"inaccurate","correction":"It is in the southwest.","fact_id":null}]""",
        ) as JsonArray
        start().by(t, ActivityAction.GeoPick("facts", "sichuan")).by(s, ActivityAction.GeoCheck("四川在东北。", claims))
    }

    @Test
    fun theTutorMarksAClaimByHand() {
        val acts = mutableListOf<ActivityAction>()
        compose.setContent { LabTheme { Column(Modifier.verticalScroll(rememberScrollState())) { GeographyBody(facts, t, "b", ActivityActions(act = { acts += it }), wide = false) } } }
        compose.waitForIdle()
        compose.onNodeWithTag("geo-call-fact-list").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("geo-call-mark-right-0-0").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(listOf<ActivityAction>(ActivityAction.GeoMarkAct(0.0, 0.0, "accurate", true)), acts)
    }

    @Test
    fun theStudentHasNoFactList() {
        compose.setContent { LabTheme { Column(Modifier.verticalScroll(rememberScrollState())) { GeographyBody(GeographyCall.viewFor(facts, s), s, "a", ActivityActions(), wide = false) } } }
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodesWithText("The basics — only you see these", substring = true, useUnmergedTree = true).fetchSemanticsNodes().size)
        compose.onNodeWithTag("geo-call-checks").performScrollTo().assertIsDisplayed()
    }
}
