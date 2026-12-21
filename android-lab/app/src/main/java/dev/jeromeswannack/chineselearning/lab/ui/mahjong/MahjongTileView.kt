package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles

/**
 * 🀄 One tile, drawn on a Canvas — the same original art as the web's SVG (`components/mahjong/MahjongTile.tsx`):
 * 万 = the number over a red 万, 筒 = drawn rings, 条 = drawn sticks (一条 a stalk with a leaf), honours their
 * character (中 red, 发 green, 白 an empty blue frame), flowers the character + a small blossom. No Unicode mahjong
 * glyphs. Hold a tile for its name ([onHold]).
 */
internal val TileInk = Color(0xFF1B1B3A)
internal val TileRed = Color(0xFFC0392B)
internal val TileGreen = Color(0xFF1D7A4A)
internal val TileBlue = Color(0xFF1F4E9C)
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MahjongTileView(
    tile: String?,
    width: Dp = 44.dp,
    selected: Boolean = false,
    dim: Boolean = false,
    highlight: Boolean = false,
    onTap: (() -> Unit)? = null,
    onHold: (() -> Unit)? = null,
    tag: String? = null,
) {
    val h = width * 4 / 3
    val density = LocalDensity.current
    val name = tile?.let { MahjongTiles.tileName(it) }
    var m: Modifier = Modifier.size(width, h).offset(y = if (selected) (-8).dp else 0.dp)
    if (tag != null) m = m.testTag(tag)
    m = m.semantics { contentDescription = name?.let { "${it.zh} ${it.pinyin}" } ?: "hidden tile" }
    if (onTap != null || onHold != null) m = m.combinedClickable(onClick = { onTap?.invoke() }, onLongClick = onHold, onLongClickLabel = "Name")
    Box(m.then(if (dim) Modifier.alpha(0.45f) else Modifier)) {
        Canvas(Modifier.fillMaxSize()) {
            val k = size.width / 60f
            withTransform({ scale(k, k, pivot = Offset.Zero) }) {
                val ring = when {
                    selected -> Color(0xFFE0A100)
                    highlight -> Color(0xFF4F46E5)
                    else -> null
                }
                if (tile == null) {
                    tileBodyUnits(TileBody.Down)
                    if (ring != null) drawRoundRect(ring, Offset(1f, 1f), Size(58f, 73f), CornerRadius(7f), style = Stroke(width = 3f))
                } else {
                    tileBodyUnits(TileBody.Up, ring)
                    tileFaceUnits(tile)
                }
            }
        }
        val t = tile ?: return@Box
        fun sp(units: Float) = with(density) { (width * (units / 60f)).toSp() }
        when {
            t[0] == 'm' -> Column(Modifier.fillMaxSize().padding(vertical = width * (6f / 60f)), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.SpaceEvenly) {
                Text(MahjongTiles.tileGlyph(t), color = TileInk, fontSize = sp(24f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, style = tight(sp(24f)))
                Text("万", color = TileRed, fontSize = sp(26f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, style = tight(sp(26f)))
            }
            MahjongTiles.isHonor(t) && t != "z7" -> Text(
                MahjongTiles.tileGlyph(t),
                color = when (t) { "z5" -> TileRed; "z6" -> TileGreen; else -> TileInk },
                fontSize = sp(34f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif,
                modifier = Modifier.align(Alignment.Center).offset(y = -width * (2f / 60f)),
            )
            MahjongTiles.isFlower(t) -> {
                val i = MahjongTiles.kindIndex(t) - 34
                Text(MahjongTiles.tileGlyph(t), color = listOf(TileGreen, TileRed, Color(0xFFB86B00), TileBlue)[i % 4], fontSize = sp(28f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, modifier = Modifier.align(Alignment.Center).offset(y = width * (4f / 60f)))
            }
        }
    }
}


/** One line exactly as tall as its font (no font padding), so a tiny tile still shows both characters. */
private fun tight(size: TextUnit) = TextStyle(lineHeight = size, platformStyle = PlatformTextStyle(includeFontPadding = false))
