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
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection
import dev.jeromeswannack.chineselearning.lab.core.calls.CallPeer
import dev.jeromeswannack.chineselearning.lab.core.calls.PeerMediaState
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.core.conversation.WordStatus
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import dev.jeromeswannack.chineselearning.lab.data.conversation.ShownPopup
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** 🔔 Word pop-ups in a call (docs/CONVERSATION_HELPER.md "In a video call"): the card over the stage. Made-up dialogue. */
class CallWordPopupsScreenshots : LabScreenshotTest() {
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
    private val now = { t0 + 6 * 60_000L }
    private val tutor = CallPeer("c-a", CallsSamples.TUTOR, "Minghui", null, PeerMediaState(mic = true, cam = true))
    private val live = CallState(
        phase = CallPhase.LIVE, mediaReady = true, hasMic = true, hasCamera = true, localVideo = "me", recordSupported = true,
        startedAt = t0, roomStatus = RoomStatus.OPEN, myUserId = CallsSamples.ME, screenShareSupported = true,
        remote = RemoteParticipant(tutor, video = "them", connection = "connected", tile = CallConnection.TileStatus.LIVE),
        tutorId = CallsSamples.TUTOR,
    )
    private val info = CallScreenInfo(otherName = "Minghui", myName = "Jerome", relationshipId = "r1", wordPopupsOn = true)
    private val actions = CallActions(timer = TimerActions(roomNow = now))

    @Test fun popup() = shoot("lab-calls-popups-01-word") {
        CallScreen(live, info.copy(wordPopup = ShownPopup("p1", "出差", "chūchāi", "to go on a business trip", PopupReason.UNKNOWN, "", "我上周去上海出差了。", WordStatus.NONE, 1, 0)), actions, fakeVideo, now)
    }

    @Test fun struggle() = shoot("lab-calls-popups-02-struggle") {
        CallScreen(live, info.copy(wordPopup = ShownPopup("p2", "发票", "fāpiào", "receipt (invoice)", PopupReason.ENGLISH_WORD, "", "receipt 怎么说？", WordStatus.IN_DECKS, 1, 0)), actions, fakeVideo, now)
    }
}
