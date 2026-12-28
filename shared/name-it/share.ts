/**
 * 🌍 Name It — the result to paste to friends:
 *
 *   🔎 Name It · 🇪🇸 Spanish
 *   🟩🟩⬜🟩🟩🟩🟩
 *   🟩⬜🟩🟩⬜⬜🟩
 *   🔥 10/14
 *   https://…/name-it/…
 *
 * The squares are the things in the picture's own order, the same for everyone — so friends can see they missed the same
 * ones — and no word is given away. Only plain emoji (no joined ones): they survive WhatsApp, iMessage and SMS.
 */
import { NAME_IT_LANGUAGES } from './languages';
import type { NameItLang } from './types';

/** Squares in even rows short enough for a phone's chat bubble. */
export function squareRows(marks: readonly boolean[], widest = 9): string[] {
  const n = marks.length;
  if (!n) return [];
  const rows = Math.ceil(n / widest);
  const out: string[] = [];
  let at = 0;
  for (let r = 0; r < rows; r++) {
    const size = Math.ceil((n - at) / (rows - r));
    out.push(marks.slice(at, at + size).map((m) => (m ? '🟩' : '⬜')).join(''));
    at += size;
  }
  return out;
}

/** One little emoji for how it went. */
export function rankEmoji(found: number, total: number): string {
  if (total > 0 && found >= total) return '👑';
  const p = total > 0 ? found / total : 0;
  if (p >= 0.8) return '🏆';
  if (p >= 0.6) return '🔥';
  if (p >= 0.4) return '💪';
  if (p >= 0.2) return '🌿';
  return '🌱';
}

export function nameItShareText(p: { lang: NameItLang; objectIds: readonly string[]; found: Iterable<string>; url: string }): string {
  const found = new Set(p.found);
  const marks = p.objectIds.map((id) => found.has(id));
  const n = marks.filter(Boolean).length;
  const l = NAME_IT_LANGUAGES[p.lang];
  return [`🔎 Name It · ${l.flag} ${l.en}`, ...squareRows(marks), `${rankEmoji(n, marks.length)} ${n}/${marks.length}`, p.url].join('\n');
}
