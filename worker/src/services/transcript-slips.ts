/**
 * Transcription slips (docs/INSTANT_FEEDBACK.md "Transcription slips"). Jerome said 煸 biān in a sentence; the
 * recogniser wrote 先你需要编饭 (编 is biān too) and the instant read flagged "Doesn't quite make sense" while "A better
 * way to say it" said "Changed 编 (braid) to 煸 (stir-fry)" — feedback on a mistake he never made. So every grader of a
 * SPOKEN answer:
 *
 * 1. reads the answer with the target word(s) put back where the transcript holds same-sounding characters
 *    (`restoreSpokenWords` → shared `restoreTargetWord`; the apps do it first, this covers older apps — idempotent);
 * 2. is told it reads a speech-recognition transcript, with its pinyin (`transcriptPinyinLine`) and the rule
 *    (shared `SENTENCE_TRANSCRIPT_RULES`, Jev's `SPOKEN_RULE`);
 * 3. a correction that only swaps same-sounding characters is no correction (shared `differsOnlyBySound`).
 */
import { restoreTargetWord, type RestoredSwap } from '@shared/cards/answer';
import { appPinyin } from './answer-check';

/** At most this many target words are put back. */
const MAX_WORDS = 6;

const isSpoken = (input: string | null | undefined) => input === 'spoken' || input === 'edited';

/** A spoken answer with each target word put back where the recogniser wrote same-sounding characters. Typed: as is. */
export function restoreSpokenWords(
  text: string,
  words: readonly string[] | null | undefined,
  input: string | null | undefined,
): { text: string; swaps: RestoredSwap[] } {
  if (!isSpoken(input) || !text) return { text, swaps: [] };
  let out = text;
  const swaps: RestoredSwap[] = [];
  for (const w of (words ?? []).slice(0, MAX_WORDS)) {
    const r = restoreTargetWord(out, w);
    if (r.swap) {
      out = r.text;
      swaps.push(r.swap);
    }
  }
  return { text: out, swaps };
}

/** The line every grader of a spoken answer gets: its pinyin, with tones, made by the app ('' when there is none). */
export function transcriptPinyinLine(text: string, input: string | null | undefined): string {
  if (!isSpoken(input) || !text) return '';
  const py = appPinyin(text);
  return py ? `Its pinyin (with tones, from the app): ${py}` : '';
}

/** A target word with its pinyin: "煸 (biān)". */
export function wordWithPinyin(word: string): string {
  const py = appPinyin(word);
  return py ? `${word} (${py})` : word;
}
