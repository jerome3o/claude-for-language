/**
 * The read card's one-line tip "say the word in a sentence for feedback" (docs/INSTANT_FEEDBACK.md): shown on the
 * first few read cards of a word (per device), never again once he used a word in a sentence
 * (shared/instant-feedback `sentenceTipShows`). localStorage, every access guarded; Lab `SentenceTipPref`.
 */
import { sentenceTipShows } from '@shared/instant-feedback';

const SHOWN_KEY = 'instant-sentence-tip-shown-v1';
const USED_KEY = 'instant-sentence-attempted-v1';

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* private mode: the tip just shows again */ }
}

export function sentenceTipState(): { shown: number; used: boolean } {
  const n = Number(read(SHOWN_KEY));
  return { shown: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0, used: read(USED_KEY) === '1' };
}

/** Should this card show the tip? Counts it as shown when it does (call once per card). Returns the new count, or null. */
export function takeSentenceTip(): number | null {
  const { shown, used } = sentenceTipState();
  if (!sentenceTipShows(shown, used)) return null;
  write(SHOWN_KEY, String(shown + 1));
  return shown + 1;
}

export function markSentenceAttempted(): void {
  if (read(USED_KEY) !== '1') write(USED_KEY, '1');
}
