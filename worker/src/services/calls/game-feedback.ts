/**
 * 🎲 Game feedback (docs/VIDEO_CALLS.md "🎲 Game feedback: a quick ✓ now, the details after the call";
 * shared/call-activities/gameFeedback.ts).
 *
 * - `recordGameRound`: the student's device sends one finished round — what his own mic heard him say in Chinese, a
 *   typed answer, his English stretches. The Chinese gets ONE Jev read (`instantFeedback`, surface `coach_check`, a
 *   ROUTER — docs/INSTANT_FEEDBACK.md): `clean` → ✓ "Good — move on" and the item is kept as fine; anything else (or no
 *   Jev) → ● and the item waits for the later feedback. English always waits. Never in the way of the game: the device
 *   doesn't wait for this to go on, and a failure is just no chip.
 * - `runGameFeedback`: the call queue's `game_feedback` job — every waiting item of the call in ONE `structuredCall`
 *   (Sonnet, forced tool, thinking off; the E2E stand-in FIRST when E2E_TEST_MODE): natural or not, a more natural way to
 *   say it (hanzi; pinyin by the app's own word-joined helper with 一 / 不 tone changes), one short hint, and for English
 *   how to say it in Chinese. The text is a live transcript (and maybe background noise): the model is told so — "heard
 *   as …", never nitpick what may be a mishearing.
 * - `listGameFeedback`: the lesson's items for the call review page (the student and his tutor — requireCall).
 *
 * Privacy: the text stays in the app (D1, the two people of the call); analytics get ids / counts / enums only.
 */
import type { Env, CallProcessingMessage } from '../../types';
import {
  GAME_FEEDBACK_BATCH,
  GAME_FEEDBACK_LIMITS,
  gameRoundVerdict,
  type GameFeedbackItem,
  type GameFeedbackKind,
  type GameFeedbackStatus,
  type GameRoundVerdict,
} from '@shared/call-activities';
import { generateId } from '../cards';
import { instantFeedback } from '../instant-feedback';
import { structuredCall } from '../structured-call';
import { SONNET_MODEL } from '../models';
import { appPinyin } from '../answer-check';
import { trackServer } from '../analytics/server-events';

