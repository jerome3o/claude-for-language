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
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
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
private val Face = Color(0xFFFBF8EF)
private val Edge = Color(0xFFCBBF9F)
private val Back = Color(0xFF1F7A57)
private val BackEdge = Color(0xFF174F3A)

private val DOTS: Map<Int, List<Pair<Float, Float>>> = mapOf(
    1 to listOf(30f to 38f),
    2 to listOf(30f to 20f, 30f to 56f),
    3 to listOf(15f to 16f, 30f to 38f, 45f to 60f),
    4 to listOf(18f to 20f, 42f to 20f, 18f to 56f, 42f to 56f),
    5 to listOf(17f to 17f, 43f to 17f, 30f to 38f, 17f to 59f, 43f to 59f),
    6 to listOf(19f to 15f, 41f to 15f, 19f to 38f, 41f to 38f, 19f to 61f, 41f to 61f),
    7 to listOf(14f to 11f, 30f to 18f, 46f to 25f, 19f to 45f, 41f to 45f, 19f to 63f, 41f to 63f),
    8 to listOf(19f to 11f, 41f to 11f, 19f to 28f, 41f to 28f, 19f to 46f, 41f to 46f, 19f to 63f, 41f to 63f),
    9 to listOf(14f to 14f, 30f to 14f, 46f to 14f, 14f to 38f, 30f to 38f, 46f to 38f, 14f to 62f, 30f to 62f, 46f to 62f),
)
private val DOT_R = mapOf(1 to 17f, 2 to 10f, 3 to 8.5f, 4 to 9.5f, 5 to 8f, 6 to 8f, 7 to 6.8f, 8 to 7f, 9 to 7f)
private val DOT_COLORS = listOf(TileBlue, TileGreen, TileRed)

private data class St(val x: Float, val y: Float, val red: Boolean = false)
private val STICKS: Map<Int, List<St>> = mapOf(
    2 to listOf(St(30f, 12f), St(30f, 46f)),
    3 to listOf(St(30f, 12f), St(19f, 46f), St(41f, 46f)),
    4 to listOf(St(19f, 12f), St(41f, 12f), St(19f, 46f), St(41f, 46f)),
    5 to listOf(St(14f, 10f), St(46f, 10f), St(30f, 29f, true), St(14f, 48f), St(46f, 48f)),
    6 to listOf(St(15f, 12f), St(30f, 12f), St(45f, 12f), St(15f, 46f), St(30f, 46f), St(45f, 46f)),
    7 to listOf(St(30f, 5f, true), St(15f, 28f), St(30f, 28f), St(45f, 28f), St(15f, 51f), St(30f, 51f), St(45f, 51f)),
    8 to listOf(St(12f, 12f), St(24f, 12f), St(36f, 12f), St(48f, 12f), St(12f, 46f), St(24f, 46f), St(36f, 46f), St(48f, 46f)),
    9 to listOf(St(15f, 6f), St(30f, 6f, true), St(45f, 6f), St(15f, 29f), St(30f, 29f, true), St(45f, 29f), St(15f, 52f), St(30f, 52f, true), St(45f, 52f)),
)

private fun DrawScope.u(v: Float) = v * size.width / 60f

private fun DrawScope.dots(n: Int) {
    val r = u(DOT_R[n] ?: 8f)
    DOTS[n]?.forEachIndexed { i, (x, y) ->
        val c = if (n == 1) TileRed else DOT_COLORS[(if (n == 9) i / 3 else i) % 3]
        val o = Offset(u(x), u(y))
        drawCircle(c, r, o)
        drawCircle(Face, r * 0.62f, o)
        drawCircle(c, r * 0.3f, o)
    }
}

private fun DrawScope.stick(s: St) {
    val c = if (s.red) TileRed else TileGreen
    drawRoundRect(c, Offset(u(s.x - 3.2f), u(s.y)), Size(u(6.4f), u(18f)), CornerRadius(u(3f)))
    drawLine(Face, Offset(u(s.x - 3.2f), u(s.y + 9f)), Offset(u(s.x + 3.2f), u(s.y + 9f)), strokeWidth = u(1.3f))
}

private fun DrawScope.sticks(n: Int) {
    if (n == 1) {
        drawRoundRect(TileGreen, Offset(u(26f), u(10f)), Size(u(8f), u(58f)), CornerRadius(u(4f)))
        drawLine(Face, Offset(u(26f), u(29f)), Offset(u(34f), u(29f)), strokeWidth = u(1.6f))
        drawLine(Face, Offset(u(26f), u(48f)), Offset(u(34f), u(48f)), strokeWidth = u(1.6f))
        val leaf = Path().apply {
            moveTo(u(34f), u(30f)); cubicTo(u(46f), u(22f), u(52f), u(30f), u(50f), u(40f)); cubicTo(u(44f), u(36f), u(38f), u(36f), u(34f), u(33f)); close()
        }
        drawPath(leaf, TileGreen)
        drawCircle(TileRed, u(3f), Offset(u(30f), u(7f)))
        return
    }
    STICKS[n]?.forEach { stick(it) }
}

private fun DrawScope.blossom(x: Float, y: Float, c: Color) {
    for (a in listOf(0, 72, 144, 216, 288)) {
        val rad = Math.toRadians(a.toDouble())
        drawCircle(c, u(2.6f), Offset(u(x + 4f * Math.cos(rad).toFloat()), u(y + 4f * Math.sin(rad).toFloat())))
    }
    drawCircle(Color(0xFFE8B500), u(1.8f), Offset(u(x), u(y)))
}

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
            val face = tile != null
            drawRoundRect(if (face) Edge else BackEdge, Offset(u(1f), u(3f)), Size(u(58f), u(76f)), CornerRadius(u(7f)))
            drawRoundRect(if (face) Face else Back, Offset(u(1f), u(1f)), Size(u(58f), u(73f)), CornerRadius(u(7f)))
            val ring = when {
                selected -> Color(0xFFE0A100)
                highlight -> Color(0xFF4F46E5)
                else -> Color(0x2E000000)
            }
            drawRoundRect(ring, Offset(u(1f), u(1f)), Size(u(58f), u(73f)), CornerRadius(u(7f)), style = Stroke(width = u(if (selected || highlight) 3f else 1f)))
            if (!face) {
                drawRoundRect(Color(0xFF7FC8A5), Offset(u(8f), u(8f)), Size(u(44f), u(59f)), CornerRadius(u(4f)), style = Stroke(width = u(1.5f)))
                return@Canvas
            }
            val t = tile!!
            val n = MahjongTiles.rank(t)
            when {
                t[0] == 'p' -> dots(n)
                t[0] == 's' -> sticks(n)
                t == "z7" -> {
                    drawRoundRect(TileBlue, Offset(u(13f), u(14f)), Size(u(34f), u(48f)), CornerRadius(u(3f)), style = Stroke(width = u(3f)))
                    drawRoundRect(TileBlue, Offset(u(18f), u(19f)), Size(u(24f), u(38f)), CornerRadius(u(2f)), style = Stroke(width = u(1.2f)))
                }
                MahjongTiles.isFlower(t) -> {
                    val i = MahjongTiles.kindIndex(t) - 34
                    blossom(15f, 15f, listOf(TileGreen, TileRed, Color(0xFFB86B00), TileBlue)[i % 4])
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
