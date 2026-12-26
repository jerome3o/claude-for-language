package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabDarkColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabLightColors
import kotlin.math.roundToInt

/*
 * The look every chat shares (docs/CHAT.md "The Lab chat: look and smoothness"): a chat with a person, a Claude
 * thread and the Chats tab take their colours, bubble shapes, icon buttons, frame and motion from here, so they
 * read as one family.
 */

/** The chat's own colours: my blue, their card-coloured bubble, on the app's warm paper. */
@Immutable
data class ChatColors(
    val dark: Boolean,
    val screen: Color,
    val mine: Color,
    val onMine: Color,
    val theirs: Color,
    val onTheirs: Color,
    val metaMine: Color,
    val metaTheirs: Color,
    val dayPill: Color,
    val dayText: Color,
    val reactionPill: Color,
    val reactionBorder: Color,
    /** Icons, links and small controls on their bubble or the paper: the blue, light enough to read in the dark. */
    val accent: Color,
    /** A tap-able Chinese word that isn't in a deck yet, in their bubble / mine. */
    val chip: Color,
    val chipMine: Color,
    /** The box at the bottom, and its hairline. */
    val field: Color,
    val fieldBorder: Color,
)

private fun colorsFor(c: LabColors, dark: Boolean): ChatColors = if (dark) ChatColors(
    dark = true, screen = c.background,
    mine = Color(0xFF3568D4), onMine = Color.White, theirs = Color(0xFF242429), onTheirs = c.ink,
    metaMine = Color.White.copy(alpha = 0.76f), metaTheirs = c.ink.copy(alpha = 0.6f),
    dayPill = Color(0xFF1F1F24), dayText = c.muted,
    reactionPill = Color(0xFF303037), reactionBorder = c.background,
    accent = Color(0xFF93B4FF), chip = Color(0xFF93B4FF).copy(alpha = 0.13f), chipMine = Color.White.copy(alpha = 0.11f),
    field = c.card, fieldBorder = c.cardBorder,
) else ChatColors(
    dark = false, screen = c.background,
    mine = Color(0xFF2C6BED), onMine = Color.White, theirs = c.card, onTheirs = c.ink,
    metaMine = Color.White.copy(alpha = 0.8f), metaTheirs = c.muted,
    dayPill = c.faint, dayText = c.muted,
    reactionPill = c.card, reactionBorder = c.background,
    accent = Color(0xFF2C6BED), chip = Color(0xFF2C6BED).copy(alpha = 0.07f), chipMine = Color.White.copy(alpha = 0.11f),
    field = c.card, fieldBorder = c.cardBorder,
)

private val LightChat = colorsFor(LabLightColors, dark = false)
private val DarkChat = colorsFor(LabDarkColors, dark = true)

/** In a sheet the paper is card-coloured: their bubble and the box take the page's colour instead. */
private fun ChatColors.onCard(c: LabColors, theirs: Color) = copy(screen = c.card, theirs = theirs, reactionBorder = c.card, field = c.background, fieldBorder = c.cardBorder)
private val LightCardChat = LightChat.onCard(LabLightColors, theirs = LabLightColors.background)
private val DarkCardChat = DarkChat.onCard(LabDarkColors, theirs = Color(0xFF2A2A31))

/** True inside a chat drawn in a sheet ([chatColors]). */
val LocalChatOnCard = androidx.compose.runtime.staticCompositionLocalOf { false }

/** Read by every bubble: the sets are made once. */
@Composable
fun chatColors(): ChatColors {
    val dark = Lab.colors.background.luminance() < 0.4f
    return if (LocalChatOnCard.current) (if (dark) DarkCardChat else LightCardChat) else if (dark) DarkChat else LightChat
}

private val BIG = 20.dp
private val SMALL = 6.dp
val MAX_BUBBLE = 480.dp
internal const val BUBBLE_FRACTION = 0.8f

/** The column a chat reads in on the unfolded screen (its header, thread and box share it). */
val CHAT_WIDTH = 720.dp

