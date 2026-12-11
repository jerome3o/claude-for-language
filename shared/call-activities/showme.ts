/**
 * 👉 Show me (指一指) — the rules (docs/VIDEO_CALLS.md "In-call activities → Show me").
 *
 * Jerome: "one player has a card of things to find / do read in Chinese; the other has to do it in the real room
 * (in person) or show it on camera (call) … the doer sees NOTHING but a big Listen screen (forces listening)."
 *
 * A round is a LEVEL (colours & shapes → positions & directions → relative clauses). It starts `ready`; the CALLER
 * (b) — or the host — starts the clock (`showme_go`); the caller reads the prompt on screen aloud and marks it
 * ✓ / ✗ (`showme_mark`), which moves on to the next one; when every prompt is marked, or either player stops the
 * level (`showme_end` — the clock ran out, or they're done), the round is revealed: prompts right / prompts in the
 * level (a prompt not reached counts as missed), the generic stars.
 *
 * Pure and parity-tested: the Lab app's `ShowMe.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import type { ActivityAction, ActivityRoundResult, ActivitySession, ActivitySummary, ShowMeLevel, ShowMeSpec } from './types';
import { wordProblems } from './packWords';

/** A mark this long after the clock ran out is still taken (a ✓ tapped on 0:00 as the clock flips). */
export const SHOWME_GRACE_MS = 1500;
/** The level clock's range (seconds). */
export const SHOWME_MIN_SECONDS = 30;
export const SHOWME_MAX_SECONDS = 600;
/** How many prompts a level may have. */
export const SHOWME_MIN_PROMPTS = 4;
export const SHOWME_MAX_PROMPTS = 10;

export const showMeLevel = (spec: Pick<ShowMeSpec, 'levels'>, round: number): ShowMeLevel | null => spec.levels[round] ?? null;

/** Seconds left on the level's clock at room time `now` (0 when it isn't running). */
export function showMeSecondsLeft(s: Pick<ActivitySession, 'phase' | 'data'>, now: number): number {
  if (s.phase !== 'play' || typeof s.data.ends_at !== 'number') return 0;
  return Math.max(0, Math.ceil((s.data.ends_at - now) / 1000));
}

/** The result's detail: one line per prompt — ✓ / ✗ / · (not reached) — "✓ 找一个红色的东西。 (Find something red.)". */
function showMeDetail(level: ShowMeLevel, marks: readonly boolean[]): string[] {
  return level.prompts.map((p, i) => {
    const m = marks[i];
    return `${m === true ? '✓' : m === false ? '✗' : '·'} ${p.hanzi} (${p.english})`;
  });
}

function reveal(s: ActivitySession, level: ShowMeLevel, marks: readonly boolean[]): ActivitySession {
  const right = marks.filter((m) => m === true).length;
  const total = level.prompts.length;
  const result: ActivityRoundResult = {
    round: s.round,
    correct: right === total,
    answer: `${right}/${total}`,
    detail: showMeDetail(level, marks),
    by: s.roles.a,
    items_right: right,
    items_total: total,
  };
  return { ...s, phase: 'reveal', data: { ...s.data, marks: marks.slice() }, results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round) };
}

/**
 * The showme actions (after the engine's shared controls and `mayAct`):
 * - `showme_go` — while ready: the clock starts (`ends_at` = now + the spec's seconds), the first prompt is on;
 * - `showme_mark { ok }` — while playing, until the clock has run out (+ `SHOWME_GRACE_MS`): the prompt on screen is
 *   ✓ / ✗, the next one comes up; the last one reveals the round;
 * - `showme_end` — while playing: the round is revealed with what was marked.
 */
