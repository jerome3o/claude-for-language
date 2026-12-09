package dev.jeromeswannack.chineselearning.lab.ui.audiolessons

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AudioLessonSay
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFree
import dev.jeromeswannack.chineselearning.lab.data.audiolessons.HandsFreeUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable

/*
 * The hands-free turn on the player (docs/AUDIO_LESSONS.md "Say it back"; the web's SayTurnCard) — for whoever
 * looks: nothing needs a tap. During a turn: what to say (the English; the Chinese once the model was heard),
 * ● ○ for the right takes, what he said ("你说的 …" ✓ / ✕) and Skip. After the last turn: the summary
 * ("12 / 14 right first time") and ↺ Practise again.
 */

private val Green = Color(0xFF86EFAC)
private val Rose = Color(0xFFFCA5A5)
private val Amber = Color(0xFFFDE68A)

private fun phaseWords(hf: HandsFreeUi): String = when (hf.phase) {
    HandsFree.CUE -> "Your turn…"
    HandsFree.LISTENING -> "Listening — say it"
    HandsFree.CHECKING -> "Checking…"
    HandsFree.MODEL -> "Listen again…"
    HandsFree.PRAISE -> "很好！"
    HandsFree.FEEDBACK -> hf.take?.takeIf { it.point == hf.point?.index }?.let { t ->
        if (t.ok) "✓ Right" else if (t.state == "silence") "Didn’t hear anything" else "✕ Not quite"
    }.orEmpty()
    else -> ""
}

@Composable
fun SayTurnCard(hf: HandsFreeUi, ended: Boolean, onSkip: () -> Unit, onPractiseAgain: () -> Unit) {
    val point = hf.point
    val turn = hf.turn
    if (point != null && turn != null) {
        val listening = hf.phase == HandsFree.LISTENING
        val border by animateColorAsState(
            when (hf.phase) {
                HandsFree.LISTENING -> Rose.copy(alpha = 0.8f)
                HandsFree.PRAISE -> Green.copy(alpha = 0.8f)
                else -> AlColors.periwinkle.copy(alpha = 0.45f)
            },
            label = "sayBorder",
        )
        val bg = when (hf.phase) {
            HandsFree.LISTENING -> Color(0xFFEF4444).copy(alpha = 0.12f)
            HandsFree.PRAISE -> Color(0xFF22C55E).copy(alpha = 0.14f)
            else -> Color(0xFF6366F1).copy(alpha = 0.14f)
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(bg).border(1.dp, border, RoundedCornerShape(16.dp))
                .padding(horizontal = 16.dp, vertical = 12.dp).testTag("say-turn")
                .semantics { liveRegion = LiveRegionMode.Polite },
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val pulse = rememberInfiniteTransition(label = "mic")
                val s by pulse.animateFloat(1f, if (listening) 1.2f else 1f, infiniteRepeatable(tween(550), RepeatMode.Reverse), label = "micScale")
                Text("🎤", fontSize = 18.sp, modifier = Modifier.scale(s))
                Spacer(Modifier.width(8.dp))
                Text(AudioLessonSay.TURN_LABEL, color = AlColors.bright, fontWeight = FontWeight.Bold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                Text(
                    AudioLessonSay.dots(turn.right, point.times),
                    color = Green,
                    fontSize = 17.sp,
                    letterSpacing = 3.sp,
                    modifier = Modifier.testTag("say-dots").semantics { contentDescription = "${turn.right} of ${point.times} right" },
                )
            }
            point.english?.let { Text(it, color = AlColors.text, fontSize = 15.sp) }
            val modelHeard = point.modelStartMs < point.atMs || turn.tries > 0
            if (modelHeard) {
                Text(point.hanzi, color = AlColors.bright, fontSize = 26.sp, lineHeight = 34.sp)
                point.pinyin?.let { Text(it, color = AlColors.periwinkle, fontSize = 15.sp) }
            } else {
                Text("Say it in Chinese", color = AlColors.muted, fontSize = 15.sp)
            }
            Text(phaseWords(hf), color = AlColors.bright, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.heightIn(min = 22.dp).testTag("say-status"))
            if (listening && hf.live.isNotBlank()) {
                Text("你说的 ${hf.live}", color = AlColors.text, fontSize = 18.sp, modifier = Modifier.testTag("say-live"))
            }
            val take = hf.take?.takeIf { it.point == point.index && it.said.isNotEmpty() }
            if (!listening && take != null) {
                Text("你说的 ${take.said} ${if (take.ok) "✓" else "✕"}", color = if (take.ok) Green else Rose, fontSize = 18.sp, modifier = Modifier.testTag("say-take"))
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                val shownTake = (turn.tries + if (listening) 1 else 0).coerceAtMost(point.maxTries).coerceAtLeast(1)
                Text("Take $shownTake of up to ${point.maxTries}", color = AlColors.muted, fontSize = 13.sp, modifier = Modifier.weight(1f))
                SmallPill("Skip ⏭", Modifier.testTag("say-skip"), onSkip)
            }
        }
        return
    }
    val sum = hf.summary
    if (sum.points > 0 && (sum.done == sum.points || (ended && sum.done > 0))) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color(0xFF6366F1).copy(alpha = 0.14f))
                .border(1.dp, AlColors.periwinkle.copy(alpha = 0.45f), RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 12.dp)
                .testTag("say-summary"),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🎉", fontSize = 18.sp)
                Spacer(Modifier.width(8.dp))
                Text(sum.line, color = AlColors.bright, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
            val bits = buildString {
                append("${sum.passed} said right")
                if (sum.gaveUp > 0) append(" · ${sum.gaveUp} to practise more")
                if (sum.skipped > 0) append(" · ${sum.skipped} skipped")
                if (sum.done < sum.points) append(" · ${sum.points - sum.done} not reached")
            }
            Text(bits, color = AlColors.muted, fontSize = 13.sp)
            SmallPill("↺ Practise again", Modifier.testTag("say-again"), onPractiseAgain)
        }
        return
    }
    hf.notice?.let {
        Text(
            it,
            color = Amber,
            fontSize = 13.sp,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFFFBBF24).copy(alpha = 0.12f)).padding(10.dp).testTag("say-notice"),
        )
    }
}

/** Under the chips while hands-free is on: what happens, and that it works with the screen off. */
@Composable
fun HandsFreeNote() {
    Text(
        "🎧 Hands-free: at each 🎤 turn the lesson stops and listens — say it, then it carries on. Works with the screen off and the phone locked.",
        color = AlColors.muted,
        fontSize = 13.sp,
        modifier = Modifier.fillMaxWidth().testTag("al-handsfree-note"),
    )
}

@Composable
private fun SmallPill(label: String, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(22.dp)).background(Color.White.copy(alpha = 0.08f))
            .border(1.dp, Color.White.copy(alpha = 0.3f), RoundedCornerShape(22.dp))
            .bouncyClickable(true, pressedScale = 0.94f, onClick = onClick)
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = AlColors.bright, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}
