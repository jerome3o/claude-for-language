package dev.jeromeswannack.chineselearning.lab.ui.explorer

import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.TextUnit
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorableSegments
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.core.explorer.WordSegmentInput
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * `<ExplorableText>` (docs/LANGUAGE_EXPLORER.md "Explorable text"): Chinese where a tap opens the
 * WORD the tapped character belongs to (core ExplorableSegments.tapSegments, parity-tested): the
 * place's [segments] when they line up with the text, else the device segmenter ([DeviceWords]) over
 * the whole text — by character only while its lists load. The card's own hanzi ([cardHanzi], when
 * the text is it) goes by CHARACTER when the card is one word (极端: 极 opens 极 — `cardIsOneWord`), by
 * word when it is a sentence or a phrase. A coloured span of a longer sentence passes [fullText] +
 * [fullStart]: the words are cut over the whole sentence, so a word across two spans opens whole.
 * Inside the explorer a tap pushes another view; elsewhere it opens a fresh stack from [source]
 * (with [context], e.g. the card's hanzi). With no explorer in reach (previews) it is plain text.
 * [sentenceOf] gives a word the sentence it sits in (UTF-16 offsets into the whole text); by
 * default the whole text.
 */
@Composable
fun ExplorableText(
    text: String,
    source: String,
    modifier: Modifier = Modifier,
    segments: List<WordSegmentInput>? = null,
    sentenceOf: ((start: Int, end: Int) -> String)? = WholeTextSentence,
    context: String? = null,
    style: TextStyle = LocalTextStyle.current,
    fontSize: TextUnit = TextUnit.Unspecified,
    fontWeight: FontWeight? = null,
    color: Color = Lab.colors.ink,
    textAlign: TextAlign? = null,
    lineHeight: TextUnit = TextUnit.Unspecified,
    /** The tapped pieces are tinted (the word view's own lines); off on the card, where the text is the answer. */
    tint: Boolean = false,
    /** Highlight every occurrence of this word (the explored word in its context sentences). */
    highlight: String? = null,
    /** Told about every tap before the explorer opens / pushes (a word tag sheet steps aside). */
    onTap: ((ExplorerItem) -> Unit)? = null,
    /** The tappable pieces are underlined — where tapping Chinese isn't otherwise expected (a sheet). */
    underline: Boolean = false,
    /**
     * Characters to mark, one flag per code point of [text] (a lesson answer screen's diff: the characters his answer
     * missed) in [markStyle]; each word stays one tap (web ExplorableText `marks`).
     */
    marks: List<Boolean>? = null,
    markStyle: SpanStyle? = null,
    /** The whole sentence [text] is one span of (`text == fullText.substring(fullStart, fullStart + text.length)`). */
    fullText: String? = null,
    fullStart: Int = 0,
    /** The card's own hanzi: when the text IS it, a one-word card goes by character, a sentence card by word. */
    cardHanzi: String? = null,
) {
    val explorerTap = rememberExplorerTap(source, context)
    val tap: ((ExplorerItem) -> Unit)? = remember(explorerTap, onTap) {
        explorerTap?.let { go -> { item: ExplorerItem -> onTap?.invoke(item); go(item) } }
    }
    val inFull = fullText != null && fullStart >= 0 && fullStart + text.length <= fullText.length &&
        fullText.regionMatches(fullStart, text, 0, text.length)
    val whole = if (inFull) fullText!! else text
    val start = if (inFull) fullStart else 0
    val own = remember(whole, segments, cardHanzi) {
        ExplorableSegments.tapSegments(whole, words = segments, cardHanzi = cardHanzi)
    }
    // The device's words only when the place has none that line up (read in composition: Compose state, so
    // the text turns into words as soon as the lists have loaded).
    val device = if (own == null && hanCount(whole) > 1) DeviceWords.of(whole) else null
    val pieces = remember(whole, start, text, own, device, cardHanzi) {
        val words = own ?: ExplorableSegments.tapSegments(whole, cardHanzi = cardHanzi, device = device?.map { WordSegmentInput(it.text, it.pinyin, it.gloss) })
        // By default a word's sentence is the whole text — none when the word is all there is (the card's own word).
        val sentence: ((Int, Int) -> String)? =
            if (sentenceOf === WholeTextSentence) { s, e -> if (whole.trim() == whole.substring(s, e)) "" else whole } else sentenceOf
        ExplorableSegments.explorableSlice(whole, words, start, start + text.length, sentence)
    }
    val linkColor = if (tint) Lab.colors.accent else color
    val highlightColor = Lab.colors.accent
    val annotated = remember(pieces, tap, linkColor, highlight, underline, marks, markStyle) {
        buildAnnotatedString {
            for (p in pieces) {
                val item = p.item
                if (item == null || tap == null) append(p.text)
                else withLink(
                    LinkAnnotation.Clickable(
                        tag = explorerTag(item),
                        styles = when {
                            tint && highlight.isNullOrEmpty() ->
                                TextLinkStyles(style = SpanStyle(color = linkColor, textDecoration = if (underline) TextDecoration.Underline else null))
                            underline -> TextLinkStyles(style = SpanStyle(textDecoration = TextDecoration.Underline))
                            else -> null
                        },
                        linkInteractionListener = { tap(item) },
                    ),
                ) { append(p.text) }
            }
            // The marked characters (by code point → UTF-16 offset).
            if (marks != null && markStyle != null) {
                var offset = 0
                var cp = 0
                while (offset < text.length) {
                    val len = Character.charCount(text.codePointAt(offset))
                    if (marks.getOrNull(cp) == true) addStyle(markStyle, offset, offset + len)
                    offset += len
                    cp++
                }
            }
            // Every occurrence of the explored word, by position in the text (web ExplorableText `highlight`).
            if (!highlight.isNullOrEmpty()) {
                var at = text.indexOf(highlight)
                while (at >= 0) {
                    addStyle(SpanStyle(color = highlightColor, fontWeight = FontWeight.SemiBold), at, at + highlight.length)
                    at = text.indexOf(highlight, at + highlight.length)
                }
            }
        }
    }
    Text(
        annotated,
        modifier = modifier,
        style = style,
        fontSize = fontSize,
        fontWeight = fontWeight,
        color = color,
        textAlign = textAlign,
        lineHeight = lineHeight,
    )
}

/** [ExplorableText]'s default `sentenceOf`: a word's sentence is the whole text it was tapped in. */
val WholeTextSentence: (Int, Int) -> String = { _, _ -> "" }

private fun hanCount(text: String): Int = ExplorerStack.hanOnly(text).let { it.codePointCount(0, it.length) }

private fun explorerTag(item: ExplorerItem) = when (item) {
    is ExplorerItem.Char -> "c:${item.char}"
    is ExplorerItem.Word -> "w:${item.hanzi}"
}
