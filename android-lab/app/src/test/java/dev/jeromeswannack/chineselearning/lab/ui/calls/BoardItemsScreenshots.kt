package dev.jeromeswannack.chineselearning.lab.ui.calls

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem
import dev.jeromeswannack.chineselearning.lab.core.calls.CharId
import dev.jeromeswannack.chineselearning.lab.core.calls.LinkStatus
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/**
 * 🖼 Pictures and 🔗 link cards on the board (web BoardItems.tsx): a picture under the writing with its grip, a
 * link's card in the gap under its line with ⠿ / ↗ / ✕ beside it, a selected picture's frame + corner handles,
 * and an upload that failed offline (with Retry).
 */
class BoardItemsScreenshots : LabScreenshotTest() {
    private val url = "https://en.wikipedia.org/wiki/Chinese_tea"
    private val text = "在茶馆点茶 zài cháguǎn diǎn chá\n我要一杯绿茶。Wǒ yào yì bēi lǜchá.\n茶的种类\n$url\n\n\n\n乌龙茶 wūlóngchá oolong\n"

    private fun teahouse(): androidx.compose.ui.graphics.ImageBitmap {
        val b = Bitmap.createBitmap(600, 400, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.shader = LinearGradient(0f, 0f, 0f, 400f, 0xFFFDE7C8.toInt(), 0xFFF3C98B.toInt(), Shader.TileMode.CLAMP)
        c.drawRect(0f, 0f, 600f, 400f, p)
        p.shader = null
        p.color = 0xFF8C5C3C.toInt(); c.drawRect(0f, 280f, 600f, 400f, p)
        for ((x, col) in listOf(115f to 0xFFF5F5EF, 300f to 0xFFCFE9DF, 485f to 0xFFF7E3C6)) {
            p.color = 0xFF6B4A2F.toInt(); c.drawOval(RectF(x - 65, 265f, x + 65, 305f), p)
            p.color = col.toInt(); c.drawRoundRect(RectF(x - 45, 180f, x + 45, 270f), 18f, 18f, p)
            p.style = Paint.Style.STROKE; p.strokeWidth = 4f; p.color = 0xFF5A4532.toInt()
            c.drawRoundRect(RectF(x - 45, 180f, x + 45, 270f), 18f, 18f, p); c.drawArc(RectF(x + 30, 200f, x + 70, 245f), -90f, 180f, false, p)
            p.style = Paint.Style.FILL
        }
        p.color = 0xFF7A2A1E.toInt(); p.textSize = 76f; p.isFakeBoldText = true; c.drawText("茶馆", 36f, 100f, p)
        p.color = 0xFF5A3A2C.toInt(); p.textSize = 32f; p.isFakeBoldText = false; c.drawText("绿茶 · 红茶 · 乌龙茶", 40f, 150f, p)
        return b.asImageBitmap()
    }

    private fun ui(withPending: Boolean = false): BoardItemsUi {
        val linkEnd = text.indexOf(url) + url.length
        val pictureAt = text.length
        val items = listOf(
            BoardPageItem.Link("l1", "u2", url, CharId(1, "a"), 16.0, 4.0, 320.0, LinkStatus.READY, "Chinese tea", "Chinese teas can be classified into several categories: green, oolong, black…", null, "Wikipedia"),
            BoardPageItem.Image("p1", "u2", "board-images/r-rel1/teahouse1234.jpg", CharId(2, "a"), 16.0, 8.0, 360.0, 240.0),
        )
        val pending = if (withPending) listOf(PendingBoardImage("q1", "p1", null, 40.0, 470.0, 300.0, 200.0, failed = true, error = "You're offline — tap Retry once you're back online")) else emptyList()
        // Character indexes of the anchors (the sample text is BMP-only, so UTF-16 = characters).
        return BoardItemsUi("p1", items, pending, mapOf("l1" to linkEnd, "p1" to pictureAt))
    }

    private fun actions(bitmap: androidx.compose.ui.graphics.ImageBitmap) = BoardItemActions(loadImage = { bitmap }, onPastePicture = {})

    @Test fun pictureAndCard() = shoot("lab-board-items-01-picture-and-card") {
        val bmp = teahouse()
        Column(Modifier.fillMaxSize()) {
            TextBoardPanel(TextBoardUi(text = text, version = 2, page = "p1"), { _, _, _, _ -> }, { _, _ -> }, {}, Modifier.fillMaxWidth().weight(1f), items = ui(), itemActions = actions(bmp))
        }
    }

    @Test fun pictureSelected() = shoot("lab-board-items-02-picture-selected") {
        val bmp = teahouse()
        Column(Modifier.fillMaxSize()) {
            TextBoardPanel(TextBoardUi(text = text, version = 2, page = "p1"), { _, _, _, _ -> }, { _, _ -> }, {}, Modifier.fillMaxWidth().weight(1f), items = ui(), itemActions = actions(bmp), previewSelected = "p1")
        }
    }

    @Test fun cardDismissedAndAFailedUpload() = shoot("lab-board-items-03-dismissed-and-offline") {
        val bmp = teahouse()
        val dismissedText = text.replace("$url\n\n\n\n", "$url\n")
        val base = ui(withPending = true)
        val items = base.items.map { if (it is BoardPageItem.Link) it.copy(status = LinkStatus.DISMISSED, title = null, description = null, site = null) else it }
        Column(Modifier.fillMaxSize()) {
            TextBoardPanel(
                TextBoardUi(text = dismissedText, version = 2, page = "p1"), { _, _, _, _ -> }, { _, _ -> }, {}, Modifier.fillMaxWidth().weight(1f),
                items = base.copy(items = items, anchors = mapOf("p1" to dismissedText.length)), itemActions = actions(bmp),
            )
        }
    }
}
