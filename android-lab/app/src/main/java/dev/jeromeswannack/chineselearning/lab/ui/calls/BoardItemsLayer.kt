package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem
import dev.jeromeswannack.chineselearning.lab.core.calls.LinkStatus
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable

/**
 * 🖼 What the board's pictures and link cards can do (web BoardItems.tsx). Null on a read-only board (a guest, a screenshot).
 */
class BoardItemActions(
    val onPut: (BoardPageItem.Image, how: String, final: Boolean) -> Unit = { _, _, _ -> },
    val onMove: (id: String, x: Double, y: Double) -> Unit = { _, _, _ -> },
    val onDelete: (String) -> Unit = {},
    val onDismiss: (String) -> Unit = {},
    val onOpenLink: (String) -> Unit = {},
    val onRetry: (String) -> Unit = {},
    val onRemovePending: (String) -> Unit = {},
    /** 🖼 the photo picker. */
    val onAddPicture: () -> Unit = {},
    /** 📋 a picture on the clipboard (null: none there now). */
    val onPastePicture: (() -> Unit)? = null,
    /** A board picture's pixels (private: loaded with the session). */
    val loadImage: suspend (String) -> ImageBitmap? = { null },
    /** A card's preview picture (a public https image). */
    val loadCardImage: suspend (String) -> ImageBitmap? = { null },
    /** Place, move, resize, delete, dismiss (a member in a call). False: only shown (and links opened). */
    val editable: Boolean = true,
)

/** An item placed on the paper (dp from the scroll content's top-left), as drawn. */
internal data class PlacedItem(val item: BoardPageItem, val rect: BoardItems.Rect)

private val Blue = Color(0xFF2563EB)
private val CardBg = Color(0xFFF8FAFC)
private val CardBorder = Color(0xFFE5E7EB)

/** The layer UNDER the text: pictures, cards, my uploads in progress. */
@Composable
internal fun BoardItemsBack(placed: List<PlacedItem>, pending: List<Pair<PendingBoardImage, BoardItems.Rect>>, actions: BoardItemActions?) {
    for ((item, r) in placed) {
        val mod = Modifier.offset(r.x.dp, r.y.dp)
        when (item) {
            is BoardPageItem.Image -> BoardPicture(item.key, mod.size(r.w.dp, r.h.dp), actions)
            is BoardPageItem.Link -> LinkCard(item, mod.width(r.w.dp), actions)
        }
    }
    for ((p, r) in pending) {
        Box(
            Modifier.offset(r.x.dp, r.y.dp).size(r.w.dp, r.h.dp).clip(RoundedCornerShape(6.dp))
                .background(if (p.failed) Color(0xF2FEF2F2) else Color(0xD9EFF6FF))
                .border(2.dp, if (p.failed) Color(0xFFFCA5A5) else Color(0xFF93C5FD), RoundedCornerShape(6.dp))
                .testTag("board-image-pending"),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                if (p.failed) p.error ?: "Couldn't upload it" else "Uploading…",
                color = if (p.failed) Color(0xFF991B1B) else Color(0xFF1F2937), fontSize = 14.sp, textAlign = TextAlign.Center,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Color(0xEBFFFFFF)).padding(horizontal = 8.dp, vertical = 4.dp),
            )
        }
    }
}

@Composable
private fun BoardPicture(key: String, modifier: Modifier, actions: BoardItemActions?) {
    val load by rememberUpdatedState(actions?.loadImage)
    val bitmap by produceState<ImageBitmap?>(null, key) { value = load?.invoke(key) }
    Box(modifier.shadow(1.dp, RoundedCornerShape(6.dp)).clip(RoundedCornerShape(6.dp)).background(Color(0xFFF3F4F6)).testTag("board-image"), contentAlignment = Alignment.Center) {
        val b = bitmap
        if (b != null) Image(b, contentDescription = null, contentScale = ContentScale.FillBounds, modifier = Modifier.fillMaxSize())
        else Text("🖼 Picture", color = BoardPaper.Muted, fontSize = 13.sp)
    }
}

private fun hostOf(url: String): String = runCatching { java.net.URI(url).host?.removePrefix("www.") }.getOrNull() ?: url

