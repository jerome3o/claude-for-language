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
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGuests
import dev.jeromeswannack.chineselearning.lab.data.api.CallGuestDto
import dev.jeromeswannack.chineselearning.lab.data.api.GuestLinkDto
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test

/** 🔗 Guest links, the host's side: the invite sheet before / after making the link, the "is waiting" banner, the guest list. */
class CallGuestScreenshots : LabScreenshotTest() {
    private val fakeVideo: VideoSlot = { handle, _, _, _, onFrameSize, modifier -> FakeVideo(handle as String, onFrameSize, modifier) }

    @Composable
    private fun FakeVideo(handle: String, onFrameSize: (Int, Int) -> Unit, modifier: Modifier) {
        LaunchedEffect(handle) { onFrameSize(720, 1280) }
        Box(modifier.background(Brush.verticalGradient(listOf(Color(0xFFE0B089), Color(0xFF8E5A3C)))), contentAlignment = Alignment.Center) {
            Text("🧑", fontSize = 40.sp)
        }
    }

    private val t0 = CallsSamples.T0
    private val now = { t0 + 60_000 }
    private val link = GuestLinkDto(id = "l1", call_id = "c1", max_guests = 1, admitted_count = 0, created_at = t0, expires_at = t0 + CallGuests.GUEST_LINK_TTL_MS)
    private val url = "https://app.example/g#" + "Xk3pQ9vR2mT7wY1zA8bC5dE0fG4hJ6kL9nP2qS5tU8v"
    private val prejoin = CallState(phase = CallPhase.PREJOIN, mediaReady = true, hasMic = true, hasCamera = true, localVideo = "me", recordSupported = true, myUserId = CallsSamples.ME)
    private val live = CallState(
        phase = CallPhase.LIVE, mediaReady = true, hasMic = true, hasCamera = true, localVideo = "me", recordSupported = true,
        startedAt = t0, roomStatus = RoomStatus.OPEN, myUserId = CallsSamples.ME,
        guests = listOf(CallGuests.Entry("g1", "Ana", CallGuests.Status.WAITING, t0 + 30_000)),
    )
    private val info = CallScreenInfo(title = "Call with a guest", myName = "Sam", guestLinks = GuestLinksUi(loaded = true))

    @Test fun prejoinSheet() = shoot("lab-calls-guest-01-make") {
        CallScreen(prejoin, info, CallActions(), fakeVideo, now, initialGuestSheet = true)
    }

    @Test fun linkMade() = shoot("lab-calls-guest-02-link") {
        CallScreen(prejoin, info.copy(guestLinks = GuestLinksUi(link = link, url = url, loaded = true)), CallActions(), fakeVideo, now, initialGuestSheet = true)
    }

    @Test fun waitingBanner() = shoot("lab-calls-guest-03-waiting") {
        CallScreen(live, info.copy(guestLinks = GuestLinksUi(link = link, url = url, loaded = true)), CallActions(), fakeVideo, now)
    }

    @Test fun guestListInTheCall() = shoot("lab-calls-guest-04-list") {
        CallScreen(
            live.copy(guests = listOf(CallGuests.Entry("g1", "Ana", CallGuests.Status.IN_CALL, t0), CallGuests.Entry("g2", "Bo", CallGuests.Status.WAITING, t0 + 5_000))),
            info.copy(guestLinks = GuestLinksUi(link = link.copy(max_guests = 2, admitted_count = 1), url = url, loaded = true, canInvite = true, pastGuests = listOf(CallGuestDto("g1", "Ana", "admitted", t0, t0)))),
            CallActions(), fakeVideo, now, initialGuestSheet = true,
        )
    }

    /** Admit / Decline on the banner reach the actions with the first waiting guest. */
    @Test fun bannerActions() {
        val got = mutableListOf<String>()
        compose.setContent {
            LabTheme {
                GuestWaitingBanner(
                    listOf(CallGuests.Entry("g1", "Ana", CallGuests.Status.WAITING, 1), CallGuests.Entry("g2", "Bo", CallGuests.Status.WAITING, 2)),
                    GuestLinkActions(onAdmit = { got += "admit:$it" }, onDecline = { got += "decline:$it" }),
                    onOpen = {},
                )
            }
        }
        compose.onNodeWithText("Ana is waiting (+1)").assertExists()
        compose.onNodeWithText("Admit").performClick()
        compose.onNodeWithText("Decline").performClick()
        assertEquals(listOf("admit:g1", "decline:g1"), got)
    }
}
