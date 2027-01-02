/**
 * 💬 Context mode's scenes (an experiment; rules in shared/context-scene, docs/STUDY_SESSION.md "Context mode"): short
 * two-person conversations in which a note's word is said, with a picture of the situation; up to SCENES_PER_CARD a note,
 * the next one written once he has met the last (`nextScene`).
 *
 * Only accounts with a running trial (`context_mode_trials`, migration 0205) get any. Written ahead: the hourly cron
 * (`runContextSceneCron`) picks the listening cards coming up in the next SCENE_DAYS_AHEAD days and queues them on
 * sentence-set-queue; a device whose session has cards without one asks for them, and a ⚡ bump does (`ensureScenes`). One job = one Sonnet call,
 * checked by `sceneProblems` (the model sees what was wrong and tries again), the pinyin check, then the picture goes
 * to the lesson-picture queue (services/lesson-images.ts, by prompt hash) and the lines' clips to tts-queue.
 */
import {
  SCENE_DAYS_AHEAD, SCENE_LINE_MAX_HAN, SCENE_MAX_LINES, SCENE_MIN_LINES, SCENE_WAIT_MS, SCENES_PER_CARD, readSceneId, sceneId, sceneLessonSpec, sceneProblems, sceneWordOf,
  type ContextScene, type SceneText,
} from '@shared/context-scene';
import { chinesePunctuation } from '@shared/chinese/punctuation';
import { lessonImageHash, ensureLessonImages, normalizeImagePrompt } from './lesson-images';
import { fakeNoteImage } from './note-images';
import { lessonClipsForUser, makeClips, type ClipsRun, type EnsureClip } from './lesson-audio';
import { checkGeneratedSentencesPinyin } from './sentence-pinyin';
import { pinyinSources } from './pinyin-check';
import { sampleKnownWords } from './claude-agent/learner';
import { computeStudyQueue, loadStudyQueueInputs, type StudyQueueInputs } from './study-queue';
import { structuredCall, type StructuredCallOptions } from './structured-call';
import { SONNET_MODEL } from './models';
import type { Env } from '../types';

const DAY_MS = 86_400_000;
/** Scenes one cron run queues (each ~25 s, two at a time): few, so a card he adds meanwhile isn't stuck behind them. */
export const SCENES_PER_RUN = 8;
/** The same when they are asked for by hand (MCP `prepare_context_dialogues`). */
const SCENES_PER_PREPARE = 60;
/** The most scenes one account's trial may have (about 8 cents each). */
export const SCENES_MAX = 600;
/** Of those, the last ones are only for cards a device asks for: the cron once used them all up and new cards got none. */
export const SCENES_KEPT_FOR_ASKED = 100;
export const SCENE_MAX_ATTEMPTS = 3;
/** The first failure is tried again after this; a second one waits for the hourly run. */
const RETRY_AFTER_S = 10;
/** The API was too busy to answer: not the scene's fault, so it isn't counted; asked again after this, at most so often. */
const BUSY_RETRY_S = 20;
const BUSY_RETRIES = 15;
/** A pending scene older than this was lost (its message dropped): queued again. */
const PENDING_STALE = "datetime('now', '-60 minutes')";

export interface ContextSceneMessage {
  kind: 'context_scene';
  noteId: string;
  /** Which of the note's scenes (absent = the first). */
  n?: number;
  /** Written again: what was wrong with the last one. */
  wish?: string;
  /** How often the API has been too busy for it. */
  busy?: number;
}

export interface SceneAudioMessage {
  kind: 'scene_audio';
  scene_id: string;
  attempt?: number;
}

// ---------------------------------------------------------------- who, and which cards

export interface ContextTrial {
  active: boolean;
  ends_at: string | null;
}

/** E2E: every account has a trial. */
export async function contextTrial(env: Pick<Env, 'DB' | 'E2E_TEST_MODE'>, userId: string): Promise<ContextTrial> {
  if (env.E2E_TEST_MODE === 'true') return { active: true, ends_at: null };
  const row = await env.DB.prepare("SELECT ends_at, ends_at > datetime('now') AS active FROM context_mode_trials WHERE user_id = ?")
    .bind(userId).first<{ ends_at: string; active: number }>();
  return { active: row?.active === 1, ends_at: row?.ends_at ?? null };
}

/**
 * The notes whose LISTENING card he will meet by `untilMs`, soonest first: everything due by then, then the new ones the
 * daily budget would bring in over those days (today's allocation with the days' budgets and deck caps added up).
 */