@Composable
private fun LinkCard(item: BoardPageItem.Link, modifier: Modifier, actions: BoardItemActions?) {
    val load by rememberUpdatedState(actions?.loadCardImage)
    val thumb by produceState<ImageBitmap?>(null, item.image) { value = item.image?.let { load?.invoke(it) } }
    Row(
        modifier.height(BoardItems.LINK_CARD_H.dp).shadow(1.dp, RoundedCornerShape(6.dp)).clip(RoundedCornerShape(6.dp)).background(CardBg)
            .border(1.dp, CardBorder, RoundedCornerShape(6.dp)).padding(8.dp).testTag("board-link-card"),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        thumb?.let { Image(it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(76.dp).clip(RoundedCornerShape(4.dp))) }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(item.site ?: hostOf(item.url), color = BoardPaper.Muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                if (item.status == LinkStatus.LOADING) "Loading the preview…" else item.title ?: hostOf(item.url),
                color = if (item.status == LinkStatus.LOADING) BoardPaper.Muted else BoardPaper.Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 19.sp,
            )
            item.description?.let { Text(it, color = Color(0xFF4B5563), fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, lineHeight = 17.sp) }
        }
    }
}

@Composable
private fun RoundButton(label: String, description: String, tag: String, modifier: Modifier = Modifier, filled: Boolean = false, onClick: () -> Unit) {
    Box(
        modifier.size(40.dp).shadow(2.dp, CircleShape).clip(CircleShape).background(if (filled) Blue else Color.White)
            .border(1.dp, if (filled) Blue else Color(0xFFD1D5DB), CircleShape)
            .bouncyClickable(onClick = onClick).semantics { contentDescription = description }.testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (filled) Color.White else Color(0xFF374151), fontSize = 16.sp) }
}

/** The drag of a selected item: its rect as the finger moves (null = not dragging). */
internal class ItemDrag(val id: String, val start: BoardItems.Rect, val corner: BoardItems.Corner?) {
    var dx = 0.0
    var dy = 0.0
    var lastSent = 0L
    fun rect(): BoardItems.Rect = if (corner == null) start.copy(x = maxOf(0.0, start.x + dx), y = maxOf(0.0, start.y + dy)) else BoardItems.resizeFromCorner(start, corner, dx, dy)
}

/**
 * The layer OVER the text: a grip on each picture (select it), the selected picture's frame (drag), corner handles
 * (resize, aspect kept) and ✕; a card's ⠿ / ↗ / ✕ beside it; Retry / ✕ on a failed upload.
 */
