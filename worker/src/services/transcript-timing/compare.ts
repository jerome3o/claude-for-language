/**
 * Checking a transcript's timing (docs/PODCASTS.md / docs/WATCH.md "Checking the timing") — the
 * pure part: which segments to sample, how alike a stored line and a re-transcription are, where
 * the stored words are actually heard (the offset), and the straight line through the offsets
 * over the episode (drift). Unit-tested in __tests__/transcript-timing.test.ts.
 *
 * Sign: `offset_ms` = when the words are actually heard − when the transcript says they are.
 * NEGATIVE = the speech comes EARLIER than its text, i.e. in the player the spoken words get ahead
 * of the highlighted text (Jerome's report, Dec 2026). Positive = the text runs ahead of the speech.
 */
import { toSimplified } from '@shared/picture-hunt/match';
import { normalizeNumbersToHanzi } from '@shared/text/numberHanzi';

const HAN = /[㐀-鿿豈-﫿]/;

/** The comparable form of a line: Han characters only, simplified, numbers as hanzi. */
export function hanOnly(text: string): string {
  let out = '';
  for (const ch of toSimplified(normalizeNumbersToHanzi(text.normalize('NFKC')))) if (HAN.test(ch)) out += ch;
  return out;
}

/** One timed piece of a re-transcription (absolute ms in the episode / video). */
export interface HeardToken {
  text: string;
  start_ms: number;
  end_ms: number;
}

/** A heard Han character with the moment it is heard (the middle of its share of its token). */
export interface HeardChar {
  ch: string;
  ms: number;
}

/** Tokens → characters, each token's time shared out evenly over its Han characters. */
export function heardChars(tokens: readonly HeardToken[]): HeardChar[] {
  const out: HeardChar[] = [];
  for (const t of tokens) {
    if (!t || typeof t.text !== 'string' || !Number.isFinite(t.start_ms)) continue;
    const chars = [...hanOnly(t.text)];
    if (!chars.length) continue;
    const end = Number.isFinite(t.end_ms) && t.end_ms > t.start_ms ? t.end_ms : t.start_ms;
    const step = (end - t.start_ms) / chars.length;
    chars.forEach((ch, k) => out.push({ ch, ms: t.start_ms + step * (k + 0.5) }));
  }
  return out;
}

/** Longest common subsequence of two strings (as code points): the matched index pairs, in order. */
export function lcsPairs(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return [];
  const dp = new Uint16Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
    else j++;
  }
  return pairs;
}

/**
 * How alike a stored line and what was heard are, 0..1: 2 × LCS / (|stored| + |heard|) over the
 * Han characters (simplified, numbers as hanzi). Both empty = 1; one empty = 0.
 */
export function textSimilarity(stored: string, heard: string): number {
  const a = [...hanOnly(stored)];
  const b = [...hanOnly(heard)];
  if (!a.length && !b.length) return 1;
  if (!a.length || !b.length) return 0;
  return (2 * lcsPairs(a, b).length) / (a.length + b.length);
}

export interface OffsetEstimate {
  /** Median of (heard − expected) over the matched characters; null when too little matched. */
  offset_ms: number | null;
  /** Stored characters found in what was heard. */
  matched: number;
  /** matched / stored characters. */
  coverage: number;
}

/** At least this share of the stored characters must be found for an offset to count. */
export const MIN_OFFSET_COVERAGE = 0.4;

/**
 * Where a stored line is actually heard: align its characters with the heard characters of a
 * window around it (LCS) and take the median of (heard time − expected time), the expected time
 * of a stored character being its share of the line's [start, end] (characters spread evenly).
 */
export function estimateOffset(stored: { start_ms: number; end_ms: number; text: string }, heard: readonly HeardChar[]): OffsetEstimate {
  const a = [...hanOnly(stored.text)];
  if (!a.length || !heard.length) return { offset_ms: null, matched: 0, coverage: 0 };
  const pairs = lcsPairs(
    a,
    heard.map((h) => h.ch),
  );
  const coverage = pairs.length / a.length;
  if (pairs.length < Math.min(2, a.length) || coverage < MIN_OFFSET_COVERAGE) return { offset_ms: null, matched: pairs.length, coverage };
  const span = Math.max(0, stored.end_ms - stored.start_ms);
  const diffs = pairs.map(([i, j]) => heard[j].ms - (stored.start_ms + (span * (i + 0.5)) / a.length)).sort((x, y) => x - y);
  return { offset_ms: Math.round(median(diffs)), matched: pairs.length, coverage };
}