export function upcomingListeningNotes(inputs: StudyQueueInputs, untilMs: number): string[] {
  const days = Math.max(1, Math.ceil((untilMs - inputs.nowMs) / DAY_MS));
  const due = inputs.cards
    .filter((c) => c.card_type === 'audio_to_hanzi' && c.queue !== 0 && !inputs.held.has(c.id) && c.due_ms !== null && c.due_ms <= untilMs)
    .sort((a, b) => a.due_ms! - b.due_ms!);
  const ahead = computeStudyQueue({
    ...inputs,
    pauseOver: null,
    budget: { new_cards_per_day: inputs.budget.new_cards_per_day * days, secondary_cards_per_day: inputs.budget.secondary_cards_per_day * days },
    decks: inputs.decks.map((d) => ({ ...d, cap_primary: d.cap_primary * days, cap_secondary: (d.cap_secondary ?? 0) * days })),
  }).due.filter((c) => c.card_type === 'audio_to_hanzi' && c.queue === 0);
  return [...new Set([...due, ...ahead].map((c) => c.note_id))];
}

interface SceneRow {
  n: number;
  word: string;
  status: string;
  updated_at: string;
  stale: number;
}

/** From its second scene on, a review this soon after the newest was written was still the one before it (same day, same scene). */
const SAME_SHOWING_H = 4;

/**
 * Which scene of a card to write now (null = none): the first when it has none, a lost one again, and with `more` the
 * next one once he has met the newest (`lastReview` = the listening card's, UTC like the rows' times).
 */
export function nextScene(rows: SceneRow[], hanzi: string, lastReview: string | null, more: boolean): number | null {
  const fit = rows.filter((r) => r.word === hanzi);
  const pending = fit.find((r) => r.status === 'pending');
  if (pending) return pending.stale ? pending.n : null;
  const free = Array.from({ length: SCENES_PER_CARD }, (_, i) => i + 1).find((n) => !fit.some((r) => r.n === n)) ?? null;
  const ready = fit.filter((r) => r.status === 'ready');
  if (!ready.length) return fit.length ? null : free;
  if (!more || !lastReview) return null;
  const ms = (t: string) => Date.parse(`${t.replace(' ', 'T')}Z`);
  const newest = Math.max(...ready.map((r) => ms(r.updated_at)));
  return ms(lastReview) > newest + (ready.length > 1 ? SAME_SHOWING_H * 3_600_000 : 0) ? free : null;
}

/** Of these notes of the user's, the scenes to write now, in the order given. */
async function scenesWanted(db: D1Database, userId: string, noteIds: string[], more: boolean): Promise<Array<{ noteId: string; n: number }>> {
  const wanted = new Map<string, number>();
  for (let i = 0; i < noteIds.length; i += 80) {
    const chunk = noteIds.slice(i, i + 80);
    const { results } = await db.prepare(
      `SELECT n.id, n.hanzi, s.n, s.word, s.status, s.updated_at, s.updated_at < ${PENDING_STALE} AS stale,
              (SELECT datetime(MAX(r.reviewed_at)) FROM cards c JOIN review_events r ON r.card_id = c.id
                WHERE c.note_id = n.id AND c.card_type = 'audio_to_hanzi') AS last_review
         FROM notes n JOIN decks d ON d.id = n.deck_id LEFT JOIN context_dialogues s ON s.note_id = n.id
        WHERE d.user_id = ? AND n.id IN (${chunk.map(() => '?').join(',')})`,
    ).bind(userId, ...chunk).all<{ id: string; hanzi: string; last_review: string | null } & SceneRow>();
    for (const id of chunk) {
      const rows = (results ?? []).filter((r) => r.id === id);
      const n = rows.length ? nextScene(rows.filter((r) => r.n !== null), rows[0].hanzi, rows[0].last_review, more) : null;
      if (n) wanted.set(id, n);
    }
  }
  return noteIds.flatMap((noteId) => (wanted.has(noteId) ? [{ noteId, n: wanted.get(noteId)! }] : []));
}

/** The scenes with these ids (a note's id = its first) that the user has. */
async function scenesNamed(db: D1Database, userId: string, ids: string[]): Promise<Array<{ noteId: string; n: number }>> {
  if (!ids.length) return [];
  const { results } = await db.prepare(
    `SELECT n.id FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = ? AND n.id IN (${ids.map(() => '?').join(',')})`,
  ).bind(userId, ...ids.map((id) => readSceneId(id).noteId)).all<{ id: string }>();
  const own = new Set((results ?? []).map((r) => r.id));
  return ids.map(readSceneId).filter((s) => own.has(s.noteId) && s.n <= SCENES_PER_CARD);
}