@Composable
internal fun BoardItemsFront(
    placed: List<PlacedItem>,
    pending: List<Pair<PendingBoardImage, BoardItems.Rect>>,
    paperWidthDp: Double,
    editable: Boolean,
    selected: String?,
    onSelect: (String?) -> Unit,
    dpPerPx: Float,
    onDrag: (id: String, rect: BoardItems.Rect?, final: Boolean) -> Unit,
    actions: BoardItemActions,
    openUrl: (String) -> Unit,
) {
    // Where each item is now (a drag reads its start from here, so a moving item never restarts its gesture).
    val latest = androidx.compose.runtime.remember { HashMap<String, BoardItems.Rect>() }
    for ((item, r) in placed) latest[item.id] = r
    for ((item, r) in placed) {
        val isSel = selected == item.id
        when (item) {
            is BoardPageItem.Image -> {
                if (isSel && editable) {
                    // The frame: drag to move.
                    Box(
                        Modifier.offset(r.x.dp, r.y.dp).size(r.w.dp, r.h.dp).border(2.dp, Blue, RoundedCornerShape(6.dp)).testTag("board-item-frame")
                            .pointerInput(item.id) { dragGestures(item.id, { latest[item.id] ?: r }, null, dpPerPx, onDrag) },
                    )
                    for (c in BoardItems.Corner.entries) {
                        val hx = if (c == BoardItems.Corner.NE || c == BoardItems.Corner.SE) r.x + r.w - 14 else r.x - 14
                        val hy = if (c == BoardItems.Corner.SW || c == BoardItems.Corner.SE) r.y + r.h - 14 else r.y - 14
                        Box(
                            Modifier.offset(maxOf(0.0, hx).dp, hy.dp).size(28.dp).testTag("board-image-handle-${c.wire}")
                                .pointerInput(item.id, c) { dragGestures(item.id, { latest[item.id] ?: r }, c, dpPerPx, onDrag) },
                            contentAlignment = Alignment.Center,
                        ) { Box(Modifier.size(18.dp).clip(RoundedCornerShape(4.dp)).background(Color.White).border(2.dp, Blue, RoundedCornerShape(4.dp))) }
                    }
                    RoundButton("✕", "Delete the picture", "board-image-delete", Modifier.offset((r.x + r.w - 52).dp, (r.y + 8).dp)) {
                        actions.onDelete(item.id); onSelect(null)
                    }
                }
                if (editable) RoundButton("⠿", "Select the picture to move or resize it", "board-item-grip", Modifier.offset((r.x + 6).dp, (r.y + 6).dp).alpha(if (isSel) 1f else 0.85f), filled = isSel) {
                    onSelect(if (isSel) null else item.id)
                }
            }
            is BoardPageItem.Link -> {
                // Beside the card when there's room (nothing covers its text), else inside its corner.
                val right = r.x + r.w + 48 <= paperWidthDp
                val left = !right && r.x >= 48
                val bx = when { right -> r.x + r.w + 6; left -> r.x - 46; else -> r.x + r.w - 136 }
                val col = right || left
                val buttons: @Composable () -> Unit = {
                    if (editable) Box(
                        Modifier.pointerInput(item.id) { dragGestures(item.id, { latest[item.id] ?: r }, null, dpPerPx, onDrag) },
                    ) { RoundButton("⠿", "Move the card", "board-item-grip", filled = isSel) { onSelect(if (isSel) null else item.id) } }
                    RoundButton("↗", "Open the link", "board-link-open") { actions.onOpenLink(item.url); openUrl(item.url) }
                    if (editable) RoundButton("✕", "Dismiss the preview", "board-link-dismiss") { actions.onDismiss(item.id) }
                }
                if (col) Column(Modifier.offset(bx.dp, r.y.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { buttons() }
                else Row(Modifier.offset(bx.dp, (r.y + 6).dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) { buttons() }
                if (isSel && editable) Box(Modifier.offset(r.x.dp, r.y.dp).size(r.w.dp, BoardItems.LINK_CARD_H.dp).border(2.dp, Blue, RoundedCornerShape(6.dp)).pointerInput(item.id) { dragGestures(item.id, { latest[item.id] ?: r }, null, dpPerPx, onDrag) })
            }
        }
    }
    for ((p, r) in pending) {
        Row(Modifier.offset((r.x + r.w - (if (p.failed) 140 else 52)).dp, (r.y + 8).dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (p.failed) Box(
                Modifier.heightIn(min = 40.dp).shadow(2.dp, RoundedCornerShape(20.dp)).clip(RoundedCornerShape(20.dp)).background(Color.White)
                    .border(1.dp, Color(0xFFD1D5DB), RoundedCornerShape(20.dp)).bouncyClickable { actions.onRetry(p.id) }.padding(horizontal = 14.dp, vertical = 10.dp)
                    .testTag("board-image-retry"),
            ) { Text("Retry", color = Color(0xFF374151), fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            RoundButton("✕", "Remove", "board-image-pending-remove") { actions.onRemovePending(p.id) }
        }
    }
}

private suspend fun androidx.compose.ui.input.pointer.PointerInputScope.dragGestures(
    id: String,
    start: () -> BoardItems.Rect,
    corner: BoardItems.Corner?,
    dpPerPx: Float,
    onDrag: (String, BoardItems.Rect?, Boolean) -> Unit,
) {
    var drag: ItemDrag? = null
    detectDragGestures(
        onDragStart = { drag = ItemDrag(id, start(), corner) },
        onDragEnd = { drag?.let { onDrag(id, it.rect(), true) }; drag = null },
        onDragCancel = { drag?.let { onDrag(id, it.rect(), true) }; drag = null },
    ) { change, amount ->
        change.consume()
        val d = drag ?: return@detectDragGestures
        d.dx += amount.x * dpPerPx
        d.dy += amount.y * dpPerPx
        onDrag(id, d.rect(), false)
    }
}

/** The lowest edge of what is placed (dp), for the paper's scroll height. */
internal fun placedBottom(placed: List<PlacedItem>, pending: List<Pair<PendingBoardImage, BoardItems.Rect>>): Dp =
    (maxOf(placed.maxOfOrNull { (it, r) -> r.y + (if (it is BoardPageItem.Image) r.h else BoardItems.LINK_CARD_H) } ?: 0.0, pending.maxOfOrNull { it.second.y + it.second.h } ?: 0.0) + 24).dp