const HAN = /\p{Script=Han}/u;
const cps = (s: string) => Array.from(s);
const str = (v: unknown, max: number) => (typeof v === 'string' ? cps(v.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '');

export interface GameRoundInput {
  session_id: string;
  activity_id: string;
  activity_title: string;
  round: number;
  round_title: string;
  /** His Chinese speech during the round (his own mic) + a typed answer. */
  heard: string;
  /** His English stretches in the round (kept flags). */
  english: string[];
}

/** A request body → the round, or a problem (400). */
export function pickGameRound(raw: unknown): { round: GameRoundInput } | { problem: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const L = GAME_FEEDBACK_LIMITS;
  const session_id = str(b.session_id, 80);
  const activity_id = str(b.activity_id, 120);
  if (!session_id || !activity_id) return { problem: 'session_id and activity_id are required' };
  const round = typeof b.round === 'number' && Number.isInteger(b.round) && b.round >= 0 && b.round < 1000 ? b.round : -1;
  if (round < 0) return { problem: 'round must be a whole number' };
  const heardRaw = str(b.heard, L.heard);
  const heard = HAN.test(heardRaw) ? heardRaw : '';
  const english = Array.isArray(b.english) ? b.english.map((e) => str(e, L.english)).filter(Boolean).slice(0, L.englishItems) : [];
  return { round: { session_id, activity_id, activity_title: str(b.activity_title, L.title), round, round_title: str(b.round_title, L.title), heard, english } };
}

export interface GameRoundOutcome {
  verdict: GameRoundVerdict;
  /** Items now waiting for the later feedback. */
  waiting: number;
}

/** One finished round from the student's device (see the file comment). Never throws on Jev trouble. */
/** `call.inPerson`: 🤝 an in-person game — `call.id` is the game's id (its items are kept under it; the job is told so). */
export async function recordGameRound(env: Env, call: { id: string; lesson_id?: string | null; inPerson?: boolean }, userId: string, r: GameRoundInput): Promise<GameRoundOutcome> {
  let route: 'clean' | 'flagged' | 'unsure' | null = null;
  if (r.heard) {
    try {
      const out = await instantFeedback(env, { surface: 'coach_check', answer: r.heard, input: 'spoken' });
      route = out.result?.route ?? null;
    } catch (err) {
      console.warn('[game-feedback] instant read failed:', err instanceof Error ? err.message : err);
    }
  }
  const verdict = gameRoundVerdict(route, !!r.heard, r.english.length);
  const rows: { key: string; kind: GameFeedbackKind; heard: string; status: GameFeedbackStatus }[] = [];
  if (r.heard) rows.push({ key: `${r.session_id}:${r.round}:speech`, kind: 'speech', heard: r.heard, status: route === 'clean' ? 'clean' : 'pending' });
  r.english.forEach((e, i) => rows.push({ key: `${r.session_id}:${r.round}:en:${i}`, kind: 'english', heard: e, status: 'pending' }));
  if (rows.length) {
    const sql = `INSERT INTO call_game_feedback (id, call_id, lesson_id, user_id, item_key, session_id, activity_id, activity_title, round, round_title, kind, heard, route, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, item_key) DO UPDATE SET heard = excluded.heard, route = excluded.route, status = excluded.status, claim = NULL,
         natural = NULL, better_hanzi = NULL, better_pinyin = NULL, better_english = NULL, hint = NULL, resolved_at = NULL, updated_at = datetime('now')`;
    await env.DB.batch(rows.map((row) => env.DB.prepare(sql).bind(
      generateId(), call.id, call.lesson_id ?? null, userId, row.key, r.session_id, r.activity_id, r.activity_title, r.round, r.round_title, row.kind, row.heard,
      row.kind === 'speech' ? route ?? 'none' : null, row.status,
    )));
  }
  const waiting = rows.filter((x) => x.status === 'pending').length;
  // A safety net: the room queues the job when the game ends; this catches a round that arrives after it.
  if (waiting > 0) {
    try {
      await env.CALL_QUEUE.send({ kind: 'game_feedback', callId: call.id, ...(call.inPerson ? { inPerson: true } : {}) } satisfies CallProcessingMessage, { delaySeconds: 600 });
    } catch (err) {
      console.warn('[game-feedback] enqueue failed:', err instanceof Error ? err.message : err);
    }
  }
  return { verdict, waiting };
}

interface Row {
  id: string;
  call_id: string;
  activity_id: string;
  activity_title: string;
  round: number;
  round_title: string;
  kind: GameFeedbackKind;
  heard: string;
  status: GameFeedbackStatus;
  natural: number | null;
  better_hanzi: string | null;
  better_pinyin: string | null;
  better_english: string | null;
  hint: string | null;
  created_at: string;
}

const toItem = (r: Row): GameFeedbackItem => ({
  id: r.id,
  call_id: r.call_id,
  activity_id: r.activity_id,
  activity_title: r.activity_title,
  round: r.round,
  round_title: r.round_title,
  kind: r.kind,
  heard: r.heard,
  status: r.status,
  natural: r.natural === null ? null : r.natural === 1,
  better_hanzi: r.better_hanzi,
  better_pinyin: r.better_pinyin,
  better_english: r.better_english,
  hint: r.hint,
  created_at: r.created_at,
});

/** The lesson's game feedback (its calls), oldest first. */
export async function listGameFeedback(db: D1Database, callIds: string[]): Promise<GameFeedbackItem[]> {
  if (callIds.length === 0) return [];
  const rows = await db
    .prepare(
      `SELECT id, call_id, activity_id, activity_title, round, round_title, kind, heard, status, natural, better_hanzi, better_pinyin, better_english, hint, created_at
         FROM call_game_feedback WHERE call_id IN (${callIds.map(() => '?').join(',')}) ORDER BY created_at, session_id, round, kind DESC, item_key LIMIT 200`,
    )
    .bind(...callIds)
    .all<Row>();
  return (rows.results ?? []).map(toItem);
}

// ------------------------------------------------------------------ the later feedback (call queue job)

export interface FeedbackAnswer {
  id: string;
  natural: boolean;
  better_hanzi: string;
  better_english: string;
  hint: string;
}

export const GAME_FEEDBACK_SYSTEM = `You give a Mandarin learner short feedback after games he played with his tutor in a video call.
Each item is either SPEECH — what his microphone's live transcription heard him say in Chinese during a game round — or ENGLISH — something he said in English during the round instead of Chinese.
The text is an automatic live transcript, possibly with background noise: treat it as "heard as …". Never correct what is most likely a mishearing (a same-sounding character, a dropped particle, odd punctuation); judge what he most likely said.
For SPEECH: natural = true when a native speaker would say it that way in that situation (small slips a listener would not notice count as natural); then better_hanzi = "" unless a clearly more natural way exists. When not natural: better_hanzi = ONE more natural way to say what he meant, in simplified characters, kept close to his words; hint = one short plain sentence (under 15 words) on the one thing to change.
For ENGLISH: natural = false; better_hanzi = how to say it naturally in Chinese, short, as he would say it in that game; hint = a short note if useful, else "".
better_english = a short English gloss of better_hanzi ("" when better_hanzi is ""). No pinyin, no slashes or brackets in better_hanzi. Keep everything brief and kind. Answer for every item id with the give_feedback tool.`;

/**
 * 🤝 In person: ONE phone (the learner's) heard the whole game — him, the other player (usually a Chinese speaker) and the
 * room. The same task, with that said up front.
 */
export const GAME_FEEDBACK_SYSTEM_IN_PERSON = GAME_FEEDBACK_SYSTEM.replace(
  'after games he played with his tutor in a video call.',
  'after games he played in person with someone, side by side on two phones.',
).replace(
  'The text is an automatic live transcript, possibly with background noise:',
  'ONE phone heard the whole game: the text may include the other player (often a native speaker), other people nearby and background noise, all in one transcript. Judge only what the learner most likely said; when a SPEECH item reads like the other player or the room rather than him, treat it as natural (natural = true, better_hanzi = ""). ENGLISH items may also be someone else or noise: if it is unlikely to be him asking for help, keep the hint short and neutral. The text is an automatic live transcript:',
);

const TOOL = {
  name: 'give_feedback',
  description: 'Feedback for every item.',
  input_schema: {
    type: 'object' as const,
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            natural: { type: 'boolean' },
            better_hanzi: { type: 'string' },
            better_english: { type: 'string' },
            hint: { type: 'string' },
          },
          required: ['id', 'natural', 'better_hanzi', 'better_english', 'hint'],
        },
      },
    },
    required: ['items'],
  },
};

