package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationPopups
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.data.conversation.ShownPopup

/** 🔔 Word pop-ups (web components/calls/CallWordPopup.tsx): the small card at the top of the stage; a tap dismisses it. */
@Composable
fun CallWordPopupCard(p: ShownPopup, onDismiss: () -> Unit) {
    Box(Modifier.fillMaxSize().padding(top = 64.dp, start = 16.dp, end = 16.dp), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier.widthIn(max = 420.dp).clip(RoundedCornerShape(14.dp)).background(Color(0xDB0C0D10)).border(1.dp, Color(0x1FFFFFFF), RoundedCornerShape(14.dp))
                .clickable(onClick = onDismiss).padding(horizontal = 15.dp, vertical = 10.dp).testTag("call-word-popup"),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(ConversationPopups.reasonLabel(p.reason).uppercase(), fontSize = 11.sp, letterSpacing = 0.8.sp, color = if (p.reason == PopupReason.UNKNOWN) Color(0xFF9AA0AA) else Color(0xFFF5C542))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(p.hanzi, fontSize = 34.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFF6F6F7), maxLines = 1, softWrap = false)
                Column {
                    if (p.pinyin.isNotEmpty()) Text(p.pinyin, fontSize = 17.sp, color = Color(0xFFE6E1C8))
                    if (p.english.isNotEmpty()) Text(p.english, fontSize = 15.sp, color = Color(0xFFCFD3DA), maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}
