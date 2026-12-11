/**
 * ❓ Twenty questions (猜猜我是谁) — the rules (docs/VIDEO_CALLS.md "In-call activities → Twenty questions").
 *
 * Jerome: "the answerer gets a secret (a person / animal / object / place …); the guesser asks yes / no questions
 * aloud in Chinese; the answerer taps big 是 / 不是 / 不一定 buttons (counter of questions, max 20) and ✓ when
 * guessed; the guesser can type a guess; stars by questions used."
 *
 * A round is one secret, dealt when the round is set up (`twentyPick`, kept in `data.spot`; the result records it in
 * `variant`) — never one the session has played until every one has been. The ANSWERER (b) replies (`twenty_reply`, one question each, at most `max_questions`) and may take
 * the last reply back (`twenty_undo`) or say a spoken guess was right (`twenty_got`). The GUESSER (a) types a guess
 * (`twenty_guess`: right → guessed; wrong → it costs a question, and once over the limit the round is lost) or gives
 * up (`twenty_give_up`). Questions used = replies + wrong guesses + the question that got it. ★★★ in at most 10,
 * ★★ at most 15, ★ any guess within the limit (`twentyStars`) — the round's `items_right` is its stars, of 3.
 *
 * Pure and parity-tested: the Lab app's `Twenty.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import { isHanziAnswerCorrect } from '../lesson/answer-check';
import { seededShuffle } from './engine';
import { wordProblems } from './packWords';
import type { ActivityAction, ActivityRoundResult, ActivitySession, ActivitySummary, TwentyGroup, TwentyReply, TwentySecret, TwentySpec } from './types';

export const TWENTY_REPLIES: TwentyReply[] = ['yes', 'no', 'maybe'];
/** The longest typed guess (characters). */
export const TWENTY_MAX_GUESS = 20;
/** At most this many typed guesses a round (they cost questions anyway). */
export const TWENTY_MAX_GUESSES = 25;

export const isTwentyReply = (v: unknown): v is TwentyReply => v === 'yes' || v === 'no' || v === 'maybe';

/** How each reply reads. */
export const TWENTY_REPLY_TEXT: Record<TwentyReply, { zh: string; pinyin: string; en: string }> = {
  yes: { zh: '是', pinyin: 'shì', en: 'Yes' },
  no: { zh: '不是', pinyin: 'bú shì', en: 'No' },
  maybe: { zh: '不一定', pinyin: 'bù yídìng', en: 'Sort of / it depends' },
};

/** How each group reads (the guesser is told which it is). */
export const TWENTY_GROUP_TEXT: Record<TwentyGroup, { zh: string; pinyin: string; en: string; emoji: string }> = {
  person: { zh: '是一个人', pinyin: 'shì yí gè rén', en: 'It’s a person', emoji: '🧑' },
  animal: { zh: '是一种动物', pinyin: 'shì yì zhǒng dòngwù', en: 'It’s an animal', emoji: '🐾' },
  thing: { zh: '是一个东西', pinyin: 'shì yí gè dōngxi', en: 'It’s a thing', emoji: '📦' },
  place: { zh: '是一个地方', pinyin: 'shì yí gè dìfang', en: 'It’s a place', emoji: '📍' },
};

/**
 * Which secret (index into `spec.secrets`) a round deals: a seeded pick among the secrets no result of the session
 * has played yet (all of them once every one has been played). `v` is the session's version when the round is set
 * up, so a swap / reset / restart deals another secret (the old answerer must not guess their own).
 */
export function twentyPick(spec: Pick<TwentySpec, 'secrets'>, sessionId: string, round: number, v: number, results: readonly ActivityRoundResult[]): number {
  const n = spec.secrets.length;
  if (n === 0) return -1;
  const used = results.map((r) => r.variant).filter((x): x is string => !!x);
  let pool = spec.secrets.map((_, i) => i).filter((i) => !used.includes(spec.secrets[i].id));
  if (pool.length === 0) pool = spec.secrets.map((_, i) => i);
  return seededShuffle(pool, `${sessionId}:${round}:${v}:twenty`)[0];
}

