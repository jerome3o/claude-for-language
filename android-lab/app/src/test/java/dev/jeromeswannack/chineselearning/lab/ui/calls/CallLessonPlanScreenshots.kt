package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection
import dev.jeromeswannack.chineselearning.lab.core.calls.CallLessonPlan
import dev.jeromeswannack.chineselearning.lab.core.calls.CallPeer
import dev.jeromeswannack.chineselearning.lab.core.calls.PeerMediaState
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Assert.assertEquals
import org.junit.Test

/** 📋 This lesson (core CallLessonPlan): the chip in the top bar, the sheet (one item done), a tick from the sheet. */
class CallLessonPlanScreenshots : LabScreenshotTest() {
    private val fakeVideo: VideoSlot = { handle, _, _, _, onFrameSize, modifier -> FakeVideo(handle as String, onFrameSize, modifier) }

    @Composable
    private fun FakeVideo(handle: String, onFrameSize: (Int, Int) -> Unit, modifier: Modifier) {
        val size = if (handle == "them") listOf(1280, 720) else listOf(720, 1280)
        LaunchedEffect(handle) { onFrameSize(size[0], size[1]) }
        val colors = if (handle == "them") listOf(Color(0xFF7C9A92), Color(0xFF34495E)) else listOf(Color(0xFFE0B089), Color(0xFF8E5A3C))
        Box(modifier.background(Brush.verticalGradient(colors)), contentAlignment = Alignment.Center) {
            Text(if (handle == "them") "👩‍🏫" else "🧑", fontSize = if (handle == "them") 96.sp else 40.sp)
        }
    }

    private val t0 = CallsSamples.T0
    private val nowMs = t0 + 18 * 60_000
    private val now = { nowMs }
    private val plan = CallLessonPlan.afterActivity(
        CallLessonPlan.make(), CallLessonPlan.Session("booking-restaurant", listOf(false)), t0 + 15 * 60_000, "Minghui",
    )!!
    private val tutor = CallPeer("c-a", CallsSamples.TUTOR, "Minghui", null, PeerMediaState(mic = true, cam = true))
    private val studentView = CallState(
        phase = CallPhase.LIVE, mediaReady = true, hasMic = true, hasCamera = true, localVideo = "me", recordSupported = true,
        startedAt = t0, roomStatus = RoomStatus.OPEN, myUserId = CallsSamples.ME, screenShareSupported = true,
        remote = RemoteParticipant(tutor, video = "them", connection = "connected", tile = CallConnection.TileStatus.LIVE),
        tutorId = CallsSamples.TUTOR, lessonPlan = plan,
    )
    private val info = CallScreenInfo(otherName = "Minghui", myName = "Jerome", relationshipId = "r1")
    private val actions = CallActions(timer = TimerActions(roomNow = now))

    @Test fun chip() = shoot("lab-calls-lesson-plan-01-chip") {
        CallScreen(studentView, info, actions, fakeVideo, now)
    }

    @Test fun sheet() = shoot("lab-calls-lesson-plan-02-sheet") {
        CallScreen(studentView, info, actions, fakeVideo, now, initialLessonPlanSheet = true)
    }

    @Test fun startedFromTheSheet() = shoot("lab-calls-lesson-plan-03-fresh") {
        CallScreen(studentView.copy(lessonPlan = CallLessonPlan.make()), info, actions, fakeVideo, now, initialLessonPlanSheet = true)
    }

    /** The sheet works: the circle ticks by hand, the row starts its activity, Directions says it's on the web. */
    @Test fun sheetActions() {
        val sent = mutableListOf<CallLessonPlan.Action>()
        val started = mutableListOf<String>()
        compose.setContent {
            LabTheme {
                Column { LessonPlanSheet(plan, running = null, actions = LessonPlanActions(onAction = { sent += it }, onStart = { started += it })) }
            }
        }
        compose.onNodeWithTag("lesson-plan-sheet").assertIsDisplayed()
        compose.onNodeWithText("on the web", substring = true).assertIsDisplayed()
        compose.onNodeWithText("✓ Done in the call").assertIsDisplayed()
        compose.onNodeWithTag("lesson-plan-tick-numbers").performClick()
        compose.onNodeWithTag("lesson-plan-tick-booking").performClick()
        assertEquals(listOf<CallLessonPlan.Action>(CallLessonPlan.Action.Tick("numbers"), CallLessonPlan.Action.Untick("booking")), sent)
        // Booking is done: its row still starts it again (another round); Directions never starts here.
        compose.onNodeWithTag("lesson-plan-start-booking").performClick()
        compose.onNodeWithTag("lesson-plan-start-directions").performClick()
        assertEquals(listOf("booking-restaurant"), started)
    }
}
