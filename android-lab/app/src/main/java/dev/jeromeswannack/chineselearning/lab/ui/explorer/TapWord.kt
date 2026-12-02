package dev.jeromeswannack.chineselearning.lab.ui.explorer

import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorableSegments
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.core.explorer.WordSegmentInput
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.kit.MdChinese

/**
 * A tap on ONE character of a per-character row (the study card's hanzi and answer diffs, where every
 * character is its own glyph): the row's whole text and the tapped character's index in code points.
 */
typealias CharTap = (text: String, index: Int) -> Unit

/**
 * What such a tap opens (web components/explorer/tapItem.ts; docs/LANGUAGE_EXPLORER.md "Explorable
 * text"): the WORD the character belongs to in the whole row — the card's own word when the row IS
 * the card's one-word hanzi, else the device segmenter's words ([DeviceWords]; by character while its
 * lists load). Core `tapSegments` + `itemAt`, parity-tested.
 */
object TapWord {
    fun itemAt(text: String, index: Int, cardHanzi: String? = null, cardPinyin: String? = null): ExplorerItem? {
        val words = ExplorableSegments.tapSegments(text, cardHanzi = cardHanzi, cardPinyin = cardPinyin)
            ?: ExplorableSegments.tapSegments(text, device = DeviceWords.of(text)?.map { WordSegmentInput(it.text, it.pinyin, it.gloss) })
        return ExplorableSegments.itemAt(text, ExplorableSegments.codePointOffset(text, index), words) { s, e ->
            if (text.trim() == text.substring(s, e)) "" else text
        }
    }
}

/**
 * Markdown text (the card's explanation) with its Chinese tappable by word — the device segmenter's
 * words of each text run, like the coach's replies — for `MarkdownText(chinese = …)`. Keep it stable.
 */
fun explorableMarkdown(onTap: (ExplorerItem) -> Unit): MdChinese = MdChinese(
    pieces = { text ->
        if (ExplorerStack.hanOnly(text).isEmpty()) listOf(text to null)
        else {
            val words = ExplorableSegments.tapSegments(text, device = DeviceWords.of(text)?.map { WordSegmentInput(it.text, it.pinyin, it.gloss) })
            ExplorableSegments.explorableSegments(text, words) { _, _ -> text }.map { it.text to it.item }
        }
    },
    onTap = { item -> (item as? ExplorerItem)?.let(onTap) },
)
