package dev.jeromeswannack.chineselearning.lab.ui.mahjong

import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongTiles

/**
 * 🀄 The tile art in the 60 × 80 unit box (the web's `MahjongTile.tsx` SVG): drawn under a scale transform, so the
 * same code paints a 44 dp tile in the rack and a 12 dp tile in a river on the felt. Our own drawings — no Unicode
 * mahjong glyphs, no other game's art. Colours: ivory face, a blue back bonded under it.
 */
internal val TileBack = Color(0xFF2A5D9F)
internal val TileBackEdge = Color(0xFF1C4170)
internal val TileBackLine = Color(0xFF8FB4E6)
internal val TileIvory = Color(0xFFFBF8EF)
internal val TileIvoryEdge = Color(0xFFCBBF9F)

internal val DOTS: Map<Int, List<Pair<Float, Float>>> = mapOf(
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
internal val DOT_R = mapOf(1 to 17f, 2 to 10f, 3 to 8.5f, 4 to 9.5f, 5 to 8f, 6 to 8f, 7 to 6.8f, 8 to 7f, 9 to 7f)

internal data class St(val x: Float, val y: Float, val red: Boolean = false)
internal val STICKS: Map<Int, List<St>> = mapOf(
    2 to listOf(St(30f, 12f), St(30f, 46f)),
    3 to listOf(St(30f, 12f), St(19f, 46f), St(41f, 46f)),
    4 to listOf(St(19f, 12f), St(41f, 12f), St(19f, 46f), St(41f, 46f)),
    5 to listOf(St(14f, 10f), St(46f, 10f), St(30f, 29f, true), St(14f, 48f), St(46f, 48f)),
    6 to listOf(St(15f, 12f), St(30f, 12f), St(45f, 12f), St(15f, 46f), St(30f, 46f), St(45f, 46f)),
    7 to listOf(St(30f, 5f, true), St(15f, 28f), St(30f, 28f), St(45f, 28f), St(15f, 51f), St(30f, 51f), St(45f, 51f)),
    8 to listOf(St(12f, 12f), St(24f, 12f), St(36f, 12f), St(48f, 12f), St(12f, 46f), St(24f, 46f), St(36f, 46f), St(48f, 46f)),
    9 to listOf(St(15f, 6f), St(30f, 6f, true), St(45f, 6f), St(15f, 29f), St(30f, 29f, true), St(45f, 29f), St(15f, 52f), St(30f, 52f, true), St(45f, 52f)),
)
private val FLOWER_COLORS = listOf(TileGreen, TileRed, Color(0xFFB86B00), TileBlue)

enum class TileBody { Up, Down, Stand }

/** The tile's body in units: face up (ivory over the blue back), face down (the back on top) or standing (seen from behind, 60 × 48). */
internal fun DrawScope.tileBodyUnits(body: TileBody, ring: Color? = null) {
    when (body) {
        TileBody.Up -> {
            drawRoundRect(TileBack, Offset(1f, 6f), Size(58f, 73f), CornerRadius(7f))
            drawRoundRect(TileIvoryEdge, Offset(1f, 3f), Size(58f, 74f), CornerRadius(7f))
            drawRoundRect(TileIvory, Offset(1f, 1f), Size(58f, 72f), CornerRadius(7f))
            drawRoundRect(ring ?: Color(0x33000000), Offset(1f, 1f), Size(58f, 72f), CornerRadius(7f), style = Stroke(width = if (ring != null) 4f else 1f))
        }
        TileBody.Down -> {
            drawRoundRect(TileIvoryEdge, Offset(1f, 4f), Size(58f, 75f), CornerRadius(7f))
            drawRoundRect(TileBack, Offset(1f, 1f), Size(58f, 73f), CornerRadius(7f))
            drawRoundRect(TileBackEdge, Offset(1f, 1f), Size(58f, 73f), CornerRadius(7f), style = Stroke(width = 1.5f))
            drawRoundRect(TileBackLine.copy(alpha = 0.7f), Offset(8f, 8f), Size(44f, 59f), CornerRadius(4f), style = Stroke(width = 1.6f))
        }
        TileBody.Stand -> {
            drawRoundRect(TileIvoryEdge, Offset(1f, 1f), Size(58f, 46f), CornerRadius(6f))
            drawRoundRect(TileBack, Offset(1f, 9f), Size(58f, 38f), CornerRadius(6f))
            drawRoundRect(TileBackEdge, Offset(1f, 9f), Size(58f, 38f), CornerRadius(6f), style = Stroke(width = 1.5f))
            drawRoundRect(TileIvory, Offset(2f, 2f), Size(56f, 6f), CornerRadius(3f))
            drawRoundRect(TileBackLine.copy(alpha = 0.6f), Offset(9f, 15f), Size(42f, 26f), CornerRadius(3f), style = Stroke(width = 1.4f))
        }
    }
}

/** The face's drawn parts in units (rings, sticks, the 白 frame, a flower's blossom) — the characters come from [GlyphCache]. */
internal fun DrawScope.tileFaceUnits(t: String) {
    val n = MahjongTiles.rank(t)
    when {
        t[0] == 'p' -> {
            val r = DOT_R[n] ?: 8f
            DOTS[n]?.forEachIndexed { i, (x, y) ->
                val c = if (n == 1) TileRed else listOf(TileBlue, TileGreen, TileRed)[(if (n == 9) i / 3 else i) % 3]
                val o = Offset(x, y)
                drawCircle(c, r, o)
                drawCircle(TileIvory, r * 0.62f, o)
                drawCircle(c, r * 0.3f, o)
            }
        }
        t[0] == 's' -> if (n == 1) {
            drawRoundRect(TileGreen, Offset(26f, 10f), Size(8f, 58f), CornerRadius(4f))
            drawLine(TileIvory, Offset(26f, 29f), Offset(34f, 29f), strokeWidth = 1.6f)
            drawLine(TileIvory, Offset(26f, 48f), Offset(34f, 48f), strokeWidth = 1.6f)
            drawPath(Path().apply { moveTo(34f, 30f); cubicTo(46f, 22f, 52f, 30f, 50f, 40f); cubicTo(44f, 36f, 38f, 36f, 34f, 33f); close() }, TileGreen)
            drawCircle(TileRed, 3f, Offset(30f, 7f))
        } else STICKS[n]?.forEach { s ->
            drawRoundRect(if (s.red) TileRed else TileGreen, Offset(s.x - 3.2f, s.y), Size(6.4f, 18f), CornerRadius(3f))
            drawLine(TileIvory, Offset(s.x - 3.2f, s.y + 9f), Offset(s.x + 3.2f, s.y + 9f), strokeWidth = 1.3f)
        }
        t == "z7" -> {
            drawRoundRect(TileBlue, Offset(13f, 14f), Size(34f, 48f), CornerRadius(3f), style = Stroke(width = 3f))
            drawRoundRect(TileBlue, Offset(18f, 19f), Size(24f, 38f), CornerRadius(2f), style = Stroke(width = 1.2f))
        }
        MahjongTiles.isFlower(t) -> {
            val c = FLOWER_COLORS[(MahjongTiles.kindIndex(t) - 34) % 4]
            for (a in listOf(0, 72, 144, 216, 288)) {
                val rad = Math.toRadians(a.toDouble())
                drawCircle(c, 2.6f, Offset(15f + 4f * Math.cos(rad).toFloat(), 15f + 4f * Math.sin(rad).toFloat()))
            }
            drawCircle(Color(0xFFE8B500), 1.8f, Offset(15f, 15f))
        }
    }
}

/** Measured characters for faces drawn on a canvas, at unit sizes (scaled with the tile), measured once. */
internal class GlyphCache(private val measurer: TextMeasurer, private val density: Density) {
    private val cache = HashMap<String, TextLayoutResult>()

    private fun layout(text: String, color: Color, units: Float): TextLayoutResult = cache.getOrPut("$text|${color.value}|$units") {
        val sp = with(density) { units.toSp() }
        measurer.measure(text, TextStyle(color = color, fontSize = sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, lineHeight = sp))
    }

    /** Centre the text on (cx, cy) in units. */
    fun draw(scope: DrawScope, text: String, color: Color, units: Float, cx: Float, cy: Float) {
        val l = layout(text, color, units)
        scope.drawText(l, topLeft = Offset(cx - l.size.width / 2f, cy - l.size.height / 2f))
    }

    /** The characters of a face, in units. */
    fun face(scope: DrawScope, t: String) {
        when {
            t[0] == 'm' -> {
                draw(scope, MahjongTiles.tileGlyph(t), TileInk, 24f, 30f, 24f)
                draw(scope, "万", TileRed, 27f, 30f, 54f)
            }
            MahjongTiles.isHonor(t) && t != "z7" -> draw(scope, MahjongTiles.tileGlyph(t), when (t) { "z5" -> TileRed; "z6" -> TileGreen; else -> TileInk }, 34f, 30f, 38f)
            MahjongTiles.isFlower(t) -> draw(scope, MahjongTiles.tileGlyph(t), FLOWER_COLORS[(MahjongTiles.kindIndex(t) - 34) % 4], 28f, 32f, 46f)
        }
    }
}
