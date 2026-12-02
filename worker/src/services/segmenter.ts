/**
 * The deterministic word segmenter (shared/chinese/segment.ts) in the worker, over the SAME two word lists the apps ship
 * (shared/data/frequency/word-freq.txt + segment-words.txt, bundled as text modules — wrangler's default Text rule for
 * `*.txt`). The dictionary is built once per isolate, on first use (~690 KB of text).
 *
 * Used for the server's automatic sentence pinyin (answer-check.ts `appPinyin`): words joined, as the card standard
 * writes them ("wǒmen", "běnlái"), never one syllable at a time.
 */
import { parseFrequencyList, type FrequencyIndex } from '@shared/decks/frequency';
import { buildSegmentDictionary, parseSegmentWords, type SegmentDictionary } from '@shared/chinese/segment';
// Relative paths, not '@shared': wrangler's module rules resolve the file from the importer's folder.
import wordFreqText from '../../../shared/data/frequency/word-freq.txt';
import segmentWordsText from '../../../shared/data/frequency/segment-words.txt';

let dict: SegmentDictionary | null = null;
let freq: FrequencyIndex | null = null;

/** The shipped frequency list (word + character ranks), parsed on first use. */
export function frequencyIndex(): FrequencyIndex {
  if (!freq) freq = parseFrequencyList(wordFreqText);
  return freq;
}

/** The segment dictionary (built on first use, then kept for the isolate's life). */
export function segmentDictionary(): SegmentDictionary {
  if (!dict) dict = buildSegmentDictionary(frequencyIndex().words, parseSegmentWords(segmentWordsText));
  return dict;
}
