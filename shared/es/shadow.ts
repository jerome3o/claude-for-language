/**
 * 跟读 — shadowing (docs/SPANISH_APP.md "跟读 shadowing"): she hears a sentence from her own cards (its es-ES clip,
 * at 0.75× or 1×), says it after it, then compares her take with the original (one after the other, or each on
 * its own) and rates herself: 跟上了 / 还要练. Which sentences, and in which order, is decided here.
 *
 * A sentence = a note's example sentence (sentence_clue, with its clip) or a note that is itself a sentence or a
 * longer phrase (at least [ES_SHADOW_MIN_WORDS] words, with its clip). Order: what she marked 还要练 first, then
 * sentences of words she has already studied that she hasn't shadowed yet, then the ones shadowed longest ago,
 * then sentences of words she hasn't met yet, and last what she already did today.
 *
 * Ported to Kotlin (android-lab core `es/EsShadow.kt`), parity-tested (parity/fixtures/es-shadow.ts): change both
 * together.
 */
import { esFold, esWords } from './answer';

/** A sentence shorter than this is a word, not something to shadow. */
export const ES_SHADOW_MIN_WORDS = 3;
/** …and longer than this is too long to say after one hearing. */
export const ES_SHADOW_MAX_WORDS = 30;
/** Sentences in one sitting. */
export const ES_SHADOW_SET_SIZE = 8;
/** The playback speeds (1 = as recorded). */
export const ES_SHADOW_SPEEDS: readonly number[] = [0.75, 1];

/** What a note gives (the Spanish app's use of the note columns: hanzi = Spanish, english = the Chinese meaning). */
export interface EsShadowNote {
  id: string;
  spanish: string;
  meaning: string;
  audio: string | null;
  sentence: string | null;
  sentenceTranslation: string | null;
  sentenceAudio: string | null;
  /** One of its cards is past "new": she has met the word. */
  studied: boolean;
}

export interface EsShadowItem {
  /** `<note id>:s` (its example sentence) or `<note id>:n` (the note itself). */
  key: string;
  noteId: string;
  text: string;
  /** The Chinese, when there is one. */
  zh: string | null;
  /** The clip's key (`/api/audio/…`). */
  audio: string;
  studied: boolean;
}

/** Her last rating of a sentence (kept on the phone). */
export interface EsShadowRecord {
  /** When she last rated it (ms). */
  at: number;
  /** The last rating was 还要练. */
  again: boolean;
  times: number;
}

function sayable(text: string | null | undefined): boolean {
  if (!text) return false;
  const n = esWords(text).length;
  return n >= ES_SHADOW_MIN_WORDS && n <= ES_SHADOW_MAX_WORDS;
}

/** Every sentence her notes give, in note order; the same text twice is kept once (the first). */
export function esShadowItems(notes: readonly EsShadowNote[]): EsShadowItem[] {
  const out: EsShadowItem[] = [];
  const seen = new Set<string>();
  const add = (item: EsShadowItem) => {
    const k = esWords(item.text).map(esFold).join(' ');
    if (seen.has(k)) return;
    seen.add(k);
    out.push(item);
  };
  for (const n of notes) {
    if (n.sentenceAudio && sayable(n.sentence)) {
      add({ key: `${n.id}:s`, noteId: n.id, text: n.sentence!.trim(), zh: n.sentenceTranslation?.trim() || null, audio: n.sentenceAudio, studied: n.studied });
    }
    if (n.audio && sayable(n.spanish)) {
      add({ key: `${n.id}:n`, noteId: n.id, text: n.spanish.trim(), zh: n.meaning.trim() || null, audio: n.audio, studied: n.studied });
    }
  }
  return out;
}

/**
 * The sentences of one sitting: 还要练 first (longest ago first), then studied and never shadowed, then shadowed
 * before today (longest ago first), then not studied yet, then already shadowed today. At most [limit].
 */
export function esShadowOrder(
  items: readonly EsShadowItem[],
  records: Readonly<Record<string, EsShadowRecord>>,
  todayStartMs: number,
  limit: number = ES_SHADOW_SET_SIZE,
): EsShadowItem[] {
  const group = (it: EsShadowItem): number => {
    const r = records[it.key];
    if (!r) return it.studied ? 1 : 3;
    if (r.again) return 0;
    return r.at < todayStartMs ? 2 : 4;
  };
  return items
    .map((it, i) => ({ it, i, g: group(it), at: records[it.key]?.at ?? 0 }))
    .sort((a, b) => a.g - b.g || a.at - b.at || a.i - b.i)
    .slice(0, Math.max(0, limit))
    .map((x) => x.it);
}

/** Her rating saved: 跟上了 (again = false) / 还要练 (again = true). */
export function esShadowRate(prev: EsShadowRecord | undefined, again: boolean, nowMs: number): EsShadowRecord {
  return { at: nowMs, again, times: (prev?.times ?? 0) + 1 };
}