/**
 * Queue the scenes these notes lack (at most `limit`, and `most` for the account); `more` = also the next one of a card
 * whose newest he has met. `again` = these scenes (by id) written anew, `wish` = what was wrong. E2E writes them at once.
 */
export async function ensureScenes(
  env: Env, userId: string, noteIds: string[], limit = SCENES_PER_RUN,
  { again = false, wish, more = false, most = SCENES_MAX }: { again?: boolean; wish?: string; more?: boolean; most?: number } = {},
): Promise<number> {
  const have = await env.DB.prepare('SELECT COUNT(*) AS n FROM context_dialogues WHERE user_id = ?').bind(userId).first<{ n: number }>();
  const room = again ? limit : Math.min(limit, most - (have?.n ?? 0));
  if (room <= 0) {
    console.warn('[context-scenes] no room for more conversations', { have: have?.n, most });
    return 0;
  }
  const ids = [...new Set(noteIds)];
  const wanted = (again ? await scenesNamed(env.DB, userId, ids) : await scenesWanted(env.DB, userId, ids, more)).slice(0, room);
  let queued = 0;
  for (const { noteId, n } of wanted) {
    // A ⚡ and the phone's own ask come at the same moment: only the one that changes the row queues it.
    const claimed = await env.DB.prepare(
      `INSERT INTO context_dialogues (id, note_id, n, user_id, word) SELECT ?4, id, ?5, ?2, hanzi FROM notes WHERE id = ?1
       ON CONFLICT(id) DO UPDATE SET status = 'pending', word = excluded.word, updated_at = datetime('now'),
         attempts = CASE WHEN context_dialogues.word = excluded.word AND ?3 = 0 THEN context_dialogues.attempts ELSE 0 END
       WHERE ?3 = 1 OR context_dialogues.word != excluded.word OR (context_dialogues.status = 'pending' AND context_dialogues.updated_at < ${PENDING_STALE})`,
    ).bind(noteId, userId, again ? 1 : 0, sceneId(noteId, n), n).run();
    if (!claimed.meta.changes) continue;
    queued++;
    const msg: ContextSceneMessage = { kind: 'context_scene', noteId, ...(n > 1 ? { n } : {}), ...(wish ? { wish } : {}) };
    if (env.E2E_TEST_MODE === 'true') await runSceneJob(env, msg);
    else await env.SENTENCE_SET_QUEUE.send(msg);
  }
  return queued;
}

/** Of these notes, the ones whose conversation is being written now or is there to be fetched: a device waits for them. */
export async function scenesComing(db: D1Database, userId: string, noteIds: string[]): Promise<string[]> {
  if (!noteIds.length) return [];
  const { results } = await db.prepare(
    `SELECT DISTINCT s.note_id FROM context_dialogues s JOIN notes n ON n.id = s.note_id
      WHERE s.user_id = ? AND s.note_id IN (${noteIds.map(() => '?').join(',')}) AND s.word = n.hanzi
        AND (s.status = 'ready' OR (s.status = 'pending' AND s.updated_at > datetime('now', '-${SCENE_WAIT_MS / 1000} seconds')))`,
  ).bind(userId, ...noteIds).all<{ note_id: string }>();
  return (results ?? []).map((r) => r.note_id);
}

/** He put these words into today's session (⚡): their conversations are wanted now. Never throws. */
export async function scenesForBumps(env: Env, userId: string, noteIds: string[]): Promise<void> {
  try {
    if (noteIds.length && (await contextTrial(env, userId)).active) await ensureScenes(env, userId, noteIds, 20, { more: true });
  } catch (err) {
    console.error('[context-scenes] bumped cards not queued', err instanceof Error ? err.message : err);
  }
}

async function upcomingFor(db: D1Database, userId: string, endsAt: string | null, nowMs: number): Promise<string[]> {
  const until = Math.min(nowMs + SCENE_DAYS_AHEAD * DAY_MS, endsAt ? Date.parse(`${endsAt.replace(' ', 'T')}Z`) : Infinity);
  return upcomingListeningNotes(await loadStudyQueueInputs(db, userId, { nowMs }), until);
}

