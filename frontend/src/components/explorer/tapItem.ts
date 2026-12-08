/**
 * The explorer item for a tap on ONE character of a per-character row (the study card's answer
 * diffs, where every character is its own coloured cell): the WORD that character belongs to in
 * the whole row's text (docs/LANGUAGE_EXPLORER.md "Explorable text"; the rule is `tapSegments` +
 * `itemAt` in shared/explorer/segments.ts) — the device segmenter's words (by character while its
 * lists load). The card's own hanzi (`cardHanzi`, when the row IS it) follows `cardHanziItemAt`: a
 * ONE-word card opens the tapped character (极端: 极), a sentence / phrase card the word it sits in.
 */
import { cardHanziItemAt, codePointOffset, itemAt, tapSegments, type ExplorerItem, type WordSegmentInput } from '@shared/explorer';
import { sentenceAround } from '@shared/reader/words';
import { segmentNow } from '../../services/chineseSegmenter';

export function tapItemAt(
  text: string,
  /** The tapped character's index in code points (its cell in the row). */
  index: number,
  options: { cardHanzi?: string | null; words?: readonly WordSegmentInput[] | null } = {},
): ExplorerItem | null {
  const sentenceOf = (s: number, e: number) => {
    const sentence = sentenceAround(text, s, e);
    return sentence.trim() === text.slice(s, e) ? '' : sentence;
  };
  const device = segmentNow(text);
  if (options.cardHanzi && text === options.cardHanzi && !options.words) return cardHanziItemAt(text, index, device, sentenceOf);
  const words = tapSegments(text, { words: options.words, cardHanzi: options.cardHanzi, device });
  return itemAt(text, codePointOffset(text, index), words, sentenceOf);
}
