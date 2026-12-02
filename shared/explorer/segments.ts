/**
 * <ExplorableText> (docs/LANGUAGE_EXPLORER.md): which parts of a text are tappable and what
 * each opens. By WORD when the place has word segments that line up with the text (reader
 * words, chat words, a breakdown), by CHARACTER otherwise. A tap on a character opens the WORD
 * that contains it in its context (`tapSegments`: the place's words, the card's own word, else
 * the device segmenter over the WHOLE text); a coloured span of a sentence is cut at the whole
 * sentence's word boundaries (`explorableSlice`). Pure; ported to the Lab app
 * (core/…/explorer/ExplorableSegments.kt, parity-tested).
 */
import { isHanCodePoint, noteKind } from '../progress/known';
import { itemForText, type ExplorerItem } from './stack';

export interface WordSegmentInput {
  text: string;
  pinyin?: string | null;
  gloss?: string | null;
}

export interface ExplorableSegment {
  text: string;
  /** null = plain text (punctuation, spaces, Latin, line breaks). */
  item: ExplorerItem | null;
}

function hasHan(text: string): boolean {
  for (const ch of text) if (isHanCodePoint(ch.codePointAt(0)!)) return true;
  return false;
}

/** True when the segments' texts concatenate to the text exactly. */
export function segmentsMatch(text: string, segments: readonly WordSegmentInput[] | null | undefined): boolean {
  return !!segments && segments.length > 0 && segments.map((s) => s.text).join('') === text;
}

/** One segment per Han character; runs of anything else stay together as plain text. */
export function charSegments(text: string): ExplorableSegment[] {
  const out: ExplorableSegment[] = [];
  let plain = '';
  for (const ch of text) {
    if (isHanCodePoint(ch.codePointAt(0)!)) {
      if (plain) out.push({ text: plain, item: null });
      plain = '';
      out.push({ text: ch, item: { kind: 'char', char: ch } });
    } else plain += ch;
  }
  if (plain) out.push({ text: plain, item: null });
  return out;
}

/**
 * The text's tappable pieces: word segments when they match the text (a one-character word
 * opens the Character view, a longer one the Word view with its pinyin / gloss and the
 * sentence it sits in), else one per character.
 */
export function explorableSegments(
  text: string,
  segments?: readonly WordSegmentInput[] | null,
  sentenceOf?: (start: number, end: number) => string,
): ExplorableSegment[] {
  if (!segmentsMatch(text, segments)) return charSegments(text);
  const out: ExplorableSegment[] = [];
  let offset = 0;
  for (const s of segments!) {
    const start = offset;
    offset += s.text.length;
    if (!hasHan(s.text)) {
      out.push({ text: s.text, item: null });
      continue;
    }
    const item = itemForText(s.text, {
      pinyin: s.pinyin || undefined,
      gloss: s.gloss || undefined,
      sentence: sentenceOf ? sentenceOf(start, offset) : undefined,
    });
    out.push({ text: s.text, item });
  }
  return out;
}

/** A tappable piece with its place in the whole text: UTF-16 offsets [start, end). */
export interface ExplorableSpan extends ExplorableSegment {
  start: number;
  end: number;
}

/** `explorableSegments` with each piece's offsets in the text. */
export function explorableSpans(
  text: string,
  segments?: readonly WordSegmentInput[] | null,
  sentenceOf?: (start: number, end: number) => string,
): ExplorableSpan[] {
  const out: ExplorableSpan[] = [];
  let offset = 0;
  for (const p of explorableSegments(text, segments, sentenceOf)) {
    out.push({ text: p.text, item: p.item, start: offset, end: offset + p.text.length });
    offset += p.text.length;
  }
  return out;
}

/**
 * What a tap at `offset` (UTF-16, anywhere inside the tapped character) in `text` opens: the
 * WORD that contains it — the segments describe the WHOLE text —, the Character view for a
 * one-character word (or without segments), null on punctuation / Latin / spaces.
 */
export function itemAt(
  text: string,
  offset: number,
  segments?: readonly WordSegmentInput[] | null,
  sentenceOf?: (start: number, end: number) => string,
): ExplorerItem | null {
  if (offset < 0 || offset >= text.length) return null;
  for (const s of explorableSpans(text, segments, sentenceOf)) if (offset >= s.start && offset < s.end) return s.item;
  return null;
}

/** The UTF-16 offset of the `index`-th code point of `text` (a per-character row's position). */
export function codePointOffset(text: string, index: number): number {
  let offset = 0;
  let i = 0;
  for (const ch of text) {
    if (i === index) return offset;
    offset += ch.length;
    i++;
  }
  return offset;
}

/**
 * The tappable pieces of `text[start, end)` — one coloured span of a sentence (a structure
 * part, a diff span, a ✗ / ✓ row piece) — cut where the WHOLE text's words are cut, each piece
 * opening its whole word: 签 in a span 我的签 of 我的签证 still opens 签证. Without segments,
 * one piece per character.
 */
export function explorableSlice(
  text: string,
  segments: readonly WordSegmentInput[] | null | undefined,
  start: number,
  end: number,
  sentenceOf?: (start: number, end: number) => string,
): ExplorableSegment[] {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  const out: ExplorableSegment[] = [];
  for (const s of explorableSpans(text, segments, sentenceOf)) {
    const a = Math.max(s.start, from);
    const b = Math.min(s.end, to);
    if (a >= b) continue;
    const piece = text.slice(a, b);
    out.push({ text: piece, item: hasHan(piece) ? s.item : null });
  }
  return out;
}

/**
 * Which word segments a tap in `text` goes by (docs/LANGUAGE_EXPLORER.md "Explorable text"):
 *  1. the place's own words (`words`: Claude's reader / chat words, a breakdown) when they line
 *     up with the text exactly;
 *  2. the card's own hanzi when `text` IS it and it is one word (`noteKind` 'word': ≤ 4 Han
 *     characters, no sentence punctuation) — the whole card word, with the card's pinyin;
 *  3. the device segmenter's words over the whole text (`device`, shared/chinese/segment.ts);
 *  4. null — by character (the segmenter's word lists aren't loaded yet).
 */
export function tapSegments(
  text: string,
  options: {
    words?: readonly WordSegmentInput[] | null;
    cardHanzi?: string | null;
    cardPinyin?: string | null;
    device?: readonly WordSegmentInput[] | null;
  } = {},
): readonly WordSegmentInput[] | null {
  if (segmentsMatch(text, options.words)) return options.words!;
  if (options.cardHanzi && text === options.cardHanzi && noteKind(text) === 'word') {
    return [{ text, pinyin: options.cardPinyin || null }];
  }
  if (segmentsMatch(text, options.device)) return options.device!;
  return null;
}
