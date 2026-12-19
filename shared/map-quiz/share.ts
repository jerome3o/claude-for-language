/**
 * 🌍 Map quiz — the Wordle-style score to paste to friends (docs/MAP_QUIZ.md "Share"):
 *
 *   🗺️ Map Quiz · China · Daily 2026-12-19
 *   🟩🟩🟨🟩🟥🟩🟩🟩🟨🟩 9/10 · 1:42
 *   https://zh.jeromelanguage.com/maps/china
 *
 *   🗺️ Map Quiz · China · Name them all
 *   🟩🟩🟩🟩🟩🟩🟩🟩🟨🟥 31/34 · 3 hints · 6:05
 *   https://zh.jeromelanguage.com/maps/china
 *
 * Nothing personal in it: the country, the date, the marks, the counts and the time.
 */
import type { DailyMark } from './daily';

export const SQUARE: Record<DailyMark, string> = { green: '🟩', yellow: '🟨', red: '🟥' };

/** "1:42", "12:05", "1:02:09". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * A row of `slots` squares for a whole-map round: green for named unaided, yellow with a hint, red missed —
 * in proportion (largest remainder), but never all green unless every one was named unaided, and at least one red
 * square whenever anything was missed.
 */
export function scaledSquares(unaided: number, hinted: number, missed: number, slots = 10): DailyMark[] {
  const total = unaided + hinted + missed;
  if (total <= 0) return [];
  const raw = [unaided, hinted, missed].map((n) => (n / total) * slots);
  const counts = raw.map(Math.floor);
  let left = slots - counts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    counts[i]++;
    left--;
  }
  // Something missed / hinted always shows; a perfect round is the only all-green row.
  const ensure = (i: number) => {
    if (counts[i] > 0) return;
    const from = counts[0] > 1 ? 0 : counts[1] > 1 ? 1 : 2;
    if (counts[from] > 0 && from !== i) {
      counts[from]--;
      counts[i]++;
    }
  };
  if (missed > 0) ensure(2);
  if (hinted > 0) ensure(1);
  return [...Array(counts[0]).fill('green'), ...Array(counts[1]).fill('yellow'), ...Array(counts[2]).fill('red')] as DailyMark[];
}

export interface DailyShare {
  countryName: string;
  date: string;
  marks: DailyMark[];
  ms: number;
  url: string;
}

export function dailyShareText(s: DailyShare): string {
  const named = s.marks.filter((m) => m !== 'red').length;
  return [
    `🗺️ Map Quiz · ${s.countryName} · Daily ${s.date}`,
    `${s.marks.map((m) => SQUARE[m]).join('')} ${named}/${s.marks.length} · ${formatDuration(s.ms)}`,
    s.url,
  ].join('\n');
}

export interface AllShare {
  countryName: string;
  /** Counted regions named (an optional extra never counts). */
  named: number;
  total: number;
  /** Of `named`, how many came after a hint on them. */
  hinted: number;
  hints: number;
  ms: number;
  url: string;
}

export function allShareText(s: AllShare): string {
  const unaided = Math.max(0, s.named - s.hinted);
  const squares = scaledSquares(unaided, s.hinted, Math.max(0, s.total - s.named)).map((m) => SQUARE[m]).join('');
  const hints = s.hints === 0 ? 'no hints' : s.hints === 1 ? '1 hint' : `${s.hints} hints`;
  return [
    `🗺️ Map Quiz · ${s.countryName} · Name them all`,
    `${squares} ${s.named}/${s.total} · ${hints} · ${formatDuration(s.ms)}`,
    s.url,
  ].join('\n');
}

export interface AllBest {
  named: number;
  hints: number;
  ms: number;
}

/** Is `a` a better whole-map round than `b`? More named, then fewer hints, then faster. */
export function isBetterAll(a: AllBest, b: AllBest | null | undefined): boolean {
  if (!b) return true;
  if (a.named !== b.named) return a.named > b.named;
  if (a.hints !== b.hints) return a.hints < b.hints;
  return a.ms < b.ms;
}