/** The same for one account at once (MCP `prepare_context_dialogues`): how many cards are coming up, how many were queued. */
export async function prepareScenes(env: Env, userId: string, nowMs = Date.now()): Promise<{ upcoming: number; queued: number }> {
  const trial = await contextTrial(env, userId);
  if (!trial.active) return { upcoming: 0, queued: 0 };
  const notes = await upcomingFor(env.DB, userId, trial.ends_at, nowMs);
  return { upcoming: notes.length, queued: await ensureScenes(env, userId, notes, SCENES_PER_PREPARE, { more: true }) };
}

/** Hourly: every running trial's next days of listening cards. */
export async function runContextSceneCron(env: Env, nowMs = Date.now()): Promise<{ users: number; upcoming: number; queued: number }> {
  const out = { users: 0, upcoming: 0, queued: 0 };
  if (!env.ANTHROPIC_API_KEY || env.E2E_TEST_MODE === 'true') return out;
  const { results } = await env.DB.prepare("SELECT user_id, ends_at FROM context_mode_trials WHERE ends_at > datetime('now')").all<{ user_id: string; ends_at: string }>();
  for (const t of results ?? []) {
    const notes = await upcomingFor(env.DB, t.user_id, t.ends_at, nowMs);
    out.users++;
    out.upcoming += notes.length;
    out.queued += await ensureScenes(env, t.user_id, notes, SCENES_PER_RUN, { more: true, most: SCENES_MAX - SCENES_KEPT_FOR_ASKED });
  }
  return out;
}

// ---------------------------------------------------------------- writing one

const SYSTEM_PROMPT = `You write very short everyday conversations for someone learning Mandarin by ear.

The learner has a listening card for ONE word. Chinese is full of words that sound alike, so the word on its own is hard to recognise. You write a situation where people would really say this word, and a conversation between two people in which it is said, so the learner recognises it from what is going on. The learner sees a picture and one English line that sets the scene, hears the conversation (no text), and has to work out the word.

THE CONVERSATION
- Two people, ${SCENE_MIN_LINES} to ${SCENE_MAX_LINES} lines in all, usually 4. One is a woman and the other a man, so the voices can be told apart.
- It is what people in that situation actually say to each other: one line answers the other, people react, ask back, hesitate or joke. Never a textbook exchange, never someone explaining a word or saying what both already know.
- The word appears EXACTLY as written in at least one line, in its meaning on the card. Once or twice is natural; don't force it into every line.
- The lines around the word must point to it: if that one word were bleeped out, a listener could guess it from the rest. When it sounds like other common words, make sure only this one fits.
- Never define the word or say it in other words right next to it.
- Short spoken lines: about 4 to 14 characters, never more than ${SCENE_LINE_MAX_HAN}. Everyday words; prefer words the learner knows (listed below). The card's word should be the hardest word in it.
- Spoken Chinese: 吧, 呢, 啊, 嗯 and 呀 where people say them. Chinese characters and ordinary punctuation only: no brackets, no ellipsis, no dashes, no letters. Commas where a speaker pauses.
- pinyin has tone marks and is joined by word (zhège, xǐshǒujiān). english is what an English speaker would say there, not word for word.

WHAT IS SHOWN BEFORE THE ANSWER
- situation: one short, concrete English line: where they are and what is going on ("Two flatmates in the kitchen after a party"). The name of each speaker says who they are in English ("Receptionist", "Older brother").
- Neither may say what the word means, in any form. They help the learner picture the place, not the answer. If the word is the job or the place itself, describe it another way.

THE PICTURE
- image_prompt: 2 or 3 English sentences for an illustrator: the place, the two people (age, clothes, what they are doing, their faces) and the moment. The people match the speakers' sexes. China today unless the word says otherwise.
- It shows the situation. It doesn't single out or label the thing the word means; if that thing is naturally there, it is just part of the scene.
- No writing anywhere: no signs, screens with text, labels, speech bubbles. No Chinese characters in image_prompt.

Return it with the write_scene tool.`;

const EDIT_PROMPT = `You are a native Mandarin speaker from China who edits very short spoken conversations before learners hear them. Someone else wrote the draft. Read it aloud in your head as two real people in that situation, line by line, and fix what a native speaker would stumble over:

- A line that doesn't follow from the one before it, a reason that isn't a reason, an answer to something nobody asked ("The shop is so busy today." "Maybe because we're bargaining.").
- A wrong or stiff word, verb + object, measure word or 把 / 得 / 到 pattern: something people understand but nobody says (行程太紧张 → 行程太赶; 投资在公司上 → 投资了一家公司; 三个照片 → 三张照片).
- A line said by the wrong person, or two people talking past each other.
- The card's word used in another meaning than the card's, or forced in where people would leave it out.

Keep what is already good, word for word; most drafts need nothing or one line changed. Keep the two speakers, the situation and the number of lines within ${SCENE_MIN_LINES} to ${SCENE_MAX_LINES}. The card's word stays EXACTLY as written in at least one line, and the other lines still point to it. Short everyday lines, at most ${SCENE_LINE_MAX_HAN} characters, each ending with its punctuation. pinyin has tone marks and is joined by word; english is what an English speaker would say.

Return every line, changed or not, with the edit_scene tool.`;

