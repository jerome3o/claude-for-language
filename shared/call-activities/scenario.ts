/**
 * 🎬 Scenario games (生活场景 · 旅游场景) — docs/VIDEO_CALLS.md "In-call activities → Scenario games".
 *
 * One everyday-life or travel situation as an information gap. Every round is DATA (a `ScenarioRound`: the
 * student's secret card, the tutor's secret console, both forms' fields) — no per-game logic. The STUDENT (a)
 * notes what the tutor tells him (`by: 'a'` fields), the TUTOR (b) notes what he tells her (`by: 'b'`);
 * ✓ Check (`reveal`, either player) marks every field right / wrong / missing on both screens.
 *
 * The deal: round `r` of a session plays one of the spec's rounds, picked with a seeded generator (FNV-1a +
 * xorshift32, as the engine's shuffle) from (session id, r, deal) among the rounds no other result of the
 * session has played yet — so nothing repeats until every round was used. A checked / skipped round records
 * its round id (`variant`), and a revealed round shows the one it recorded. Choice / multi options are shuffled
 * from the same seed, so both screens show the same order. Nothing dealt is stored but that id.
 *
 * Pure and parity-tested: the Lab app's `Scenarios.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import type {
  ActivityAction,
  ActivityRole,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ActivityWord,
  GameCategory,
  ScenarioField,
  ScenarioRound,
  ScenarioSpec,
} from './types';

// ------------------------------------------------------------------ constants

/** The longest typed value a form keeps (a number, a time). */
export const SCENARIO_MAX_TEXT = 20;
/** The longest field id an action may name. */
export const SCENARIO_MAX_ID = 40;

export const GAME_CATEGORIES: GameCategory[] = ['social', 'food', 'shopping', 'transport', 'home', 'health', 'services', 'school_work', 'seasons', 'travel', 'drills'];

/** How each category is shown in the picker (life, travel, drills). */
export const GAME_CATEGORY_INFO: Record<GameCategory, { icon: string; zh: string; name: string }> = {
  social: { icon: '👋', zh: '基本交际', name: 'Meeting people' },
  food: { icon: '🍜', zh: '吃饭', name: 'Eating & drinking' },
  shopping: { icon: '🛍', zh: '购物', name: 'Shopping & paying' },
  transport: { icon: '🚇', zh: '交通', name: 'Getting around' },
  home: { icon: '🏠', zh: '住', name: 'Home & housing' },
  health: { icon: '🩺', zh: '健康', name: 'Health' },
  services: { icon: '🏦', zh: '办事', name: 'Errands & services' },
  school_work: { icon: '🎓', zh: '学校和工作', name: 'School & work' },
  seasons: { icon: '🏮', zh: '天气和节日', name: 'Weather & festivals' },
  travel: { icon: '✈️', zh: '旅游', name: 'A trip to China' },
  drills: { icon: '🔢', zh: '练习', name: 'Word & number games' },
};

export type ScenarioVerdict = 'right' | 'wrong' | 'missing';

/** Why a field is wrong, in a few words (the check). */
export const SCENARIO_REASON: Record<Exclude<ScenarioVerdict, 'right'>, string> = {
  missing: 'not filled in',
  wrong: 'not what was said',
};

/**
 * Stars for a round (or anything scored as items right / items total): ★★★ all right, ★★ ≥ 70 %, ★ ≥ 40 %, else none.
 * Generic — every kind that reports `items_right` / `items_total` can use it.
 */
export function starsFor(right: number, total: number): number {
  if (!(total > 0)) return 0;
  if (right >= total) return 3;
  const share = right / total;
  if (share >= 0.7) return 2;
  if (share >= 0.4) return 1;
  return 0;
}

// ------------------------------------------------------------------ the deal

