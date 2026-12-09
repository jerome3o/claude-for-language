/**
 * 🧾 Fighting to pay the bill (抢着买单) — the rules (docs/VIDEO_CALLS.md "In-call activities → Paying the bill").
 *
 * Jerome: "for the offering to pay the bill, you could have 3 or 4 things in English that you could say, or
 * kind of strategies or gestures in English, but I don't know the Chinese words for them."
 *
 * The GUEST (a, the student) has a card with the situation, a goal (you pay / they pay and you accept
 * graciously / split it) and 3–4 strategies or gestures in ENGLISH, each with a 💡 to peek at the Chinese. The
 * FRIEND (b, the tutor) plays the other diner from a Chinese console (who they are, their stance, lines to
 * say), ticks each strategy the guest pulled off in Chinese (`bill_tick`) and ends the round with who paid
 * (`bill_end`). The round's ✓ = it ended the way the guest's card wanted; the strategies are counted too.
 *
 * Pure and parity-tested: the Lab app's `PayBill.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import type {
  ActivityAction,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ActivityWord,
  BillPayer,
  BillSituation,
  BillSpec,
  BillStrategy,
} from './types';

export const BILL_PAYERS: BillPayer[] = ['a', 'b', 'aa'];
/** The longest strategy id an action may name. */
export const BILL_MAX_ID = 40;

export const isBillPayer = (v: unknown): v is BillPayer => v === 'a' || v === 'b' || v === 'aa';

export const billStrategy = (spec: Pick<BillSpec, 'strategies'>, id: string): BillStrategy | null => spec.strategies.find((t) => t.id === id) ?? null;

