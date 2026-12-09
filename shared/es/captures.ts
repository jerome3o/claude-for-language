/**
 * 「我没说出口的话」What I couldn't say (docs/SPANISH_APP.md "What I couldn't say"): the rules the
 * worker and the Spanish app share. She notes, in her own words (usually Chinese), something she
 * wanted to say in Spain and couldn't; the server turns it into a natural Castilian Spanish
 * sentence + a short Chinese explanation and a Spanish note whose speaking card comes first in her
 * next session. A capture is HER OWN WORDS: it stays in her account (no tutor, no analytics text).
 */

/** How she noted it: typed, or said in Chinese (transcribed). */
export const CAPTURE_SOURCES = ['typed', 'spoken'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

/** pending = Claude is writing it · ready = the Spanish version and the card exist · failed = gave up (retry). */
export const CAPTURE_STATUSES = ['pending', 'ready', 'failed'] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

/** The longest capture (characters): one thing she wanted to say, not a diary. */
export const CAPTURE_MAX_CHARS = 300;

/** The deck her captures' notes go to (made on first use, found by decks.source_key — never by name). */
export const CAPTURE_DECK_NAME = '我没说出口的话';
export const CAPTURE_DECK_KEY = 'es-unsaid';

/** The card that is bumped to the front: Chinese → say it in Spanish (her speaking card). */
export const CAPTURE_BUMP_CARD_TYPES = ['meaning_to_hanzi'] as const;

/** Job runs (each with structuredCall's own retries) before a capture is marked failed. */
export const CAPTURE_MAX_ATTEMPTS = 3;

/**
 * A capture still `pending` this long after its last change is stuck (its job was lost: the enqueue failed, or the
 * queue gave up on a crashing run): a re-upload re-queues it, /retry accepts it, and the app offers 重试.
 */
export const CAPTURE_STALE_MINUTES = 10;

/** The audio types a spoken capture may be (what phones record); anything else is refused. */
export const CAPTURE_AUDIO_TYPES = ['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/wave'] as const;

export function isCaptureAudioType(mime: string): boolean {
  return (CAPTURE_AUDIO_TYPES as readonly string[]).includes(mime.toLowerCase());
}

export function parseCaptureSource(v: unknown): CaptureSource {
  return v === 'spoken' ? 'spoken' : 'typed';
}

/** Whitespace folded, trimmed. */
export function cleanCaptureText(text: unknown): string {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
}

/** Why this text can't be a capture (null = fine). Messages are in Chinese: the app shows them. */
export function captureTextProblem(text: unknown): string | null {
  const t = cleanCaptureText(text);
  if (!t) return '请写下你想说的话。';
  if ([...t].length > CAPTURE_MAX_CHARS) return `太长了：最多 ${CAPTURE_MAX_CHARS} 个字。`;
  return null;
}

/** A device's capture time: a valid date, never in the future (a fast clock); else now. ISO. */
export function captureTime(v: unknown, now = Date.now()): string {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  return new Date(Number.isFinite(ms) ? Math.min(ms, now) : now).toISOString();
}

/** A client id: what the device's outbox makes (a UUID); anything else is refused. */
export function isCaptureId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
}
