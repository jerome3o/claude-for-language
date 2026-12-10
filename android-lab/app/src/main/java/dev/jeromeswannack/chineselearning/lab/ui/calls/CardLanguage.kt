package dev.jeromeswannack.chineselearning.lab.ui.calls

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable

/**
 * EN / 中文 on the asymmetric game cards (web hooks/useCardLanguage.tsx; docs/VIDEO_CALLS.md "In-call activities →
 * EN / 中文"): per viewer, remembered on this phone per SIDE — the student's card (a) starts in EN (English ONLY:
 * no hanzi, no pinyin, no peek — he makes the Chinese himself), the tutor's console (b) in 中文 (hanzi + pinyin).
 * After the check the answer key shows both, whatever the switch says.
 */
object CardLanguage {
    const val EN = "en"
    const val ZH = "zh"
    const val BOTH = "both"
    fun default(side: String) = if (side == "a") EN else ZH
    private fun key(side: String) = "card-lang-$side"

    fun read(context: Context, side: String): String = runCatching {
        context.getSharedPreferences("lab-calls", Context.MODE_PRIVATE).getString(key(side), null)
    }.getOrNull()?.takeIf { it == EN || it == ZH } ?: default(side)

    fun write(context: Context, side: String, lang: String) {
        runCatching { context.getSharedPreferences("lab-calls", Context.MODE_PRIVATE).edit().putString(key(side), lang).apply() }
    }
}

/** This side's card language (remembered); writing it saves it. */
@Composable
fun rememberCardLanguage(side: String): MutableState<String> {
    val context = LocalContext.current
    val state = remember(side) { mutableStateOf(CardLanguage.read(context, side)) }
    return remember(state) {
        object : MutableState<String> by state {
            override var value: String
                get() = state.value
                set(v) {
                    state.value = v
                    CardLanguage.write(context, side, v)
                }
        }
    }
}

/** What the card shows now: the answer key (both) after the check, else the switch. */
fun cardShow(lang: String, reveal: Boolean) = if (reveal) CardLanguage.BOTH else lang

/** The EN | 中文 switch on a card's head ([tag]-en / [tag]-zh). */
@Composable
fun CardLangToggle(lang: String, tag: String, onChange: (String) -> Unit) {
    var cur by remember(lang) { mutableStateOf(lang) }
    Row(
        Modifier.clip(RoundedCornerShape(22.dp)).border(1.dp, Color(0xFFC7D2FE), RoundedCornerShape(22.dp)).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        listOf(CardLanguage.EN to "EN", CardLanguage.ZH to "中文").forEach { (id, label) ->
            val on = cur == id
            Box(
                Modifier.heightIn(min = 44.dp).widthIn(min = 52.dp).background(if (on) Color(0xFF2563EB) else Color.White)
                    .bouncyClickable { cur = id; onChange(id) }.padding(horizontal = 12.dp).testTag("$tag-$id"),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) Color.White else Color(0xFF374151), fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}
