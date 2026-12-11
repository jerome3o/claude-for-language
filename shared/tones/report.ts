/**
 * 🎧 Tone ear — what the synced answers say (docs/TONES.md "Answers on the server"; the MCP tool
 * `get_my_tone_ear_results`): totals by mode / kind / day, the per-syllable confusion matrix and its plain-English lines
 * (`toneConfusion` / `toneConfusionLines` / `toneAccuracy` — the same rules the device's end screen uses), the same
 * matrix split by the syllable's position in the word and by its neighbouring tone, the words and pairs he misses most,
 * and what the cheap signals (replays, 🐢, time to answer) show. Pure; server / MCP only (no Lab port needed).
 */
import { toneWord } from './mates';
import { emptyToneMatrix, toneAccuracy, toneConfusion, toneConfusionLines, toneName, type ToneConfusionLine, type ToneMatrix } from './confusion';
import type { ToneEarAnswer } from './answers';

export interface ToneTally {
  answers: number;
  right: number;
  percent: number;
}

export type ToneSyllablePosition = 'single' | 'first' | 'middle' | 'last';

/** One syllable counted in the matrix: where it sits in the word and the tones around it. */
export interface ToneSyllableContext {
  actual: number;
  heard: number;
  position: ToneSyllablePosition;
  /** The right word's tone before / after this syllable (null at the edge). */
  before: number | null;
  after: number | null;
}

/**
 * The syllables `toneConfusion` counts (the same rule: the right and the picked pinyin have the same number of
 * syllables, and this syllable is the same without its tone), each with its position and neighbouring tones.
 */
export function toneSyllableContexts(results: ReadonlyArray<{ answer: string; picked: string }>): ToneSyllableContext[] {
  const out: ToneSyllableContext[] = [];
  for (const r of results) {
    const a = toneWord(r.answer);
    const p = toneWord(r.picked);
    if (!a || !p || a.syllables.length !== p.syllables.length) continue;
    const n = a.tones.length;
    for (let i = 0; i < n; i++) {
      if (a.syllables[i] !== p.syllables[i]) continue;
      out.push({
        actual: a.tones[i],
        heard: p.tones[i],
        position: n === 1 ? 'single' : i === 0 ? 'first' : i === n - 1 ? 'last' : 'middle',
        before: i > 0 ? a.tones[i - 1] : null,
        after: i < n - 1 ? a.tones[i + 1] : null,
      });
    }
  }
  return out;
}

function matrixOf(xs: readonly ToneSyllableContext[]): ToneMatrix {
  const m = emptyToneMatrix();
  for (const x of xs) m[x.actual - 1][x.heard - 1] += 1;
  return m;
}

/** A matrix split by a key of each syllable (null = left out). Keys in first-seen order. */
export function toneConfusionBy(contexts: readonly ToneSyllableContext[], keyOf: (c: ToneSyllableContext) => string | null): Map<string, ToneMatrix> {
  const groups = new Map<string, ToneSyllableContext[]>();
  for (const c of contexts) {
    const k = keyOf(c);
    if (k === null) continue;
    const list = groups.get(k);
    if (list) list.push(c);
    else groups.set(k, [c]);
  }
  const out = new Map<string, ToneMatrix>();
  for (const [k, xs] of groups) out.set(k, matrixOf(xs));
  return out;
}

/** A neighbour cell needs this many syllables to be listed. */
export const TONE_NEIGHBOUR_MIN = 3;

export interface ToneNeighbourRow {
  /** The tone of the syllable he heard. */
  tone: number;
  /** before = the syllable comes after a syllable of `neighbour`; after = it comes before one. */
  side: 'before' | 'after';
  neighbour: number;
  right: number;
  total: number;
  percent: number;
  /** The tone he most often heard instead (null when he never missed it). */
  heard_instead: number | null;
  text: string;
}

/**
 * Each tone's accuracy next to each neighbouring tone (2+ syllable words only), cells with at least `min` syllables,
 * worst first: "2nd tone after a 3rd: 4 of 9 right (44%), heard as 3rd".
 */
