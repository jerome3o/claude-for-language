/**
 * The explorer item for a tap on ONE character of a per-character row (the study card's answer
 * diffs, where every character is its own coloured cell): the WORD that character belongs to in
 * the whole row's text (docs/LANGUAGE_EXPLORER.md "Explorable text"; the rule is `tapSegments` +
 * `itemAt` in shared/explorer/segments.ts) — the card's own word when the row IS the card's
 * one-word hanzi, else the device segmenter's words (by character while its lists load).
 */
import { codePointOffset, itemAt, tapSegments, type ExplorerItem, type WordSegmentInput } from '@shared/explorer';
import { sentenceAround } from '@shared/reader/words';
import { segmentNow } from '../../services/chineseSegmenter';

export function tapItemAt(
  text: string,
  /** The tapped character's index in code points (its cell in the row). */
  index: number,
  options: { cardHanzi?: string | null; cardPinyin?: string | null; words?: readonly WordSegmentInput[] | null } = {},
): ExplorerItem | null {
  const words = tapSegments(text, options) ?? tapSegments(text, { device: segmentNow(text) });
  return itemAt(text, codePointOffset(text, index), words, (s, e) => {
    const sentence = sentenceAround(text, s, e);
    return sentence.trim() === text.slice(s, e) ? '' : sentence;
  });
}