/** The user turn: the items in order, with their game and round. */
export function gameFeedbackPrompt(items: Pick<Row, 'id' | 'kind' | 'heard' | 'activity_title' | 'round_title' | 'round'>[]): string {
  return items
    .map((it) => `- id ${it.id} · ${it.kind === 'english' ? 'ENGLISH' : 'SPEECH'} · game "${it.activity_title}", round ${it.round + 1}${it.round_title ? ` (${it.round_title})` : ''}\n  heard as: ${it.heard}`)
    .join('\n');
}

const BAD_HANZI = /[/()（）[\]【】|…_]/;

/** The tool input → one cleaned answer per known id (unknown ids dropped; a missing one throws so it is retried). */
export function validateFeedback(input: unknown, ids: readonly string[]): FeedbackAnswer[] {
  const list = (input as { items?: unknown })?.items;
  if (!Array.isArray(list)) throw new Error('items must be an array');
  const byId = new Map<string, FeedbackAnswer>();
  for (const raw of list) {
    const o = (raw ?? {}) as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id : '';
    if (!ids.includes(id)) continue;
    const better = str(o.better_hanzi, 120);
    byId.set(id, {
      id,
      natural: o.natural === true,
      better_hanzi: better && HAN.test(better) && !BAD_HANZI.test(better) ? better : '',
      better_english: str(o.better_english, 160),
      hint: str(o.hint, 200),
    });
  }
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new Error(`no answer for ${missing.length} item(s)`);
  return ids.map((id) => byId.get(id)!);
}

/**
 * E2E_TEST_MODE: a deterministic stand-in — English → a Chinese line; speech with 乱 or 吧 → not natural with a fixed
 * better way; anything else natural.
 */