export function toneNeighbourRows(contexts: readonly ToneSyllableContext[], min = TONE_NEIGHBOUR_MIN): ToneNeighbourRow[] {
  const rows: ToneNeighbourRow[] = [];
  for (const side of ['before', 'after'] as const) {
    const cells = new Map<string, ToneSyllableContext[]>();
    for (const c of contexts) {
      const nb = side === 'before' ? c.before : c.after;
      if (nb === null) continue;
      const k = `${c.actual}:${nb}`;
      const list = cells.get(k);
      if (list) list.push(c);
      else cells.set(k, [c]);
    }
    for (const [k, xs] of cells) {
      if (xs.length < min) continue;
      const [tone, neighbour] = k.split(':').map(Number);
      const right = xs.filter((x) => x.heard === x.actual).length;
      const wrong = new Map<number, number>();
      for (const x of xs) if (x.heard !== x.actual) wrong.set(x.heard, (wrong.get(x.heard) ?? 0) + 1);
      let instead: number | null = null;
      for (const [h, n] of [...wrong].sort((a, b) => a[0] - b[0])) if (instead === null || n > wrong.get(instead)!) instead = h;
      const percent = Math.round((right * 100) / xs.length);
      const where = side === 'before' ? `after a ${toneName(neighbour)}` : `before a ${toneName(neighbour)}`;
      rows.push({
        tone, side, neighbour, right, total: xs.length, percent, heard_instead: instead,
        text: `${toneName(tone)} tone ${where}: ${right} of ${xs.length} right (${percent}%)${instead !== null ? `, most often heard as ${toneName(instead)}` : ''}`,
      });
    }
  }
  rows.sort((a, b) => a.percent - b.percent || b.total - a.total || a.tone - b.tone || a.neighbour - b.neighbour || (a.side < b.side ? -1 : a.side > b.side ? 1 : 0));
  return rows;
}

/** The matrix as labelled rows: { "2nd": { "1st": 0, "2nd": 7, "3rd": 3, … } } (actual → heard), empty tones left out. */
export function toneMatrixLabelled(m: ToneMatrix): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  m.forEach((row, a) => {
    if (row.every((x) => x === 0)) return;
    const r: Record<string, number> = {};
    row.forEach((x, h) => (r[toneName(h + 1)] = x));
    out[toneName(a + 1)] = r;
  });
  return out;
}

export interface ToneMatrixSummary {
  /** actual tone → heard tone → syllables. */
  matrix: Record<string, Record<string, number>>;
  /** Per tone: right / total / percent. */
  accuracy: Array<{ tone: string; right: number; total: number; percent: number }>;
  lines: string[];
  syllables: number;
}

export function toneMatrixSummary(m: ToneMatrix, maxLines = 5): ToneMatrixSummary {
  const accuracy = toneAccuracy(m)
    .filter((a): a is NonNullable<typeof a> => !!a)
    .map((a) => ({ tone: toneName(a.tone), right: a.right, total: a.total, percent: a.percent }));
  const lines: ToneConfusionLine[] = toneConfusionLines(m, maxLines);
  return { matrix: toneMatrixLabelled(m), accuracy, lines: lines.map((l) => l.text), syllables: m.reduce((s, row) => s + row.reduce((x, y) => x + y, 0), 0) };
}

function tally(answers: readonly ToneEarAnswer[]): ToneTally {
  const right = answers.filter((a) => a.right).length;
  return { answers: answers.length, right, percent: answers.length ? Math.round((right * 100) / answers.length) : 0 };
}

function tallyBy(answers: readonly ToneEarAnswer[], keyOf: (a: ToneEarAnswer) => string): Record<string, ToneTally> {
  const groups = new Map<string, ToneEarAnswer[]>();
  for (const a of answers) {
    const k = keyOf(a);
    const list = groups.get(k);
    if (list) list.push(a);
    else groups.set(k, [a]);
  }
  const out: Record<string, ToneTally> = {};
  for (const k of [...groups.keys()].sort()) out[k] = tally(groups.get(k)!);
  return out;
}

const HOUR_MS = 3_600_000;