private val shapes = Array(8) { i ->
    val top = if (i and 1 != 0) BIG else SMALL
    val bottom = if (i and 2 != 0) BIG else SMALL
    if (i and 4 != 0) RoundedCornerShape(topStart = BIG, topEnd = top, bottomEnd = bottom, bottomStart = BIG)
    else RoundedCornerShape(topStart = top, topEnd = BIG, bottomEnd = BIG, bottomStart = bottom)
}

/** 20 dp corners; inside a group the corners facing the neighbouring bubbles are 6 dp. */
fun bubbleShape(mine: Boolean, first: Boolean, last: Boolean): RoundedCornerShape =
    shapes[(if (first) 1 else 0) or (if (last) 2 else 0) or (if (mine) 4 else 0)]

/** Room above a bubble: 12 dp between groups, 2 dp inside one. */
fun groupGap(first: Boolean): Dp = if (first) 12.dp else 2.dp

/**
 * A chat's frame: the paper edge to edge, the content inside the system bars and above the keyboard, at a reading
 * width in the middle of the unfolded screen.
 */
@Composable
fun ChatFrame(modifier: Modifier = Modifier, maxWidth: Dp = CHAT_WIDTH, content: @Composable ColumnScope.() -> Unit) {
    Box(
        modifier.fillMaxSize().background(chatColors().screen).windowInsetsPadding(WindowInsets.safeDrawing),
        contentAlignment = Alignment.TopCenter,
    ) {
        // Hanzi and short lines sit closer than body text's tracking.
        androidx.compose.material3.ProvideTextStyle(androidx.compose.material3.LocalTextStyle.current.copy(letterSpacing = 0.sp)) {
            Column(Modifier.widthIn(max = maxWidth).fillMaxWidth().fillMaxHeight(), content = content)
        }
    }
}

/** A hairline under a header once the thread is scrolled beneath it; read while drawing, so scrolling recomposes nothing. */
fun Modifier.headerLine(scrolled: State<Boolean>, color: Color): Modifier = drawBehind {
    if (scrolled.value) drawLine(color, Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1.dp.toPx())
}

/** An icon that is a button: 48 dp to touch, no box of its own. */
@Composable
fun ChatIconButton(
    icon: ImageVector,
    description: String,
    modifier: Modifier = Modifier,
    tint: Color = Lab.colors.muted,
    enabled: Boolean = true,
    size: Dp = 48.dp,
    onClick: () -> Unit,
) {
    Box(
        modifier.size(size).clip(CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, Modifier.size(24.dp), tint = if (enabled) tint else tint.copy(alpha = 0.4f)) }
}

/**
 * The same value back while it is equal: a screen's big state object is rebuilt for every letter typed, and a part
 * of it that didn't change must be the same object for what draws it to be skipped.
 */
@Composable
internal fun <T : Any> rememberSame(value: T): T {
    val held = remember { arrayOfNulls<Any>(1) }
    if (held[0] != value) held[0] = value
    @Suppress("UNCHECKED_CAST")
    return held[0] as T
}

/**
 * A row that has just arrived opens from the bottom edge: what is above it slides up, its content fades in. Only
 * layout and drawing follow the spring. "Remove animations" shows it at once.
 */
@Composable
internal fun Modifier.arriving(arrives: Boolean, onDone: () -> Unit = {}): Modifier {
    val still = rememberReduceMotion()
    val p = remember { Animatable(if (arrives && !still) 0f else 1f) }
    LaunchedEffect(p) {
        if (p.value < 1f) p.animateTo(1f, spring(dampingRatio = 0.9f, stiffness = Spring.StiffnessMediumLow))
        if (arrives) onDone()
    }
    if (!arrives) return this
    return this
        .layout { measurable, constraints ->
            val row = measurable.measure(constraints)
            layout(row.width, (row.height * p.value.coerceIn(0f, 1f)).roundToInt()) { row.place(0, 0) }
        }
        .graphicsLayer { alpha = ((p.value - 0.25f) / 0.75f).coerceIn(0f, 1f) }
}