const LINES_SCHEMA = {
  type: 'array', minItems: SCENE_MIN_LINES, maxItems: SCENE_MAX_LINES,
  items: {
    type: 'object',
    properties: { speaker: { type: 'integer', enum: [0, 1] }, hanzi: { type: 'string' }, pinyin: { type: 'string' }, english: { type: 'string' } },
    required: ['speaker', 'hanzi', 'pinyin', 'english'],
  },
};

const EDIT_TOOL = {
  name: 'edit_scene',
  description: 'What was wrong (empty when nothing was) and every line as it should be said.',
  input_schema: {
    type: 'object' as const,
    properties: { problems: { type: 'array', items: { type: 'string' } }, lines: LINES_SCHEMA },
    required: ['problems', 'lines'],
  },
};

const TOOL = {
  name: 'write_scene',
  description: 'The situation, the two speakers, their lines and the picture.',
  input_schema: {
    type: 'object' as const,
    properties: {
      situation: { type: 'string' },
      speakers: {
        type: 'array', minItems: 2, maxItems: 2,
        items: { type: 'object', properties: { name: { type: 'string' }, voice: { type: 'string', enum: ['female', 'male'] } }, required: ['name', 'voice'] },
      },
      lines: LINES_SCHEMA,
      image_prompt: { type: 'string' },
    },
    required: ['situation', 'speakers', 'lines', 'image_prompt'],
  },
};

