/**
 * A sentence that IS one of the note's example sentences (docs/INSTANT_FEEDBACK.md "Quiet when clear"; Jerome, Nov
 * 2026: "if I said the thing clearly, or even if it matches one of the example sentences perfectly, the say it better
 * and … open in coach buttons probably just shouldn't appear"). The examples were written to the card standard, so a
 * take that says one of them needs no instant read: no Jev call, the green "You said" box stands alone.
 *
 * "The same sentence" is the Coach's practise rule (`practiseSentence`, shared/coach/practise.ts — the spoken check of
 * a known sentence): punctuation and spaces ignored, numbers ↔ hanzi, homophones by sound, an optional erhua 儿, one
 * swallowed 是 / 的 / 了. More words around it (`contains`) or other tones (`close`) are NOT the example — that gets
 * the instant read as before.
 *
 * Kept out of the package index: it pulls pinyin-pro, which the worker's instant path never needs. Lab port
 * core `InstantFeedback.matchesExample`, parity-tested (parity/fixtures/instant-feedback.ts).
 */
import { isAcceptedVerdict } from '../cards/answer';
import { practiseSentence } from '../coach/practise';

/** Han characters in a string. */
const HAN = /\p{Script=Han}/u;

/** The example `transcript` says (the first that matches; null = none): the card's own sentence or a set row. */
export function matchedExampleSentence(transcript: string, examples: readonly (string | null | undefined)[]): string | null {
  const said = transcript.trim();
  if (!said || !HAN.test(said)) return null;
  for (const raw of examples) {
    const example = (raw ?? '').trim();
    if (!example || !HAN.test(example)) continue;
    const { verdict } = practiseSentence(said, example);
    if (isAcceptedVerdict(verdict) && verdict !== 'contains') return example;
  }
  return null;
}

/** `matchedExampleSentence` as a yes / no. */
export function matchesExampleSentence(transcript: string, examples: readonly (string | null | undefined)[]): boolean {
  return matchedExampleSentence(transcript, examples) !== null;
}
