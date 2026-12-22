package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseFallback
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import dev.jeromeswannack.chineselearning.lab.core.calls.CallPeer
import dev.jeromeswannack.chineselearning.lab.core.calls.PeerMediaState
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.Assert.assertEquals
import org.junit.Test

/** 🎧 Noise cancellation: the sheet before joining, the ⋯ menu in the call, the note when Strong can't go on. */
class CallNoiseScreenshots : LabScreenshotTest() {
    private val fakeVideo: VideoSlot = { _, _, _, _, onFrameSize, modifier -> FakeVideo(onFrameSize, modifier) }

    @Composable
    private fun FakeVideo(onFrameSize: (Int, Int) -> Unit, modifier: Modifier) {
        LaunchedEffect(Unit) { onFrameSize(720, 1280) }
        Box(modifier.background(Brush.verticalGradient(listOf(Color(0xFFE0B089), Color(0xFF8E5A3C)))), contentAlignment = Alignment.Center) { Text("🧑", fontSize = 40.sp) }
    }

    private val t0 = CallsSamples.T0
    private val now = { t0 + 60_000 }
    private val strong = NoiseStatus(NoiseMode.STRONG, NoiseMode.STRONG)
    private val slow = NoiseStatus(NoiseMode.STRONG, NoiseMode.STANDARD, fallback = NoiseFallback.SLOW)
    private val prejoin = CallState(phase = CallPhase.PREJOIN, mediaReady = true, hasMic = true, hasCamera = true, localVideo = "me", recordSupported = true, myUserId = CallsSamples.ME)
    private val live = CallState(
        phase = CallPhase.LIVE, mediaReady = true, hasMic = true, hasCamera = true, localVideo = "me", recordSupported = true,
        startedAt = t0, roomStatus = RoomStatus.OPEN, turn = true, myUserId = CallsSamples.ME, noise = strong,
        remote = RemoteParticipant(CallPeer("c-1", "u2", "王老师", null, PeerMediaState(mic = true, cam = true), null), video = "them", connection = "connected"),
    )
    private val info = CallScreenInfo(title = "Lesson", otherName = "王老师", myName = "Sam")

    @Test fun beforeJoining() = shoot("calls-noise-01-prejoin") {
        CallScreen(prejoin, info, CallActions(), fakeVideo, now, initialNoiseSheet = true)
    }

    @Test fun beforeJoiningStrong() = shoot("calls-noise-02-prejoin-strong") {
        CallScreen(prejoin.copy(noise = strong), info, CallActions(), fakeVideo, now, initialNoiseSheet = true)
    }

    @Test fun inTheCallMenu() = shoot("calls-noise-03-menu") {
        val scroll = rememberScrollState(Int.MAX_VALUE)
        Column(Modifier.background(Lab.colors.surface).verticalScroll(scroll)) { CallMoreMenu(live, info, CallActions(), close = {}) }
    }

    @Test fun fellBack() = shoot("calls-noise-04-fallback") {
        CallScreen(live.copy(noise = slow, noiseNote = BoardNotice(1, NoiseFallback.SLOW.note)), info, CallActions(), fakeVideo, now)
    }

    @Test fun fellBackInTheMenuDark() = shoot("calls-noise-05-fallback-menu", dark = true) {
        Column(Modifier.background(Lab.colors.surface)) { NoiseSetting(slow, {}) }
    }

    @Test fun choosing() {
        val got = ArrayList<NoiseMode>()
        compose.setContent {
            LabTheme {
                var s by remember { mutableStateOf(NoiseStatus()) }
                NoiseSetting(s, { got += it; s = if (got.size == 1) slow else strong })
            }
        }
        compose.onNodeWithTag("noise-strong").performClick()
        compose.onNodeWithText(NoiseFallback.SLOW.note).assertIsDisplayed()
        compose.onNodeWithText("Try again").performClick()
        compose.onNodeWithText(NoiseMode.STRONG.hint).assertIsDisplayed()
        assertEquals(listOf(NoiseMode.STRONG, NoiseMode.STRONG), got)
    }
}