/** A spoken line with Chinese marks and one at its end: ？ when its English asks (the voice goes up by it). */
const spoken = (v: unknown, english: unknown) => {
  const t = chinesePunctuation(str(v));
  if (/\?["”’']?$/.test(str(english))) return t.replace(/(\p{Script=Han})。?$/u, '$1？');
  return /\p{Script=Han}$/u.test(t) ? `${t}。` : t;
};
const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/** Now and then a tool call brings an array as a JSON string. */
function list(v: unknown): Array<Record<string, unknown>> {
  let x = v;
  if (typeof x === 'string') {
    try {
      x = JSON.parse(x);
    } catch {
      return [];
    }
  }
  return Array.isArray(x) ? x.filter((i): i is Record<string, unknown> => !!i && typeof i === 'object') : [];
}

/** The model's answer, cleaned; throws with everything that is wrong with it. */
export function readScene(input: unknown, card: { hanzi: string; english: string }): SceneText & { image_prompt: string } {
  const o = (input ?? {}) as Record<string, unknown>;
  const scene: SceneText = {
    situation: str(o.situation),
    speakers: list(o.speakers).map((s) => ({ name: str(s.name), voice: s.voice === 'male' ? 'male' : 'female' })),
    lines: list(o.lines).map((l) => ({ speaker: Number(l.speaker), hanzi: spoken(l.hanzi, l.english), pinyin: str(l.pinyin), english: str(l.english) })),
  };
  const image_prompt = str(o.image_prompt).slice(0, 1200);
  const problems = sceneProblems(scene, card);
  if (image_prompt.length < 20 || /\p{Script=Han}/u.test(image_prompt)) problems.push('image_prompt must describe the picture in English, with no Chinese characters');
  if (problems.length) throw new Error(problems.join('; '));
  return { ...scene, image_prompt };
}

interface SceneNote {
  id: string;
  user_id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts: string | null;
  sentence_clue: string | null;
}

/** `others` = the conversations the card already has: the new one is another situation. */
export function sceneUserPrompt(note: SceneNote, known: string[], wish?: string, others: SceneText[] = []): string {
  return [
    `The card's word: ${sceneWordOf(note.hanzi)} (${note.pinyin}), meaning "${note.english}".`,
    note.sentence_clue ? `An example sentence on the card, to pin the meaning down (don't copy it): ${note.sentence_clue}` : '',
    note.fun_facts ? `The card's explanation, for how it is used: ${note.fun_facts.slice(0, 700)}` : '',
    known.length ? `Words the learner knows: ${known.join('、')}` : '',
    others.length ? `The learner has already heard these conversations for this word. Write a clearly different one: another place, other people who know each other in another way, another reason to say the word, and other words around it. Same meaning.\n${others.map((o) => `- ${o.situation}: ${o.lines.map((l) => l.hanzi).join(' / ')}`).join('\n')}` : '',
    wish ? `An earlier conversation for this word wasn't good: ${wish}. Write a different one without that.` : '',
  ].filter(Boolean).join('\n\n');
}

export type WriteScene = (env: Env, note: SceneNote, wish?: string, others?: SceneText[]) => Promise<SceneText & { image_prompt: string }>;

type Draft = SceneText & { image_prompt: string };

/** The draft read once more by a native speaker; the draft itself when the edit fails or breaks a rule. */
export async function editScene(env: Pick<Env, 'ANTHROPIC_API_KEY'>, note: SceneNote, draft: Draft, client?: StructuredCallOptions<Draft>['client']): Promise<Draft> {
  try {
    return await structuredCall<Draft>({
      apiKey: env.ANTHROPIC_API_KEY,
      model: SONNET_MODEL,
      fallbackModel: null,
      system: EDIT_PROMPT,
      user: [
        `The card's word: ${sceneWordOf(note.hanzi)} (${note.pinyin}), meaning "${note.english}".`,
        `The situation: ${draft.situation}`,
        draft.lines.map((l) => `${l.speaker} (${draft.speakers[l.speaker]?.name}, ${draft.speakers[l.speaker]?.voice}): ${l.hanzi} | ${l.english}`).join('\n'),
      ].join('\n\n'),
      tool: EDIT_TOOL,
      maxTokens: 1500,
      attempts: 2,
      timeoutMs: 60_000,
      client,
      validate: (input) => readScene({ ...draft, lines: (input as { lines?: unknown } | null)?.lines }, note),
      repair: (error) => `That can't be used: ${error instanceof Error ? error.message : String(error)}. Return the lines again with that fixed.`,
    });
  } catch (error) {
    console.warn('[context-scenes] edit failed, keeping the draft:', error instanceof Error ? error.message : error);
    return draft;
  }
}

const writeScene: WriteScene = async (env, note, wish, others = []) => {
  if (env.E2E_TEST_MODE === 'true') return fakeScene(note, others.length);
  const known = await sampleKnownWords(env.DB, note.user_id, 120);
  const draft = await structuredCall({
    apiKey: env.ANTHROPIC_API_KEY,
    model: SONNET_MODEL,
    fallbackModel: null,
    system: SYSTEM_PROMPT,
    cacheSystem: true,
    user: sceneUserPrompt(note, known, wish, others),
    tool: TOOL,
    maxTokens: 2000,
    timeoutMs: 90_000,
    validate: (input) => readScene(input, note),
    repair: (error) => `That can't be used: ${error instanceof Error ? error.message : String(error)}. Write it again with that fixed.`,
  });
  const scene = await editScene(env, note, draft);
  return { ...scene, lines: await checkGeneratedSentencesPinyin(scene.lines, pinyinSources(env)) };
};

/** E2E_TEST_MODE's scene: always the same four lines around the card's word; a card's second and third are set elsewhere. */
function fakeScene(note: Pick<SceneNote, 'hanzi' | 'pinyin'>, before = 0): SceneText & { image_prompt: string } {
  const word = sceneWordOf(note.hanzi);
  return {
    situation: ['Two friends at a table by the window on a rainy afternoon', 'Two friends waiting for a bus', 'Two friends on a walk by the river'][before] ?? 'Two friends',
    speakers: [{ name: 'Xiao Li', voice: 'female' }, { name: 'Da Wei', voice: 'male' }],
    lines: [
      { speaker: 0, hanzi: '你今天怎么这么高兴？', pinyin: 'Nǐ jīntiān zěnme zhème gāoxìng?', english: 'Why are you so happy today?' },
      { speaker: 1, hanzi: `你看，${word}！`, pinyin: `Nǐ kàn, ${note.pinyin}!`, english: 'Look at this!' },
      { speaker: 0, hanzi: '真的吗？太好了！', pinyin: 'Zhēnde ma? Tài hǎo le!', english: 'Really? That’s great!' },
      { speaker: 1, hanzi: '我们一起去吧。', pinyin: 'Wǒmen yìqǐ qù ba.', english: 'Let’s go together.' },
    ],
    image_prompt: `A young woman and a young man at a small table by a rainy window, smiling at each other. Scene for card ${note.pinyin}.`,
  };
}

/** 429 (too many calls at once) and 529 (overloaded), as the SDK words them. */
const isBusy = (error: string) => /^(429|529)\b|rate_limit_error|overloaded_error/.test(error);

/** One scene: written, checked, stored; its picture and clips queued. Never throws (the row keeps why it failed). */
export async function runSceneJob(env: Env, msg: ContextSceneMessage, write: WriteScene = writeScene): Promise<'ready' | 'failed' | 'busy' | 'gone' | 'current'> {
  const id = sceneId(msg.noteId, msg.n ?? 1);
  const note = await env.DB.prepare(
    `SELECT n.id, d.user_id, n.hanzi, n.pinyin, n.english, n.fun_facts, n.sentence_clue, s.status, s.word, s.attempts
       FROM notes n JOIN decks d ON d.id = n.deck_id JOIN context_dialogues s ON s.note_id = n.id WHERE s.id = ?`,
  ).bind(id).first<SceneNote & { status: string; word: string; attempts: number }>();
  if (!note) return 'gone';
  if (note.status === 'ready' && note.word === note.hanzi) return 'current';
  if (note.attempts >= SCENE_MAX_ATTEMPTS) {
    await env.DB.prepare("UPDATE context_dialogues SET status = 'failed', updated_at = datetime('now') WHERE id = ?").bind(id).run();
    return 'failed';
  }
  try {
    const { results: others } = await env.DB.prepare(
      "SELECT scene FROM context_dialogues WHERE note_id = ? AND id != ? AND word = ? AND status = 'ready' ORDER BY n",
    ).bind(note.id, id, note.hanzi).all<{ scene: string }>();
    const { image_prompt, ...scene } = await write(env, note, msg.wish, (others ?? []).map((o) => JSON.parse(o.scene) as SceneText));
    const hash = await lessonImageHash(image_prompt);
    await env.DB.prepare(
      `UPDATE context_dialogues SET status = 'ready', word = ?, scene = ?, image_prompt = ?, image_hash = ?, attempts = attempts + 1, error = NULL,
         updated_at = datetime('now') WHERE id = ?`,
    ).bind(note.hanzi, JSON.stringify(scene), normalizeImagePrompt(image_prompt), hash, id).run();
    await drawScene(env, image_prompt, hash);
    await queueSceneAudio(env, id);
    return 'ready';
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[context-scene] failed', id, error);
    const busy = (msg.busy ?? 0) + 1;
    if (isBusy(error) && busy <= BUSY_RETRIES) {
      await env.DB.prepare("UPDATE context_dialogues SET error = ?, updated_at = datetime('now') WHERE id = ?").bind(error.slice(0, 500), id).run();
      await env.SENTENCE_SET_QUEUE.send({ ...msg, busy }, { delaySeconds: BUSY_RETRY_S });
      return 'busy';
    }
    // Left 'pending' below the limit: tried again at once the first time, then the next hour takes it as lost.
    await env.DB.prepare(
      `UPDATE context_dialogues SET attempts = attempts + 1, error = ?, updated_at = datetime('now'),
         status = CASE WHEN attempts + 1 >= ${SCENE_MAX_ATTEMPTS} THEN 'failed' ELSE 'pending' END WHERE id = ?`,
    ).bind(error.slice(0, 500), id).run();
    if (note.attempts === 0) await env.SENTENCE_SET_QUEUE.send(msg, { delaySeconds: RETRY_AFTER_S }).catch(() => {});
    return 'failed';
  }
}

async function drawScene(env: Env, prompt: string, hash: string): Promise<void> {
  try {
    if (env.E2E_TEST_MODE !== 'true') {
      await ensureLessonImages(env, [prompt]);
      return;
    }
    const key = await fakeNoteImage(env.AUDIO_BUCKET)(prompt, hash);
    await env.DB.prepare("INSERT OR REPLACE INTO lesson_images (prompt_hash, prompt, status, image_key) VALUES (?, ?, 'ready', ?)").bind(hash, prompt, key).run();
  } catch (err) {
    // The conversation works without its picture.
    console.error('[context-scene] picture not queued', err instanceof Error ? err.message : err);
  }
}

// ---------------------------------------------------------------- its clips (tts-queue)

async function queueSceneAudio(env: Env, id: string, opts: { attempt?: number; delaySeconds?: number } = {}): Promise<void> {
  if (!env.TTS_QUEUE || env.E2E_TEST_MODE === 'true') return;
  try {
    await env.TTS_QUEUE.send({ kind: 'scene_audio', scene_id: id, ...(opts.attempt ? { attempt: opts.attempt } : {}) }, opts.delaySeconds ? { delaySeconds: opts.delaySeconds } : undefined);
  } catch (err) {
    console.error('[context-scene] clips not queued', id, err instanceof Error ? err.message : err);
  }
}

/** The lines in the owner's conversation voices, into R2 `tts-cache/`: exactly the clips their devices ask for. */
export async function runSceneAudioJob(env: Env, msg: SceneAudioMessage, deps: { ensure?: EnsureClip } = {}): Promise<ClipsRun> {
  // A message from before there were several a card names its note.
  const id = msg.scene_id ?? (msg as unknown as { note_id: string }).note_id;
  const row = await env.DB.prepare("SELECT user_id, scene FROM context_dialogues WHERE id = ? AND status = 'ready'").bind(id).first<{ user_id: string; scene: string }>();
  if (!row) return { clips: 0, made: 0, cached: 0, failed: 0, next: 'gone' };
  const clips = await lessonClipsForUser(env, row.user_id, sceneLessonSpec(JSON.parse(row.scene) as SceneText));
  return makeClips(env, clips, { attempt: msg.attempt, again: (o) => queueSceneAudio(env, id, o), ...deps });
}

// ---------------------------------------------------------------- to the devices

export interface SceneList {
  /** Scenes are still being written for this account. */
  active: boolean;
  /** Changes whenever a scene or one of the pictures does. */
  version: string;
  /** null = nothing changed since the version the device sent. */
  scenes: ContextScene[] | null;
}

/** Where the writing stands (MCP `get_my_context_dialogues`). */
export async function sceneStatus(env: Env, userId: string): Promise<{ ends_at: string | null; counts: Record<string, number>; pictures: Record<string, number>; failed: Array<{ word: string; error: string | null }> }> {
  const [trial, counts, pictures, failed] = await Promise.all([
    contextTrial(env, userId),
    env.DB.prepare('SELECT status AS k, COUNT(*) AS n FROM context_dialogues WHERE user_id = ? GROUP BY status').bind(userId).all<{ k: string; n: number }>(),
    env.DB.prepare(
      "SELECT COALESCE(i.status, 'none') AS k, COUNT(*) AS n FROM context_dialogues s LEFT JOIN lesson_images i ON i.prompt_hash = s.image_hash WHERE s.user_id = ? AND s.status = 'ready' GROUP BY 1",
    ).bind(userId).all<{ k: string; n: number }>(),
    env.DB.prepare('SELECT word, error FROM context_dialogues WHERE user_id = ? AND error IS NOT NULL LIMIT 50').bind(userId).all<{ word: string; error: string | null }>(),
  ]);
  const tally = (rows: Array<{ k: string; n: number }>) => Object.fromEntries(rows.map((r) => [r.k, r.n]));
  return { ends_at: trial.active ? trial.ends_at : null, counts: tally(counts.results ?? []), pictures: tally(pictures.results ?? []), failed: failed.results ?? [] };
}

export async function listScenes(env: Pick<Env, 'DB' | 'E2E_TEST_MODE'>, userId: string, since: string | null): Promise<SceneList> {
  const [trial, v] = await Promise.all([
    contextTrial(env, userId),
    env.DB.prepare(
      `SELECT COUNT(*) AS n, MAX(s.updated_at) AS s, SUM(i.image_key IS NOT NULL) AS pictures FROM context_dialogues s
         LEFT JOIN lesson_images i ON i.prompt_hash = s.image_hash WHERE s.user_id = ? AND s.status = 'ready'`,
    ).bind(userId).first<{ n: number; s: string | null; pictures: number | null }>(),
  ]);
  const version = `${v?.n ?? 0}|${v?.s ?? ''}|${v?.pictures ?? 0}`;
  if (since === version) return { active: trial.active, version, scenes: null };
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.note_id, s.word, s.scene, i.image_key FROM context_dialogues s LEFT JOIN lesson_images i ON i.prompt_hash = s.image_hash
      WHERE s.user_id = ? AND s.status = 'ready' ORDER BY s.created_at`,
  ).bind(userId).all<{ id: string; note_id: string; word: string; scene: string; image_key: string | null }>();
  return {
    active: trial.active,
    version,
    scenes: (results ?? []).map((r) => ({ id: r.id, note_id: r.note_id, word: r.word, image_key: r.image_key, ...(JSON.parse(r.scene) as SceneText) })),
  };
}
