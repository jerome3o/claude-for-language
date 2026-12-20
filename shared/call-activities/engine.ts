/**
 * The in-call activity state machine (see ./types.ts). Pure: the call room
 * runs it on every action and broadcasts the result; the Lab app's
 * `CallActivities.kt` is a port, parity-tested against golden vectors made by
 * running this file (android-lab/parity/fixtures/call-activities.ts).
 *
 * `reduceActivity` returns null when an action is refused (wrong role, wrong
 * phase, bad value) — the room then sends nothing, so a stale or duplicate
 * action is harmless.
 */

import { isHanziAnswerCorrect } from '../lesson/answer-check';
import { arrangeSummary, stepArrange } from './arrange';
import { bookingSummary, stepBooking } from './booking';
import { errandSummary, stepErrand } from './errand';
import { haggleRoundLine, haggleSummary, stepHaggle } from './haggle';
import { billRoundLine, billSummary, stepBill } from './bill';
import { scenarioDealOf, scenarioRoundLine, scenarioSummary, stepScenario } from './scenario';
import { numbersFinish, numbersRoundData, numbersRoundLine, numbersSummary, stepNumbers } from './numbers';
import { showMeRoundLine, showMeSummary, stepShowMe } from './showme';
import { stepTwenty, twentyPick, twentyRoundLine, twentySecretOf, twentySummary } from './twenty';
import { shopRoundLine, shopSummary, stepShop } from './shop';
import { drawRoundLine, drawSummary, stepDraw } from './draw';
import { meetRoundLine, meetSummary, stepMeet } from './meet';
import { geographyRoundLine, stepGeography } from './geography';
import type {
  ActivityAction,
  ActivityRole,
  ActivityRoundData,
  ActivityRoundResult,
  ActivitySession,
  ActivitySpec,
  ActivitySummary,
  BuildSpec,
  DescribeSpec,
  DirectionsSpec,
  InfoGapSpec,
} from './types';
import { DESCRIBE_OPTION_COUNT, MAX_DRAFT_CHARS, MAX_ENGLISH_FLAGS, MAX_REVIEW_COMMENT_CHARS } from './types';
import { MAX_ENGLISH_TEXT } from './englishCheck';
import { englishStarsLost } from './games';
import { mahjongLobby } from '../mahjong/call';

// ------------------------------------------------------------------ seeded shuffle

