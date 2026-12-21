package dev.jeromeswannack.chineselearning.lab.ui.calls

import dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem
import dev.jeromeswannack.chineselearning.lab.core.calls.CallChatMessage
import dev.jeromeswannack.chineselearning.lab.core.calls.CharId
import dev.jeromeswannack.chineselearning.lab.core.calls.LinkStatus
import dev.jeromeswannack.chineselearning.lab.core.calls.ServerMessage
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 🖼 Pictures and link cards on the board, the controller's side (web TextBoard.tsx + services/calls/textBoard.ts):
 * the room's list shown per page, my picture uploaded then placed, a link typed on its own line asked for once I
 * leave the line (with a gap of blank lines opened for its card), dismissed with its gap closed.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class BoardItemsControllerTest {
    private val key = "board-images/r-rel1/abcdef123456.jpg"

    private class Rig(scope: TestScope) {
        val room = CallControllerTest.FakeRoom()
        val uploads = ArrayList<PreparedBoardImage>()
        var fail: String? = null
        val controller = CallController(
            "call1", "me",
            CallDeps(
                openRoom = { h, _ -> room.handlers = h; room },
                media = CallControllerTest.FakeMedia(), recorder = CallControllerTest.FakeRecorder(),
                endCall = {}, drainUploads = {}, closeOrphans = {},
                uploadEveryMs = 60_000,
                now = { scope.testScheduler.currentTime },
                log = {},
                userId = { "me" },
                uploadBoardImage = { img -> fail?.let { throw IllegalStateException(it) }; uploads += img; Triple("board-images/r-rel1/uploaded1234.jpg", img.width, img.height) },
                boardWidthDp = { 380.0 },
            ),
            scope.backgroundScope,
        )
        fun sentOf(type: String) = room.sent.filter { it["type"]!!.jsonPrimitive.content == type }
    }

    private fun TestScope.live(items: List<BoardPageItem> = emptyList()): Rig {
        val rig = Rig(this)
        rig.controller.join(record = false)
        runCurrent()
        rig.room.handlers.onStatus(RoomStatus.OPEN)
        rig.room.handlers.onMessage(
            ServerMessage.Welcome("c-me", 1, 1, emptyList(), emptyList(), listOf(CallChatMessage("m1", "u2", "王老师", "你好", 1)), text = emptyList(), page = "p1", pageItems = items),
        )
        runCurrent()
        return rig
    }

    @Test fun theRoomsListIsShownForMyPage() = runTest(UnconfinedTestDispatcher()) {
        val img = BoardPageItem.Image("a", "u2", key, null, 16.0, 20.0, 200.0, 100.0)
        val rig = live(listOf(img))
        assertEquals(listOf(img), rig.controller.state.value.boardItems.items)
        rig.room.handlers.onMessage(ServerMessage.PageItems("p1", listOf(img.copy(x = 50.0))))
        runCurrent()
        assertEquals(50.0, rig.controller.state.value.boardItems.items.single().x, 0.0)
        // Another page's list is kept for later, not shown.
        rig.room.handlers.onMessage(ServerMessage.PageItems("p2", emptyList()))
        runCurrent()
        assertEquals(1, rig.controller.state.value.boardItems.items.size)
        // Moving / deleting my way: on my board at once, to the room.
        rig.controller.boardMoveItem("a", 80.0, 30.0)
        assertEquals(80.0, rig.controller.state.value.boardItems.items.single().x, 0.0)
        assertEquals("a", rig.sentOf("page_item").last()["item"]!!.jsonObject["id"]!!.jsonPrimitive.content)
        rig.controller.boardDeleteItem("a")
        assertTrue(rig.controller.state.value.boardItems.items.isEmpty())
        assertEquals("a", rig.sentOf("page_item_delete").single()["id"]!!.jsonPrimitive.content)
    }

    @Test fun aPictureUploadsThenGoesToTheRoom() = runTest(UnconfinedTestDispatcher()) {
        val rig = live()
        rig.controller.textChanged("茶馆", 2, 2, composing = false)
        rig.controller.boardAddPicture({ PreparedBoardImage(ByteArray(10), "image/jpeg", 1600, 1200) }, "button")
        runCurrent()
        val placed = rig.controller.state.value.boardItems.items.single() as BoardPageItem.Image
        assertEquals("board-images/r-rel1/uploaded1234.jpg", placed.key)
        assertEquals(348.0, placed.w, 0.0) // fits the 380 dp board
        assertTrue(placed.anchor != null) // under my caret's line
        val msg = rig.sentOf("page_item").single()["item"]!!.jsonObject
        assertEquals("image", msg["kind"]!!.jsonPrimitive.content)
        assertEquals(2, msg["anchor"]!!.jsonArray.size)
        assertTrue(rig.controller.state.value.boardItems.pending.isEmpty())
    }

    @Test fun aFailedUploadSaysWhyAndRetries() = runTest(UnconfinedTestDispatcher()) {
        val rig = live()
        rig.fail = "You're offline — tap Retry once you're back online"
        rig.controller.boardAddPicture({ PreparedBoardImage(ByteArray(10), "image/jpeg", 400, 300) }, "paste")
        runCurrent()
        val p = rig.controller.state.value.boardItems.pending.single()
        assertTrue(p.failed)
        assertEquals("You're offline — tap Retry once you're back online", p.error)
        rig.fail = null
        rig.controller.boardRetryPicture(p.id)
        runCurrent()
        assertTrue(rig.controller.state.value.boardItems.pending.isEmpty())
        assertEquals(1, rig.uploads.size)
    }

    @Test fun aLinkGetsItsCardOnceIMoveOnAndDismissingClosesTheGap() = runTest(UnconfinedTestDispatcher()) {
        val rig = live()
        val url = "https://www.example.com/tea"
        rig.controller.textChanged("看 $url", 29, 29, composing = false)
        advanceTimeBy(CallController.UNFURL_AFTER_MS + 10)
        runCurrent()
        // Still on the link's line: nothing asked yet.
        assertTrue(rig.sentOf("board_link").isEmpty())
        rig.controller.textChanged("看 $url\n", 30, 30, composing = false)
        advanceTimeBy(CallController.UNFURL_AFTER_MS + 10)
        runCurrent()
        val ask = rig.sentOf("board_link").single()
        assertEquals(url, ask["url"]!!.jsonPrimitive.content)
        assertEquals(2, ask["anchor"]!!.jsonArray.size)
        // The gap: three blank lines under the link, my caret below them.
        assertEquals("看 $url\n\n\n\n", rig.controller.state.value.textBoard.text)
        assertEquals(33, rig.controller.state.value.textBoard.mySelection.second)
        // The room's card arrives (anchored to the link's last character), then I dismiss it: the gap closes.
        val anchor = CharId(ask["anchor"]!!.jsonArray[0].jsonPrimitive.content.toLong(), ask["anchor"]!!.jsonArray[1].jsonPrimitive.content)
        rig.room.handlers.onMessage(
            ServerMessage.PageItems("p1", listOf(BoardPageItem.Link("l1", "me", url, anchor, 16.0, 4.0, 320.0, LinkStatus.READY, "Tea", null, null, "example.com"))),
        )
        runCurrent()
        rig.controller.boardDismissLink("l1")
        runCurrent()
        assertEquals("l1", rig.sentOf("board_link_dismiss").single()["id"]!!.jsonPrimitive.content)
        assertEquals("看 $url\n", rig.controller.state.value.textBoard.text)
        assertEquals(LinkStatus.DISMISSED, (rig.controller.state.value.boardItems.items.single() as BoardPageItem.Link).status)
        // Typing on never asks for it again.
        rig.controller.textChanged("看 $url\n好", 31, 31, composing = false)
        advanceTimeBy(CallController.UNFURL_AFTER_MS + 10)
        runCurrent()
        assertEquals(1, rig.sentOf("board_link").size)
        assertTrue(BoardItems.MAX_PAGE_LINKS > 1)
    }
}
