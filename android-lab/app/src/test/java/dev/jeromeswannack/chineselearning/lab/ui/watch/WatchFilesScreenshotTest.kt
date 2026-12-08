package dev.jeromeswannack.chineselearning.lab.ui.watch

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import dev.jeromeswannack.chineselearning.lab.data.api.WatchListDto
import dev.jeromeswannack.chineselearning.lab.data.api.WatchVideoDto
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.data.watch.WatchFileUpload
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * 📺 Watch — his own video files (docs/WATCH.md "Video files"): the add card (picked, uploading), a file on
 * the list, the player streaming / playing from the phone / offline. The video is a drawn stand-in — no
 * frame of a real video is in the repo.
 */
class WatchFilesScreenshotTest : LabScreenshotTest() {
    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun reset() = DeviceWords.setForTests(null)

    private val id = "uv_0123456789abcdef01234567"

    private fun file(status: String, position: Long = 0) = WatchVideoDto(
        id, title = "第一集 · 家里的晚饭", channel = "家常菜", duration_ms = 2_640_000, status = status, position_ms = position,
        progress_total = if (status == "ready") 8 else null, kind = "file", bytes = 1_288_490_189, filename = "家常菜.第一集.mkv", mime = "video/x-matroska",
        media_path = if (status == "uploading") null else "/api/user-video-media/$id", src = "upload:$id",
    )

    private val list = WatchListUi(
        list = Loadable(
            WatchListDto(
                listOf(
                    file("ready", position = 1_250_000),
                    WatchVideoDto("aaaaaaaaaa1", title = "小欢喜 第1集", channel = "华策影视", duration_ms = 2_700_000, status = "ready", progress_total = 812),
                    file("uploading").copy(id = "uv_unfinished00000000000000", title = "第二集", duration_ms = 2_580_000),
                ),
            ),
        ),
        resumable = setOf("uv_unfinished00000000000000"),
    )

    @Composable
    private fun FileStandIn(m: Modifier, clock: String) {
        Box(m.background(Color(0xFF1E1B4B)), contentAlignment = Alignment.Center) {
            Text("▶ 家常菜.第一集.mkv  $clock", color = Color.White.copy(alpha = 0.85f), fontSize = 15.sp)
        }
    }

    private fun player(source: FileVideoSource?, online: Boolean = true, kept: Boolean = false, keep: Float? = null) = WatchSamples.player(positionMs = 9_600).let { base ->
        base.copy(id = id, video = file("ready", 9_600).copy(lines = base.lines), fileSource = source, online = online, kept = kept, hasLocal = source?.kind == "local", keepFraction = keep)
    }

    @Test fun listWithAFile() = shoot("watch-files-01-list") {
        WatchListScreen(list, WatchListActions(onBack = {}), thumbnails = emptyMap())
    }

    @Test fun picked() = shoot("watch-files-02-picked") {
        WatchListScreen(
            list.copy(picked = PickedVideo(null, "家常菜.第一集.mkv", 1_288_490_189, "video/x-matroska", null, null), fileTitle = "第一集 · 家里的晚饭", fileSeries = "家常菜"),
            WatchListActions(onBack = {}), thumbnails = emptyMap(),
        )
    }

    @Test fun uploading() {
        shoot("watch-files-03-uploading") {
            WatchListScreen(
                list.copy(
                    picked = PickedVideo(null, "家常菜.第一集.mkv", 1_288_490_189, "video/x-matroska", null, null), fileTitle = "第一集 · 家里的晚饭", fileSeries = "家常菜",
                    upload = WatchFileUpload("家常菜.第一集.mkv", 1_288_490_189, "第一集 · 家里的晚饭", "uploading", 0.37f, track = "extracted"),
                ),
                WatchListActions(onBack = {}), thumbnails = emptyMap(),
            )
        }
        compose.onNodeWithText("Uploading… 37% — you can use other screens meanwhile").assertIsDisplayed()
    }

    @Test fun tooBig() = shoot("watch-files-04-too-big") {
        val bytes = 5L * 1024 * 1024 * 1024
        WatchListScreen(
            list.copy(picked = PickedVideo(null, "整部电影.mkv", bytes, null, Watch.fileProblem("整部电影.mkv", null, bytes), null)),
            WatchListActions(onBack = {}), thumbnails = emptyMap(),
        )
    }

    @Test fun streaming() {
        shoot("watch-files-05-player-streaming") {
            WatchPlayerScreen(player(FileVideoSource("https://api.example/api/user-video-media/$id", "stream")), WatchPlayerActions()) { m -> FileStandIn(m, "0:09") }
        }
        compose.onNodeWithTag(WatchTags.FILE_SOURCE).assertIsDisplayed()
        compose.onNodeWithText("☁ Streaming from your account").assertIsDisplayed()
    }

    @Test fun keeping() = shoot("watch-files-06-player-keeping") {
        WatchPlayerScreen(player(FileVideoSource("https://api.example/api/user-video-media/$id", "stream"), keep = 0.62f), WatchPlayerActions()) { m -> FileStandIn(m, "0:09") }
    }

    @Test fun fromThePhoneOffline() {
        shoot("watch-files-07-player-offline-from-phone", dark = true) {
            WatchPlayerScreen(player(FileVideoSource("content://media/video/1", "local"), online = false), WatchPlayerActions()) { m -> FileStandIn(m, "0:09") }
        }
        compose.onNodeWithText("📱 Playing from this phone — works offline").assertIsDisplayed()
    }

    @Test fun streamOffline() {
        shoot("watch-files-08-player-offline-stream") {
            WatchPlayerScreen(player(FileVideoSource("https://api.example/api/user-video-media/$id", "stream"), online = false), WatchPlayerActions()) { m -> FileStandIn(m, "0:09") }
        }
        compose.onNodeWithText("This video streams from your account").assertIsDisplayed()
    }

    @Test fun cantPlay() {
        shoot("watch-files-09-player-cant-play") {
            val ui = player(FileVideoSource("content://media/video/1", "local")).copy(ready = false, playing = false, playerProblem = Watch.filePlayerProblem("unsupported", 4003, "mkv", "lab"))
            WatchPlayerScreen(ui, WatchPlayerActions()) { m -> FileStandIn(m, "0:09") }
        }
        compose.onNodeWithText("The phone can’t play this .mkv file").assertIsDisplayed()
    }

    @Test fun playability() {
        val stream = player(FileVideoSource("https://x", "stream"))
        assertTrue(stream.isFile)
        assertTrue(stream.videoCanPlay)
        assertFalse(stream.copy(online = false).videoCanPlay)
        assertTrue(player(FileVideoSource("content://x", "local"), online = false).videoCanPlay)
        assertTrue(player(FileVideoSource("file:///x", "kept"), online = false).videoCanPlay)
        assertFalse(player(null).videoCanPlay)
        assertEquals("upload:$id", file("ready").src)
        assertTrue(file("ready").isFile)
        assertFalse(WatchVideoDto("aaaaaaaaaa1").isFile)
    }
}
