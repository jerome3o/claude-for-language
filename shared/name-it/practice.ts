/**
 * 🌍 Name It — the practice run: no clock, any thing in any order, and hints on the one at the front of the queue, a
 * stronger one each time. A word that had to be shown is typed once and comes round again (behind the others, from no
 * hint), until it is known. Pure state; the page draws it.
 */
import { withArticle } from './languages';
import type { NameItMatch } from './match';
import type { NameItLang, NameItObject } from './types';

export const HINT_NONE = 0;
export const HINT_WHERE = 1;
export const HINT_ENGLISH = 2;
export const HINT_START = 3;
export const HINT_WORD = 4;

export interface PracticeState {
  /** Things still to name; the first is what 💡 is about. */
  queue: string[];
  /** The hint level reached on each thing this time round. */
  hints: Record<string, number>;
  /** Named without being shown the word, with the strongest hint it ever needed (4 = the word was shown before). */
  learned: Array<{ id: string; help: number }>;
  /** Shown at least once, so they came (or will come) round again. */
  shown: string[];
}

export function startPractice(ids: readonly string[]): PracticeState {
  return { queue: [...ids], hints: {}, learned: [], shown: [] };
}

export function practiceTarget(s: PracticeState): string | null {
  return s.queue[0] ?? null;
}

export function giveHint(s: PracticeState): PracticeState {
  const id = practiceTarget(s);
  if (!id) return s;
  const level = Math.min(HINT_WORD, (s.hints[id] ?? HINT_NONE) + 1);
  return { ...s, hints: { ...s.hints, [id]: level }, shown: level === HINT_WORD && !s.shown.includes(id) ? [...s.shown, id] : s.shown };
}

/** Another one first: the front thing goes to the back, its hints kept. */
export function skipTarget(s: PracticeState): PracticeState {
  return s.queue.length < 2 ? s : { ...s, queue: [...s.queue.slice(1), s.queue[0]] };
}

/** Point the hints at this thing (a tap on it). */
export function aimAt(s: PracticeState, id: string): PracticeState {
  return s.queue.includes(id) && s.queue[0] !== id ? { ...s, queue: [id, ...s.queue.filter((q) => q !== id)] } : s;
}

/** A checked answer. `again` = the ones that will come round once more (their word had been shown). */
export function answerPractice(s: PracticeState, match: NameItMatch): { state: PracticeState; again: string[] } {
  if (match.kind !== 'found') return { state: s, again: [] };
  const named = match.ids.filter((id) => s.queue.includes(id));
  if (!named.length) return { state: s, again: [] };
  const again = named.filter((id) => (s.hints[id] ?? 0) >= HINT_WORD);
  const known = named.filter((id) => !again.includes(id));
  const hints = { ...s.hints };
  for (const id of named) delete hints[id];
  return {
    state: {
      queue: [...s.queue.filter((id) => !named.includes(id)), ...again],
      hints,
      learned: [...s.learned, ...known.map((id) => ({ id, help: s.shown.includes(id) ? HINT_WORD : s.hints[id] ?? HINT_NONE }))],
      shown: s.shown,
    },
    again,
  };
}

const blanks = (word: string) => {
  const chars = Array.from(word);
  return chars.map((c, i) => (i === 0 || /[\s'-]/.test(c) ? c : '·')).join(chars.length > 1 ? '\u200a' : '');
};

/** How the word starts: "die T····", "い··", "의·"; for Chinese, its pinyin (that is how it is typed). */
export function startHint(lang: NameItLang, o: NameItObject): string {
  const n = o.names[lang];
  if (lang === 'zh') return n.reading ?? blanks(n.word);
  if (lang === 'ja') return blanks(n.reading ?? n.word);
  return withArticle({ word: blanks(n.word), article: n.article });
}