/**
 * The study day (YYYY-MM-DD) of an answer: its local time (the device's UTC offset, else `fallbackOffsetMin`) minus
 * the rollover hour (shared/study/studyDay.ts's rule: 01:30 with a 4 am rollover is still the day before).
 */
export function toneAnswerDay(a: Pick<ToneEarAnswer, 'answered_at' | 'tz_offset_min'>, rolloverHour: number, fallbackOffsetMin = 0): string {
  const offset = a.tz_offset_min ?? fallbackOffsetMin;
  return new Date(a.answered_at + offset * 60_000 - rolloverHour * HOUR_MS).toISOString().slice(0, 10);
}

export interface ToneWordMiss {
  hanzi: string | null;
  pinyin: string;
  answers: number;
  misses: number;
  percent_missed: number;
  picked_instead: Array<{ hanzi: string | null; pinyin: string; times: number }>;
}

export interface TonePairMiss {
  heard: { hanzi: string | null; pinyin: string };
  picked: { hanzi: string | null; pinyin: string };
  times: number;
  kinds: string[];
}

export interface ToneEarReport {
  totals: ToneTally & { first_at: string | null; last_at: string | null; before_sync: number };
  by_mode: Record<string, ToneTally>;
  by_kind: Record<string, ToneTally>;
  /** Newest first. */
  by_day: Array<{ day: string } & ToneTally>;
  confusion: ToneMatrixSummary;
  by_position: Record<string, ToneMatrixSummary>;
  by_neighbour: ToneNeighbourRow[];
  /** Whole-word tone patterns ("2-4"), worst first (at least 3 answers). */
  by_pattern: Array<{ pattern: string } & ToneTally>;
  missed_words: ToneWordMiss[];
  missed_pairs: TonePairMiss[];
  signals: {
    with_replays: ToneTally | null;
    without_replays: ToneTally | null;
    slow_used: ToneTally | null;
    retry_questions: ToneTally | null;
    median_ms_right: number | null;
    median_ms_wrong: number | null;
  };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** The word's key for counting: its hanzi + its syllables and tones (so 买 mǎi and 买 mai count apart only if tones differ). */
function wordKey(hanzi: string | null, pinyin: string): string {
  const w = toneWord(pinyin);
  return `${hanzi ?? ''}|${w ? w.syllables.map((s, i) => `${s}${w.tones[i]}`).join(' ') : pinyin}`;
}

export interface ToneEarReportOptions {
  /** users.day_rollover_hour in effect (default 4). */
  rolloverHour?: number;
  /** How many missed words / pairs to list. */
  top?: number;
}

/** Everything the MCP tool says about a set of answers (any order). */
export function toneEarReport(answers: readonly ToneEarAnswer[], opts: ToneEarReportOptions = {}): ToneEarReport {
  const rollover = opts.rolloverHour ?? 4;
  const top = opts.top ?? 15;
  const sorted = [...answers].sort((a, b) => a.answered_at - b.answered_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // An answer without an offset (kept before sync) takes the newest known one.
  let fallbackOffset = 0;
  for (const a of sorted) if (a.tz_offset_min !== null && a.tz_offset_min !== undefined) fallbackOffset = a.tz_offset_min;

  const pairs = sorted.map((a) => ({ answer: a.pinyin, picked: a.picked_pinyin }));
  const contexts = toneSyllableContexts(pairs);
  const byPosition: Record<string, ToneMatrixSummary> = {};
  for (const [k, m] of toneConfusionBy(contexts, (c) => c.position)) byPosition[k] = toneMatrixSummary(m, 3);

  const days = tallyBy(sorted, (a) => toneAnswerDay(a, rollover, fallbackOffset));
  const byDay = Object.entries(days).map(([day, t]) => ({ day, ...t })).sort((a, b) => (a.day < b.day ? 1 : -1));

  const patterns = new Map<string, ToneEarAnswer[]>();
  for (const a of sorted) {
    const w = toneWord(a.pinyin);
    if (!w) continue;
    const k = w.tones.join('-');
    const list = patterns.get(k);
    if (list) list.push(a);
    else patterns.set(k, [a]);
  }
  const byPattern = [...patterns]
    .filter(([, xs]) => xs.length >= 3)
    .map(([pattern, xs]) => ({ pattern, ...tally(xs) }))
    .sort((a, b) => a.percent - b.percent || b.answers - a.answers || (a.pattern < b.pattern ? -1 : 1));

  // The words he misses: per right word, how often asked / missed and what he picked instead.
  const words = new Map<string, { hanzi: string | null; pinyin: string; answers: number; misses: number; instead: Map<string, { hanzi: string | null; pinyin: string; times: number }> }>();
  const pairMap = new Map<string, TonePairMiss>();
  for (const a of sorted) {
    const k = wordKey(a.hanzi, a.pinyin);
    let w = words.get(k);
    if (!w) words.set(k, (w = { hanzi: a.hanzi, pinyin: a.pinyin, answers: 0, misses: 0, instead: new Map() }));
    w.answers += 1;
    if (a.right) continue;
    w.misses += 1;
    const pk = wordKey(a.picked_hanzi, a.picked_pinyin);
    const p = w.instead.get(pk);
    if (p) p.times += 1;
    else w.instead.set(pk, { hanzi: a.picked_hanzi, pinyin: a.picked_pinyin, times: 1 });
    // Per direction: the word that played → the word he picked.
    const pairKey = `${k} → ${pk}`;
    const pm = pairMap.get(pairKey);
    if (pm) {
      pm.times += 1;
      if (!pm.kinds.includes(a.kind)) pm.kinds.push(a.kind);
    } else {
      pairMap.set(pairKey, { heard: { hanzi: a.hanzi, pinyin: a.pinyin }, picked: { hanzi: a.picked_hanzi, pinyin: a.picked_pinyin }, times: 1, kinds: [a.kind] });
    }
  }
  const missedWords: ToneWordMiss[] = [...words.values()]
    .filter((w) => w.misses > 0)
    .map((w) => ({
      hanzi: w.hanzi,
      pinyin: w.pinyin,
      answers: w.answers,
      misses: w.misses,
      percent_missed: Math.round((w.misses * 100) / w.answers),
      picked_instead: [...w.instead.values()].sort((a, b) => b.times - a.times),
    }))
    .sort((a, b) => b.misses - a.misses || b.percent_missed - a.percent_missed || (a.pinyin < b.pinyin ? -1 : 1))
    .slice(0, top);
  const missedPairs = [...pairMap.values()].sort((a, b) => b.times - a.times).slice(0, top);

  const known = <T>(xs: T[]) => (xs.length ? xs : null);
  const timed = sorted.filter((a) => a.ms_to_answer !== null && a.ms_to_answer !== undefined);
  const withReplays = sorted.filter((a) => (a.replays ?? 0) > 0);
  const withoutReplays = sorted.filter((a) => a.replays === 0);
  const slow = sorted.filter((a) => a.slow === true);
  const retries = sorted.filter((a) => a.retry === true);

  return {
    totals: {
      ...tally(sorted),
      first_at: sorted.length ? new Date(sorted[0].answered_at).toISOString() : null,
      last_at: sorted.length ? new Date(sorted[sorted.length - 1].answered_at).toISOString() : null,
      before_sync: sorted.filter((a) => a.legacy).length,
    },
    by_mode: tallyBy(sorted, (a) => a.mode ?? 'unknown (before sync)'),
    by_kind: tallyBy(sorted, (a) => a.kind),
    by_day: byDay,
    confusion: toneMatrixSummary(toneConfusion(pairs)),
    by_position: byPosition,
    by_neighbour: toneNeighbourRows(contexts),
    by_pattern: byPattern,
    missed_words: missedWords,
    missed_pairs: missedPairs,
    signals: {
      with_replays: known(withReplays) && tally(withReplays),
      without_replays: known(withoutReplays) && tally(withoutReplays),
      slow_used: known(slow) && tally(slow),
      retry_questions: known(retries) && tally(retries),
      median_ms_right: median(timed.filter((a) => a.right).map((a) => a.ms_to_answer!)),
      median_ms_wrong: median(timed.filter((a) => !a.right).map((a) => a.ms_to_answer!)),
    },
  };
}