export function fakeGameFeedback(items: Pick<Row, 'id' | 'kind' | 'heard'>[]): FeedbackAnswer[] {
  return items.map((it) => {
    if (it.kind === 'english') return { id: it.id, natural: false, better_hanzi: '这个用中文怎么说？', better_english: 'How do you say this in Chinese?', hint: 'Ask in Chinese — 用中文问。' };
    if (it.heard.includes('乱') || it.heard.includes('吧')) return { id: it.id, natural: false, better_hanzi: '我们一起去吃饭吧。', better_english: "Let's go and eat together.", hint: 'Put 一起 before the verb.' };
    return { id: it.id, natural: true, better_hanzi: '', better_english: '', hint: '' };
  });
}

export interface GameFeedbackDeps {
  call?: (items: Row[]) => Promise<FeedbackAnswer[]>;
}

/**
 * The call queue's `game_feedback` job: claim every waiting item of the call (at most GAME_FEEDBACK_BATCH), ONE model
 * call, write the answers. A failure marks them `failed` (the review page says so) — never throws. Items left `working`
 * by a run that died are picked up again by a later run after 15 minutes.
 */
export async function runGameFeedback(env: Env, callId: string, deps: GameFeedbackDeps = {}, opts: { inPerson?: boolean } = {}): Promise<{ done: number; failed: number }> {
  const claim = generateId();
  await env.DB
    .prepare(
      `UPDATE call_game_feedback SET status = 'working', claim = ?, updated_at = datetime('now')
         WHERE id IN (SELECT id FROM call_game_feedback WHERE call_id = ? AND (status = 'pending' OR (status = 'working' AND updated_at < datetime('now', '-15 minutes'))) ORDER BY created_at LIMIT ?)`,
    )
    .bind(claim, callId, GAME_FEEDBACK_BATCH)
    .run();
  const rows = (await env.DB
    .prepare(`SELECT id, call_id, activity_id, activity_title, round, round_title, kind, heard, status, natural, better_hanzi, better_pinyin, better_english, hint, created_at FROM call_game_feedback WHERE claim = ? AND status = 'working'`)
    .bind(claim)
    .all<Row>()).results ?? [];
  if (rows.length === 0) return { done: 0, failed: 0 };
  const started = Date.now();
  let answers: FeedbackAnswer[] | null = null;
  try {
    if (deps.call) answers = await deps.call(rows);
    else if (env.E2E_TEST_MODE === 'true') answers = fakeGameFeedback(rows);
    else {
      const ids = rows.map((r) => r.id);
      answers = await structuredCall({
        apiKey: env.ANTHROPIC_API_KEY,
        model: SONNET_MODEL,
        system: opts.inPerson ? GAME_FEEDBACK_SYSTEM_IN_PERSON : GAME_FEEDBACK_SYSTEM,
        user: gameFeedbackPrompt(rows),
        tool: TOOL,
        maxTokens: 400 + 160 * rows.length,
        attempts: 3,
        timeoutMs: 60_000,
        validate: (input) => validateFeedback(input, ids),
      });
    }
  } catch (err) {
    console.error('[game-feedback] model call failed:', err instanceof Error ? err.message : err);
  }
  if (!answers) {
    await env.DB.prepare(`UPDATE call_game_feedback SET status = 'failed', claim = NULL, updated_at = datetime('now') WHERE claim = ?`).bind(claim).run();
    void trackServer('server.game_feedback', { items: rows.length, ok: false, ms: Date.now() - started }, { env, userId: null });
    return { done: 0, failed: rows.length };
  }
  const byId = new Map(answers.map((a) => [a.id, a]));
  await env.DB.batch(rows.map((r) => {
    const a = byId.get(r.id)!;
    const natural = r.kind === 'english' ? null : a.natural ? 1 : 0;
    const better = a.better_hanzi || null;
    return env.DB
      .prepare(`UPDATE call_game_feedback SET status = 'done', claim = NULL, natural = ?, better_hanzi = ?, better_pinyin = ?, better_english = ?, hint = ?, updated_at = datetime('now') WHERE id = ? AND claim = ?`)
      .bind(natural, better, better ? appPinyin(better) : null, better ? a.better_english || null : null, a.hint || null, r.id, claim);
  }));
  void trackServer('server.game_feedback', { items: rows.length, ok: true, ms: Date.now() - started }, { env, userId: null });
  return { done: rows.length, failed: 0 };
}