/** The secret on screen (null when none). */
export function twentySecretOf(s: Pick<ActivitySession, 'spec' | 'data'>): TwentySecret | null {
  if (s.spec.kind !== 'twenty') return null;
  return s.spec.secrets[s.data.spot ?? -1] ?? null;
}

/** The secret a result played (its `variant`). */
export function twentySecretOfResult(spec: Pick<TwentySpec, 'secrets'>, r: Pick<ActivityRoundResult, 'variant'>): TwentySecret | null {
  return spec.secrets.find((t) => t.id === r.variant) ?? null;
}

/** Questions used so far: the replies and the wrong guesses. */
export const twentyUsed = (d: Pick<ActivitySession['data'], 'replies' | 'guesses'>) => (d.replies ?? []).length + (d.guesses ?? []).length;

/** ★ for a secret guessed in `questions` questions (0 = not guessed): ≤ 10 ★★★, ≤ 15 ★★, else ★. */
export function twentyStars(questions: number, guessed: boolean): number {
  if (!guessed) return 0;
  if (questions <= 10) return 3;
  if (questions <= 15) return 2;
  return 1;
}

/** The result's question count (0 when not guessed): `answer` is "8" / "lost". */
export function twentyQuestionsOf(r: Pick<ActivityRoundResult, 'answer' | 'correct' | 'skipped'> | undefined): number {
  if (!r || r.skipped || r.correct !== true) return 0;
  const n = Number(r.answer);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function finishRound(s: ActivitySession, secret: TwentySecret, guessed: boolean, questions: number, guesses: readonly string[]): ActivitySession {
  const d = s.data;
  const replies = d.replies ?? [];
  const count = (r: TwentyReply) => replies.filter((x) => x === r).length;
  const stars = twentyStars(questions, guessed);
  const detail = [
    `The secret: ${secret.emoji} ${secret.hanzi} (${secret.pinyin}, ${secret.english})`,
    `${replies.length} question${replies.length === 1 ? '' : 's'} answered — 是 ${count('yes')} · 不是 ${count('no')} · 不一定 ${count('maybe')}`,
  ];
  if (guesses.length > 0) detail.push(`Wrong guesses: ${guesses.join('、')}`);
  const result: ActivityRoundResult = {
    round: s.round,
    correct: guessed,
    answer: guessed ? String(questions) : 'lost',
    detail,
    by: s.roles.a,
    items_right: stars,
    items_total: 3,
    variant: secret.id,
  };
  return { ...s, phase: 'reveal', data: { ...d, guesses: guesses.slice() }, results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round) };
}

/**
 * The twenty actions (after the engine's shared controls and `mayAct`), while the round plays:
 * - `twenty_reply { reply }` — the answerer: one more question answered, while fewer than `max_questions` are used;
 * - `twenty_undo` — the answerer: the last reply taken back;
 * - `twenty_got` — the answerer: a spoken guess was right (that question counts), while within the limit;
 * - `twenty_guess { text }` — the guesser: 1–20 characters; right (the secret or one of its `also`) → guessed; wrong →
 *   kept, it costs a question, and past the limit the round is lost;
 * - `twenty_give_up` — the guesser: the round is lost.
 */
