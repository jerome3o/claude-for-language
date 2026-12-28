/**
 * 🌍 Name It — what this browser remembers, and nobody else: the language played last, the best score per game and
 * language, sound on or off. Every access is wrapped: private mode just means nothing is remembered.
 */
import { isNameItLang, type NameItLang } from '@shared/name-it';

const PREFIX = 'nameit:v1:';

function read(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    // private mode / full: not remembered
  }
}

export function lastLang(): NameItLang | null {
  const v = read('lang');
  return isNameItLang(v) ? v : null;
}
export const saveLang = (lang: NameItLang) => write('lang', lang);

export function bestScore(gameId: string, lang: NameItLang): number | null {
  const n = Number(read(`best:${gameId}:${lang}`) ?? NaN);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Keeps the better one; true = this is a new best (and there was one to beat). */
export function saveScore(gameId: string, lang: NameItLang, found: number): boolean {
  const before = bestScore(gameId, lang);
  if (found > (before ?? 0)) write(`best:${gameId}:${lang}`, String(found));
  return before !== null && found > before;
}

export const soundOn = () => read('sound') !== 'off';
export const saveSound = (on: boolean) => write('sound', on ? 'on' : 'off');
