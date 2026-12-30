package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.HuntRegion
import dev.jeromeswannack.chineselearning.lab.core.LabelInput
import dev.jeromeswannack.chineselearning.lab.core.PictureHuntLabels
import kotlin.math.roundToInt

internal data class HuntLabel(val id: String, val regions: List<HuntRegion>, val text: String, val background: Color, val color: Color = Color.White)

/**
 * The names on a picture of [box] pixels: each near its thing, none over another ([PictureHuntLabels]), a dot where there
 * is no room (a tap on the thing still names it). [others] = things without a name yet: a big thing's name stays off them. Zoomed in there is more room, so more names; they keep their size.
 */
@Composable
internal fun HuntLabels(labels: List<HuntLabel>, box: Size, zoom: Float = 1f, others: List<HuntRegion> = emptyList()) {
    if (box.width <= 0f || box.height <= 0f) return
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val style = remember { TextStyle(fontWeight = FontWeight.Bold, fontSize = 12.5.sp, lineHeight = 15.sp) }
    val room = (zoom * 4).roundToInt() / 4f
    val placed = remember(labels, box, room, density, others) {
        val pad = with(density) { 10.dp.toPx() }
        val items = labels.map { l ->
            val text = measurer.measure(l.text, style, maxLines = 1).size
            LabelInput(l.id, l.regions, text.width + pad.toDouble(), text.height + pad * 0.3)
        }
        PictureHuntLabels.place(items, box.width * room.toDouble(), box.height * room.toDouble(), with(density) { 13.dp.toPx() }.toDouble(), others)
    }
    labels.forEachIndexed { i, l ->
        val at = placed[i]
        key(l.id) {
            Box(
                Modifier.layout { m, _ ->
                    val p = m.measure(Constraints())
                    layout(0, 0) { p.place((at.x / room - p.width / 2.0).roundToInt(), (at.y / room - p.height / 2.0).roundToInt()) }
                }.graphicsLayer { scaleX = 1f / zoom; scaleY = 1f / zoom }
                    .then(
                        if (at.full) Modifier.clip(RoundedCornerShape(6.dp)).background(l.background).padding(horizontal = 5.dp, vertical = 1.5.dp)
                        else Modifier.size(13.dp).background(l.background, CircleShape).border(1.5.dp, Color.White, CircleShape),
                    ),
            ) { if (at.full) Text(l.text, color = l.color, style = style, maxLines = 1, softWrap = false) }
        }
    }
}