export function stepShowMe(s: ActivitySession, spec: ShowMeSpec, action: ActivityAction, now: number): ActivitySession | null {
  const level = showMeLevel(spec, s.round);
  if (!level) return null;
  const d = s.data;
  switch (action.type) {
    case 'showme_go': {
      if (s.phase !== 'ready') return null;
      const secs = Math.min(SHOWME_MAX_SECONDS, Math.max(SHOWME_MIN_SECONDS, Math.round(spec.seconds) || SHOWME_MIN_SECONDS));
      return { ...s, phase: 'play', data: { ...d, secs, ends_at: now + secs * 1000, seq: 0, marks: [] } };
    }
    case 'showme_mark': {
      if (s.phase !== 'play' || typeof action.ok !== 'boolean') return null;
      if (typeof d.ends_at === 'number' && now > d.ends_at + SHOWME_GRACE_MS) return null;
      const marks = [...(d.marks ?? []), action.ok];
      if (marks.length >= level.prompts.length) return reveal(s, level, marks.slice(0, level.prompts.length));
      return { ...s, data: { ...d, marks, seq: marks.length } };
    }
    case 'showme_end':
      if (s.phase !== 'play') return null;
      return reveal(s, level, d.marks ?? []);
    default:
      return null;
  }
}

/** The summary's line for a round: "🎨 颜色和形状 (Colours & shapes): 5/6 done". */
export function showMeRoundLine(spec: ShowMeSpec, r: ActivityRoundResult): string {
  const level = spec.levels[r.round];
  const name = level ? `${level.title.hanzi} (${level.title.english})` : `Level ${r.round + 1}`;
  return `${name}: ${r.items_right ?? 0}/${r.items_total ?? 0} done`;
}

/** The `showme` block of the summary: levels played, prompts right / in them, the prompts missed (hanzi, each once). */
export function showMeSummary(s: Pick<ActivitySession, 'results'> & { spec: ShowMeSpec }): NonNullable<ActivitySummary['showme']> {
  let rounds = 0;
  let right = 0;
  let total = 0;
  const missed: string[] = [];
  for (const r of s.results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    rounds++;
    right += r.items_right ?? 0;
    total += r.items_total;
    const level = s.spec.levels[r.round];
    (r.detail ?? []).forEach((line, i) => {
      const zh = level?.prompts[i]?.hanzi;
      if (zh && !line.startsWith('✓') && !missed.includes(zh)) missed.push(zh);
    });
  }
  return { rounds, right, total, missed };
}

/** Prompts right / tried over a session's results (the tile's header score). */
export function showMeTally(results: readonly ActivityRoundResult[]): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (const r of results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    right += r.items_right ?? 0;
    total += r.items_total;
  }
  return { right, total };
}

/** Problems with a showme spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateShowMeSpec(spec: ShowMeSpec): string[] {
  const p: string[] = [];
  if (!spec.emoji) p.push('showme needs an emoji');
  if (!(Number.isInteger(spec.seconds) && spec.seconds >= SHOWME_MIN_SECONDS && spec.seconds <= SHOWME_MAX_SECONDS)) p.push(`seconds must be a whole number ${SHOWME_MIN_SECONDS}–${SHOWME_MAX_SECONDS}`);
  if (spec.levels.length === 0) p.push('showme needs levels');
  spec.levels.forEach((level, i) => {
    const where = `level ${i + 1}`;
    p.push(...wordProblems(level.title, `${where} title`));
    if (level.prompts.length < SHOWME_MIN_PROMPTS || level.prompts.length > SHOWME_MAX_PROMPTS) p.push(`${where}: needs ${SHOWME_MIN_PROMPTS}–${SHOWME_MAX_PROMPTS} prompts`);
    level.prompts.forEach((w, k) => p.push(...wordProblems(w, `${where} prompt ${k + 1}`)));
    if (new Set(level.prompts.map((w) => w.hanzi)).size !== level.prompts.length) p.push(`${where}: a prompt twice`);
  });
  if (spec.caller_phrases.length === 0) p.push('showme needs caller phrases');
  spec.caller_phrases.forEach((w, k) => p.push(...wordProblems(w, `phrase ${k + 1}`)));
  return p;
}
