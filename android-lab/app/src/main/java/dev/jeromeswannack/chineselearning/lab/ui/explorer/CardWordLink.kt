package dev.jeromeswannack.chineselearning.lab.ui.explorer

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorableSegments
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

const val EXPLORER_CARD_WORD_TAG = "explorer-card-word"

/**
 * A character opened from a ONE-word card (极端 → 极; Jerome, Dec 2026): "Open 极端 — the card's word ›"
 * pushes the card's word, so the whole word stays one tap away (web CharacterView `.xp-card-word`;
 * the word is core `ExplorableSegments.cardWordBack`, parity-tested).
 */
@Composable
fun CardWordLink(word: String, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier
            .padding(top = 12.dp)
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clip(shape)
            .background(Lab.colors.faint)
            .border(1.dp, Lab.colors.muted.copy(alpha = 0.25f), shape)
            .clickable(onClick = onOpen)
            .testTag(EXPLORER_CARD_WORD_TAG)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            ExplorableSegments.cardWordLink(word),
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.SemiBold,
            color = Lab.colors.accent,
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.width(8.dp))
        Text("›", fontSize = 22.sp, color = Lab.colors.muted)
    }
}