export function stepTwenty(s: ActivitySession, spec: TwentySpec, action: ActivityAction): ActivitySession | null {
  if (s.phase !== 'play') return null;
  const secret = twentySecretOf(s);
  if (!secret) return null;
  const d = s.data;
  const max = spec.max_questions;
  const used = twentyUsed(d);
  const guesses = d.guesses ?? [];
  switch (action.type) {
    case 'twenty_reply':
      if (!isTwentyReply(action.reply) || used >= max) return null;
      return { ...s, data: { ...d, replies: [...(d.replies ?? []), action.reply] } };
    case 'twenty_undo': {
      const replies = d.replies ?? [];
      if (replies.length === 0) return null;
      return { ...s, data: { ...d, replies: replies.slice(0, -1) } };
    }
    case 'twenty_got':
      if (used >= max + 1) return null;
      return finishRound(s, secret, true, used + 1, guesses);
    case 'twenty_guess': {
      if (typeof action.text !== 'string') return null;
      const text = action.text.trim();
      if (!text || Array.from(text).length > TWENTY_MAX_GUESS || used > max || guesses.length >= TWENTY_MAX_GUESSES) return null;
      if (isHanziAnswerCorrect(text, secret.hanzi, secret.also ?? [])) return finishRound(s, secret, true, used + 1, guesses);
      const next = [...guesses, text];
      if (used + 1 > max) return finishRound(s, secret, false, 0, next);
      return { ...s, data: { ...d, guesses: next } };
    }
    case 'twenty_give_up':
      return finishRound(s, secret, false, 0, guesses);
    default:
      return null;
  }
}

/** The summary's line for a round: "🐼 熊猫 (panda): guessed in 8 questions ✓" / "… not guessed ✗". */
export function twentyRoundLine(spec: TwentySpec, r: ActivityRoundResult): string {
  const secret = twentySecretOfResult(spec, r);
  const name = secret ? `${secret.emoji} ${secret.hanzi} (${secret.english})` : `Round ${r.round + 1}`;
  const n = twentyQuestionsOf(r);
  return r.correct ? `${name}: guessed in ${n} question${n === 1 ? '' : 's'} ✓` : `${name}: not guessed ✗`;
}

/** The `twenty` block of the summary. */
export function twentySummary(s: Pick<ActivitySession, 'results'> & { spec: TwentySpec }): NonNullable<ActivitySummary['twenty']> {
  let rounds = 0;
  let won = 0;
  let questions = 0;
  const secrets: string[] = [];
  for (const r of s.results) {
    if (r.skipped) continue;
    rounds++;
    const secret = twentySecretOfResult(s.spec, r);
    if (r.correct) {
      won++;
      questions += twentyQuestionsOf(r);
    }
    if (secret) secrets.push(`${secret.hanzi} ${r.correct ? '✓' : '✗'}`);
  }
  return { rounds, won, questions, secrets };
}

const ID = /^[a-z0-9_]{1,30}$/;
const GROUPS: TwentyGroup[] = ['person', 'animal', 'thing', 'place'];

/** Problems with a twenty spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateTwentySpec(spec: TwentySpec): string[] {
  const p: string[] = [];
  if (!spec.emoji) p.push('twenty needs an emoji');
  if (!(Number.isInteger(spec.max_questions) && spec.max_questions >= 5 && spec.max_questions <= 30)) p.push('max_questions must be a whole number 5–30');
  if (spec.secrets.length < 3) p.push('twenty needs at least 3 secrets');
  const ids = new Set<string>();
  spec.secrets.forEach((t, i) => {
    const where = `secret ${i + 1}`;
    if (!ID.test(t.id) || ids.has(t.id)) p.push(`${where}: id "${t.id}" is bad or repeated`);
    ids.add(t.id);
    if (!t.emoji) p.push(`${where}: needs an emoji`);
    if (!GROUPS.includes(t.group)) p.push(`${where}: unknown group ${t.group}`);
    p.push(...wordProblems(t, where));
    if (t.facts.length < 2 || t.facts.length > 4) p.push(`${where}: needs 2–4 facts`);
    t.facts.forEach((w, k) => p.push(...wordProblems(w, `${where} fact ${k + 1}`)));
    for (const a of t.also ?? []) if (!a || a === t.hanzi) p.push(`${where}: an empty or repeated "also"`);
  });
  if (new Set(spec.secrets.map((t) => t.hanzi)).size !== spec.secrets.length) p.push('twenty: a secret twice');
  if (spec.patterns.length < 4) p.push('twenty needs at least 4 question patterns');
  spec.patterns.forEach((w, k) => p.push(...wordProblems(w, `pattern ${k + 1}`)));
  return p;
}