/** FNV-1a over UTF-16 code units, unsigned 32-bit. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** xorshift32 step (never 0 for a non-zero seed). */
function nextRand(x: number): number {
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

/** Fisher–Yates with a seed made from `key`: the same key always gives the same order. */
export function seededShuffle<T>(items: readonly T[], key: string): T[] {
  const out = items.slice();
  let x = hash32(key) || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = nextRand(x);
    const j = x % (i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

// ------------------------------------------------------------------ helpers

export function totalRounds(spec: ActivitySpec): number {
  switch (spec.kind) {
    case 'mahjong':
      return 1;
    case 'describe':
      return spec.items.length;
    case 'info_gap':
      return 1;
    case 'roleplay':
      return spec.lines.length;
    case 'build':
      return spec.items.length;
    case 'quiz':
      return spec.questions.length;
    case 'dictation':
      return spec.items.length;
    case 'review':
      return spec.items.length;
    case 'directions':
      return spec.places.length;
    case 'arrange':
      return spec.rounds.length;
    case 'booking':
      return spec.calls.length;
    case 'numbers':
      return spec.max_rounds;
    case 'errand':
      return spec.tasks.length;
    case 'haggle':
      return spec.goods.length;
    case 'bill':
      return spec.situations.length;
    case 'scenario':
      return spec.rounds.length;
    case 'showme':
      return spec.levels.length;
    case 'twenty':
      return spec.secrets.length;
    case 'shop':
      return spec.lists.length;
    case 'draw':
      return spec.scenes.length;
    case 'meet':
      return spec.levels.length;
    case 'geography':
      return spec.max_rounds;
  }
}

/**
 * Directions: the order the places are played in — the first stays first (a short warm-up), the
 * rest are shuffled per session (seeded: both sides and the room agree, a reload keeps it).
 */
export function directionsOrder(spec: Pick<DirectionsSpec, 'places'>, sessionId: string): number[] {
  const n = spec.places.length;
  if (n === 0) return [];
  return [0, ...seededShuffle(Array.from({ length: n - 1 }, (_, i) => i + 1), `${sessionId}:directions`)];
}

/** Directions: which place (index into spec.places) round `round` plays. */
export function directionsSpotOf(s: Pick<ActivitySession, 'spec' | 'session_id'>, round: number): number {
  if (s.spec.kind !== 'directions') return round;
  return directionsOrder(s.spec, s.session_id)[round] ?? round;
}

export const otherRole = (r: ActivityRole): ActivityRole => (r === 'a' ? 'b' : 'a');

/** The roles this user holds (both in a solo call, none for a stranger). */
export function rolesOf(s: Pick<ActivitySession, 'roles'>, userId: string): ActivityRole[] {
  const out: ActivityRole[] = [];
  if (s.roles.a === userId) out.push('a');
  if (s.roles.b === userId) out.push('b');
  return out;
}

export const holds = (s: Pick<ActivitySession, 'roles'>, userId: string, role: ActivityRole) => s.roles[role] === userId;
export const isHost = (s: Pick<ActivitySession, 'host'>, userId: string) => s.host === userId;

/** "Minghui (Describer)". */
export function roleLabel(s: ActivitySession, role: ActivityRole): string {
  const name = s.names[s.roles[role]] ?? 'Someone';
  return `${name} (${s.spec.role_names[role]})`;
}

/** Cell key in an info-gap table. */
export const cellKey = (row: number, col: number) => `${row}:${col}`;

/** The blank cells of an info-gap table that `role` must fill (cells the OTHER role owns). */
export function blanksFor(spec: InfoGapSpec, role: ActivityRole): string[] {
  const out: string[] = [];
  spec.rows.forEach((r, ri) => r.cells.forEach((c, ci) => { if (c.owner !== role) out.push(cellKey(ri, ci)); }));
  return out;
}

function infoGapCell(spec: InfoGapSpec, key: string): { value: string; owner: ActivityRole } | null {
  const m = /^(\d+):(\d+)$/.exec(key);
  if (!m) return null;
  return spec.rows[Number(m[1])]?.cells[Number(m[2])] ?? null;
}

/**
 * The options of a describe round: the item and up to DESCRIBE_OPTION_COUNT − 1 others — the
 * spec's other items and its distractors (same category), never the answer twice — shuffled.
 */
export function describeOptions(spec: DescribeSpec, sessionId: string, round: number): string[] {
  const target = spec.items[round];
  if (!target) return [];
  const pool: string[] = [];
  for (const w of [...spec.items.filter((_, i) => i !== round), ...(spec.distractors ?? [])]) {
    if (w.hanzi && w.hanzi !== target.hanzi && !pool.includes(w.hanzi)) pool.push(w.hanzi);
  }
  const others = seededShuffle(pool, `${sessionId}:${round}:others`).slice(0, DESCRIBE_OPTION_COUNT - 1);
  return seededShuffle([target.hanzi, ...others], `${sessionId}:${round}:options`);
}

/** The tile order of a build round's pool: shuffled, never already in the right order (when it can differ). */
export function buildPool(spec: BuildSpec, sessionId: string, round: number): number[] {
  const tiles = spec.items[round]?.tiles ?? [];
  const idx = tiles.map((_, i) => i);
  const right = tiles.join('');
  for (let attempt = 0; attempt < 5; attempt++) {
    const p = seededShuffle(idx, `${sessionId}:${round}:pool:${attempt}`);
    if (p.map((i) => tiles[i]).join('') !== right || tiles.length < 2) return p;
  }
  return idx.slice().reverse();
}

/** The sentence a build round's placed tiles make. */
export function builtText(spec: BuildSpec, round: number, placed: readonly number[]): string {
  const tiles = spec.items[round]?.tiles ?? [];
  return placed.map((i) => tiles[i] ?? '').join('');
}

function roundData(s: Pick<ActivitySession, 'spec' | 'session_id'> & { data?: ActivityRoundData; v?: number; results?: readonly ActivityRoundResult[] }, round: number, now = 0): { phase: ActivitySession['phase']; data: ActivityRoundData } {
  const spec = s.spec;
  switch (spec.kind) {
    case 'mahjong':
      // 🀄 The lobby (or the public side of the game); the room changes it through its own mahjong messages.
      return { phase: 'play', data: { mahjong: s.data?.mahjong ?? mahjongLobby() } };
    case 'describe':
      return { phase: 'play', data: { options: describeOptions(spec, s.session_id, round), pick: null } };
    case 'info_gap':
      return { phase: 'play', data: { answers: {} } };
    case 'roleplay':
      return { phase: 'play', data: {} };
    case 'build':
      return { phase: 'play', data: { pool: buildPool(spec, s.session_id, round), placed: [], said: [] } };
    case 'quiz':
      return { phase: 'ready', data: { pick: null, mark: null, play: 0 } };
    case 'dictation':
      return { phase: 'ready', data: { draft: '', submitted: false, mark: null, play: 0 } };
    case 'review':
      return { phase: 'play', data: { play: 0, clip: null } };
    case 'directions':
      return { phase: 'play', data: { spot: directionsOrder(spec, s.session_id)[round] ?? round, lost: 0, round_at: now, found_ms: null } };
    case 'arrange':
      return { phase: 'play', data: { board: {} } };
    case 'booking':
      // The deal carries on from round to round (a swap / restart deals fresh details — see step).
      return { phase: 'play', data: { form: {}, deal: s.data?.deal ?? 0 } };
    case 'numbers':
      // The level, the timer and the deal carry on from round to round; the starter presses Start.
      return { phase: 'ready', data: numbersRoundData(spec, s.data) };
    case 'errand':
      // Both forms empty; the deal carries on from task to task (a swap / restart deals fresh details).
      return { phase: 'play', data: { form: {}, deal: s.data?.deal ?? 0 } };
    case 'haggle':
      return { phase: 'play', data: { offers: [] } };
    case 'bill':
      return { phase: 'play', data: { used: [] } };
    case 'scenario':
      // Both forms empty; the deal carries on from round to round (a swap / restart deals fresh rounds).
      return { phase: 'play', data: { form: {}, deal: s.data?.deal ?? 0 } };
    case 'showme':
      // The caller starts the level's clock.
      return { phase: 'ready', data: { seq: 0, marks: [] } };
    case 'twenty':
      // A secret no result has played yet, dealt afresh on every set-up (a swap never keeps the old answerer's secret).
      return { phase: 'play', data: { spot: twentyPick(spec, s.session_id, round, s.v ?? 0, s.results ?? []), replies: [], guesses: [] } };
    case 'shop':
      return { phase: 'play', data: { items: [] } };
    case 'draw':
      return { phase: 'play', data: { strokes: [], ticks: [] } };
    case 'meet':
      // The friend's form empty; the deal carries on from level to level (a swap / restart deals fresh details).
      return { phase: 'play', data: { form: {}, deal: s.data?.deal ?? 0 } };
    case 'geography':
      // Either player picks what this round plays (`geo_pick`).
      return { phase: 'ready', data: {} };
  }
}

// ------------------------------------------------------------------ who may act

/**
 * Whose turn the round is: the role(s) that drive it on (Next / Skip) besides the host —
 * the describer, the asker, the speaker of the current line; both in the cooperative kinds.
 */
export function turnRoles(s: Pick<ActivitySession, 'spec' | 'round'>): ActivityRole[] {
  switch (s.spec.kind) {
    case 'mahjong':
      return ['a', 'b'];
    case 'describe':
    case 'quiz':
    case 'dictation':
      return ['a'];
    case 'roleplay': {
      const line = s.spec.lines[s.round];
      return line ? [line.speaker] : ['a', 'b'];
    }
    case 'info_gap':
    case 'build':
    case 'review':
    case 'arrange':
    case 'booking':
    case 'numbers':
    case 'errand':
    case 'haggle':
    case 'bill':
    case 'scenario':
    case 'showme':
    case 'twenty':
    case 'shop':
    case 'draw':
    case 'meet':
    case 'geography':
      return ['a', 'b'];
    case 'directions':
      // The guide moves on to the next place (the walker is busy walking).
      return ['b'];
  }
}

/**
 * THE who-may-act rule (roles only — phase and values are the engine's business): may `actor`
 * send an action of this type at all? The host (the relationship's tutor) alone restarts, resets
 * a round and swaps roles (in the asymmetric games — Arrange the room, Directions, Book by phone — either
 * player may swap); Next / Skip are the host's or whoever's turn it is; each kind's own
 * actions belong to one role — only the guesser / answerer picks, only the asker asks, plays,
 * reveals and marks, only the writer types; building and filling an information gap are for both.
 * Either person may end the activity. Someone with no role (and not the host) may do nothing.
 */
export function mayAct(s: Pick<ActivitySession, 'spec' | 'round' | 'roles' | 'host'>, actor: string, type: ActivityAction['type']): boolean {
  const host = isHost(s, actor);
  const a = holds(s, actor, 'a');
  const b = holds(s, actor, 'b');
  const player = a || b;
  if (!player && !host) return false;
  const kind = s.spec.kind;
  // 🀄 Mahjong moves never go through this state machine (the room's `mahjong` messages); only ✕ closes it.
  if (kind === 'mahjong') return false;
  switch (type) {
    case 'finish':
      return true;
    case 'restart':
    case 'reset_round':
      return host;
    case 'swap_roles':
      // 🗺️ China map: the tutor stays the guide (only the guide's screen ever has the names of the places hinted at).
      if (kind === 'geography') return false;
      // The asymmetric games (Arrange the room, Directions, Book by phone): either player may swap —
      // "我来说吧" (Jerome, Dec 2026). Every other kind: the host alone.
      return host || ((kind === 'arrange' || kind === 'directions' || kind === 'booking' || kind === 'numbers' || kind === 'errand' || kind === 'haggle' || kind === 'bill' || kind === 'scenario' || kind === 'showme' || kind === 'twenty' || kind === 'shop' || kind === 'draw' || kind === 'meet') && player);
    case 'next':
    case 'skip':
      return host || turnRoles(s).some((r) => holds(s, actor, r));
    case 'pick':
      return (kind === 'describe' || kind === 'quiz') && b;
    case 'ask':
    case 'play_audio':
    case 'mark':
      return (kind === 'quiz' || kind === 'dictation') && a;
    case 'reveal':
      if (kind === 'quiz' || kind === 'dictation') return a;
      // Book by phone: the staff confirms the booking; 📍 Let's meet: the friend confirms the plan (or the host).
      if (kind === 'booking' || kind === 'meet') return b || host;
      // Errands / scenario games: either player says "done" / ✓ Check — both have a form.
      // Shopkeeper: either says "done shopping"; Draw what I say: either says "done drawing".
      return (kind === 'info_gap' || kind === 'build' || kind === 'arrange' || kind === 'errand' || kind === 'scenario' || kind === 'shop' || kind === 'draw') && player;
    case 'draft':
    case 'submit':
      return kind === 'dictation' && b;
    case 'place':
    case 'unplace':
    case 'clear_tiles':
    case 'said':
      return kind === 'build' && player;
    case 'fill':
      return kind === 'info_gap' && player;
    case 'line_done':
      return kind === 'roleplay' && (host || turnRoles(s).some((r) => holds(s, actor, r)));
    case 'select':
    case 'play_clip':
      return kind === 'review';
    case 'review_mark':
      return kind === 'review' && host;
    case 'arrive':
      return kind === 'directions' && player;
    case 'lost':
      return kind === 'directions' && a;
    case 'arrange_move':
    case 'arrange_remove':
      return kind === 'arrange' && a;
    // The form: Book by phone's staff, 📍 Let's meet's friend.
    case 'booking_set':
      return (kind === 'booking' || kind === 'meet') && b;
    // Numbers: either player picks the level / starts the clock / ends it when time is up; the typer
    // answers; the reader (or the host) skips.
    case 'numbers_level':
    case 'numbers_go':
    case 'numbers_end':
      return kind === 'numbers' && player;
    case 'numbers_answer':
      return kind === 'numbers' && a;
    case 'numbers_skip':
      return kind === 'numbers' && (b || host);
    // Errands: either player fills in their OWN form (the field's role is checked by the step).
    case 'errand_set':
      return kind === 'errand' && player;
    // Scenario games: either player fills in their OWN form (the field's `by` is checked by the step).
    case 'scenario_set':
      return kind === 'scenario' && player;
    // Haggling: either player makes offers (as their side) and accepts the other side's; the buyer (or the host) walks away.
    case 'haggle_offer':
    case 'haggle_deal':
      return kind === 'haggle' && player;
    case 'haggle_walk':
      return kind === 'haggle' && (a || host);
    // Paying the bill: the friend (or the host) ticks what the guest pulled off and says who paid.
    case 'bill_tick':
    case 'bill_end':
      return kind === 'bill' && (b || host);
    // 👉 Show me: the caller (or the host) starts the clock and marks; either player stops the level.
    case 'showme_go':
    case 'showme_mark':
      return kind === 'showme' && (b || host);
    case 'showme_end':
      return kind === 'showme' && player;
    // ❓ Twenty questions: the answerer replies / undoes / says it was guessed; the guesser guesses or gives up (or the host).
    case 'twenty_reply':
    case 'twenty_undo':
      return kind === 'twenty' && b;
    case 'twenty_got':
      return kind === 'twenty' && (b || host);
    case 'twenty_guess':
      return kind === 'twenty' && a;
    case 'twenty_give_up':
      return kind === 'twenty' && (a || host);
    // 🛒 Shopkeeper: the seller puts things up / takes them down; either names a price or accepts the other's (as
    // their side — checked by the step); the buyer puts a bought thing against a line of his list (or the host).
    case 'shop_item':
    case 'shop_remove':
      return kind === 'shop' && b;
    case 'shop_offer':
    case 'shop_deal':
      return kind === 'shop' && player;
    case 'shop_assign':
      return kind === 'shop' && (a || host);
    // ✏️ Draw what I say: the drawer draws; the describer (or the host) ticks what came out right.
    case 'draw_stroke':
    case 'draw_undo':
    case 'draw_clear':
      return kind === 'draw' && b;
    case 'draw_tick':
      return kind === 'draw' && (a || host);
    // 🗺️ China map: either player picks the round, names places, says facts (with their check) and ends it; the guide
    // alone highlights places, shows clues and marks a claim by hand.
    case 'geo_pick':
    case 'geo_answer':
    case 'geo_check':
    case 'geo_end':
      return kind === 'geography' && player;
    case 'geo_hint':
    case 'geo_clue':
    case 'geo_mark':
      return kind === 'geography' && b;
    // 🇬🇧 The English check: each player's own device reports what their mic heard; either player dismisses a flag.
    case 'english':
    case 'english_dismiss':
      return player && kind !== 'roleplay' && kind !== 'review';
    case 'line_back': {
      if (kind !== 'roleplay') return false;
      const prev = s.spec.kind === 'roleplay' ? s.spec.lines[s.round - 1] : undefined;
      return host || (!!prev && holds(s, actor, prev.speaker));
    }
    default:
      return false;
  }
}

// ------------------------------------------------------------------ start

export interface StartOptions {
  sessionId: string;
  /** Who pressed Start. */
  starter: string;
  /** The tutor of the call's relationship (null in a solo call / unknown). */
  tutor: string | null;
  /** Everyone in the call now (user ids, the starter included). */
  present: string[];
  names: Record<string, string>;
  now: number;
  /** 🇨🇳 Chinese only: English heard during a round costs it a star (the starter's games-menu switch). */
  chineseOnly?: boolean;
}

/**
 * A new session at round 0. Roles: the tutor takes `spec.tutor_role` and the
 * other person the other role; without a known tutor the starter does; alone,
 * one person holds both.
 */
export function startActivity(spec: ActivitySpec, o: StartOptions): ActivitySession {
  const people = Array.from(new Set([o.starter, ...o.present]));
  const lead = o.tutor && people.includes(o.tutor) ? o.tutor : o.starter;
  const other = people.find((p) => p !== lead) ?? lead;
  const roles = spec.tutor_role === 'a' ? { a: lead, b: other } : { a: other, b: lead };
  const names: Record<string, string> = {};
  for (const p of people) names[p] = o.names[p] ?? 'Someone';
  const base = { session_id: o.sessionId, spec, roles, host: lead, names, round: 0, results: [], started_at: o.now, updated_at: o.now, v: 1 };
  const english = o.chineseOnly === true && spec.kind !== 'roleplay' && spec.kind !== 'review' && spec.kind !== 'mahjong' ? { chinese_only: true, english: [] } : {};
  return { ...base, ...roundData(base, 0, o.now), ...english };
}

/**
 * Someone joins a call whose activity was started alone (one person holding both
 * roles): they take a role — the tutor's (and become host) if they are the tutor,
 * else the other one. Null = nothing changes (already playing, or roles were split).
 */
export function joinActivity(s: ActivitySession, userId: string, name: string, tutor: string | null, now: number): ActivitySession | null {
  if (s.roles.a !== s.roles.b || s.roles.a === userId || s.phase === 'done') return null;
  const solo = s.roles.a;
  const joinerIsTutor = tutor === userId;
  const joinerRole = joinerIsTutor ? s.spec.tutor_role : otherRole(s.spec.tutor_role);
  const roles = joinerRole === 'a' ? { a: userId, b: solo } : { a: solo, b: userId };
  return { ...s, roles, host: joinerIsTutor ? userId : s.host, names: { ...s.names, [userId]: name }, v: s.v + 1, updated_at: now };
}

// ------------------------------------------------------------------ reduce

function withResult(results: readonly ActivityRoundResult[], r: ActivityRoundResult): ActivityRoundResult[] {
  return [...results.filter((x) => x.round !== r.round), r].sort((x, y) => x.round - y.round);
}

/** Move to `round` (or `done` past the last). */
function goTo(s: ActivitySession, round: number, now: number): ActivitySession {
  if (round >= totalRounds(s.spec)) return { ...s, round: Math.max(0, totalRounds(s.spec) - 1), phase: 'done', data: {} };
  return { ...s, round, ...roundData(s, round, now) };
}

/** 🇬🇧 A round played again (reset, swap) or the whole game (restart): its English flags go with it. */
function dropEnglish(s: ActivitySession, round: number | null): ActivitySession {
  if (s.english === undefined) return s;
  return { ...s, english: round === null ? [] : s.english.filter((f) => f.round !== round) };
}

function step(s: ActivitySession, action: ActivityAction, actor: string, now: number): ActivitySession | null {
  const spec = s.spec;
  if (!mayAct(s, actor, action.type)) return null;
  const d = s.data;

  // ---- review: no rounds to walk through, a list to pick from (round = the selected item)
  if (spec.kind === 'review') return stepReview(s, spec, action, isHost(s, actor));

  // ---- controls, any kind
  switch (action.type) {
    case 'finish':
      if (s.phase === 'done') return null;
      // Numbers: a round being played is kept.
      return { ...(spec.kind === 'numbers' ? numbersFinish(s) : s), phase: 'done', data: {} };
    case 'restart': {
      const r = goTo(dropEnglish({ ...s, results: [] }, null), 0, now);
      // Book by phone / Numbers: a fresh deal (the version number is as good a seed as any — the room picks it).
      return spec.kind === 'booking' || spec.kind === 'numbers' || spec.kind === 'errand' || spec.kind === 'scenario' || spec.kind === 'meet' ? { ...r, data: { ...r.data, deal: s.v } } : r;
    }
    case 'swap_roles': {
      if (s.phase === 'done') return null;
      // Directions: a swap after the place was found walks to the NEXT place — the new walker would
      // otherwise be sent to the one just found (Dec 2026).
      if (spec.kind === 'directions' && s.phase === 'reveal' && s.round + 1 < totalRounds(spec)) {
        return goTo({ ...s, roles: { a: s.roles.b, b: s.roles.a } }, s.round + 1, now);
      }
      const r = { ...dropEnglish(s, s.round), roles: { a: s.roles.b, b: s.roles.a }, ...roundData(s, s.round, now) };
      return spec.kind === 'booking' || spec.kind === 'numbers' || spec.kind === 'errand' || spec.kind === 'scenario' || spec.kind === 'meet' ? { ...r, data: { ...r.data, deal: s.v } } : r;
    }
    case 'reset_round':
      if (s.phase === 'done') return null;
      return { ...dropEnglish(s, s.round), results: s.results.filter((r) => r.round !== s.round), ...roundData(s, s.round, now) };
    case 'skip':
      // Numbers: Skip is per number (`numbers_skip`), never the whole timed round.
      if (s.phase === 'done' || spec.kind === 'numbers') return null;
      if (s.phase === 'reveal') return goTo(s, s.round + 1, now);
      {
        // Scenario games: a skipped round is "used" too (the deal never brings it back before the others).
        const variant = spec.kind === 'scenario' ? scenarioDealOf(s)?.round.id : spec.kind === 'twenty' ? twentySecretOf(s)?.id : spec.kind === 'geography' && d.geo ? `${d.geo.mode}:${d.geo.scope}` : undefined;
        return goTo({ ...s, results: withResult(s.results, { round: s.round, correct: null, skipped: true, ...(variant ? { variant } : {}) }) }, s.round + 1, now);
      }
    case 'next':
      if (s.phase !== 'reveal') return null;
      return goTo(s, s.round + 1, now);
    case 'english': {
      // Only while a round is being played, Chinese only on; the text is what the speaker's own mic heard.
      if (s.chinese_only !== true || s.phase !== 'play') return null;
      const text = typeof action.text === 'string' ? Array.from(action.text.trim()).slice(0, MAX_ENGLISH_TEXT).join('') : '';
      const words = action.words;
      if (!text || typeof words !== 'number' || !Number.isInteger(words) || words < 1 || words > 60) return null;
      const list = s.english ?? [];
      if (list.length >= MAX_ENGLISH_FLAGS) return null;
      return { ...s, english: [...list, { id: `en${s.v}`, round: s.round, by: actor, text, words, at: now }] };
    }
    case 'english_dismiss': {
      // "That wasn't English" — either player, any phase (also on the results): the star comes back.
      const list = s.english ?? [];
      const i = typeof action.id === 'string' ? list.findIndex((f) => f.id === action.id) : -1;
      if (i < 0 || list[i].dismissed_by) return null;
      return { ...s, english: list.map((f, k) => (k === i ? { ...f, dismissed_by: actor } : f)) };
    }
    default:
      break;
  }
  if (s.phase === 'done') return null;
  // A spec without content for this round (a generated one with no lines / items) takes no actions.
  if (s.round >= totalRounds(spec)) return null;

  switch (spec.kind) {
    case 'arrange':
      return stepArrange(s, spec, action);
    case 'booking':
      return stepBooking(s, spec, action);
    case 'numbers':
      return stepNumbers(s, spec, action, now);
    case 'errand':
      return stepErrand(s, spec, action, actor);
    case 'haggle':
      return stepHaggle(s, spec, action, actor);
    case 'bill':
      return stepBill(s, spec, action);
    case 'scenario':
      return stepScenario(s, spec, action, actor);
    case 'showme':
      return stepShowMe(s, spec, action, now);
    case 'twenty':
      return stepTwenty(s, spec, action);
    case 'shop':
      return stepShop(s, spec, action, actor);
    case 'draw':
      return stepDraw(s, spec, action);
    case 'meet':
      return stepMeet(s, spec, action);
    case 'geography':
      return stepGeography(s, spec, action, actor, now);
    case 'describe': {
      if (action.type !== 'pick' || s.phase !== 'play' || typeof action.option !== 'string') return null;
      if (!(d.options ?? []).includes(action.option)) return null;
      const correct = action.option === spec.items[s.round].hanzi;
      return { ...s, phase: 'reveal', data: { ...d, pick: action.option, pick_by: actor }, results: withResult(s.results, { round: s.round, correct, answer: action.option, by: actor }) };
    }
    case 'info_gap': {
      if (action.type === 'fill') {
        if (s.phase !== 'play') return null;
        const cell = infoGapCell(spec, action.cell);
        if (!cell || !holds(s, actor, otherRole(cell.owner))) return null;
        const answers = { ...(d.answers ?? {}) };
        if (action.value === null || action.value === '') delete answers[action.cell];
        else if (spec.choices.some((c) => c.hanzi === action.value)) answers[action.cell] = action.value;
        else return null;
        return { ...s, data: { ...d, answers } };
      }
      if (action.type === 'reveal') {
        if (s.phase !== 'play') return null;
        const blanks = [...blanksFor(spec, 'a'), ...blanksFor(spec, 'b')];
        const right = blanks.filter((k) => d.answers?.[k] === infoGapCell(spec, k)?.value).length;
        const detail = spec.rows.flatMap((row, ri) => row.cells.map((c, ci) => {
          const got = d.answers?.[cellKey(ri, ci)];
          return `${row.label} · ${spec.columns[ci] ?? ''}: ${got ? `wrote ${got}${got === c.value ? ' ✓' : ` ✗ (right: ${c.value})`}` : `left blank (right: ${c.value})`}`;
        }));
        return { ...s, phase: 'reveal', results: withResult(s.results, { round: 0, correct: right === blanks.length, answer: `${right}/${blanks.length}`, detail, items_right: right, items_total: blanks.length }) };
      }
      return null;
    }
    case 'roleplay': {
      if (s.phase !== 'play') return null;
      if (action.type === 'line_done') {
        const line = spec.lines[s.round];
        return goTo({ ...s, results: withResult(s.results, { round: s.round, correct: null, answer: line.hanzi, by: actor }) }, s.round + 1, now);
      }
      if (action.type === 'line_back') {
        if (s.round === 0) return null;
        return { ...s, round: s.round - 1, results: s.results.filter((r) => r.round < s.round - 1), ...roundData(s, s.round - 1, now) };
      }
      return null;
    }
    case 'build': {
      const placed = d.placed ?? [];
      const tiles = spec.items[s.round].tiles;
      switch (action.type) {
        case 'place':
          if (s.phase !== 'play' || !Number.isInteger(action.tile) || action.tile < 0 || action.tile >= tiles.length || placed.includes(action.tile)) return null;
          return { ...s, data: { ...d, placed: [...placed, action.tile] } };
        case 'unplace':
          if (s.phase !== 'play' || !placed.includes(action.tile)) return null;
          return { ...s, data: { ...d, placed: placed.filter((t) => t !== action.tile) } };
        case 'clear_tiles':
          if (s.phase !== 'play' || placed.length === 0) return null;
          return { ...s, data: { ...d, placed: [] } };
        case 'reveal': {
          if (s.phase !== 'play') return null;
          const built = builtText(spec, s.round, placed);
          return { ...s, phase: 'reveal', results: withResult(s.results, { round: s.round, correct: built === tiles.join(''), answer: built }) };
        }
        case 'said': {
          if (s.phase !== 'reveal' || (d.said ?? []).includes(actor)) return null;
          return { ...s, data: { ...d, said: [...(d.said ?? []), actor] } };
        }
        default:
          return null;
      }
    }
    case 'quiz': {
      const q = spec.questions[s.round];
      switch (action.type) {
        case 'ask':
          if (s.phase !== 'ready') return null;
          return { ...s, phase: 'play', data: { ...d, play: (d.play ?? 0) + (q.audio ? 1 : 0) } };
        case 'play_audio':
          if (!q.audio || s.phase === 'ready') return null;
          return { ...s, data: { ...d, play: (d.play ?? 0) + 1 } };
        case 'pick': {
          const i = Number(action.option);
          if (s.phase !== 'play' || typeof action.option !== 'string' || !/^\d+$/.test(action.option) || i >= q.options.length) return null;
          return { ...s, data: { ...d, pick: action.option, pick_by: actor } };
        }
        case 'reveal': {
          if (s.phase !== 'play') return null;
          const correct = d.pick != null && Number(d.pick) === q.answer;
          return { ...s, phase: 'reveal', data: { ...d, mark: correct }, results: withResult(s.results, { round: s.round, correct, answer: d.pick != null ? q.options[Number(d.pick)] : '', ...(d.pick_by ? { by: d.pick_by } : {}) }) };
        }
        case 'mark': {
          if (s.phase !== 'reveal') return null;
          const prev = s.results.find((r) => r.round === s.round);
          return { ...s, data: { ...d, mark: action.correct === true }, results: withResult(s.results, { round: s.round, correct: action.correct === true, answer: prev?.answer ?? '', ...(prev?.by ? { by: prev.by } : {}) }) };
        }
        default:
          return null;
      }
    }
    case 'dictation': {
      const item = spec.items[s.round];
      switch (action.type) {
        case 'ask':
          if (s.phase !== 'ready') return null;
          return { ...s, phase: 'play' };
        case 'play_audio':
          if (s.phase === 'ready') return null;
          return { ...s, data: { ...d, play: (d.play ?? 0) + 1 } };
        case 'draft':
          if (s.phase !== 'play' || d.submitted || typeof action.text !== 'string') return null;
          return { ...s, data: { ...d, draft: action.text.slice(0, MAX_DRAFT_CHARS) } };
        case 'submit':
          if (s.phase !== 'play' || d.submitted) return null;
          return { ...s, data: { ...d, submitted: true } };
        case 'reveal': {
          if (s.phase !== 'play') return null;
          const draft = d.draft ?? '';
          const correct = isHanziAnswerCorrect(draft, item.hanzi);
          return { ...s, phase: 'reveal', data: { ...d, submitted: true, mark: correct }, results: withResult(s.results, { round: s.round, correct, answer: draft, by: s.roles.b }) };
        }
        case 'mark': {
          if (s.phase !== 'reveal') return null;
          return { ...s, data: { ...d, mark: action.correct === true }, results: withResult(s.results, { round: s.round, correct: action.correct === true, answer: d.draft ?? '', by: s.roles.b }) };
        }
        default:
          return null;
      }
    }
    case 'mahjong':
      return null;
    case 'directions': {
      if (s.phase !== 'play') return null;
      switch (action.type) {
        case 'arrive': {
          const ms = Math.max(0, now - (d.round_at ?? now));
          const lost = d.lost ?? 0;
          return {
            ...s,
            phase: 'reveal',
            data: { ...d, found_ms: ms },
            results: withResult(s.results, { round: s.round, correct: true, answer: formatMs(ms), ...(lost > 0 ? { detail: [`🆘 ×${lost}`] } : {}), by: actor }),
          };
        }
        case 'lost':
          if ((d.lost ?? 0) >= MAX_LOST_PINGS) return null;
          return { ...s, data: { ...d, lost: (d.lost ?? 0) + 1 } };
        default:
          return null;
      }
    }
  }
}

/** Directions: the most 🆘 pings one round counts. */
export const MAX_LOST_PINGS = 99;

/** "1:23" (a duration in ms). */
export function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Review together. Either person selects an item and plays its clips — the `play` counter only ever
 * goes up (selecting keeps it), so each device plays when it sees it rise and never on a reload.
 * Only the host (the tutor) marks; a mark is the item's result (`answer` = the status, `detail` = the
 * comment) and the room writes it through the usual mark / flag-reply path. Either person may finish.
 */
function stepReview(s: ActivitySession, spec: Extract<ActivitySpec, { kind: 'review' }>, action: ActivityAction, host: boolean): ActivitySession | null {
  const d = s.data;
  switch (action.type) {
    case 'finish':
      return s.phase === 'done' ? null : { ...s, phase: 'done', data: { play: d.play ?? 0, clip: d.clip ?? null } };
    case 'restart':
      if (!host || s.phase !== 'done') return null;
      return { ...s, phase: 'play' };
    default:
      break;
  }
  if (s.phase === 'done') return null;
  const item = spec.items[s.round];
  switch (action.type) {
    case 'select': {
      const i = action.index;
      if (!Number.isInteger(i) || i < 0 || i >= spec.items.length || i === s.round) return null;
      return { ...s, round: i };
    }
    case 'play_clip': {
      if (!item) return null;
      const key = action.clip === 'recording' ? item.recording_key : action.clip === 'reference' ? item.reference_key : null;
      if (!key) return null;
      return { ...s, data: { ...d, play: (d.play ?? 0) + 1, clip: action.clip } };
    }
    case 'review_mark': {
      if (!host || !item || (action.status !== 'listened' && action.status !== 'needs_work')) return null;
      const comment = typeof action.comment === 'string' ? action.comment.trim().slice(0, MAX_REVIEW_COMMENT_CHARS) : '';
      const prev = s.results.find((r) => r.round === s.round);
      if (prev && prev.answer === action.status && (prev.detail?.[0] ?? '') === comment) return null;
      return { ...s, results: withResult(s.results, { round: s.round, correct: null, answer: action.status, detail: comment ? [comment] : [] }) };
    }
    default:
      return null;
  }
}

/** Review: the mark made in this session for item `i` (null = none yet). */
export function reviewMarkOf(s: Pick<ActivitySession, 'results'>, i: number): { status: 'listened' | 'needs_work'; comment: string | null } | null {
  const r = s.results.find((x) => x.round === i);
  if (!r || (r.answer !== 'listened' && r.answer !== 'needs_work')) return null;
  return { status: r.answer, comment: r.detail?.[0] ?? null };
}

/** Apply one action by `actor` (a user id). Null = refused, nothing changes. */
export function reduceActivity(s: ActivitySession, action: ActivityAction, actor: string, now: number): ActivitySession | null {
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') return null;
  const next = step(s, action, actor, now);
  if (!next) return null;
  return { ...next, v: s.v + 1, updated_at: now };
}

// ------------------------------------------------------------------ score + summary

export function scoreOf(s: Pick<ActivitySession, 'results'>): { correct: number; scored: number } {
  const scored = s.results.filter((r) => r.correct !== null);
  return { correct: scored.filter((r) => r.correct === true).length, scored: scored.length };
}

/** "Jerome " — who answered, for a summary line ('' when not recorded). */
const byName = (s: ActivitySession, by: string | undefined) => (by && s.names[by] ? `${s.names[by]} ` : '');

const mark = (c: boolean | null) => (c === true ? ' ✓' : c === false ? ' ✗' : '');

/** The readable record of a session (kept with the lesson; the review page and the homework agent read it). */
export function activitySummary(s: ActivitySession): ActivitySummary {
  const spec = s.spec;
  const lines: string[] = [];
  for (const r of s.results) {
    if (r.skipped) {
      const title = spec.kind === 'directions' ? (spec.places[directionsSpotOf(s, r.round)]?.zh ?? `Place ${r.round + 1}`) : roundTitle(spec, r.round);
      lines.push(`${title} — skipped`);
      continue;
    }
    switch (spec.kind) {
      case 'describe': {
        const it = spec.items[r.round];
        lines.push(`${it.emoji} ${it.hanzi} (${it.pinyin}, ${it.english}) — ${byName(s, r.by)}picked ${r.answer ?? '?'}${mark(r.correct)}`);
        break;
      }
      case 'info_gap':
        lines.push(...(r.detail ?? []));
        lines.push(`Filled in correctly: ${r.answer ?? ''}`);
        break;
      case 'roleplay': {
        const l = spec.lines[r.round];
        lines.push(`${spec.speakers[l.speaker]} (${s.names[s.roles[l.speaker]] ?? l.speaker}): ${l.hanzi}`);
        break;
      }
      case 'build': {
        const it = spec.items[r.round];
        lines.push(`${it.tiles.join('')} (${it.english}) — built ${r.answer || '(nothing)'}${mark(r.correct)}`);
        break;
      }
      case 'quiz': {
        const q = spec.questions[r.round];
        lines.push(`${q.prompt || '🔊'}${q.audio ? ` [heard: ${q.audio}]` : ''} — picked ${r.answer || '(nothing)'}${mark(r.correct)}${r.correct ? '' : ` (answer: ${q.options[q.answer]})`}`);
        break;
      }
      case 'dictation': {
        const it = spec.items[r.round];
        lines.push(`${it.hanzi} (${it.pinyin}, ${it.english}) — wrote ${r.answer || '(nothing)'}${mark(r.correct)}`);
        break;
      }
      case 'directions': {
        const pl = spec.places[directionsSpotOf(s, r.round)];
        lines.push(`${pl ? `${pl.zh} (${pl.en})` : `Place ${r.round + 1}`} — ${byName(s, r.by)}found it in ${r.answer ?? '?'}${r.detail?.length ? ` · ${r.detail.join(' ')}` : ''}`);
        break;
      }
      case 'review': {
        const it = spec.items[r.round];
        const why = it.labels.length ? ` [${it.labels.join('; ')}]` : '';
        const verdict = r.answer === 'needs_work' ? 'needs work' : 'listened';
        lines.push(`${it.hanzi} (${it.pinyin}, ${it.english})${why} — ${verdict}${r.detail?.[0] ? `: ${r.detail[0]}` : ''}`);
        break;
      }
      case 'arrange':
        lines.push(`${roundTitle(spec, r.round)}: ${r.items_right ?? 0}/${r.items_total ?? 0} in the right place`);
        lines.push(...(r.detail ?? []));
        break;
      case 'booking':
        lines.push(`${roundTitle(spec, r.round)}: ${r.items_right ?? 0}/${r.items_total ?? 0} booked right`);
        lines.push(...(r.detail ?? []));
        break;
      case 'numbers':
        lines.push(numbersRoundLine(r));
        lines.push(...(r.detail ?? []));
        break;
      case 'errand':
        lines.push(`${roundTitle(spec, r.round)}: ${r.items_right ?? 0}/${r.items_total ?? 0} right`);
        lines.push(...(r.detail ?? []));
        break;
      case 'haggle':
        lines.push(haggleRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'bill':
        lines.push(billRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'scenario':
        lines.push(scenarioRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'showme':
        lines.push(showMeRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'twenty':
        lines.push(twentyRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'shop':
        lines.push(shopRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'draw':
        lines.push(drawRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'meet':
        lines.push(meetRoundLine(spec, r));
        lines.push(...(r.detail ?? []));
        break;
      case 'geography':
        lines.push(geographyRoundLine(r));
        lines.push(...(r.detail ?? []));
        break;
    }
  }
  // 🀄 Mahjong: one line per finished hand (the public log; never anyone's tiles).
  if (spec.kind === 'mahjong') lines.push(...(s.data.mahjong?.log ?? []));
  const sc = scoreOf(s);
  return {
    activity_id: spec.id,
    kind: spec.kind,
    title: spec.title,
    played: s.results.filter((r) => !r.skipped).length,
    scored: sc.scored,
    correct: sc.correct,
    total_rounds: totalRounds(spec),
    finished: s.phase === 'done',
    roles: (['a', 'b'] as ActivityRole[]).map((r) => `${r}: ${roleLabel(s, r)}`),
    lines,
    ...(spec.kind === 'arrange' ? { arrange: arrangeSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'booking' ? { booking: bookingSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'numbers' ? { numbers: numbersSummary(s.results) } : {}),
    ...(spec.kind === 'errand' ? { errand: errandSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'haggle' ? { haggle: haggleSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'bill' ? { bill: billSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'scenario' ? { scenario: scenarioWithEnglish(scenarioSummary({ spec, results: s.results }), s) } : {}),
    ...(spec.kind === 'showme' ? { showme: showMeSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'twenty' ? { twenty: twentySummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'shop' ? { shop: shopSummary({ results: s.results }) } : {}),
    ...(spec.kind === 'draw' ? { draw: drawSummary({ spec, results: s.results }) } : {}),
    ...(spec.kind === 'meet' ? { meet: meetSummary({ results: s.results }) } : {}),
    ...(s.chinese_only === true ? { english: englishSummary(s) } : {}),
  };
}

/** 🇬🇧 The summary's English block: flags kept / dismissed, the stars they cost, a line per kept flag. */
function englishSummary(s: ActivitySession): NonNullable<ActivitySummary['english']> {
  const all = s.english ?? [];
  const kept = all.filter((f) => !f.dismissed_by);
  return {
    flags: kept.length,
    dismissed: all.length - kept.length,
    stars_lost: englishStarsLost(s),
    lines: kept.map((f) => `Round ${f.round + 1} · ${s.names[f.by] ?? 'Someone'}: “${f.text}”`),
  };
}

/** A scenario summary's stars after the English penalty. */
function scenarioWithEnglish(sum: NonNullable<ActivitySummary['scenario']>, s: ActivitySession): NonNullable<ActivitySummary['scenario']> {
  const lost = s.chinese_only === true ? englishStarsLost(s) : 0;
  return lost > 0 ? { ...sum, stars: Math.max(0, sum.stars - lost) } : sum;
}

/** A short name for round `i` (for "skipped" lines and progress). */
export function roundTitle(spec: ActivitySpec, i: number): string {
  switch (spec.kind) {
    case 'mahjong':
      return '麻将 Mahjong';
    case 'describe':
      return spec.items[i]?.hanzi ?? `Round ${i + 1}`;
    case 'info_gap':
      return spec.title;
    case 'roleplay':
      return spec.lines[i]?.hanzi ?? `Line ${i + 1}`;
    case 'build':
      return spec.items[i]?.tiles.join('') ?? `Sentence ${i + 1}`;
    case 'quiz':
      return spec.questions[i]?.prompt || `Question ${i + 1}`;
    case 'dictation':
      return spec.items[i]?.hanzi ?? `Word ${i + 1}`;
    case 'review':
      return spec.items[i]?.hanzi ?? `Item ${i + 1}`;
    case 'directions':
      return spec.places[i]?.zh ?? `Place ${i + 1}`;
    case 'arrange':
      return spec.rounds[i]?.title ?? `Round ${i + 1}`;
    case 'booking':
      return spec.calls[i] ? `${spec.calls[i].title_zh} ${spec.calls[i].title}` : `Call ${i + 1}`;
    case 'numbers':
      return `Round ${i + 1}`;
    case 'errand':
      return spec.tasks[i] ? `${spec.tasks[i].title_zh} ${spec.tasks[i].title}` : `Task ${i + 1}`;
    case 'haggle':
      return spec.goods[i] ? `${spec.goods[i].emoji} ${spec.goods[i].item.hanzi}` : `Round ${i + 1}`;
    case 'bill':
      return spec.situations[i] ? `${spec.situations[i].emoji} ${spec.situations[i].title.hanzi}` : `Round ${i + 1}`;
    case 'scenario':
      return `${spec.emoji} Round ${i + 1}`;
    case 'showme':
      return spec.levels[i] ? `${spec.emoji} ${spec.levels[i].title.hanzi}` : `Level ${i + 1}`;
    case 'twenty':
      return `${spec.emoji} Secret ${i + 1}`;
    case 'shop':
      return spec.lists[i] ? `${spec.emoji} ${spec.lists[i].title.hanzi}` : `Trip ${i + 1}`;
    case 'draw':
      return spec.scenes[i] ? `${spec.emoji} ${spec.scenes[i].title.hanzi}` : `Scene ${i + 1}`;
    case 'meet':
      return spec.levels[i] ? `${spec.emoji} ${spec.levels[i].title.hanzi}` : `Level ${i + 1}`;
    case 'geography':
      return `${spec.emoji} Round ${i + 1}`;
  }
}

// ------------------------------------------------------------------ role badges

/** The big "what I do" badge for a role: "You describe" / "You guess", "You ask" / "You answer"… */
export function roleBadge(spec: ActivitySpec, role: ActivityRole): string {
  switch (spec.kind) {
    case 'mahjong':
      return 'You play';
    case 'describe':
      return role === 'a' ? 'You describe' : 'You guess';
    case 'quiz':
      return role === 'a' ? 'You ask' : 'You answer';
    case 'dictation':
      return role === 'a' ? 'You read out' : 'You write';
    case 'roleplay':
      return `You’re the ${spec.speakers[role]}`;
    case 'info_gap':
    case 'build':
      return `You: ${spec.role_names[role]}`;
    case 'review':
      return role === 'a' ? 'You mark' : 'You listen';
    case 'directions':
      return role === 'a' ? 'You walk' : 'You guide';
    case 'arrange':
      return role === 'a' ? 'You arrange' : 'You guide';
    case 'booking':
      return role === 'a' ? 'You call to book' : 'You take the booking';
    case 'numbers':
      return role === 'a' ? 'You type' : 'You read out';
    case 'errand':
      return spec.badges[role];
    case 'haggle':
      return role === 'a' ? 'You’re buying' : 'You’re selling';
    case 'bill':
      return role === 'a' ? 'You try to pay' : 'You’re the friend';
    case 'scenario':
      return `You’re the ${spec.roles[role].english.toLowerCase()}`;
    case 'showme':
      return role === 'a' ? 'You listen and do it' : 'You read it out';
    case 'twenty':
      return role === 'a' ? 'You ask and guess' : 'You keep the secret';
    case 'shop':
      return role === 'a' ? 'You’re shopping' : 'You run the shop';
    case 'draw':
      return role === 'a' ? 'You describe' : 'You draw';
    case 'meet':
      return role === 'a' ? 'You invite your friend' : 'You’re the friend';
    case 'geography':
      return role === 'a' ? 'You name the places' : 'You guide and give clues';
  }
}

/** Said once on each side when the host swaps roles: "Roles swapped — now you guess". */
export function rolesSwappedNotice(spec: ActivitySpec, role: ActivityRole): string {
  const badge = roleBadge(spec, role);
  return `Roles swapped — now ${badge.charAt(0).toLowerCase()}${badge.slice(1)}`;
}

// ------------------------------------------------------------------ words you needed

export interface NeededWord {
  hanzi: string;
  pinyin: string;
  english: string;
  /** The round's answer, or a word the describer could use. */
  kind: 'target' | 'hint';
  round: number;
}

/**
 * The words a describe round needed — its answer, then its hint words (reading and meaning
 * from the spec's glossary, '' when it has none) — for "+ Add as card". `round` = one round;
 * omitted = every round played so far (not skipped), as on the summary. Each hanzi once.
 */
export function wordsYouNeeded(s: Pick<ActivitySession, 'spec' | 'results'>, round?: number): NeededWord[] {
  const spec = s.spec;
  if (spec.kind !== 'describe') return [];
  const rounds = round !== undefined ? [round] : s.results.filter((r) => !r.skipped).map((r) => r.round);
  const out: NeededWord[] = [];
  const seen = new Set<string>();
  const add = (w: NeededWord) => {
    if (!w.hanzi || seen.has(w.hanzi)) return;
    seen.add(w.hanzi);
    out.push(w);
  };
  for (const r of rounds) {
    const it = spec.items[r];
    if (!it) continue;
    add({ hanzi: it.hanzi, pinyin: it.pinyin, english: it.english, kind: 'target', round: r });
    for (const h of it.hints ?? []) {
      const g = spec.glossary?.find((x) => x.hanzi === h);
      add({ hanzi: h, pinyin: g?.pinyin ?? '', english: g?.english ?? '', kind: 'hint', round: r });
    }
  }
  return out;
}