/** A seeded uint32 stream (FNV-1a of the key, then xorshift32) — the same as the engine's shuffle. */
function stream(key: string): () => number {
  let x = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    x ^= key.charCodeAt(i);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  x = x >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

/** Fisher–Yates from a seeded stream (the engine's `seededShuffle`, keyed the same way). */
function shuffle<T>(items: readonly T[], key: string): T[] {
  const out = items.slice();
  const next = stream(key);
  for (let i = out.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

/** What a round deals: which of the spec's rounds (index) and that round with its options in the dealt order. */
export interface ScenarioDeal {
  index: number;
  round: ScenarioRound;
}

/**
 * Deal round `round` of session `sessionId` (deal `deal`): one of the spec's rounds not in `used` (round ids —
 * all of them when every round was used), its choice / multi options shuffled. Deterministic. Null without rounds.
 */
export function scenarioDeal(spec: ScenarioSpec, sessionId: string, round: number, deal = 0, used: readonly string[] = []): ScenarioDeal | null {
  const all = spec.rounds ?? [];
  if (all.length === 0) return null;
  let pool = all.map((_, i) => i).filter((i) => !used.includes(all[i].id));
  if (pool.length === 0) pool = all.map((_, i) => i);
  const key = `${sessionId}:${round}:${deal}`;
  const index = pool[stream(`${key}:scenario`)() % pool.length];
  return { index, round: shuffledRound(all[index], key) };
}

function shuffledRound(r: ScenarioRound, key: string): ScenarioRound {
  return {
    ...r,
    fields: r.fields.map((f) => (f.options && f.options.length > 1 && (f.type === 'choice' || f.type === 'multi') ? { ...f, options: shuffle(f.options, `${key}:${f.id}`) } : f)),
  };
}

/** The round ids the session's results have played (checked or skipped), except round `except`'s. */
export function scenarioUsed(results: readonly ActivityRoundResult[], except = -1): string[] {
  const out: string[] = [];
  for (const r of results) if (r.round !== except && r.variant && !out.includes(r.variant)) out.push(r.variant);
  return out;
}

/**
 * The deal a session's current round plays. While playing: among the rounds no result has played (the round's
 * own earlier result included — a swap after the check deals another); once checked (`reveal`): the round its
 * result recorded, so the answer key is the round that was played.
 */
export function scenarioDealOf(s: Pick<ActivitySession, 'spec' | 'session_id' | 'round' | 'phase' | 'data' | 'results'>): ScenarioDeal | null {
  if (s.spec.kind !== 'scenario') return null;
  const spec = s.spec;
  const key = `${s.session_id}:${s.round}:${s.data.deal ?? 0}`;
  if (s.phase === 'reveal') {
    const v = s.results.find((r) => r.round === s.round)?.variant;
    const index = v ? spec.rounds.findIndex((r) => r.id === v) : -1;
    if (index >= 0) return { index, round: shuffledRound(spec.rounds[index], key) };
  }
  return scenarioDeal(spec, s.session_id, s.round, s.data.deal ?? 0, scenarioUsed(s.results));
}

// ------------------------------------------------------------------ the forms

/** The field `id` of a round (null = none). */
export const scenarioField = (round: ScenarioRound, id: string): ScenarioField | null => round.fields.find((f) => f.id === id) ?? null;

/** A field's right answer as option ids (choice / multi) or one string (number / time). */
export function scenarioAnswerIds(f: ScenarioField): string[] {
  if (Array.isArray(f.answer)) return f.answer.slice();
  if (f.type === 'multi') return f.answer.split(',').filter((x) => x !== '');
  return [f.answer];
}

/** A plain decimal, maybe negative (零下二十五度 → -25). */
const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const DIGITS_RE = /^\d+$/;
const TIME_RE = /^(\d{1,2})[:：](\d{2})$/;

/** "9:05" → "09:05" (24 h); null when it isn't a time of day. */
export function normTime(v: string): string | null {
  const m = TIME_RE.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** A number as compared ('038' → 38, '12.50' → 12.5); null when it isn't a plain decimal. */
export function normNumber(v: string): number | null {
  const t = v.trim();
  if (!NUMBER_RE.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * The canonical form value for `raw` in field `f` (what the room stores), '' to clear, or null when the field
 * can't take it: an option id; a comma list of option ids (in the spec's option order, each once); a number
 * (digits, maybe one decimal point; `digits` fields digits only); a time (stored "HH:MM").
 */
export function scenarioSetValue(f: ScenarioField, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw === '') return '';
  if (raw.length > SCENARIO_MAX_TEXT) return null;
  const opts = f.options ?? [];
  switch (f.type) {
    case 'choice':
      return opts.some((o) => o.id === raw) ? raw : null;
    case 'multi': {
      const ids = raw.split(',');
      if (ids.some((id) => !opts.some((o) => o.id === id))) return null;
      return opts.map((o) => o.id).filter((id) => ids.includes(id)).join(',');
    }
    case 'number':
      if (f.digits) return DIGITS_RE.test(raw) ? raw : null;
      return NUMBER_RE.test(raw) ? raw : null;
    case 'time':
      return normTime(raw);
    default:
      return null;
  }
}

/** Is `value` (a canonical form value) the right answer? '' is never right. */
export function scenarioIsRight(f: ScenarioField, value: string): boolean {
  if (value === '') return false;
  const want = scenarioAnswerIds(f);
  switch (f.type) {
    case 'choice':
      return value === want[0];
    case 'multi': {
      const got = value.split(',').filter((x) => x !== '');
      return got.length === want.length && want.every((id) => got.includes(id));
    }
    case 'number': {
      if (f.digits) return value.trim() === String(want[0] ?? '').trim();
      const a = normNumber(value);
      const b = normNumber(String(want[0] ?? ''));
      return a !== null && b !== null && a === b;
    }
    case 'time': {
      const a = normTime(value);
      return a !== null && a === normTime(String(want[0] ?? ''));
    }
    default:
      return false;
  }
}

/** How a value reads, in all three parts ("大杯 · dà bēi · large", "38 元 · 38 yuán · 38 yuan", "15:30"); null when empty. */
export function scenarioValueWords(f: ScenarioField, value: string | string[]): ActivityWord | null {
  const ids = Array.isArray(value) ? value : f.type === 'multi' ? value.split(',').filter((x) => x !== '') : value === '' ? [] : [value];
  if (ids.length === 0) return null;
  switch (f.type) {
    case 'choice':
    case 'multi': {
      const ws = ids.map((id) => (f.options ?? []).find((o) => o.id === id) ?? { hanzi: id, pinyin: id, english: id });
      return { hanzi: ws.map((x) => x.hanzi).join('、'), pinyin: ws.map((x) => x.pinyin).join(', '), english: ws.map((x) => x.english).join(', ') };
    }
    case 'number': {
      const v = ids[0];
      const u = f.unit;
      return u ? { hanzi: `${v}${u.hanzi}`, pinyin: `${v} ${u.pinyin}`, english: `${v} ${u.english}` } : { hanzi: v, pinyin: v, english: v };
    }
    default: {
      const t = normTime(ids[0]) ?? ids[0];
      return { hanzi: t, pinyin: t, english: t };
    }
  }
}

/** One field of the check. */
export interface ScenarioFieldCheck {
  field: string;
  by: ActivityRole;
  verdict: ScenarioVerdict;
  /** The right answer. */
  want: ActivityWord;
  /** What the form says (null = empty). */
  got: ActivityWord | null;
}

const formGet = (form: Record<string, string> | undefined, id: string) => (form && Object.prototype.hasOwnProperty.call(form, id) && typeof form[id] === 'string' ? form[id] : '');

/** Score both forms against the round, field by field (the round's order): empty → missing; not the answer → wrong. */
export function scenarioChecks(round: ScenarioRound, form: Record<string, string> | undefined): ScenarioFieldCheck[] {
  return round.fields.map((f) => {
    const value = formGet(form, f.id);
    const verdict: ScenarioVerdict = value === '' ? 'missing' : scenarioIsRight(f, value) ? 'right' : 'wrong';
    const want = scenarioValueWords(f, scenarioAnswerIds(f)) ?? { hanzi: '', pinyin: '', english: '' };
    return { field: f.id, by: f.by, verdict, want, got: scenarioValueWords(f, value) };
  });
}

/** One line per field for the result: "杯型 ✓ 大杯" / "一共多少钱 ✗ 48元 — should be 38元". */
export function scenarioDetail(round: ScenarioRound, checks: readonly ScenarioFieldCheck[]): string[] {
  return checks.map((c) => {
    const label = scenarioField(round, c.field)?.label.hanzi ?? c.field;
    if (c.verdict === 'right') return `${label} ✓ ${c.got?.hanzi ?? ''}`;
    if (c.verdict === 'missing') return `${label} ✗ not filled in — ${c.want.hanzi}`;
    return `${label} ✗ ${c.got?.hanzi ?? '—'} — should be ${c.want.hanzi}`;
  });
}

/** How full one side's form is (the other side's "3 / 4 filled in"). */
export function scenarioFilled(round: ScenarioRound, form: Record<string, string> | undefined, by: ActivityRole): { filled: number; total: number } {
  const fields = round.fields.filter((f) => f.by === by);
  return { filled: fields.filter((f) => formGet(form, f.id) !== '').length, total: fields.length };
}

/** Fields right / checked over the session's checked rounds (skipped ones don't count), and the stars they earned. */
export function scenarioTally(results: readonly ActivityRoundResult[]): { right: number; total: number; stars: number; rounds: number } {
  let right = 0;
  let total = 0;
  let stars = 0;
  let rounds = 0;
  for (const r of results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    right += r.items_right ?? 0;
    total += r.items_total;
    stars += starsFor(r.items_right ?? 0, r.items_total);
    rounds++;
  }
  return { right, total, stars, rounds };
}

/** The `scenario` block of the summary (the review page, the homework agent). */
export function scenarioSummary(s: Pick<ActivitySession, 'results'> & { spec: ScenarioSpec }): NonNullable<ActivitySummary['scenario']> {
  const t = scenarioTally(s.results);
  const missed: string[] = [];
  for (const r of s.results) {
    if (r.skipped) continue;
    for (const l of r.detail ?? []) {
      const i = l.indexOf(' ✗');
      if (i > 0 && !missed.includes(l.slice(0, i))) missed.push(l.slice(0, i));
    }
  }
  return { category: s.spec.category, rounds: t.rounds, fields_right: t.right, fields_total: t.total, stars: t.stars, missed };
}

/** "两杯奶茶 Two milk teas: 3/4 right ★★" — a summary line for a checked round. */
export function scenarioRoundLine(spec: ScenarioSpec, r: ActivityRoundResult): string {
  const v = spec.rounds.find((x) => x.id === r.variant);
  const title = v ? `${v.title.hanzi} ${v.title.english}` : `Round ${r.round + 1}`;
  const stars = starsFor(r.items_right ?? 0, r.items_total ?? 0);
  return `${title}: ${r.items_right ?? 0}/${r.items_total ?? 0} right ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`;
}

/**
 * The scenario actions (after the engine's shared controls and `mayAct`): `scenario_set` — a field of this
 * round, on the ACTOR's form (a solo player holds both), a value the field can take, a change — and `reveal`
 * (✓ Check), which marks both forms and shows the check to both.
 */
export function stepScenario(s: ActivitySession, spec: ScenarioSpec, action: ActivityAction, actor: string): ActivitySession | null {
  const d = s.data;
  const form = d.form ?? {};
  switch (action.type) {
    case 'scenario_set': {
      if (s.phase !== 'play' || typeof action.field !== 'string' || action.field.length > SCENARIO_MAX_ID) return null;
      const deal = scenarioDealOf({ ...s, spec });
      const f = deal ? scenarioField(deal.round, action.field) : null;
      if (!f || s.roles[f.by] !== actor) return null;
      const v = scenarioSetValue(f, action.value);
      if (v === null) return null;
      const has = Object.prototype.hasOwnProperty.call(form, f.id);
      if (v === '' ? !has : has && form[f.id] === v) return null;
      const next: Record<string, string> = {};
      for (const [k, x] of Object.entries(form)) if (k !== f.id) next[k] = x;
      if (v !== '') next[f.id] = v;
      return { ...s, data: { ...d, form: next } };
    }
    case 'reveal': {
      if (s.phase !== 'play') return null;
      const deal = scenarioDealOf({ ...s, spec });
      if (!deal) return null;
      const checks = scenarioChecks(deal.round, form);
      const right = checks.filter((c) => c.verdict === 'right').length;
      const result: ActivityRoundResult = {
        round: s.round,
        correct: right === checks.length,
        answer: `${right}/${checks.length}`,
        detail: scenarioDetail(deal.round, checks),
        by: actor,
        items_right: right,
        items_total: checks.length,
        variant: deal.round.id,
      };
      return {
        ...s,
        phase: 'reveal',
        data: { ...d, wrong: checks.filter((c) => c.verdict !== 'right').map((c) => c.field) },
        results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round),
      };
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ validation

const ID_RE = /^[a-z0-9_]{1,30}$/;
const SPEC_ID_RE = /^sc-[a-z0-9-]{1,60}$/;
const STRICT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The card standard's symbol rule for hanzi (TTS reads every symbol): no slashes, brackets, pipes, ellipses or blanks. */
const HANZI_SYMBOLS = /[/\\|()[\]{}（）【】〔〕／｜_]|…|\.\.\.|。。。/;
/** A tone number after a pinyin syllable ("ni3", "Hao3") — "A3" / "B2" (gates, exits) are fine. */
const TONE_NUMBER = /(?:^|[^A-Za-z0-9ü])[A-Za-zü]?[a-zü]+[1-5](?![0-9A-Za-z])/;
const LEVELS = ['beginner', 'elementary', 'intermediate', 'advanced'];

/** Problems with a scenario spec ([] = fine). Run over every registered spec in a unit test. */
export function scenarioSpecProblems(spec: ScenarioSpec): string[] {
  const p: string[] = [];
  const word = (x: ActivityWord | undefined | null, where: string) => {
    if (!x || typeof x !== 'object') {
      p.push(`${where}: missing`);
      return;
    }
    for (const k of ['hanzi', 'pinyin', 'english'] as const) {
      if (typeof x[k] !== 'string' || x[k].trim() === '') p.push(`${where}: needs ${k}`);
    }
    if (typeof x.hanzi === 'string' && HANZI_SYMBOLS.test(x.hanzi)) p.push(`${where}: hanzi "${x.hanzi}" has a symbol the card standard forbids (/ ( ) [ ] | … _)`);
    if (typeof x.pinyin === 'string' && TONE_NUMBER.test(x.pinyin)) p.push(`${where}: pinyin "${x.pinyin}" uses tone numbers`);
  };
  if (!SPEC_ID_RE.test(spec.id ?? '')) p.push(`id "${spec.id}" must look like sc-<slug>`);
  if (spec.kind !== 'scenario') p.push('kind must be scenario');
  for (const k of ['title', 'title_zh', 'topic', 'summary'] as const) if (!spec[k] || !String(spec[k]).trim()) p.push(`needs ${k}`);
  if (!LEVELS.includes(spec.level)) p.push(`unknown level ${spec.level}`);
  if (spec.tutor_role !== 'b') p.push('tutor_role must be b');
  if (!spec.emoji || !spec.emoji.trim()) p.push('needs an emoji');
  if (!GAME_CATEGORIES.includes(spec.category)) p.push(`unknown category ${spec.category}`);
  const travel = spec.category === 'travel';
  if (travel && !(Number.isInteger(spec.travel_step) && (spec.travel_step as number) >= 1 && (spec.travel_step as number) <= 14)) p.push('travel needs travel_step 1–14');
  if (!travel && spec.travel_step !== undefined) p.push('travel_step is only for category travel');
  word(spec.roles?.a, 'roles.a');
  word(spec.roles?.b, 'roles.b');
  if (spec.roles?.a && spec.role_names?.a !== spec.roles.a.english) p.push('role_names.a must be roles.a.english');
  if (spec.roles?.b && spec.role_names?.b !== spec.roles.b.english) p.push('role_names.b must be roles.b.english');
  word(spec.setup?.a, 'setup.a');
  word(spec.setup?.b, 'setup.b');
  for (const side of ['a', 'b'] as const) {
    const ph = spec.phrases?.[side] ?? [];
    if (ph.length < 4 || ph.length > 8) p.push(`phrases.${side}: needs 4–8 (has ${ph.length})`);
    ph.forEach((x, i) => word(x, `phrases.${side}[${i}]`));
  }
  const rounds = spec.rounds ?? [];
  if (rounds.length < 4 || rounds.length > 6) p.push(`needs 4–6 rounds (has ${rounds.length})`);
  const roundIds = new Set<string>();
  rounds.forEach((r, ri) => {
    const at = `round ${r.id || ri + 1}`;
    if (!ID_RE.test(r.id ?? '')) p.push(`${at}: id must be [a-z0-9_]{1,30}`);
    if (roundIds.has(r.id)) p.push(`${at}: id repeated`);
    roundIds.add(r.id);
    word(r.title, `${at} title`);
    const card = r.card ?? [];
    const cons = r.console ?? [];
    if (card.length < 2 || card.length > 6) p.push(`${at}: card needs 2–6 lines (has ${card.length})`);
    if (cons.length < 2 || cons.length > 8) p.push(`${at}: console needs 2–8 lines (has ${cons.length})`);
    card.forEach((l, i) => word(l, `${at} card[${i}]`));
    cons.forEach((l, i) => word(l, `${at} console[${i}]`));
    const fields = r.fields ?? [];
    if (fields.length < 2 || fields.length > 6) p.push(`${at}: needs 2–6 fields (has ${fields.length})`);
    if (!fields.some((f) => f.by === 'a')) p.push(`${at}: needs a field by a (the student)`);
    if (!fields.some((f) => f.by === 'b')) p.push(`${at}: needs a field by b (the tutor)`);
    const fieldIds = new Set<string>();
    fields.forEach((f) => {
      const fa = `${at} field ${f.id}`;
      if (!ID_RE.test(f.id ?? '')) p.push(`${fa}: id must be [a-z0-9_]{1,30}`);
      if (fieldIds.has(f.id)) p.push(`${fa}: id repeated`);
      fieldIds.add(f.id);
      if (f.by !== 'a' && f.by !== 'b') p.push(`${fa}: by must be a or b`);
      word(f.label, `${fa} label`);
      if (f.unit !== undefined) word(f.unit, `${fa} unit`);
      const opts = f.options ?? [];
      switch (f.type) {
        case 'choice':
        case 'multi': {
          if (opts.length < 3 || opts.length > 6) p.push(`${fa}: needs 3–6 options (has ${opts.length})`);
          const oids = new Set<string>();
          opts.forEach((o) => {
            if (!ID_RE.test(o.id ?? '')) p.push(`${fa}: option id "${o.id}" must be [a-z0-9_]{1,30}`);
            if (oids.has(o.id)) p.push(`${fa}: option id ${o.id} repeated`);
            oids.add(o.id);
            word(o, `${fa} option ${o.id}`);
          });
          if (f.type === 'choice' && (typeof f.answer !== 'string' || !oids.has(f.answer))) p.push(`${fa}: answer must be one of its option ids`);
          if (f.type === 'multi') {
            if (!Array.isArray(f.answer) || f.answer.length === 0) p.push(`${fa}: a multi answer is a non-empty list of option ids`);
            else {
              if (new Set(f.answer).size !== f.answer.length) p.push(`${fa}: answer repeats an id`);
              for (const a of f.answer) if (!oids.has(a)) p.push(`${fa}: answer ${a} is not an option`);
            }
          }
          break;
        }
        case 'number':
          if (opts.length) p.push(`${fa}: a number field has no options`);
          if (typeof f.answer !== 'string' || !(f.digits ? DIGITS_RE : NUMBER_RE).test(f.answer)) p.push(`${fa}: answer "${String(f.answer)}" must be ${f.digits ? 'digits' : 'a number'}`);
          else if (f.answer.length > SCENARIO_MAX_TEXT) p.push(`${fa}: answer too long`);
          break;
        case 'time':
          if (opts.length) p.push(`${fa}: a time field has no options`);
          if (typeof f.answer !== 'string' || !STRICT_TIME_RE.test(f.answer)) p.push(`${fa}: answer "${String(f.answer)}" must be HH:MM`);
          break;
        default:
          p.push(`${fa}: unknown type ${String((f as { type?: unknown }).type)}`);
      }
      if (f.digits !== undefined && f.type !== 'number') p.push(`${fa}: digits is only for number fields`);
    });
  });
  return p;
}
