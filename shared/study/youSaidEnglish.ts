/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"). Jerome (Dec 2026), on the green box after a
 * spoken sentence ("✓ 身份 · ✓ Good sentence — 这是我的身份"): he wants to tap and quickly see the ENGLISH of what he
 * actually said, "so I know I got across the meaning I thought I was getting across" — Chinese being contextual.
 *
 * The pure rules both apps follow (Lab port core `YouSaidEnglish.kt`, parity-tested by
 * android-lab/parity/fixtures/you-said-english.ts):
 *
 * - **When the box offers it** (`youSaidIsSentence`): the take is a SENTENCE — at least
 *   `SENTENCE_ATTEMPT_EXTRA_CHARS` more Chinese characters than the card's word (the read card's sentence rule), and at
 *   least `YOU_SAID_EN_MIN_HAN` in all. The word said alone (or a two-character slip) gets no EN chip: the card's own
 *   meaning is right there.
 * - **What is translated** (`youSaidEnglishText`): what was heard, as shown — trimmed, runs of white space made one
 *   space, at most `YOU_SAID_EN_MAX_CHARS` code points. Exactly that, never corrected: the point is to see what he got
 *   across. The same text is the device's cache key.
 * - **The reply** (`parseYouSaidEnglish`): one natural English line + at most ONE short "could also mean …" — only when
 *   the Chinese is genuinely ambiguous; an alternative equal to the translation (ignoring case, spaces and the final
 *   full stop) is dropped.
 * - The toggle (EN shown / hidden) is remembered per device; the translation is asked for in the background as soon as
 *   the take is transcribed, so a tap shows it at once. Offline the line says `YOU_SAID_EN_OFFLINE`; study never waits.
 */
import { SENTENCE_ATTEMPT_EXTRA_CHARS } from '../instant-feedback/instant';

/** The chip's words (a small control on the box's header). */
export const YOU_SAID_EN_LABEL = 'EN';
/** Its accessible name, hidden / shown. */
export const YOU_SAID_EN_SHOW = 'Show what you said in English';
export const YOU_SAID_EN_HIDE = 'Hide the English';
/** The line while the translation is on its way. */
export const YOU_SAID_EN_LOADING = 'Translating…';
/** Offline (or AI off): study goes on, the translation waits for a connection. */
export const YOU_SAID_EN_OFFLINE = 'Translation needs a connection';
/** The request failed: the line is a button that asks again. */
export const YOU_SAID_EN_FAILED = 'Couldn’t translate — tap to try again';
/** The ambiguous case's second reading: "Could also mean: …". */
export const YOU_SAID_EN_ALSO = 'Could also mean';

/** A take needs at least this many Chinese characters to be a sentence (whatever the word). */
export const YOU_SAID_EN_MIN_HAN = 3;
/** At most this many code points are sent (a spoken take is far shorter). */
export const YOU_SAID_EN_MAX_CHARS = 200;
/** The device preference's key (localStorage / SharedPreferences): "1" = the English line shown. */
export const YOU_SAID_EN_PREF_KEY = 'you_said_english';

const HAN_ALL = /\p{Script=Han}/gu;
function hanCount(text: string): number {
  return (text.match(HAN_ALL) ?? []).length;
}

/** Is the take a sentence — more than the card's word? (The EN chip shows only then.) */
export function youSaidIsSentence(said: string, word: string | null | undefined): boolean {
  const n = hanCount(said ?? '');
  return n >= Math.max(hanCount(word ?? '') + SENTENCE_ATTEMPT_EXTRA_CHARS, YOU_SAID_EN_MIN_HAN);
}

/** The text translated (and the cache key): trimmed, one space for any run of white space, at most the max. */
export function youSaidEnglishText(said: string): string {
  const t = (said ?? '').replace(/\s+/gu, ' ').trim();
  const cps = Array.from(t);
  return cps.length > YOU_SAID_EN_MAX_CHARS ? cps.slice(0, YOU_SAID_EN_MAX_CHARS).join('').trim() : t;
}

export interface YouSaidEnglish {
  /** The natural English of exactly what was said. */
  translation: string;
  /** One short other reading, only when the Chinese is genuinely ambiguous; null = none. */
  alternative: string | null;
}

function sameMeaning(a: string, b: string): boolean {
  const k = (s: string) => s.toLowerCase().replace(/\s+/gu, ' ').replace(/[.。!！?？]+$/u, '').trim();
  return k(a) === k(b);
}

/** The server's reply → the line (null = unusable). An alternative equal to the translation is dropped. */
export function parseYouSaidEnglish(raw: unknown): YouSaidEnglish | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { translation?: unknown; alternative?: unknown };
  const translation = typeof r.translation === 'string' ? r.translation.replace(/\s+/gu, ' ').trim() : '';
  if (!translation) return null;
  const alt = typeof r.alternative === 'string' ? r.alternative.replace(/\s+/gu, ' ').trim() : '';
  return { translation, alternative: alt && !sameMeaning(alt, translation) ? alt : null };
}

/** The alternative's line ("Could also mean: …"). */
export function youSaidEnglishAlso(alternative: string): string {
  return `${YOU_SAID_EN_ALSO}: ${alternative}`;
}