/** The strategies of situation `round`, in the card's order (unknown ids left out). */
export function billStrategies(spec: BillSpec, round: number): BillStrategy[] {
  const out: BillStrategy[] = [];
  for (const id of spec.situations[round]?.strategies ?? []) {
    const t = billStrategy(spec, id);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Who paid, as each side reads it. */
export const BILL_PAYER_TEXT: Record<BillPayer, { guest: string; friend: string; zh: string }> = {
  a: { guest: 'You paid', friend: 'They paid', zh: '他买单了' },
  b: { guest: 'They paid', friend: 'You paid', zh: '我买单了' },
  aa: { guest: 'Split it (AA)', friend: 'Split it (AA)', zh: 'AA制' },
};

/** The payer stored in a result (null = not a bill result / skipped). */
export function billPayerOf(r: Pick<ActivityRoundResult, 'answer' | 'skipped'> | undefined): BillPayer | null {
  if (!r || r.skipped) return null;
  return isBillPayer(r.answer) ? r.answer : null;
}

/** The goal a situation sets, in a few English words ("you pay"). */
export function billGoalWords(goal: BillPayer): string {
  return goal === 'a' ? 'you pay' : goal === 'b' ? 'they pay (accept graciously)' : 'split it (AA)';
}

/** The result's detail: one line per strategy, ✓ when it was pulled off — with its main Chinese line. */
function billDetail(spec: BillSpec, sit: BillSituation, round: number, used: readonly string[], payer: BillPayer): string[] {
  const who = payer === 'a' ? 'the guest paid' : payer === 'b' ? 'the friend paid' : 'split it (AA)';
  const lines = [`In the end ${who} — the goal: ${billGoalWords(sit.goal)}${payer === sit.goal ? ' ✓' : ' ✗'}`];
  for (const t of billStrategies(spec, round)) {
    const main = t.say[0];
    lines.push(`${used.includes(t.id) ? '✓' : '·'} ${t.english}${main ? ` — ${main.hanzi} (${main.pinyin})` : ''}`);
  }
  return lines;
}

/** The summary's line for a round: "🍜 和同事吃饭 (Dinner with a colleague): you paid ✓ · 2/4 strategies in Chinese". */
export function billRoundLine(spec: BillSpec, r: ActivityRoundResult): string {
  const sit = spec.situations[r.round];
  const payer = billPayerOf(r);
  const name = sit ? `${sit.emoji} ${sit.title.hanzi} (${sit.title.english})` : `Round ${r.round + 1}`;
  const who = payer ? BILL_PAYER_TEXT[payer].guest.toLowerCase() : '?';
  return `${name}: ${who}${r.correct ? ' ✓' : ' ✗'} · ${r.items_right ?? 0}/${r.items_total ?? 0} strategies in Chinese`;
}

/** The `bill` block of the summary. `phrases` = the main Chinese line of every strategy pulled off (each once). */
export function billSummary(s: Pick<ActivitySession, 'results'> & { spec: BillSpec }): NonNullable<ActivitySummary['bill']> {
  let rounds = 0;
  let won = 0;
  let used = 0;
  let total = 0;
  const phrases: string[] = [];
  for (const r of s.results) {
    if (r.skipped || !billPayerOf(r)) continue;
    rounds++;
    if (r.correct) won++;
    used += r.items_right ?? 0;
    total += r.items_total ?? 0;
    // The detail has one line per strategy after the first, in the situation's order; ✓ = pulled off.
    const strategies = billStrategies(s.spec, r.round);
    (r.detail ?? []).slice(1).forEach((line, k) => {
      const zh = line.startsWith('✓ ') ? strategies[k]?.say[0]?.hanzi : undefined;
      if (zh && !phrases.includes(zh)) phrases.push(zh);
    });
  }
  return { rounds, won, used, total, phrases };
}

/** The answer key: every strategy of `round` (null = every strategy the game used) with all its Chinese lines. */
export function billKey(spec: BillSpec, round: number | null): BillStrategy[] {
  if (round !== null) return billStrategies(spec, round);
  const out: BillStrategy[] = [];
  spec.situations.forEach((_, i) => {
    for (const t of billStrategies(spec, i)) if (!out.includes(t)) out.push(t);
  });
  return out;
}

/**
 * The bill actions (after the engine's shared controls and `mayAct`), while the round plays:
 * - `bill_tick { strategy, on }` — a strategy of this situation, on / off (no change → refused); kept in the
 *   situation's order;
 * - `bill_end { payer }` — the round ends: who paid, the goal met or not, the strategies pulled off.
 */
export function stepBill(s: ActivitySession, spec: BillSpec, action: ActivityAction): ActivitySession | null {
  if (s.phase !== 'play') return null;
  const sit = spec.situations[s.round];
  if (!sit) return null;
  const d = s.data;
  const used = d.used ?? [];
  const mine = billStrategies(spec, s.round).map((t) => t.id);
  switch (action.type) {
    case 'bill_tick': {
      const id = action.strategy;
      if (typeof id !== 'string' || id.length > BILL_MAX_ID || !mine.includes(id)) return null;
      const on = action.on === true;
      if (on === used.includes(id)) return null;
      const next = mine.filter((x) => (x === id ? on : used.includes(x)));
      return { ...s, data: { ...d, used: next } };
    }
    case 'bill_end': {
      if (!isBillPayer(action.payer)) return null;
      const got = mine.filter((x) => used.includes(x));
      const result: ActivityRoundResult = {
        round: s.round,
        correct: action.payer === sit.goal,
        answer: action.payer,
        detail: billDetail(spec, sit, s.round, got, action.payer),
        by: s.roles.a,
        items_right: got.length,
        items_total: mine.length,
      };
      return { ...s, phase: 'reveal', data: { ...d, used: got }, results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round) };
    }
    default:
      return null;
  }
}

/** Problems with a bill spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateBillSpec(spec: BillSpec): string[] {
  const p: string[] = [];
  const ids = new Set<string>();
  for (const t of spec.strategies) {
    if (!t.id || t.id.length > BILL_MAX_ID || ids.has(t.id)) p.push(`strategy id "${t.id}" is empty, too long or repeated`);
    ids.add(t.id);
    if (!t.english) p.push(`strategy ${t.id}: needs an English line`);
    if (t.say.length === 0 || t.say.some((w) => !w.hanzi || !w.pinyin || !w.english)) p.push(`strategy ${t.id}: needs Chinese lines with pinyin and English`);
  }
  if (spec.situations.length === 0) p.push('bill needs situations');
  spec.situations.forEach((sit, i) => {
    const where = `situation ${i + 1}`;
    if (!sit.title?.hanzi || !sit.scene?.english || !sit.goal_say?.english) p.push(`${where}: needs a title, a scene and a goal`);
    if (!isBillPayer(sit.goal)) p.push(`${where}: unknown goal ${sit.goal}`);
    if (sit.strategies.length < 3 || sit.strategies.length > 4) p.push(`${where}: needs 3–4 strategies`);
    if (new Set(sit.strategies).size !== sit.strategies.length) p.push(`${where}: a strategy twice`);
    for (const id of sit.strategies) if (!ids.has(id)) p.push(`${where}: unknown strategy ${id}`);
    if (!sit.stance?.hanzi || sit.lines.length === 0) p.push(`${where}: the friend needs a stance and lines`);
    if (!(Number.isInteger(sit.amount) && sit.amount > 0)) p.push(`${where}: the bill must be a whole amount`);
  });
  if (spec.guest_phrases.length === 0 || spec.host_phrases.length === 0) p.push('needs phrases for both sides');
  return p;
}

/** For the views: the words of a strategy's main line (null = none). */
export const billMainLine = (t: BillStrategy): ActivityWord | null => t.say[0] ?? null;
