package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.UnseenWords
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerTap
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/**
 * "Has a word you haven't studied" (core [UnseenWords]; web `ListenContext.tsx` `.listen-row-unseen` and
 * `SentenceSet` `markUnseen`; docs/STUDY_SESSION.md "A word you haven't studied"): the tiny amber "!" in a "Listen
 * in context" row's corner (how many, never which), and on the answer side the words themselves underlined — dotted
 * when he has the word but hasn't started it, dashed when it isn't in his cards at all — a tap opens the explorer's
 * Word view (where he can add it).
 */

const val LISTEN_UNSEEN_TAG = "listen-unseen"
const val SENTENCE_UNSEEN_TAG = "sentence-unseen"

/**
 * The rule's context for a listening card: its seen set (CardView.seenChars), the words of every note he has
 * (CardView.noteWords), the shipped segmenter and lists. null = nothing to flag (not a listening card, the seen set,
 * the note words or the word lists not loaded — never "has nothing").
 */
fun unseenContextOf(view: CardView): UnseenWords.Context? {
    if (view.card.cardType != CardTypes.AUDIO_TO_HANZI) return null
    val seen = view.seenChars ?: return null
    val have = view.noteWords ?: return null
    val lexicon = UnseenWords.shipped
    val dict = Segmenter.shipped ?: return null
    return UnseenWords.Context(seen, view.note.hanzi, lexicon, have) { Segmenter.texts(it, dict) }
}

/** The badge's ink: the answer marks' muted amber (readable on every surface, never orange — red / green colour-blind safe). */
@Composable
private fun unseenInk(): Color = Lab.colors.markTone

/**
 * "!" / "!2" in a row's bottom-right corner (web `.listen-row-unseen`). Decoration: taps go to the row. [notAdded] =
 * how many of the words aren't in his cards (only the screen-reader label says so).
 */
@Composable
fun UnseenBadge(count: Int, modifier: Modifier = Modifier, notAdded: Int = 0) {
    if (count <= 0) return
    val label = UnseenWords.badgeLabel(count, notAdded)
    Text(
        UnseenWords.badge(count),
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        lineHeight = 13.sp,
        color = unseenInk(),
        modifier = modifier
            .clip(RoundedCornerShape(50))
            .background(Palette.Gold.copy(alpha = 0.18f))
            .padding(horizontal = 4.dp)
            .testTag(LISTEN_UNSEEN_TAG)
            .semantics { contentDescription = label },
    )
}

/**
 * A revealed sentence with its unseen words underlined — dotted (in his cards, not started) or dashed (not in his
 * cards); a tap on one opens the explorer (Word view, or the Character view for one character). Every other
 * character stays plain: a tap there reaches the row (reveal). TalkBack reads the sentence, then each word's label.
 */
@Composable
fun UnseenSentenceText(
    text: String,
    unseen: List<UnseenWords.Mark>,
    words: List<String>,
    cardHanzi: String?,
    style: TextStyle,
    color: Color,
    fontWeight: FontWeight?,
    modifier: Modifier = Modifier,
) {
    val tap = rememberExplorerTap("study", cardHanzi)
    val ink = unseenInk()
    // The unseen words' UTF-16 ranges (by the segments, so 钥匙 inside 钥匙扣 isn't marked twice).
    val ranges = remember(text, unseen, words) {
        val kinds = unseen.associate { it.word to it.kind }
        val out = ArrayList<Triple<Int, Int, String>>()
        var at = 0
        for (w in words) {
            kinds[w]?.let { out += Triple(at, at + w.length, it) }
            at += w.length
        }
        out
    }
    val spoken = remember(text, unseen) { (listOf(text) + unseen.map { UnseenWords.wordLabel(it.word, it.kind) }).joinToString(". ") }
    val annotated = remember(text, ranges, tap) {
        buildAnnotatedString {
            var at = 0
            for ((s, e) in ranges) {
                append(text.substring(at, s))
                val word = text.substring(s, e)
                val item = ExplorerStack.itemForText(word, sentence = text)
                if (tap != null && item != null) {
                    withLink(LinkAnnotation.Clickable(tag = "unseen:$word", linkInteractionListener = { tap(item) })) { append(word) }
                } else append(word)
                at = e
            }
            append(text.substring(at))
        }
    }
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    Text(
        annotated,
        style = style,
        color = color,
        fontWeight = fontWeight,
        onTextLayout = { layout = it },
        modifier = modifier
            .testTag(SENTENCE_UNSEEN_TAG)
            .semantics { contentDescription = spoken }
            .drawBehind {
                val l = layout ?: return@drawBehind
                // Dotted: in his cards, not started; dashed: not in his cards (web `.unseen-word--not-added`).
                val dotted = PathEffect.dashPathEffect(floatArrayOf(2.dp.toPx(), 3.dp.toPx()))
                val dashed = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 3.dp.toPx()))
                val stroke = 1.6.dp.toPx()
                for ((s, e, kind) in ranges) {
                    val dash = if (kind == UnseenWords.NOT_ADDED) dashed else dotted
                    if (s >= e || e > l.layoutInput.text.length) continue
                    // One line per text line the word sits on.
                    var i = s
                    while (i < e) {
                        val line = l.getLineForOffset(i)
                        val lineEnd = minOf(e, l.getLineEnd(line))
                        val x0 = l.getHorizontalPosition(i, usePrimaryDirection = true)
                        val x1 = if (lineEnd >= e) l.getHorizontalPosition(e, usePrimaryDirection = true) else l.getLineRight(line)
                        val y = l.getLineBaseline(line) + 4.dp.toPx()
                        drawLine(ink.copy(alpha = 0.75f), Offset(x0, y), Offset(x1, y), strokeWidth = stroke, pathEffect = dash)
                        if (lineEnd <= i) break
                        i = lineEnd
                    }
                }
            },
    )
}
