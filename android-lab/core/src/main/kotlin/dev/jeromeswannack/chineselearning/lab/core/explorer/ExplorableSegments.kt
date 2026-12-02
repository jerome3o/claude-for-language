package dev.jeromeswannack.chineselearning.lab.core.explorer

import dev.jeromeswannack.chineselearning.lab.core.Known
import dev.jeromeswannack.chineselearning.lab.core.NoteKind

/*
 * Port of shared/explorer/segments.ts — which parts of a text are tappable and what each opens:
 * by WORD when the place has word segments that line up with the text (reader words, chat
 * words, a breakdown), by CHARACTER otherwise. Parity-tested (ExplorerParityTest).
 */

/** Port of `WordSegmentInput`. */
data class WordSegmentInput(val text: String, val pinyin: String? = null, val gloss: String? = null)

/** Port of `ExplorableSegment`: [item] null = plain text (punctuation, spaces, Latin, line breaks). */
data class ExplorableSegment(val text: String, val item: ExplorerItem?)

object ExplorableSegments {
    private fun hasHan(text: String): Boolean = text.codePoints().anyMatch { Known.isHan(it) }

    /** Port of `segmentsMatch`: the segments' texts concatenate to the text exactly. */
    fun segmentsMatch(text: String, segments: List<WordSegmentInput>?): Boolean =
        !segments.isNullOrEmpty() && segments.joinToString("") { it.text } == text

    /** Port of `charSegments`: one segment per Han character; runs of anything else stay together. */
    fun charSegments(text: String): List<ExplorableSegment> {
        val out = ArrayList<ExplorableSegment>()
        val plain = StringBuilder()
        for (cp in text.codePoints().toArray()) {
            val ch = String(Character.toChars(cp))
            if (Known.isHan(cp)) {
                if (plain.isNotEmpty()) out += ExplorableSegment(plain.toString(), null)
                plain.setLength(0)
                out += ExplorableSegment(ch, ExplorerItem.Char(ch))
            } else plain.append(ch)
        }
        if (plain.isNotEmpty()) out += ExplorableSegment(plain.toString(), null)
        return out
    }

    /**
     * Port of `explorableSegments`: word segments when they match the text (a one-character word
     * opens the Character view, a longer one the Word view with its pinyin / gloss and the
     * sentence it sits in — [sentenceOf] gets UTF-16 offsets, like the TS), else one per character.
     */
    fun explorableSegments(
        text: String,
        segments: List<WordSegmentInput>?,
        sentenceOf: ((start: Int, end: Int) -> String)? = null,
    ): List<ExplorableSegment> {
        if (!segmentsMatch(text, segments)) return charSegments(text)
        val out = ArrayList<ExplorableSegment>()
        var offset = 0
        for (s in segments!!) {
            val start = offset
            offset += s.text.length
            if (!hasHan(s.text)) {
                out += ExplorableSegment(s.text, null)
                continue
            }
            val item = ExplorerStack.itemForText(
                s.text,
                pinyin = s.pinyin?.ifEmpty { null },
                gloss = s.gloss?.ifEmpty { null },
                sentence = sentenceOf?.invoke(start, offset),
            )
            out += ExplorableSegment(s.text, item)
        }
        return out
    }

    /** Port of `ExplorableSpan`: a piece with its UTF-16 offsets [start, end) in the whole text. */
    data class Span(val text: String, val item: ExplorerItem?, val start: Int, val end: Int)

    /** Port of `explorableSpans`: [explorableSegments] with each piece's offsets. */
    fun explorableSpans(
        text: String,
        segments: List<WordSegmentInput>?,
        sentenceOf: ((start: Int, end: Int) -> String)? = null,
    ): List<Span> {
        val out = ArrayList<Span>()
        var offset = 0
        for (p in explorableSegments(text, segments, sentenceOf)) {
            out += Span(p.text, p.item, offset, offset + p.text.length)
            offset += p.text.length
        }
        return out
    }

    /**
     * Port of `itemAt`: what a tap at [offset] (UTF-16, anywhere inside the tapped character) opens —
     * the WORD that contains it (the segments describe the WHOLE text), the Character view for a
     * one-character word (or without segments), null on punctuation / Latin / spaces.
     */
    fun itemAt(
        text: String,
        offset: Int,
        segments: List<WordSegmentInput>?,
        sentenceOf: ((start: Int, end: Int) -> String)? = null,
    ): ExplorerItem? {
        if (offset < 0 || offset >= text.length) return null
        return explorableSpans(text, segments, sentenceOf).firstOrNull { offset >= it.start && offset < it.end }?.item
    }

    /** Port of `codePointOffset`: the UTF-16 offset of the [index]-th code point of [text]. */
    fun codePointOffset(text: String, index: Int): Int {
        var offset = 0
        var i = 0
        while (offset < text.length) {
            if (i == index) return offset
            offset += Character.charCount(text.codePointAt(offset))
            i++
        }
        return offset
    }

    /**
     * Port of `explorableSlice`: the tappable pieces of `text[start, end)` — one coloured span of a
     * sentence — cut where the WHOLE text's words are cut, each piece opening its whole word (签 in a
     * span 我的签 of 我的签证 opens 签证). Without segments, one piece per character.
     */
    fun explorableSlice(
        text: String,
        segments: List<WordSegmentInput>?,
        start: Int,
        end: Int,
        sentenceOf: ((start: Int, end: Int) -> String)? = null,
    ): List<ExplorableSegment> {
        val from = start.coerceIn(0, text.length)
        val to = end.coerceIn(from, text.length)
        val out = ArrayList<ExplorableSegment>()
        for (s in explorableSpans(text, segments, sentenceOf)) {
            val a = maxOf(s.start, from)
            val b = minOf(s.end, to)
            if (a >= b) continue
            val piece = text.substring(a, b)
            out += ExplorableSegment(piece, if (hasHan(piece)) s.item else null)
        }
        return out
    }

    /**
     * Port of `tapSegments` — which word segments a tap in [text] goes by: the place's own [words]
     * when they line up; the card's own hanzi when [text] IS it and it is one word (`noteKind` Word),
     * with the card's pinyin; the [device] segmenter's words over the whole text; else null (by character).
     */
    fun tapSegments(
        text: String,
        words: List<WordSegmentInput>? = null,
        cardHanzi: String? = null,
        cardPinyin: String? = null,
        device: List<WordSegmentInput>? = null,
    ): List<WordSegmentInput>? {
        if (segmentsMatch(text, words)) return words
        if (!cardHanzi.isNullOrEmpty() && text == cardHanzi && Known.noteKind(text) == NoteKind.Word) {
            return listOf(WordSegmentInput(text, cardPinyin?.ifEmpty { null }))
        }
        if (segmentsMatch(text, device)) return device
        return null
    }
}
