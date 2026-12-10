/**
 * The tone-confusion matrix (docs/TONES.md "What he gets wrong"): which tone he heard against which it was, counted
 * per syllable from his answers, and the summary in plain words. Lab: core/…/tones/ToneEar.kt (parity-tested).
 */
import { toneWord } from './mates';

/** `matrix[actual - 1][heard - 1]` = syllables of tone `actual` he answered as `heard` (5 = neutral). */
export type ToneMatrix = number[][];

export interface ToneConfusionLine {
  actual: number;
  heard: number;
  /** Syllables of `actual` heard as `heard`, of all `total` syllables of `actual`. */
  count: number;
  total: number;
  /** Whole percent. */
  percent: number;
  text: string;
}

/** A summary line needs this many syllables of the tone… */
export const TONE_CONFUSION_MIN_SYLLABLES = 5;
/** …and this share heard as the other tone (percent). */
export const TONE_CONFUSION_MIN_PERCENT = 15;

export function emptyToneMatrix(): ToneMatrix {
  return [0, 1, 2, 3, 4].map(() => [0, 0, 0, 0, 0]);
}

/**
 * Per syllable of each answer: the right pinyin's tone against the picked pinyin's, where the two have the same
 * number of syllables and that syllable is the same without its tone (a near pair's different syllable doesn't
 * count). A right answer counts on the diagonal.
 */
export function toneConfusion(results: ReadonlyArray<{ answer: string; picked: string }>): ToneMatrix {
  const m = emptyToneMatrix();
  for (const r of results) {
    const a = toneWord(r.answer);
    const p = toneWord(r.picked);
    if (!a || !p || a.syllables.length !== p.syllables.length) continue;
    for (let i = 0; i < a.tones.length; i++) {
      if (a.syllables[i] !== p.syllables[i]) continue;
      m[a.tones[i] - 1][p.tones[i] - 1] += 1;
    }
  }
  return m;
}

/** "1st" … "4th", "neutral". */
export function toneName(tone: number): string {
  return tone === 1 ? '1st' : tone === 2 ? '2nd' : tone === 3 ? '3rd' : tone === 4 ? '4th' : 'neutral';
}

/**
 * The confusions worth telling him, worst first (at most `max`): "You hear 2nd tones as 3rd 40% of the time".
 * A tone needs TONE_CONFUSION_MIN_SYLLABLES syllables and the confusion TONE_CONFUSION_MIN_PERCENT.
 */
export function toneConfusionLines(m: ToneMatrix, max = 3): ToneConfusionLine[] {
  const lines: ToneConfusionLine[] = [];
  for (let a = 1; a <= 5; a++) {
    const row = m[a - 1];
    const total = row.reduce((x, y) => x + y, 0);
    if (total < TONE_CONFUSION_MIN_SYLLABLES) continue;
    for (let h = 1; h <= 5; h++) {
      if (h === a || row[h - 1] === 0) continue;
      const count = row[h - 1];
      const percent = Math.round((count * 100) / total);
      if (percent < TONE_CONFUSION_MIN_PERCENT) continue;
      const tones = a === 5 ? 'neutral tones' : `${toneName(a)} tones`;
      lines.push({ actual: a, heard: h, count, total, percent, text: `You hear ${tones} as ${toneName(h)} ${percent}% of the time` });
    }
  }
  lines.sort((x, y) => y.percent - x.percent || y.count - x.count || x.actual - y.actual || x.heard - y.heard);
  return lines.slice(0, max);
}

/** Per tone (1–5): how many syllables of it he heard right, of how many — null where there were none. */
export function toneAccuracy(m: ToneMatrix): Array<{ tone: number; right: number; total: number; percent: number } | null> {
  return m.map((row, i) => {
    const total = row.reduce((x, y) => x + y, 0);
    if (total === 0) return null;
    const right = row[i];
    return { tone: i + 1, right, total, percent: Math.round((right * 100) / total) };
  });
}

/** The tones he mishears (the actual tone of each summary line) — Which tones? asks words with them more. */
export function weakTones(m: ToneMatrix): number[] {
  const out: number[] = [];
  for (const l of toneConfusionLines(m, 5)) if (!out.includes(l.actual)) out.push(l.actual);
  return out;
}