export function median(xs: readonly number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * `n` segment indices spread evenly over the episode by TIME (the first, the last and evenly in
 * between), skipping lines with fewer than `minChars` Han characters — so drift over time shows.
 */
export function pickSamples(segments: ReadonlyArray<{ start_ms: number; text: string }>, n: number, minChars = 4): number[] {
  const usable = segments.map((s, i) => ({ i, t: s.start_ms, ok: [...hanOnly(s.text)].length >= minChars })).filter((x) => x.ok);
  if (!usable.length || n <= 0) return [];
  if (usable.length <= n) return usable.map((x) => x.i);
  const first = usable[0].t;
  const last = usable[usable.length - 1].t;
  const picked: number[] = [];
  for (let k = 0; k < n; k++) {
    const target = n === 1 ? first : first + ((last - first) * k) / (n - 1);
    let best = -1;
    let bestD = Infinity;
    for (const x of usable) {
      if (picked.includes(x.i)) continue;
      const d = Math.abs(x.t - target);
      if (d < bestD) {
        bestD = d;
        best = x.i;
      }
    }
    if (best >= 0) picked.push(best);
  }
  return picked.sort((a, b) => a - b);
}

export interface DriftFit {
  /** ms of offset gained per minute of episode (negative = the speech gets further ahead). */
  drift_ms_per_min: number;
  /** The fitted offset at time 0. */
  intercept_ms: number;
  /** The fitted offset at the first / last sample. */
  offset_start_ms: number;
  offset_end_ms: number;
  points: number;
  /** Root-mean-square of the residuals. */
  rms_ms: number;
}

/** Least-squares line through (time, offset). Null with fewer than 2 points or one time only. */
export function fitDrift(points: ReadonlyArray<{ at_ms: number; offset_ms: number }>): DriftFit | null {
  const p = points.filter((x) => Number.isFinite(x.at_ms) && Number.isFinite(x.offset_ms));
  if (p.length < 2) return null;
  const xs = p.map((x) => x.at_ms / 60_000);
  const ys = p.map((x) => x.offset_ms);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxx = 0;
  let sxy = 0;
  for (let k = 0; k < xs.length; k++) {
    sxx += (xs[k] - mx) ** 2;
    sxy += (xs[k] - mx) * (ys[k] - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const at = (x: number) => intercept + slope * x;
  const rms = Math.sqrt(xs.reduce((acc, x, k) => acc + (ys[k] - at(x)) ** 2, 0) / xs.length);
  return {
    drift_ms_per_min: Math.round(slope),
    intercept_ms: Math.round(intercept),
    offset_start_ms: Math.round(at(Math.min(...xs))),
    offset_end_ms: Math.round(at(Math.max(...xs))),
    points: p.length,
    rms_ms: Math.round(rms),
  };
}

export type TimingVerdict = 'aligned' | 'constant_offset' | 'drifting' | 'unreliable';

/** The thresholds the verdict uses (ms). */
export const VERDICT = {
  /** Fewer usable offsets than this (and than half the samples) → unreliable. */
  minPoints: 3,
  /** The fitted offset changing by this much over the episode = drifting… */
  driftTotalMs: 1000,
  /** …at this rate at least. */
  driftPerMinMs: 100,
  /** |median offset| at least this = a constant offset. */
  constantMs: 400,
};

export interface TimingSample {
  index: number;
  start_ms: number;
  end_ms: number;
  stored: string;
  /** What the re-transcription of exactly [start_ms, end_ms] heard. */
  heard: string | null;
  similarity: number | null;
  offset_ms: number | null;
  /** Stored characters found in the wider window, and the window used. */
  offset_coverage?: number | null;
  window?: [number, number] | null;
  error?: string | null;
}

export interface TimingSummary {
  samples: number;
  usable_offsets: number;
  median_similarity: number | null;
  median_offset_ms: number | null;
  offset_start_ms: number | null;
  offset_end_ms: number | null;
  drift_ms_per_min: number | null;
  rms_ms: number | null;
  verdict: TimingVerdict;
  /** One plain sentence. */
  explanation: string;
}

/** Summary + verdict over the checked samples. */
export function summarizeTiming(samples: readonly TimingSample[]): TimingSummary {
  const sims = samples.map((s) => s.similarity).filter((x): x is number => typeof x === 'number');
  const pts = samples.filter((s) => typeof s.offset_ms === 'number').map((s) => ({ at_ms: s.start_ms, offset_ms: s.offset_ms as number }));
  const medSim = sims.length ? Math.round(median(sims) * 100) / 100 : null;
  const medOff = pts.length ? Math.round(median(pts.map((p) => p.offset_ms))) : null;
  const fit = fitDrift(pts);
  const base = {
    samples: samples.length,
    usable_offsets: pts.length,
    median_similarity: medSim,
    median_offset_ms: medOff,
    offset_start_ms: fit?.offset_start_ms ?? null,
    offset_end_ms: fit?.offset_end_ms ?? null,
    drift_ms_per_min: fit?.drift_ms_per_min ?? null,
    rms_ms: fit?.rms_ms ?? null,
  };
  // The exact cuts' similarity is a SYMPTOM (a cut at the wrong time hears another line), not a reason
  // to distrust the check; what matters is whether the stored lines were found in the wider windows.
  if (pts.length < Math.max(VERDICT.minPoints, Math.ceil(samples.length / 2))) {
    return { ...base, verdict: 'unreliable', explanation: `Too little could be checked: the stored text was found in the audio for only ${pts.length} of ${samples.length} samples (median similarity of the exact cuts ${medSim ?? '—'}). The re-transcription may be failing, or the text may not be what is said.` };
  }
  const change = fit ? fit.offset_end_ms - fit.offset_start_ms : 0;
  if (fit && Math.abs(change) >= VERDICT.driftTotalMs && Math.abs(fit.drift_ms_per_min) >= VERDICT.driftPerMinMs) {
    const dir = fit.drift_ms_per_min < 0 ? 'the speech gets further AHEAD of the text' : 'the text gets further ahead of the speech';
    return { ...base, verdict: 'drifting', explanation: `The offset goes from ${fit.offset_start_ms} ms to ${fit.offset_end_ms} ms (${fit.drift_ms_per_min} ms per minute): ${dir} as the episode goes on.` };
  }
  if (medOff !== null && Math.abs(medOff) >= VERDICT.constantMs) {
    const dir = medOff < 0 ? 'the speech comes before its text' : 'the text comes before its speech';
    return { ...base, verdict: 'constant_offset', explanation: `Every line is about ${Math.abs(medOff)} ms off (${dir}), the same all the way through.` };
  }
  return { ...base, verdict: 'aligned', explanation: `The stored times match where the words are heard (median offset ${medOff ?? 0} ms, ${fit?.drift_ms_per_min ?? 0} ms per minute).` };
}
